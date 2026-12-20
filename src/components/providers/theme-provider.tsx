"use client";

import { createContext, useContext, useEffect, useMemo, useSyncExternalStore } from "react";

export const podThemes = ["focus", "light", "dark", "retro", "sketch", "dusk"] as const;
export type PodTheme = typeof podThemes[number];
const key = "dc-podcast-theme";
let transientTheme: PodTheme = "dark";

export function normalizePodTheme(value: unknown): PodTheme {
  return podThemes.includes(value as PodTheme) ? value as PodTheme : "dark";
}

const ThemeContext = createContext({ theme: "dark" as PodTheme, setTheme: (_: PodTheme) => { void _; } });

function subscribe(onChange: () => void) {
  window.addEventListener("storage", onChange);
  window.addEventListener(key, onChange);
  return () => {
    window.removeEventListener("storage", onChange);
    window.removeEventListener(key, onChange);
  };
}

function currentTheme() {
  try { return normalizePodTheme(window.localStorage.getItem(key)); }
  catch { return transientTheme; }
}

function applyTheme(theme: PodTheme) {
  const root = document.documentElement;
  root.dataset.theme = theme;
  const bar = document.querySelector<HTMLMetaElement>('meta[name="theme-color"]');
  if (bar) bar.content = getComputedStyle(root).getPropertyValue("--bg").trim() || "#090c0a";
}

export function ThemeProvider({ children }: { children: React.ReactNode }) {
  const theme = useSyncExternalStore(subscribe, currentTheme, () => "dark" as const);
  useEffect(() => {
    applyTheme(theme);
  }, [theme]);
  const value = useMemo(() => ({
    theme,
    setTheme: (next: PodTheme) => {
      transientTheme = next;
      try { window.localStorage.setItem(key, next); } catch { /* still apply for this session */ }
      applyTheme(next);
      window.dispatchEvent(new Event(key));
    },
  }), [theme]);
  return <ThemeContext.Provider value={value}>{children}</ThemeContext.Provider>;
}

export const useTheme = () => useContext(ThemeContext);
