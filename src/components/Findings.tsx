"use client";

import type { Region, Severity } from "@/core/types";
import { maskValue, regionLabel, summarize } from "./labels";
import { AlertIcon, CheckIcon, ShieldIcon, XIcon } from "./Icons";

interface Props {
  regions: Region[];
  selectedId: string | null;
  hoveredId: string | null;
  onToggle: (id: string) => void;
  onHover: (id: string | null) => void;
  onDelete: (id: string) => void;
}

const RANK: Record<Severity, number> = { high: 0, medium: 1, low: 2 };

export default function Findings({ regions, selectedId, hoveredId, onToggle, onHover, onDelete }: Props) {
  const active = regions.filter((r) => r.enabled);
  const sorted = [...regions].sort(
    (a, b) => Number(b.enabled) - Number(a.enabled) || RANK[a.finding?.severity ?? "high"] - RANK[b.finding?.severity ?? "high"] || a.box.y - b.box.y,
  );
  const detected = regions.filter((r) => r.finding && r.finding.severity !== "low").length;

  return (
    <section aria-label="Security scan">
      <div className="flex items-start gap-3">
        <span className={`mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-lg ${detected ? "bg-warn-soft text-warn" : "bg-accent-soft text-accent"}`}>
          {detected ? <AlertIcon size={15} /> : <ShieldIcon size={15} />}
        </span>
        <div className="min-w-0">
          <p className="text-[14px] font-semibold">
            {detected ? `${detected} sensitive item${detected === 1 ? "" : "s"} found` : "Nothing sensitive detected"}
          </p>
          <p className="mt-0.5 text-[12.5px] leading-snug text-muted">
            {active.length ? `Redacting ${summarize(active) || `${active.length} area${active.length === 1 ? "" : "s"}`}` : "Drag on the image to cover anything yourself."}
          </p>
        </div>
      </div>

      {sorted.length > 0 && (
        <ul className="mt-4 space-y-1">
          {sorted.map((r) => {
            const hot = r.id === hoveredId || r.id === selectedId;
            const low = r.finding?.severity === "low";
            return (
              <li
                key={r.id}
                onPointerEnter={() => onHover(r.id)}
                onPointerLeave={() => onHover(null)}
                className={`group flex items-center gap-2.5 rounded-lg px-2 py-1.5 transition-colors ${hot ? "bg-hover" : "hover:bg-subtle"}`}
              >
                <button
                  type="button"
                  role="checkbox"
                  aria-checked={r.enabled}
                  onClick={() => onToggle(r.id)}
                  className={`flex h-4 w-4 shrink-0 items-center justify-center rounded-[5px] border transition-colors ${
                    r.enabled ? "border-danger bg-danger text-white" : "border-line-strong bg-elev"
                  }`}
                  aria-label={`${r.enabled ? "Stop redacting" : "Redact"} ${regionLabel(r)}`}
                >
                  {r.enabled && <CheckIcon size={11} strokeWidth={3} />}
                </button>
                <button type="button" onClick={() => onToggle(r.id)} className="min-w-0 flex-1 text-left">
                  <span className="flex items-center gap-1.5">
                    <span className={`text-[13px] font-medium ${r.enabled ? "" : "text-muted"}`}>{regionLabel(r)}</span>
                    {r.finding && <span className="truncate font-mono text-[11.5px] text-faint">{maskValue(r.finding.text)}</span>}
                  </span>
                  <span className="block truncate text-[11.5px] text-faint">
                    {r.finding ? r.finding.reason : "Added by you"}
                    {low && !r.enabled ? " · not redacted by default" : ""}
                  </span>
                </button>
                {!r.finding && (
                  <button
                    type="button"
                    onClick={() => onDelete(r.id)}
                    className="rounded p-1 text-faint opacity-0 hover:bg-hover hover:text-fg group-hover:opacity-100 focus:opacity-100"
                    aria-label="Remove area"
                  >
                    <XIcon size={13} />
                  </button>
                )}
              </li>
            );
          })}
        </ul>
      )}
      <p className="mt-3 text-[12px] leading-relaxed text-faint">
        Click a box to toggle it. Drag on the image to cover anything we missed. Always give the result a quick look.
      </p>
    </section>
  );
}
