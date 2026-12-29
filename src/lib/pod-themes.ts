export const podThemes = ["focus", "light", "dark", "black",  "retro", "sketch", "dusk", "system"] as const;
export type PodTheme = (typeof podThemes)[number];
export const themeStorageKey = "dc-podcast-theme";
export const themeCookie = "pod-theme";

export const podThemeColors: Record<PodTheme, string> = {
  focus: "#181815",
  light: "#f4f7f4",
  dark: "#090c0a",
  black: "#000000",
  retro: "#fff3d9",
  sketch: "#f7f7f5",
  dusk: "#292834",
  system: "#090c0a", // dark server fallback; browser resolves the OS preference
};

export function readPodTheme(value: unknown): PodTheme | undefined {
  return podThemes.find((theme) => theme === value);
}

export function normalizePodTheme(value: unknown): PodTheme {
  return readPodTheme(value) ?? "dark";
}

export function resolvePodTheme(theme: PodTheme, prefersDark: boolean): Exclude<PodTheme, "system"> {
  return theme === "system" ? (prefersDark ? "dark" : "light") : theme;
}
