import type { Metadata, Viewport } from "next";
import { cookies, headers } from "next/headers";
import type { ReactNode } from "react";
import { GeistSans } from "geist/font/sans";
import { GeistMono } from "geist/font/mono";
import "./globals.css";
import { ThemeProvider } from "@/components/providers/theme-provider";
import { normalizePodTheme, podThemeColors, resolvePodTheme, themeCookie } from "@/lib/pod-themes";

export const metadata: Metadata = {
  title: { default: "Pod", template: "%s · Pod" },
  description: "A private-admin, public-listener podcast streaming PWA for cybersecurity, finance and thinking.",
  applicationName: "Pod",
  manifest: "/manifest.webmanifest",
  icons: {
    icon: [{ url: "/icons/icon.svg?v=2", type: "image/svg+xml" }],
    apple: [{ url: "/icons/apple-touch-icon.png?v=2", sizes: "180x180", type: "image/png" }],
  },
  appleWebApp: { capable: true, statusBarStyle: "black-translucent", title: "Pod" },
};

async function requestTheme() {
  return normalizePodTheme((await cookies()).get(themeCookie)?.value);
}

export async function generateViewport(): Promise<Viewport> {
  const theme = await requestTheme();
  return { themeColor: podThemeColors[theme], colorScheme: "dark light", width: "device-width", initialScale: 1, viewportFit: "cover" };
}

// Static, no user data or dynamic source. Runs before hydration so a saved
// System choice uses its OS palette at first paint. The existing CSP nonce
// protects this script; there is no unsafe-inline policy change.
const systemThemeBoot = `(function(){var r=document.documentElement;if(r.dataset.themePreference!=="system"||typeof matchMedia!=="function")return;var dark=matchMedia("(prefers-color-scheme: dark)").matches;r.dataset.theme=dark?"dark":"light";var c=dark?"#090c0a":"#f4f7f4";document.querySelectorAll('meta[name="theme-color"]').forEach(function(m){m.content=c;});})();`;

export default async function RootLayout({ children }: { children: ReactNode }) {
  const theme = await requestTheme();
  const initialEffective = resolvePodTheme(theme, true);
  const nonce = theme === "system" ? (await headers()).get("x-nonce") ?? undefined : undefined;
  return (
    <html lang="en" data-theme={initialEffective} data-theme-preference={theme} style={{ backgroundColor: `var(--bg, ${podThemeColors[theme]})` }} className={`${GeistSans.variable} ${GeistMono.variable} h-full antialiased`} suppressHydrationWarning>
      {theme === "system" && nonce ? <head><script nonce={nonce} dangerouslySetInnerHTML={{ __html: systemThemeBoot }} /></head> : null}
      <body className="min-h-full"><ThemeProvider initialTheme={theme}>{children}</ThemeProvider></body>
    </html>
  );
}
