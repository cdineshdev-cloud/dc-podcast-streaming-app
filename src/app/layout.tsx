import type { Metadata, Viewport } from "next";
import { cookies } from "next/headers";
import type { ReactNode } from "react";
import { GeistSans } from "geist/font/sans";
import { GeistMono } from "geist/font/mono";
import "./globals.css";
import { ThemeProvider } from "@/components/providers/theme-provider";
import { normalizePodTheme, podThemeColors, themeCookie } from "@/lib/pod-themes";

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

export default async function RootLayout({ children }: { children: ReactNode }) {
  const theme = await requestTheme();
  return (
    <html lang="en" data-theme={theme} style={{ backgroundColor: `var(--bg, ${podThemeColors[theme]})` }} className={`${GeistSans.variable} ${GeistMono.variable} h-full antialiased`} suppressHydrationWarning>
      <body className="min-h-full"><ThemeProvider initialTheme={theme}>{children}</ThemeProvider></body>
    </html>
  );
}
