"use client";

import type { Stage } from "./state";
import { formatBytes } from "./labels";
import { useEngine } from "./hooks";
import { CheckIcon } from "./Icons";

const STEPS: Array<{ id: Stage; label: string }> = [
  { id: "load", label: "Loading image" },
  { id: "engine", label: "Starting on-device OCR" },
  { id: "ocr", label: "Reading text" },
  { id: "detect", label: "Detecting sensitive information" },
  { id: "done", label: "Creating clean image" },
];

export default function Scanner({ stage, error }: { stage: Stage; error: string | null }) {
  const engine = useEngine();
  const current = STEPS.findIndex((s) => s.id === stage);
  return (
    <div className="w-full max-w-sm rounded-xl border border-line bg-elev/90 p-5 shadow-panel backdrop-blur" role="status" aria-live="polite">
      <p className="text-[14px] font-semibold">{error ? "Scan failed" : "Scanning screenshot…"}</p>
      <ol className="mt-3 space-y-2">
        {STEPS.map((s, i) => {
          const done = i < current;
          const active = i === current && !error;
          return (
            <li key={s.id} className={`flex items-center gap-2.5 text-[13px] ${done ? "text-fg" : active ? "text-fg" : "text-faint"}`}>
              <span className="flex h-4 w-4 items-center justify-center">
                {done ? (
                  <CheckIcon size={15} className="text-accent" />
                ) : active ? (
                  <span className="h-3 w-3 animate-spin rounded-full border-[1.5px] border-line-strong border-t-accent" />
                ) : (
                  <span className="h-1.5 w-1.5 rounded-full bg-line-strong" />
                )}
              </span>
              {s.label}
              {s.id === "engine" && active && engine.total > 0 && engine.status === "loading" && (
                <span className="ml-auto font-mono text-[11.5px] text-muted">
                  {formatBytes(engine.loaded)} / {formatBytes(engine.total)}
                </span>
              )}
            </li>
          );
        })}
      </ol>
      {error && <p className="mt-3 rounded-md bg-danger-soft px-3 py-2 text-[12.5px] text-danger">{error}</p>}
    </div>
  );
}
