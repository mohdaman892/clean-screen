"use client";

import { useEffect, useState } from "react";
import { DEFAULT_PROFILE, MODEL_PROFILES } from "@/core/ocr/models";
import { runBench, type BenchReport } from "@/bench/run";

declare global {
  interface Window {
    __bench?: BenchReport | { error: string };
  }
}

export default function BenchClient() {
  const [report, setReport] = useState<BenchReport | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const q = new URLSearchParams(location.search);
    const base = MODEL_PROFILES[q.get("profile") ?? ""] ?? DEFAULT_PROFILE;
    const profile = { ...base, detMaxSide: Number(q.get("detMaxSide")) || base.detMaxSide };
    const seeds = (q.get("seeds") ?? "1,2,3").split(",").map(Number);
    const threads = Number(q.get("threads")) || undefined;
    runBench(profile, seeds, threads).then(
      (r) => {
        window.__bench = r;
        setReport(r);
      },
      (e) => {
        window.__bench = { error: String(e) };
        setError(String(e));
      },
    );
  }, []);

  if (error) return <pre className="p-6 text-danger">{error}</pre>;
  if (!report) return <p className="p-6">Running benchmark…</p>;
  const items = report.cases.flatMap((c) => c.items);
  const ok = items.filter((i) => i.ok).length;
  return (
    <div className="p-6 font-mono text-[12px]">
      <p>
        {report.profile} · {report.threads} threads · recall {ok}/{items.length} · false positives {report.cases.reduce((n, c) => n + c.falsePositives.length, 0)}
      </p>
      {report.cases.map((c) => (
        <details key={c.name} className="mt-2">
          <summary>
            {c.name} — {c.items.filter((i) => i.ok).length}/{c.items.length} · {c.ocrMs} ms
          </summary>
          <pre>{JSON.stringify(c, null, 2)}</pre>
        </details>
      ))}
    </div>
  );
}
