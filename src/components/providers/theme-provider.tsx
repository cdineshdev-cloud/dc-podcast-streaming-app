"use client";

import { createContext, useContext, useEffect, useMemo, useSyncExternalStore } from "react";
import { podThemeColors, readPodTheme, resolvePodTheme, themeCookie, themeStorageKey, type PodTheme } from "@/lib/pod-themes";

export { podThemes, type PodTheme } from "@/lib/pod-themes";

let transientTheme: PodTheme | undefined;
const ThemeContext = createContext({ theme: "dark" as PodTheme, setTheme: (_: PodTheme) => { void _; } });

function cookieTheme() {
  try { return readPodTheme(document.cookie.split(";").map((part) => part.trim()).find((part) => part.startsWith(themeCookie + "="))?.slice(themeCookie.length + 1)); }
  catch { return undefined; }
}

function subscribe(onChange: () => void) {
  window.addEventListener("storage", onChange);
  window.addEventListener(themeStorageKey, onChange);
  return () => {
    window.removeEventListener("storage", onChange);
    window.removeEventListener(themeStorageKey, onChange);
  };
}

function currentTheme() {
  try { return readPodTheme(window.localStorage.getItem(themeStorageKey)) ?? transientTheme ?? cookieTheme() ?? "dark"; }
  catch { return transientTheme ?? cookieTheme() ?? "dark"; }
}

function rememberCookie(theme: PodTheme) {
  if (cookieTheme() === theme) return;
  try { document.cookie = `${themeCookie}=${theme}; Path=/; Max-Age=31536000; SameSite=Lax${location.protocol === "https:" ? "; Secure" : ""}`; }
  catch { /* local storage still carries the preference */ }
}

function applyTheme(theme: PodTheme) {
  const root = document.documentElement;
  const effective = resolvePodTheme(theme, typeof window.matchMedia !== "function" || window.matchMedia("(prefers-color-scheme: dark)").matches);
  if (root.dataset.themePreference !== theme) root.dataset.themePreference = theme;
  if (root.dataset.theme !== effective) root.dataset.theme = effective;
  for (const tag of document.querySelectorAll<HTMLMetaElement>('meta[name="theme-color"]')) {
    if (tag.content !== podThemeColors[effective]) tag.content = podThemeColors[effective];
  }
}

export function ThemeProvider({ children, initialTheme = "dark" }: { children: React.ReactNode; initialTheme?: PodTheme }) {
  const theme = useSyncExternalStore(subscribe, currentTheme, () => initialTheme);
  useEffect(() => {
    rememberCookie(theme);
    applyTheme(theme);
  }, [theme]);

  // The selected preference stays "system" across OS changes. Only the
  // resolved palette changes; never persist the effective color as the choice.
  useEffect(() => {
    const media = typeof window.matchMedia === "function" ? window.matchMedia("(prefers-color-scheme: dark)") : undefined;
    const onChange = () => { if (currentTheme() === "system") applyTheme("system"); };
    if (!media) return;
    if (media.addEventListener) media.addEventListener("change", onChange);
    else media.addListener(onChange);
    return () => { if (media.removeEventListener) media.removeEventListener("change", onChange); else media.removeListener(onChange); };
  }, []);

  // A streamed navigation can replace the theme metadata after React has rendered.
  // Keep the active browser color without touching any other metadata.
  useEffect(() => {
    const observer = new MutationObserver(() => applyTheme(currentTheme()));
    observer.observe(document.head, { subtree: true, childList: true, attributes: true, attributeFilter: ["content"] });
    return () => observer.disconnect();
  }, []);

  const value = useMemo(() => ({
    theme,
    setTheme: (next: PodTheme) => {
      transientTheme = next;
      try { window.localStorage.setItem(themeStorageKey, next); } catch { /* use the session and cookie instead */ }
      rememberCookie(next);
      applyTheme(next);
      window.dispatchEvent(new Event(themeStorageKey));
    },
  }), [theme]);
  return <ThemeContext.Provider value={value}>{children}</ThemeContext.Provider>;
}

export const useTheme = () => useContext(ThemeContext);
