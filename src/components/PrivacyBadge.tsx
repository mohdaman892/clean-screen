"use client";

import { useEffect, useRef, useState } from "react";
import { useEngine, useExternalRequestCount } from "./hooks";
import { CheckIcon } from "./Icons";

const GUARANTEES = [
  "Text recognition (OCR) runs on this device",
  "Detection runs on this device",
  "Redaction runs on this device",
  "Image processing & metadata removal run on this device",
  "No image uploads — there is no server to upload to",
  "No analytics, no tracking, no cookies except your theme",
  "No external AI APIs",
];

export default function PrivacyBadge() {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const external = useExternalRequestCount();
  const engine = useEngine();

  useEffect(() => {
    if (!open) return;
    const onDown = (e: PointerEvent) => {
      if (!ref.current?.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    document.addEventListener("pointerdown", onDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("pointerdown", onDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  return (
    <div ref={ref} className="relative">
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        aria-expanded={open}
        className="flex h-8 items-center gap-2 whitespace-nowrap rounded-full border border-line bg-elev px-3 text-[12.5px] font-medium text-fg transition-colors hover:bg-hover"
      >
        <span className="pulse-dot h-2 w-2 rounded-full bg-accent" />
        {/* The smallest phones only fit "Local" next to the logo and header buttons. */}
        <span>
          Local<span className="hidden min-[375px]:inline"> processing</span>
        </span>
      </button>
      {open && (
        <div role="dialog" aria-label="Privacy" className="absolute right-0 z-50 mt-2 w-[min(92vw,360px)] rounded-xl border border-line bg-elev p-4 shadow-panel">
          <p className="text-[14px] font-semibold">Your image stays on this device.</p>
          <ul className="mt-3 space-y-2">
            {GUARANTEES.map((g) => (
              <li key={g} className="flex gap-2 text-[13px] text-muted">
                <CheckIcon size={15} className="mt-0.5 shrink-0 text-accent" />
                {g}
              </li>
            ))}
          </ul>
          <div className="mt-4 space-y-1.5 rounded-lg bg-subtle p-3 font-mono text-[11.5px] text-muted">
            <div className="flex justify-between">
              <span>Requests to other servers</span>
              <span className={external === 0 ? "text-accent" : "text-danger"}>{external}</span>
            </div>
            <div className="flex justify-between">
              <span>connect-src</span>
              <span className="text-fg">&apos;self&apos; only</span>
            </div>
            <div className="flex justify-between">
              <span>OCR engine</span>
              <span className="text-fg">
                {engine.status === "ready" ? `ready · ${engine.info?.threads ?? 1} thread${engine.info?.threads === 1 ? "" : "s"}` : engine.status}
              </span>
            </div>
          </div>
          <p className="mt-3 text-[12px] leading-relaxed text-faint">
            Enforced by the browser: this page&apos;s Content-Security-Policy refuses connections to any other server, so
            image data can&apos;t leave even by accident. After the first visit everything works offline — try turning off
            Wi-Fi.
          </p>
        </div>
      )}
    </div>
  );
}
