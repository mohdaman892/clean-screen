import type { AnalysisResult } from "../types";
import type { EngineInfo } from "./engine";
import type { ModelProfile } from "./models";

export type { EngineInfo };

export type WorkerRequest =
  | { type: "init"; profile: ModelProfile; threads?: number }
  | { type: "analyze"; id: number; bitmap: ImageBitmap };

export type WorkerResponse =
  | { type: "progress"; loaded: number; total: number }
  | { type: "ready"; info: EngineInfo; resources: string[] }
  | { type: "stage"; id: number; stage: "ocr" | "detect" }
  | { type: "result"; id: number; result: AnalysisResult }
  | { type: "error"; id?: number; message: string };
