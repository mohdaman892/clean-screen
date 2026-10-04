import { notFound } from "next/navigation";
import BenchClient from "./BenchClient";

/** Accuracy/speed benchmark harness. Only exists in builds made with NEXT_PUBLIC_CLEANSCREEN_BENCH=1. */
export default function BenchPage() {
  if (process.env.NEXT_PUBLIC_CLEANSCREEN_BENCH !== "1") notFound();
  return <BenchClient />;
}
