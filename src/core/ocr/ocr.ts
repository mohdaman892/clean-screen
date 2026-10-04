/**
 * Main-thread handle to the OCR worker. One shared instance; the engine is started early
 * (on page load, when the browser is idle) so it is warm by the time an image arrives.
 */
import type { AnalysisResult } from "../types";
import { DEFAULT_PROFILE, type ModelProfile } from "./models";
import type { EngineInfo, WorkerRequest, WorkerResponse } from "./protocol";

export type EngineStatus = "idle" | "loading" | "ready" | "error";

export interface EngineState {
  status: EngineStatus;
  loaded: number;
  total: number;
  info?: EngineInfo;
  error?: string;
  /** Same-origin files the worker loaded (for offline precaching). */
  resources?: string[];
}

interface Pending {
  resolve: (r: AnalysisResult) => void;
  reject: (e: Error) => void;
  onStage?: (stage: "ocr" | "detect") => void;
}

class OcrClient {
  private worker: Worker | null = null;
  private ready: Promise<EngineInfo> | null = null;
  private pending = new Map<number, Pending>();
  private listeners = new Set<() => void>();
  private nextId = 1;
  private state: EngineState = { status: "idle", loaded: 0, total: 0 };

  getState = (): EngineState => this.state;

  subscribe = (fn: () => void): (() => void) => {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  };

  private setState(patch: Partial<EngineState>) {
    this.state = { ...this.state, ...patch };
    this.listeners.forEach((fn) => fn());
  }

  init(profile: ModelProfile = DEFAULT_PROFILE, threads?: number): Promise<EngineInfo> {
    if (this.ready) return this.ready;
    this.setState({ status: "loading", error: undefined });
    const worker = new Worker(new URL("../../workers/ocr.worker.ts", import.meta.url), { type: "module", name: "cleanscreen-ocr" });
    this.worker = worker;
    this.ready = new Promise<EngineInfo>((resolve, reject) => {
      worker.onmessage = (e: MessageEvent<WorkerResponse>) => {
        const msg = e.data;
        switch (msg.type) {
          case "progress":
            this.setState({ loaded: msg.loaded, total: msg.total });
            break;
          case "ready":
            this.setState({ status: "ready", info: msg.info, resources: msg.resources });
            resolve(msg.info);
            break;
          case "stage":
            this.pending.get(msg.id)?.onStage?.(msg.stage);
            break;
          case "result":
            this.pending.get(msg.id)?.resolve(msg.result);
            this.pending.delete(msg.id);
            break;
          case "error":
            if (msg.id !== undefined) {
              this.pending.get(msg.id)?.reject(new Error(msg.message));
              this.pending.delete(msg.id);
            } else {
              this.fail(msg.message);
              reject(new Error(msg.message));
            }
            break;
        }
      };
      worker.onerror = (e) => {
        const text = e.message || "The OCR worker failed to start";
        this.fail(text);
        reject(new Error(text));
      };
    });
    worker.postMessage({ type: "init", profile, threads } satisfies WorkerRequest);
    return this.ready;
  }

  private fail(error: string) {
    this.setState({ status: "error", error });
    this.pending.forEach((p) => p.reject(new Error(error)));
    this.pending.clear();
    this.worker?.terminate();
    this.worker = null;
    this.ready = null; // allow a retry
  }

  /** Analyze an image. The caller keeps ownership of `bitmap`; a copy is transferred. */
  async analyze(bitmap: ImageBitmap, onStage?: Pending["onStage"]): Promise<AnalysisResult> {
    await this.init();
    const copy = await createImageBitmap(bitmap);
    const id = this.nextId++;
    return new Promise((resolve, reject) => {
      this.pending.set(id, { resolve, reject, onStage });
      this.worker!.postMessage({ type: "analyze", id, bitmap: copy } satisfies WorkerRequest, [copy]);
    });
  }
}

export const ocrClient = new OcrClient();
