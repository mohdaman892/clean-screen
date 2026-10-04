"use client";

import { useSyncExternalStore } from "react";
import { MonitorIcon, MoonIcon, SunIcon } from "./Icons";

type Theme = "system" | "light" | "dark";
const ORDER: Theme[] = ["system", "light", "dark"];
const listeners = new Set<() => void>();

function readTheme(): Theme {
  const m = /(?:^|;\s*)cs-theme=(light|dark)/.exec(document.cookie);
  return (m?.[1] as Theme) ?? "system";
}

function writeTheme(theme: Theme) {
  const root = document.documentElement;
  root.classList.remove("light", "dark");
  if (theme === "system") {
    document.cookie = "cs-theme=; path=/; max-age=0; samesite=lax";
  } else {
    root.classList.add(theme);
    document.cookie = `cs-theme=${theme}; path=/; max-age=31536000; samesite=lax`;
  }
  listeners.forEach((l) => l());
}

export default function ThemeToggle() {
  const theme = useSyncExternalStore(
    (cb) => {
      listeners.add(cb);
      return () => listeners.delete(cb);
    },
    readTheme,
    () => "system" as Theme,
  );
  const next = ORDER[(ORDER.indexOf(theme) + 1) % ORDER.length];
  const Icon = theme === "light" ? SunIcon : theme === "dark" ? MoonIcon : MonitorIcon;
  return (
    <button
      type="button"
      onClick={() => writeTheme(next)}
      className="flex h-8 w-8 items-center justify-center rounded-md border border-line text-muted transition-colors hover:bg-hover hover:text-fg"
      title={`Theme: ${theme} (switch to ${next})`}
      aria-label={`Theme: ${theme}. Switch to ${next}`}
    >
      <Icon size={15} />
    </button>
  );
}
