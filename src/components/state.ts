import type { LoadedImage } from "@/core/image/load";
import { regionsFromFindings } from "@/core/pipeline";
import type { AnalysisResult, BoundingBox, OutputSettings, RedactionStyle, Region } from "@/core/types";

export type View = "edit" | "result" | "slider" | "side";
export type Stage = "load" | "engine" | "ocr" | "detect" | "done";

/** The undoable part of the state. */
export interface Snapshot {
  regions: Region[];
  crop: BoundingBox | null;
}

export interface AppState {
  phase: "empty" | "scanning" | "review" | "error";
  scanId: number;
  image: LoadedImage | null;
  stage: Stage;
  analysis: AnalysisResult | null;
  past: Snapshot[];
  present: Snapshot;
  future: Snapshot[];
  selectedId: string | null;
  hoveredId: string | null;
  view: View;
  cropping: boolean;
  style: RedactionStyle;
  settings: OutputSettings;
  autoCopy: boolean;
  error: string | null;
}

export type Action =
  | { type: "scan-start"; scanId: number }
  | { type: "image-loaded"; scanId: number; image: LoadedImage }
  | { type: "stage"; scanId: number; stage: Stage }
  | { type: "analyzed"; scanId: number; analysis: AnalysisResult }
  | { type: "failed"; scanId: number; error: string }
  | { type: "reset" }
  | { type: "edit"; update: (s: Snapshot) => Snapshot }
  | { type: "undo" }
  | { type: "redo" }
  | { type: "select"; id: string | null }
  | { type: "hover"; id: string | null }
  | { type: "view"; view: View }
  | { type: "cropping"; on: boolean }
  | { type: "style"; style: RedactionStyle }
  | { type: "settings"; settings: Partial<OutputSettings> }
  | { type: "auto-copy"; on: boolean };

const EMPTY: Snapshot = { regions: [], crop: null };

export const initialState: AppState = {
  phase: "empty",
  scanId: 0,
  image: null,
  stage: "load",
  analysis: null,
  past: [],
  present: EMPTY,
  future: [],
  selectedId: null,
  hoveredId: null,
  view: "edit",
  cropping: false,
  style: "solid",
  settings: { format: "webp", quality: 85, maxWidth: "original" },
  autoCopy: false,
  error: null,
};

export function reducer(state: AppState, action: Action): AppState {
  switch (action.type) {
    case "scan-start":
      return { ...initialState, style: state.style, settings: state.settings, autoCopy: state.autoCopy, phase: "scanning", scanId: action.scanId };
    case "image-loaded":
      return action.scanId === state.scanId ? { ...state, image: action.image, stage: "engine" } : state;
    case "stage":
      return action.scanId === state.scanId ? { ...state, stage: action.stage } : state;
    case "analyzed":
      if (action.scanId !== state.scanId) return state;
      return {
        ...state,
        phase: "review",
        stage: "done",
        analysis: action.analysis,
        present: { regions: regionsFromFindings(action.analysis.findings), crop: null },
        past: [],
        future: [],
        // Lead with the result when something was redacted; otherwise show the editor.
        view: action.analysis.findings.some((f) => f.severity !== "low") ? "result" : "edit",
      };
    case "failed":
      if (action.scanId !== state.scanId) return state;
      // If the image itself loaded, keep it: manual redaction still works without OCR.
      return state.image ? { ...state, phase: "review", stage: "done", view: "edit", error: action.error } : { ...state, phase: "error", error: action.error };
    case "reset":
      return { ...initialState, style: state.style, settings: state.settings, autoCopy: state.autoCopy, scanId: state.scanId + 1 };
    case "edit": {
      const next = action.update(state.present);
      if (next === state.present) return state;
      return { ...state, past: [...state.past.slice(-99), state.present], present: next, future: [] };
    }
    case "undo": {
      const prev = state.past[state.past.length - 1];
      return prev ? { ...state, past: state.past.slice(0, -1), present: prev, future: [state.present, ...state.future] } : state;
    }
    case "redo": {
      const [next, ...rest] = state.future;
      return next ? { ...state, past: [...state.past, state.present], present: next, future: rest } : state;
    }
    case "select":
      return { ...state, selectedId: action.id };
    case "hover":
      return state.hoveredId === action.id ? state : { ...state, hoveredId: action.id };
    case "view":
      return { ...state, view: action.view, cropping: false };
    case "cropping":
      return { ...state, cropping: action.on, view: action.on ? "edit" : state.view, selectedId: null };
    case "style":
      return { ...state, style: action.style };
    case "settings":
      return { ...state, settings: { ...state.settings, ...action.settings } };
    case "auto-copy":
      return { ...state, autoCopy: action.on };
  }
}

let manualCounter = 0;
export function manualRegion(box: BoundingBox): Region {
  return { id: `m${++manualCounter}`, box, enabled: true, finding: null };
}
