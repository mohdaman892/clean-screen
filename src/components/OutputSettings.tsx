"use client";

import type { ExportResult } from "@/core/image/export";
import type { MetadataReport } from "@/core/image/metadata";
import type { MaxWidth, OutputFormat, OutputSettings, RedactionStyle } from "@/core/types";
import { formatBytes } from "./labels";
import { CheckIcon } from "./Icons";

interface Props {
  style: RedactionStyle;
  settings: OutputSettings;
  output: ExportResult | null;
  original: { bytes: number; metadata: MetadataReport };
  onStyle: (s: RedactionStyle) => void;
  onSettings: (s: Partial<OutputSettings>) => void;
}

function Segmented<T extends string | number>({ value, options, onChange, label }: { value: T; options: Array<{ value: T; label: string }>; onChange: (v: T) => void; label: string }) {
  return (
    <div role="radiogroup" aria-label={label} className="grid auto-cols-fr grid-flow-col gap-0.5 rounded-lg bg-subtle p-0.5">
      {options.map((o) => (
        <button
          key={String(o.value)}
          type="button"
          role="radio"
          aria-checked={o.value === value}
          onClick={() => onChange(o.value)}
          className={`rounded-md px-2 py-1 text-[12.5px] font-medium transition-colors ${
            o.value === value ? "bg-elev text-fg shadow-[0_1px_2px_rgba(0,0,0,0.12)]" : "text-muted hover:text-fg"
          }`}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}

function Row({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="grid grid-cols-[72px_1fr] items-center gap-3">
      <span className="text-[12.5px] text-muted">{label}</span>
      {children}
    </div>
  );
}

export default function OutputSettingsPanel({ style, settings, output, original, onStyle, onSettings }: Props) {
  const removed = original.metadata.entries;
  return (
    <section aria-label="Output" className="space-y-3">
      <Row label="Redaction">
        <Segmented
          label="Redaction style"
          value={style}
          onChange={onStyle}
          options={[
            { value: "solid", label: "Solid" },
            { value: "blur", label: "Blur" },
          ]}
        />
      </Row>
      {style === "blur" && (
        <p className="rounded-md bg-warn-soft px-2.5 py-1.5 text-[11.5px] leading-snug text-warn">
          Blurred text can sometimes be partially reconstructed. Use Solid for secrets.
        </p>
      )}
      <Row label="Format">
        <Segmented<OutputFormat>
          label="Format"
          value={settings.format}
          onChange={(format) => onSettings({ format })}
          options={[
            { value: "webp", label: "WebP" },
            { value: "png", label: "PNG" },
            { value: "jpeg", label: "JPEG" },
          ]}
        />
      </Row>
      <Row label="Quality">
        <div className={`flex items-center gap-2 ${settings.format === "png" ? "opacity-40" : ""}`}>
          <input
            type="range"
            min={60}
            max={100}
            value={settings.quality}
            disabled={settings.format === "png"}
            onChange={(e) => onSettings({ quality: Number(e.target.value) })}
            className="w-full"
            aria-label="Quality"
          />
          <span className="w-9 text-right font-mono text-[12px] text-muted">{settings.quality}%</span>
        </div>
      </Row>
      <Row label="Width">
        <Segmented<MaxWidth>
          label="Maximum width"
          value={settings.maxWidth}
          onChange={(maxWidth) => onSettings({ maxWidth })}
          options={[
            { value: "original", label: "Original" },
            { value: 1920, label: "1920" },
            { value: 1280, label: "1280" },
          ]}
        />
      </Row>

      <div className="space-y-1.5 rounded-lg border border-line p-2.5 text-[12px]">
        <div className="flex items-center justify-between gap-2">
          <span className="text-muted">Output</span>
          <span className="font-mono text-[11.5px]">
            {output ? (
              <>
                {output.width}×{output.height} · {output.format.toUpperCase()} · {formatBytes(output.blob.size)}
                {output.blob.size < original.bytes && <span className="text-accent"> (−{Math.round((1 - output.blob.size / original.bytes) * 100)}%)</span>}
              </>
            ) : (
              <span className="text-faint">rendering…</span>
            )}
          </span>
        </div>
        {output && output.format !== settings.format && (
          <p className="text-warn">This browser can&apos;t encode {settings.format.toUpperCase()}; using {output.format.toUpperCase()}.</p>
        )}
        <div className="flex items-start gap-1.5 text-muted">
          <CheckIcon size={13} className={`mt-px shrink-0 ${output && output.metadata.entries.length === 0 ? "text-accent" : "text-faint"}`} />
          <span>
            {output && output.metadata.entries.length > 0
              ? `Output still contains: ${output.metadata.entries.map((e) => e.label).join(", ")}`
              : removed.length
                ? `Metadata removed: ${removed.map((e) => e.label).join(", ")}. Output verified clean.`
                : "No metadata in output (verified)."}
          </span>
        </div>
      </div>
    </section>
  );
}
