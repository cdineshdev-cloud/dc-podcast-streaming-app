"use client";

import { createContext, useContext, useEffect, useMemo, useSyncExternalStore } from "react";

type Theme = "dark" | "light";
const ThemeContext = createContext({ theme: "dark" as Theme, toggle: () => {} });

export function ThemeProvider({ children }: { children: React.ReactNode }) {
  const theme = useSyncExternalStore<Theme>(
    (onChange) => {
      window.addEventListener("storage", onChange);
      window.addEventListener("dc-podcast-theme", onChange);
      return () => {
        window.removeEventListener("storage", onChange);
        window.removeEventListener("dc-podcast-theme", onChange);
      };
    },
    () => window.localStorage.getItem("dc-podcast-theme") === "light" ? "light" as const : "dark" as const,
    () => "dark" as const,
  );
  useEffect(() => {
    document.documentElement.dataset.theme = theme;
  }, [theme]);
  const value = useMemo(() => ({
    theme,
    toggle: () => {
      const next: Theme = theme === "dark" ? "light" : "dark";
      window.localStorage.setItem("dc-podcast-theme", next);
      document.documentElement.dataset.theme = next;
      window.dispatchEvent(new Event("dc-podcast-theme"));
    },
  }), [theme]);
  return <ThemeContext.Provider value={value}>{children}</ThemeContext.Provider>;
}

export const useTheme = () => useContext(ThemeContext);
