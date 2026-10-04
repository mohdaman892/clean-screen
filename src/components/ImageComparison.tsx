"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { normalizeRect } from "@/core/geometry";
import { redactionBox, renderClean } from "@/core/redaction/redactor";
import type { BoundingBox, RedactionStyle, Region } from "@/core/types";
import { regionLabel } from "./labels";
import type { View } from "./state";

interface Props {
  bitmap: ImageBitmap;
  regions: Region[];
  crop: BoundingBox | null;
  style: RedactionStyle;
  view: View;
  cropping: boolean;
  scanning: boolean;
  selectedId: string | null;
  hoveredId: string | null;
  onSelect: (id: string | null) => void;
  onHover: (id: string | null) => void;
  onToggle: (id: string) => void;
  onAdd: (box: BoundingBox) => void;
  onChange: (id: string, box: BoundingBox) => void;
  onCrop: (box: BoundingBox) => void;
}

type Corner = "nw" | "ne" | "sw" | "se";
type Rubber = { x0: number; y0: number; x1: number; y1: number };
type Drag =
  | ({ kind: "draw" } & Rubber)
  | ({ kind: "crop" } & Rubber)
  | { kind: "move"; id: string; sx: number; sy: number; orig: BoundingBox; box: BoundingBox; moved: boolean }
  | { kind: "resize"; id: string; corner: Corner; orig: BoundingBox; box: BoundingBox };

const MIN_BOX = 4;

export default function ImageComparison(props: Props) {
  const { bitmap, regions, crop, style, view } = props;
  const wrap = useRef<HTMLDivElement>(null);
  const [avail, setAvail] = useState({ w: 0, h: 0 });

  useEffect(() => {
    const el = wrap.current;
    if (!el) return;
    const ro = new ResizeObserver(([entry]) => setAvail({ w: entry.contentRect.width, h: entry.contentRect.height }));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const full = useMemo(() => ({ x: 0, y: 0, width: bitmap.width, height: bitmap.height }), [bitmap]);
  const visible = view === "edit" ? full : (crop ?? full);
  const panes = view === "side" ? 2 : 1;
  const paneW = (avail.w - (panes - 1) * 12) / panes;
  const scale = avail.w > 0 ? Math.min(paneW / visible.width, avail.h / visible.height, 2) : 0;
  const dw = Math.max(1, Math.round(visible.width * scale));
  const dh = Math.max(1, Math.round(visible.height * scale));

  const clean = useMemo(() => (view === "edit" ? null : renderClean(bitmap, regions, style)), [view, bitmap, regions, style]);

  return (
    <div ref={wrap} className="relative flex h-full w-full items-center justify-center">
      {scale > 0 && view === "edit" && <Editor {...props} visible={visible} scale={scale} dw={dw} dh={dh} />}
      {scale > 0 && view === "result" && clean && (
        <Frame dw={dw} dh={dh} label="Cleaned">
          <ImageCanvas source={clean} rect={visible} width={dw} height={dh} />
        </Frame>
      )}
      {scale > 0 && view === "slider" && clean && <Slider bitmap={bitmap} clean={clean} rect={visible} dw={dw} dh={dh} />}
      {scale > 0 && view === "side" && clean && (
        <div className="flex items-center gap-3">
          <Frame dw={dw} dh={dh} label="Original">
            <ImageCanvas source={bitmap} rect={visible} width={dw} height={dh} />
            <Outlines regions={regions} visible={visible} scale={scale} bitmap={bitmap} />
          </Frame>
          <Frame dw={dw} dh={dh} label="Cleaned">
            <ImageCanvas source={clean} rect={visible} width={dw} height={dh} />
          </Frame>
        </div>
      )}
    </div>
  );
}

function Frame({ dw, dh, label, children }: { dw: number; dh: number; label?: string; children: React.ReactNode }) {
  return (
    <div className="checker relative overflow-hidden rounded-lg shadow-panel ring-1 ring-line" style={{ width: dw, height: dh }}>
      {children}
      {label && (
        <span className="pointer-events-none absolute left-2 top-2 rounded-md bg-black/60 px-1.5 py-0.5 text-[11px] font-medium text-white backdrop-blur">
          {label}
        </span>
      )}
    </div>
  );
}

/** Draws `rect` of `source` into a canvas sized for the display, sharp on HiDPI screens. */
function ImageCanvas({ source, rect, width, height, className = "" }: { source: CanvasImageSource; rect: BoundingBox; width: number; height: number; className?: string }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const canvas = ref.current;
    if (!canvas) return;
    const dpr = window.devicePixelRatio || 1;
    canvas.width = Math.min(Math.round(width * dpr), rect.width);
    canvas.height = Math.min(Math.round(height * dpr), rect.height);
    const ctx = canvas.getContext("2d")!;
    ctx.imageSmoothingQuality = "high";
    ctx.drawImage(source, rect.x, rect.y, rect.width, rect.height, 0, 0, canvas.width, canvas.height);
  }, [source, rect.x, rect.y, rect.width, rect.height, width, height]);
  return <canvas ref={ref} className={`absolute inset-0 block ${className}`} style={{ width, height }} />;
}

function Outlines({ regions, visible, scale, bitmap }: { regions: Region[]; visible: BoundingBox; scale: number; bitmap: ImageBitmap }) {
  return (
    <>
      {regions
        .filter((r) => r.enabled)
        .map((r) => {
          const b = redactionBox(r.box, bitmap.width, bitmap.height);
          return (
            <div
              key={r.id}
              className="pointer-events-none absolute rounded-[2px] border-[1.5px] border-danger bg-danger-soft"
              style={{ left: (b.x - visible.x) * scale, top: (b.y - visible.y) * scale, width: b.width * scale, height: b.height * scale }}
            />
          );
        })}
    </>
  );
}

function Slider({ bitmap, clean, rect, dw, dh }: { bitmap: ImageBitmap; clean: OffscreenCanvas; rect: BoundingBox; dw: number; dh: number }) {
  const [pos, setPos] = useState(50);
  const ref = useRef<HTMLDivElement>(null);
  const update = (clientX: number) => {
    const r = ref.current!.getBoundingClientRect();
    setPos(Math.min(100, Math.max(0, ((clientX - r.left) / r.width) * 100)));
  };
  return (
    <div
      ref={ref}
      className="checker relative cursor-ew-resize touch-none select-none overflow-hidden rounded-lg shadow-panel ring-1 ring-line"
      style={{ width: dw, height: dh }}
      onPointerDown={(e) => {
        e.currentTarget.setPointerCapture(e.pointerId);
        update(e.clientX);
      }}
      onPointerMove={(e) => e.buttons && update(e.clientX)}
      role="slider"
      aria-label="Before and after"
      aria-valuenow={Math.round(pos)}
      aria-valuemin={0}
      aria-valuemax={100}
      tabIndex={0}
      onKeyDown={(e) => {
        if (e.key === "ArrowLeft") setPos((p) => Math.max(0, p - 5));
        if (e.key === "ArrowRight") setPos((p) => Math.min(100, p + 5));
      }}
    >
      <ImageCanvas source={bitmap} rect={rect} width={dw} height={dh} />
      <div className="absolute inset-0" style={{ clipPath: `inset(0 0 0 ${pos}%)` }}>
        <ImageCanvas source={clean} rect={rect} width={dw} height={dh} />
      </div>
      <div className="pointer-events-none absolute inset-y-0 w-0.5 -translate-x-1/2 bg-white shadow-[0_0_0_1px_rgba(0,0,0,0.25)]" style={{ left: `${pos}%` }}>
        <div className="absolute left-1/2 top-1/2 flex h-7 w-7 -translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-full bg-white text-[11px] text-black shadow-md">⇆</div>
      </div>
      <span className="pointer-events-none absolute left-2 top-2 rounded-md bg-black/60 px-1.5 py-0.5 text-[11px] font-medium text-white">Original</span>
      <span className="pointer-events-none absolute right-2 top-2 rounded-md bg-black/60 px-1.5 py-0.5 text-[11px] font-medium text-white">Cleaned</span>
    </div>
  );
}

function Editor(p: Props & { visible: BoundingBox; scale: number; dw: number; dh: number }) {
  const { bitmap, regions, crop, cropping, scanning, selectedId, hoveredId, visible, scale, dw, dh } = p;
  const [drag, setDrag] = useState<Drag | null>(null);

  // The overlay element is found from the event, so handlers don't need a ref.
  const overlayOf = (e: React.PointerEvent) => (e.currentTarget as HTMLElement).closest<HTMLElement>("[data-overlay]")!;
  const toImage = (e: React.PointerEvent) => {
    const r = overlayOf(e).getBoundingClientRect();
    return {
      x: Math.min(bitmap.width, Math.max(0, (e.clientX - r.left) / scale + visible.x)),
      y: Math.min(bitmap.height, Math.max(0, (e.clientY - r.top) / scale + visible.y)),
    };
  };

  const begin = (e: React.PointerEvent, next: Drag) => {
    if (e.button !== 0) return;
    e.stopPropagation();
    e.preventDefault();
    overlayOf(e).setPointerCapture(e.pointerId);
    setDrag(next);
  };

  const onMove = (e: React.PointerEvent) => {
    if (!drag) return;
    const { x, y } = toImage(e);
    if (drag.kind === "draw" || drag.kind === "crop") {
      setDrag({ ...drag, x1: x, y1: y });
    } else if (drag.kind === "move") {
      const dx = x - drag.sx, dy = y - drag.sy;
      const moved = drag.moved || Math.hypot(dx, dy) * scale > 3;
      const nx = Math.min(bitmap.width - drag.orig.width, Math.max(0, drag.orig.x + dx));
      const ny = Math.min(bitmap.height - drag.orig.height, Math.max(0, drag.orig.y + dy));
      setDrag({ ...drag, moved, box: moved ? { ...drag.orig, x: nx, y: ny } : drag.orig });
    } else {
      const o = drag.orig;
      const ax = drag.corner.includes("w") ? o.x + o.width : o.x;
      const ay = drag.corner.includes("n") ? o.y + o.height : o.y;
      setDrag({ ...drag, box: normalizeRect(ax, ay, x, y) });
    }
  };

  const onUp = () => {
    if (!drag) return;
    setDrag(null);
    if (drag.kind === "draw" || drag.kind === "crop") {
      const box = normalizeRect(drag.x0, drag.y0, drag.x1, drag.y1);
      if (box.width < MIN_BOX || box.height < MIN_BOX) {
        if (drag.kind === "draw") p.onSelect(null);
      } else if (drag.kind === "draw") {
        p.onAdd(box);
      } else {
        p.onCrop(box);
      }
    } else if (drag.kind === "move" && !drag.moved) {
      p.onToggle(drag.id);
      p.onSelect(drag.id);
    } else if (drag.box.width >= MIN_BOX && drag.box.height >= MIN_BOX) {
      p.onChange(drag.id, drag.box);
    }
  };

  const toDisplay = (b: BoundingBox) => ({ left: (b.x - visible.x) * scale, top: (b.y - visible.y) * scale, width: b.width * scale, height: b.height * scale });
  const draft = drag && (drag.kind === "draw" || drag.kind === "crop") ? normalizeRect(drag.x0, drag.y0, drag.x1, drag.y1) : null;
  const shownCrop = drag?.kind === "crop" ? draft : crop;

  return (
    <div className="checker relative rounded-lg shadow-panel ring-1 ring-line" style={{ width: dw, height: dh }}>
      <ImageCanvas source={bitmap} rect={visible} width={dw} height={dh} className="rounded-lg" />
      <div
        data-overlay
        className="absolute inset-0 cursor-crosshair touch-none select-none"
        onPointerDown={(e) => {
          if (scanning) return;
          const { x, y } = toImage(e);
          begin(e, { kind: cropping ? "crop" : "draw", x0: x, y0: y, x1: x, y1: y });
        }}
        onPointerMove={onMove}
        onPointerUp={onUp}
        onPointerCancel={() => setDrag(null)}
      >
        {!cropping &&
          regions.map((r) => {
            const live = drag && "id" in drag && drag.id === r.id ? drag.box : r.box;
            const b = redactionBox(live, bitmap.width, bitmap.height);
            const selected = r.id === selectedId;
            const hot = selected || r.id === hoveredId;
            return (
              <div
                key={r.id}
                onPointerEnter={() => p.onHover(r.id)}
                onPointerLeave={() => p.onHover(null)}
                onPointerDown={(e) => {
                  const { x, y } = toImage(e);
                  begin(e, { kind: "move", id: r.id, sx: x, sy: y, orig: r.box, box: r.box, moved: false });
                }}
                className={`absolute cursor-pointer rounded-[2px] transition-[background-color,box-shadow] ${
                  r.enabled ? "border-[1.5px] border-danger bg-danger-soft" : "border border-dashed border-faint bg-transparent hover:bg-hover/40"
                } ${hot ? "z-10 shadow-[0_0_0_3px_var(--danger-soft)]" : ""}`}
                style={toDisplay(b)}
                title={`${regionLabel(r)}${r.finding ? ` — ${r.finding.reason}` : ""} · click to ${r.enabled ? "keep visible" : "redact"}`}
              >
                {hot && (
                  <span className="pointer-events-none absolute -top-[19px] left-[-1.5px] whitespace-nowrap rounded-t-[4px] bg-danger px-1.5 py-px text-[10.5px] font-medium text-white">
                    {regionLabel(r)}
                    {!r.enabled && " · off"}
                  </span>
                )}
                {selected &&
                  (["nw", "ne", "sw", "se"] as Corner[]).map((c) => (
                    <span
                      key={c}
                      onPointerDown={(e) => begin(e, { kind: "resize", id: r.id, corner: c, orig: r.box, box: r.box })}
                      className={`absolute h-2.5 w-2.5 rounded-[2px] border border-danger bg-white ${c.includes("n") ? "-top-[5px]" : "-bottom-[5px]"} ${
                        c.includes("w") ? "-left-[5px]" : "-right-[5px]"
                      } ${c === "nw" || c === "se" ? "cursor-nwse-resize" : "cursor-nesw-resize"}`}
                    />
                  ))}
              </div>
            );
          })}

        {draft && drag?.kind === "draw" && <div className="pointer-events-none absolute border-[1.5px] border-danger bg-danger-soft" style={toDisplay(draft)} />}

        {shownCrop && (
          <>
            <Dim style={{ left: 0, top: 0, width: dw, height: toDisplay(shownCrop).top }} />
            <Dim style={{ left: 0, top: toDisplay(shownCrop).top + toDisplay(shownCrop).height, width: dw, bottom: 0 }} />
            <Dim style={{ left: 0, top: toDisplay(shownCrop).top, width: toDisplay(shownCrop).left, height: toDisplay(shownCrop).height }} />
            <Dim style={{ left: toDisplay(shownCrop).left + toDisplay(shownCrop).width, right: 0, top: toDisplay(shownCrop).top, height: toDisplay(shownCrop).height }} />
            <div className="pointer-events-none absolute border border-dashed border-white shadow-[0_0_0_1px_rgba(0,0,0,0.4)]" style={toDisplay(shownCrop)} />
          </>
        )}
      </div>

      {cropping && !drag && (
        <div className="pointer-events-none absolute left-1/2 top-3 -translate-x-1/2 rounded-full bg-black/70 px-3 py-1 text-[12px] text-white backdrop-blur">
          Drag to select the area to keep
        </div>
      )}
      {scanning && (
        <div className="pointer-events-none absolute inset-0 overflow-hidden rounded-lg">
          <div className="scan-line absolute inset-x-0 top-0 h-full">
            <div className="h-px w-full bg-accent shadow-[0_0_24px_6px_var(--accent-soft)]" />
          </div>
        </div>
      )}
    </div>
  );
}

function Dim({ style }: { style: React.CSSProperties }) {
  return <div className="pointer-events-none absolute bg-black/55" style={style} />;
}
