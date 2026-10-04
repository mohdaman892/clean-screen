"use client";

import { useCallback, useEffect, useReducer, useRef, useState } from "react";
import { generateDemoScreenshot } from "@/core/demo";
import { copyImage, downloadBlob, exportFilename, exportImage, type ExportJob, type ExportResult } from "@/core/image/export";
import { loadImage, type LoadedImage } from "@/core/image/load";
import { ocrClient } from "@/core/ocr/ocr";
import { analyzeImage, regionsFromFindings } from "@/core/pipeline";
import type { AnalysisResult, BoundingBox } from "@/core/types";
import DropZone from "./DropZone";
import Findings from "./Findings";
import { useModKey } from "./hooks";
import { CheckIcon, CopyIcon, CropIcon, DownloadIcon, LogoMark, PlusIcon, RedoIcon, ShareIcon, UndoIcon, XIcon } from "./Icons";
import ImageComparison from "./ImageComparison";
import OutputSettingsPanel from "./OutputSettings";
import PrivacyBadge from "./PrivacyBadge";
import Scanner from "./Scanner";
import { registerServiceWorker, takeSharedImage } from "./service-worker";
import { type AppState, initialState, manualRegion, reducer, type View } from "./state";
import ThemeToggle from "./ThemeToggle";

const PREFS_KEY = "cleanscreen-prefs";

function loadPrefs(state: AppState): AppState {
  if (typeof window === "undefined") return state;
  try {
    const p = JSON.parse(localStorage.getItem(PREFS_KEY) ?? "{}");
    return { ...state, style: p.style ?? state.style, settings: { ...state.settings, ...p.settings }, autoCopy: !!p.autoCopy };
  } catch {
    return state;
  }
}

function jobOf(s: AppState): ExportJob | null {
  return s.image ? { source: s.image.bitmap, regions: s.present.regions, style: s.style, crop: s.present.crop, settings: s.settings } : null;
}

const isEditable = (t: EventTarget | null) => t instanceof HTMLElement && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName));

export default function CleanScreenApp() {
  const [state, dispatch] = useReducer(reducer, initialState, loadPrefs);
  const [output, setOutput] = useState<ExportResult | null>(null);
  const [dragging, setDragging] = useState(false);
  const [toast, setToast] = useState<{ text: string; tone: "ok" | "error" } | null>(null);
  const stateRef = useRef(state);
  const scanCounter = useRef(0);
  const lastImage = useRef<LoadedImage | null>(null);
  const mod = useModKey();

  useEffect(() => {
    stateRef.current = state;
  });

  const notify = useCallback((text: string, tone: "ok" | "error" = "ok") => {
    setToast({ text, tone });
    window.setTimeout(() => setToast((t) => (t?.text === text ? null : t)), 2600);
  }, []);

  /** The whole flow for one image. Returns the analysis for callers that need it (auto-copy). */
  const processImage = useCallback(async (blob: Blob, name: string): Promise<{ image: LoadedImage; analysis: AnalysisResult }> => {
    const scanId = ++scanCounter.current;
    setOutput(null);
    dispatch({ type: "scan-start", scanId });
    try {
      const image = await loadImage(blob, name);
      const previous = lastImage.current;
      lastImage.current = image;
      dispatch({ type: "image-loaded", scanId, image });
      if (previous) window.setTimeout(() => previous.bitmap.close(), 2000);
      const analysis = await analyzeImage(image.bitmap, (stage) => dispatch({ type: "stage", scanId, stage }));
      dispatch({ type: "analyzed", scanId, analysis });
      return { image, analysis };
    } catch (err) {
      dispatch({ type: "failed", scanId, error: err instanceof Error ? err.message : "Something went wrong" });
      throw err;
    }
  }, []);

  const handleBlob = useCallback(
    (blob: Blob, name: string) => {
      const s = stateRef.current;
      if (s.autoCopy && typeof ClipboardItem !== "undefined") {
        // Claim the clipboard now, while the paste gesture is still active; fill it when the scan is done.
        const png = processImage(blob, name)
          .then(({ image, analysis }) =>
            exportImage({ source: image.bitmap, regions: regionsFromFindings(analysis.findings), style: s.style, crop: null, settings: s.settings }, "png"),
          )
          .then((r) => r.blob);
        copyImage(png).then(
          () => notify("Cleaned image copied — paste it anywhere"),
          () => {},
        );
      } else {
        processImage(blob, name).catch(() => {});
      }
    },
    [processImage, notify],
  );

  const copy = useCallback(() => {
    const job = jobOf(stateRef.current);
    if (!job) return;
    copyImage(exportImage(job, "png").then((r) => r.blob)).then(
      () => notify("Copied to clipboard"),
      (e) => notify(`Couldn't copy: ${e instanceof Error ? e.message : "clipboard unavailable"}`, "error"),
    );
  }, [notify]);

  const download = useCallback(async () => {
    const s = stateRef.current;
    const job = jobOf(s);
    if (!job || !s.image) return;
    const r = await exportImage(job);
    downloadBlob(r.blob, exportFilename(s.image.name, r.format));
  }, []);

  const share = useCallback(async () => {
    const s = stateRef.current;
    if (!output || !s.image) return;
    const file = new File([output.blob], exportFilename(s.image.name, output.format), { type: output.blob.type });
    try {
      await navigator.share({ files: [file] });
    } catch {
      // User cancelled.
    }
  }, [output]);

  // Warm up the OCR engine as soon as the browser is idle, so the first scan is instant.
  useEffect(() => {
    const start = () => ocrClient.init().catch(() => {});
    const idle = typeof window.requestIdleCallback === "function";
    const id = idle ? window.requestIdleCallback(start, { timeout: 1500 }) : window.setTimeout(start, 300);
    registerServiceWorker();
    takeSharedImage().then((shared) => shared && handleBlob(shared.blob, shared.name), () => {});
    return () => (idle ? window.cancelIdleCallback(id) : window.clearTimeout(id));
  }, [handleBlob]);

  // Remember output preferences on this device.
  useEffect(() => {
    try {
      localStorage.setItem(PREFS_KEY, JSON.stringify({ style: state.style, settings: state.settings, autoCopy: state.autoCopy }));
    } catch {
      // Storage unavailable (private mode).
    }
  }, [state.style, state.settings, state.autoCopy]);

  // Keep a fresh export ready: shows exact output size + metadata check, and makes Share instant.
  useEffect(() => {
    const job = jobOf(state);
    if (state.phase !== "review" || !job) return;
    let cancelled = false;
    const t = window.setTimeout(() => {
      exportImage(job).then((r) => !cancelled && setOutput(r), () => {});
    }, 150);
    return () => {
      cancelled = true;
      window.clearTimeout(t);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- jobOf reads exactly these fields
  }, [state.phase, state.image, state.present, state.style, state.settings]);

  // Paste, drag & drop anywhere on the page.
  useEffect(() => {
    const onPaste = (e: ClipboardEvent) => {
      if (isEditable(e.target)) return;
      const file = [...(e.clipboardData?.files ?? [])].find((f) => f.type.startsWith("image/"));
      if (!file) {
        if (e.clipboardData?.types.length) notify("No image on the clipboard — copy a screenshot first", "error");
        return;
      }
      e.preventDefault();
      handleBlob(file, file.name && file.name !== "image.png" ? file.name : "pasted-screenshot.png");
    };
    let depth = 0;
    const hasFiles = (e: DragEvent) => e.dataTransfer?.types.includes("Files");
    const onEnter = (e: DragEvent) => {
      if (!hasFiles(e)) return;
      e.preventDefault();
      depth++;
      setDragging(true);
    };
    const onOver = (e: DragEvent) => hasFiles(e) && e.preventDefault();
    const onLeave = (e: DragEvent) => {
      if (!hasFiles(e)) return;
      depth = Math.max(0, depth - 1);
      if (!depth) setDragging(false);
    };
    const onDrop = (e: DragEvent) => {
      if (!hasFiles(e)) return;
      e.preventDefault();
      depth = 0;
      setDragging(false);
      const file = [...(e.dataTransfer?.files ?? [])].find((f) => f.type.startsWith("image/"));
      if (file) handleBlob(file, file.name);
      else notify("That's not an image", "error");
    };
    window.addEventListener("paste", onPaste);
    window.addEventListener("dragenter", onEnter);
    window.addEventListener("dragover", onOver);
    window.addEventListener("dragleave", onLeave);
    window.addEventListener("drop", onDrop);
    return () => {
      window.removeEventListener("paste", onPaste);
      window.removeEventListener("dragenter", onEnter);
      window.removeEventListener("dragover", onOver);
      window.removeEventListener("dragleave", onLeave);
      window.removeEventListener("drop", onDrop);
    };
  }, [handleBlob, notify]);

  // Keyboard shortcuts.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (isEditable(e.target)) return;
      const s = stateRef.current;
      const cmd = e.metaKey || e.ctrlKey;
      const key = e.key.toLowerCase();
      if (s.phase !== "review") return;
      if (cmd && key === "c" && !window.getSelection()?.toString()) {
        e.preventDefault();
        copy();
      } else if (cmd && key === "s") {
        e.preventDefault();
        void download();
      } else if (cmd && key === "z") {
        e.preventDefault();
        dispatch({ type: e.shiftKey ? "redo" : "undo" });
      } else if (cmd && key === "y") {
        e.preventDefault();
        dispatch({ type: "redo" });
      } else if ((e.key === "Backspace" || e.key === "Delete") && s.selectedId) {
        e.preventDefault();
        const id = s.selectedId;
        dispatch({ type: "edit", update: (p) => ({ ...p, regions: p.regions.filter((r) => r.id !== id) }) });
        dispatch({ type: "select", id: null });
      } else if (e.key === "Escape") {
        dispatch(s.cropping ? { type: "cropping", on: false } : { type: "select", id: null });
      } else if (!cmd && !e.altKey && ["1", "2", "3", "4"].includes(e.key)) {
        dispatch({ type: "view", view: (["edit", "result", "slider", "side"] as View[])[Number(e.key) - 1] });
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [copy, download]);

  const edit = (update: (regions: AppState["present"]["regions"]) => AppState["present"]["regions"]) =>
    dispatch({ type: "edit", update: (p) => ({ ...p, regions: update(p.regions) }) });
  const setCrop = (crop: BoundingBox | null) => dispatch({ type: "edit", update: (p) => ({ ...p, crop }) });

  const { image, analysis, present } = state;
  const scanning = state.phase === "scanning";
  const chrome = analysis?.browserChrome;
  const canShare = typeof navigator !== "undefined" && !!output && "canShare" in navigator && /Android|iPhone|iPad/i.test(navigator.userAgent);

  return (
    <div className="flex min-h-dvh flex-col">
      <header className="sticky top-0 z-40 flex h-14 shrink-0 items-center justify-between border-b border-line bg-bg/85 px-3 backdrop-blur sm:px-6">
        <button type="button" onClick={() => dispatch({ type: "reset" })} className="flex items-center gap-2.5" aria-label="CleanScreen home">
          <LogoMark />
          <span className="text-[15px] font-semibold tracking-tight">CleanScreen</span>
        </button>
        <div className="flex items-center gap-1.5 sm:gap-2">
          {state.phase !== "empty" && (
            <button
              type="button"
              onClick={() => dispatch({ type: "reset" })}
              aria-label="New image"
              title="New image"
              className="flex h-8 w-8 shrink-0 items-center justify-center gap-1.5 rounded-md border border-line text-[12.5px] font-medium text-muted hover:bg-hover hover:text-fg sm:w-auto sm:px-3"
            >
              <PlusIcon size={15} className="sm:hidden" />
              <span className="hidden sm:inline">New image</span>
            </button>
          )}
          <PrivacyBadge />
          <ThemeToggle />
        </div>
      </header>

      {state.phase === "empty" && <DropZone onFile={(f) => handleBlob(f, f.name)} onDemo={() => generateDemoScreenshot().then((b) => handleBlob(b, "demo-screenshot.png"))} dragging={dragging} />}

      {state.phase === "error" && !image && (
        <div className="flex flex-1 flex-col items-center justify-center gap-4 p-6">
          <Scanner stage={state.stage} error={state.error} />
          <button type="button" onClick={() => dispatch({ type: "reset" })} className="text-[13px] font-medium text-muted underline underline-offset-4 hover:text-fg">
            Try another image
          </button>
        </div>
      )}

      {(state.phase === "review" || state.phase === "scanning") && (
        <main className="grid flex-1 grid-cols-1 lg:h-[calc(100dvh-56px)] lg:flex-none lg:grid-cols-[minmax(0,1fr)_360px] lg:grid-rows-[minmax(0,1fr)]">
          <div className="flex min-h-0 flex-col">
            <div className="flex flex-wrap items-center gap-2 border-b border-line px-3 py-2 sm:px-4">
              <ViewSwitch view={state.view} disabled={scanning} onChange={(view) => dispatch({ type: "view", view })} />
              <div className="mx-1 hidden h-5 w-px bg-line sm:block" />
              <ToolButton
                label={state.cropping ? "Cancel crop" : "Crop"}
                active={state.cropping}
                disabled={scanning}
                onClick={() => dispatch({ type: "cropping", on: !state.cropping })}
              >
                <CropIcon size={14} />
              </ToolButton>
              {present.crop && (
                <ToolButton label="Remove crop" onClick={() => setCrop(null)}>
                  <XIcon size={14} />
                </ToolButton>
              )}
              <ToolButton label={`Undo (${mod}Z)`} disabled={!state.past.length} onClick={() => dispatch({ type: "undo" })} iconOnly>
                <UndoIcon size={14} />
              </ToolButton>
              <ToolButton label={`Redo (${mod}⇧Z)`} disabled={!state.future.length} onClick={() => dispatch({ type: "redo" })} iconOnly>
                <RedoIcon size={14} />
              </ToolButton>
              <span className="ml-auto truncate font-mono text-[11.5px] text-faint">
                {image && `${image.bitmap.width}×${image.bitmap.height}`}
                {analysis && ` · scanned on-device in ${(analysis.timings.totalMs / 1000).toFixed(2)}s`}
              </span>
            </div>
            <div className="checker relative h-[42dvh] min-h-[260px] p-3 sm:h-[62dvh] sm:p-6 lg:h-auto lg:flex-1">
              {image && (
                <ImageComparison
                  bitmap={image.bitmap}
                  regions={present.regions}
                  crop={present.crop}
                  style={state.style}
                  view={scanning ? "edit" : state.view}
                  cropping={state.cropping}
                  scanning={scanning}
                  selectedId={state.selectedId}
                  hoveredId={state.hoveredId}
                  onSelect={(id) => dispatch({ type: "select", id })}
                  onHover={(id) => dispatch({ type: "hover", id })}
                  onToggle={(id) => edit((rs) => rs.map((r) => (r.id === id ? { ...r, enabled: !r.enabled } : r)))}
                  onAdd={(box) => {
                    const region = manualRegion(box);
                    edit((rs) => [...rs, region]);
                    dispatch({ type: "select", id: region.id });
                  }}
                  onChange={(id, box) => edit((rs) => rs.map((r) => (r.id === id ? { ...r, box, enabled: true } : r)))}
                  onCrop={(box) => {
                    setCrop(box);
                    dispatch({ type: "cropping", on: false });
                  }}
                />
              )}
              {scanning && (
                <div className="pointer-events-none absolute inset-x-0 bottom-6 flex justify-center px-4">
                  <Scanner stage={state.stage} error={null} />
                </div>
              )}
            </div>
          </div>

          <aside className="flex min-h-0 flex-col border-t border-line bg-elev lg:border-l lg:border-t-0">
            <div className="flex-1 space-y-5 overflow-y-auto p-4 sm:p-5">
              {state.error && state.phase === "review" && (
                <p className="rounded-lg bg-danger-soft px-3 py-2 text-[12.5px] text-danger">
                  Text recognition failed ({state.error}). You can still cover areas by dragging on the image.
                </p>
              )}
              {scanning ? (
                <div className="space-y-2" aria-hidden>
                  {[70, 90, 55, 80].map((w) => (
                    <div key={w} className="h-3.5 animate-pulse rounded bg-subtle" style={{ width: `${w}%` }} />
                  ))}
                </div>
              ) : (
                <Findings
                  regions={present.regions}
                  selectedId={state.selectedId}
                  hoveredId={state.hoveredId}
                  onToggle={(id) => edit((rs) => rs.map((r) => (r.id === id ? { ...r, enabled: !r.enabled } : r)))}
                  onHover={(id) => dispatch({ type: "hover", id })}
                  onDelete={(id) => edit((rs) => rs.filter((r) => r.id !== id))}
                />
              )}

              {chrome && image && !scanning && (
                <div className="rounded-lg border border-line bg-subtle p-3">
                  <p className="text-[13px] font-medium">Browser chrome detected</p>
                  <p className="mt-0.5 text-[12px] text-muted">Tabs and the address bar can reveal what else you have open.</p>
                  {present.crop?.y === chrome.cropTop ? (
                    <button type="button" onClick={() => setCrop(null)} className="mt-2 text-[12.5px] font-medium text-muted underline underline-offset-4 hover:text-fg">
                      Undo crop
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={() => setCrop({ x: 0, y: chrome.cropTop, width: image.bitmap.width, height: image.bitmap.height - chrome.cropTop })}
                      className="mt-2 inline-flex items-center gap-1.5 rounded-md bg-fg px-2.5 py-1.5 text-[12.5px] font-medium text-bg hover:opacity-90"
                    >
                      <CropIcon size={13} /> Crop browser chrome
                    </button>
                  )}
                </div>
              )}

              {image && !scanning && (
                <div className="border-t border-line pt-5">
                  <OutputSettingsPanel
                    style={state.style}
                    settings={state.settings}
                    output={output}
                    original={{ bytes: image.bytes, metadata: image.metadata }}
                    onStyle={(style) => dispatch({ type: "style", style })}
                    onSettings={(settings) => dispatch({ type: "settings", settings })}
                  />
                  <label className="mt-3 flex cursor-pointer items-center gap-2 text-[12.5px] text-muted">
                    <input type="checkbox" checked={state.autoCopy} onChange={(e) => dispatch({ type: "auto-copy", on: e.target.checked })} className="accent-[var(--accent)]" />
                    Auto-copy the cleaned image after each paste
                  </label>
                </div>
              )}
            </div>

            <div className="sticky bottom-0 flex gap-2 border-t border-line bg-elev p-3 sm:p-4">
              <button
                type="button"
                onClick={copy}
                disabled={!image || scanning}
                className="flex h-10 flex-1 items-center justify-center gap-2 rounded-lg bg-fg text-[13.5px] font-semibold text-bg transition-opacity hover:opacity-90 disabled:opacity-40"
              >
                <CopyIcon size={15} /> Copy <kbd className="hidden font-mono text-[11px] opacity-60 sm:inline">{mod}C</kbd>
              </button>
              <button
                type="button"
                onClick={() => void download()}
                disabled={!image || scanning}
                className="flex h-10 flex-1 items-center justify-center gap-2 rounded-lg border border-line-strong text-[13.5px] font-semibold transition-colors hover:bg-hover disabled:opacity-40"
              >
                <DownloadIcon size={15} /> Download <kbd className="hidden font-mono text-[11px] text-faint sm:inline">{mod}S</kbd>
              </button>
              {canShare && (
                <button type="button" onClick={share} className="flex h-10 w-10 items-center justify-center rounded-lg border border-line-strong hover:bg-hover" aria-label="Share">
                  <ShareIcon size={15} />
                </button>
              )}
            </div>
          </aside>
        </main>
      )}

      {dragging && state.phase !== "empty" && (
        <div className="pointer-events-none fixed inset-0 z-50 flex items-center justify-center bg-bg/70 backdrop-blur-sm">
          <div className="rounded-2xl border-2 border-dashed border-accent bg-elev px-10 py-8 text-[16px] font-medium shadow-panel">Drop to scan a new image</div>
        </div>
      )}

      {toast && (
        <div role="status" className="fixed bottom-20 left-1/2 z-50 -translate-x-1/2 lg:bottom-6">
          <div className={`flex items-center gap-2 rounded-full px-4 py-2 text-[13px] font-medium shadow-panel ${toast.tone === "ok" ? "bg-fg text-bg" : "bg-danger text-white"}`}>
            {toast.tone === "ok" && <CheckIcon size={14} />}
            {toast.text}
          </div>
        </div>
      )}
    </div>
  );
}

function ViewSwitch({ view, onChange, disabled }: { view: View; onChange: (v: View) => void; disabled?: boolean }) {
  const views: Array<{ id: View; label: string }> = [
    { id: "edit", label: "Edit" },
    { id: "result", label: "Result" },
    { id: "slider", label: "Before/after" },
    { id: "side", label: "Side by side" },
  ];
  return (
    <div role="tablist" aria-label="View" className={`flex rounded-lg bg-subtle p-0.5 ${disabled ? "pointer-events-none opacity-50" : ""}`}>
      {views.map((v, i) => (
        <button
          key={v.id}
          type="button"
          role="tab"
          aria-selected={view === v.id}
          title={`${v.label} (${i + 1})`}
          onClick={() => onChange(v.id)}
          className={`rounded-md px-2.5 py-1 text-[12.5px] font-medium transition-colors ${view === v.id ? "bg-elev text-fg shadow-[0_1px_2px_rgba(0,0,0,0.12)]" : "text-muted hover:text-fg"} ${
            v.id === "side" ? "hidden md:block" : ""
          }`}
        >
          {v.label}
        </button>
      ))}
    </div>
  );
}

function ToolButton({ label, onClick, disabled, active, iconOnly, children }: { label: string; onClick: () => void; disabled?: boolean; active?: boolean; iconOnly?: boolean; children: React.ReactNode }) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      title={label}
      aria-label={label}
      className={`flex h-7 items-center gap-1.5 rounded-md px-2 text-[12.5px] font-medium transition-colors disabled:opacity-35 ${
        active ? "bg-fg text-bg" : "text-muted hover:bg-hover hover:text-fg"
      }`}
    >
      {children}
      {!iconOnly && <span>{label}</span>}
    </button>
  );
}
