"use client";

import { useRef } from "react";
import { formatBytes } from "./labels";
import { useEngine, useMediaQuery, useModKey } from "./hooks";
import { ImageIcon } from "./Icons";

interface Props {
  onFile: (file: File) => void;
  onDemo: () => void;
  dragging: boolean;
}

const DETECTS = ["API keys", "tokens & JWTs", "passwords", "emails", "phone numbers", "IPs & internal URLs", "card numbers", "ID numbers", "QR codes"];

export default function DropZone({ onFile, onDemo, dragging }: Props) {
  const input = useRef<HTMLInputElement>(null);
  const mod = useModKey();
  const engine = useEngine();

  return (
    <div className="mx-auto flex w-full max-w-3xl flex-col items-center px-4 pb-16 pt-10 sm:pt-16">
      <h1 className="text-center text-[34px] font-semibold leading-[1.1] tracking-tight sm:text-[46px]">
        Make screenshots safe
        <br className="hidden sm:block" /> before you share them.
      </h1>
      <p className="mt-4 max-w-xl text-center text-[15.5px] leading-relaxed text-muted">
        Paste a screenshot. Keys, tokens, emails and IPs are found and blacked out in about a second —{" "}
        <span className="text-fg">on your device</span>. Nothing is uploaded, ever.
      </p>

      <button
        type="button"
        onClick={() => input.current?.click()}
        className={`group mt-10 flex w-full flex-col items-center justify-center rounded-2xl border-[1.5px] border-dashed px-6 py-14 transition-all sm:py-20 ${
          dragging ? "scale-[1.01] border-accent bg-accent-soft" : "border-line-strong bg-elev hover:border-faint hover:bg-subtle"
        }`}
      >
        <span className="hidden items-center gap-2 text-[22px] font-medium sm:flex">
          Press
          <kbd className="rounded-lg border border-line-strong bg-subtle px-2.5 py-1 font-mono text-[18px] shadow-[0_2px_0_var(--border-strong)]">
            {mod}
          </kbd>
          <kbd className="rounded-lg border border-line-strong bg-subtle px-2.5 py-1 font-mono text-[18px] shadow-[0_2px_0_var(--border-strong)]">V</kbd>
          to paste
        </span>
        <span className="flex items-center gap-2 text-[17px] font-medium sm:hidden">
          <ImageIcon size={20} /> Choose a screenshot
        </span>
        <span className="mt-3 text-[13.5px] text-muted">
          {dragging ? "Drop it anywhere" : "or drop an image here · or click to browse"}
        </span>
      </button>
      <input
        ref={input}
        type="file"
        accept="image/*"
        className="hidden"
        onChange={(e) => {
          const f = e.target.files?.[0];
          if (f) onFile(f);
          e.target.value = "";
        }}
      />

      <div className="mt-4 flex w-full flex-wrap items-center justify-between gap-3 text-[12.5px]">
        <EngineLine status={engine.status} loaded={engine.loaded} total={engine.total} cached={engine.info?.cached} error={engine.error} />
        <button type="button" onClick={onDemo} className="font-medium text-muted underline decoration-line-strong underline-offset-4 hover:text-fg">
          Try a demo screenshot (fake secrets)
        </button>
      </div>

      <DemoVideo />

      <div className="mt-14 w-full border-t border-line pt-6">
        <p className="text-center text-[12px] font-medium uppercase tracking-[0.08em] text-faint">Detects</p>
        <div className="mt-3 flex flex-wrap justify-center gap-1.5">
          {DETECTS.map((d) => (
            <span key={d} className="rounded-full border border-line bg-elev px-2.5 py-1 text-[12px] text-muted">
              {d}
            </span>
          ))}
        </div>
      </div>
    </div>
  );
}

const FEATURES = [
  "Click a box to keep that item visible",
  "Drag on the image to cover anything it missed",
  "Move, resize or delete boxes — with undo",
  "Solid boxes or blur",
  "Crop out tabs and the address bar",
  "Metadata stripped from every export",
];

/** Recorded from the real app by scripts/record-demo.mjs — re-run it when the UI changes. */
function DemoVideo() {
  // Autoplay only for people who haven't asked for less motion; they get controls instead.
  const reduceMotion = useMediaQuery("(prefers-reduced-motion: reduce)");
  return (
    <section data-demo-video aria-labelledby="demo-heading" className="mt-14 w-full">
      <h2 id="demo-heading" className="text-center text-[12px] font-medium uppercase tracking-[0.08em] text-faint">
        See it in action
      </h2>
      <video
        key={reduceMotion ? "still" : "auto"}
        className="mt-4 aspect-[1320/816] w-full rounded-xl bg-subtle shadow-panel ring-1 ring-line"
        poster="/demo/cleanscreen-demo-poster.jpg"
        autoPlay={!reduceMotion}
        controls={reduceMotion}
        muted
        loop
        playsInline
        preload={reduceMotion ? "none" : "metadata"}
        aria-label="Demo: a screenshot with fake secrets is scanned, redacted automatically, then edited by hand"
      >
        <source src="/demo/cleanscreen-demo.mp4" type="video/mp4" />
      </video>
      <ul className="mt-5 grid gap-x-6 gap-y-2 text-[13px] text-muted sm:grid-cols-2">
        {FEATURES.map((f) => (
          <li key={f} className="flex items-start gap-2">
            <span className="mt-[7px] h-1 w-1 shrink-0 rounded-full bg-accent" aria-hidden />
            {f}
          </li>
        ))}
      </ul>
    </section>
  );
}

function EngineLine({ status, loaded, total, cached, error }: { status: string; loaded: number; total: number; cached?: boolean; error?: string }) {
  if (status === "ready") {
    return (
      <span className="flex items-center gap-2 text-muted">
        <span className="h-1.5 w-1.5 rounded-full bg-accent" /> On-device OCR ready{cached ? " · works offline" : ""}
      </span>
    );
  }
  if (status === "error") {
    return <span className="text-danger">OCR engine failed to load: {error}</span>;
  }
  const pct = total ? Math.min(100, Math.round((loaded / total) * 100)) : 0;
  return (
    <span className="flex items-center gap-2 text-muted">
      <span className="relative h-1.5 w-16 overflow-hidden rounded-full bg-subtle">
        <span className="absolute inset-y-0 left-0 bg-accent transition-[width]" style={{ width: `${pct}%` }} />
      </span>
      {total ? `Preparing on-device OCR · ${formatBytes(loaded)} of ${formatBytes(total)} (one time)` : "Preparing on-device OCR…"}
    </span>
  );
}
