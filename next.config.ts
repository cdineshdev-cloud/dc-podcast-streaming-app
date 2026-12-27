import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  images: {
    // Cloudinary already serves the cover assets; no Cloudflare Images plan.
    unoptimized: true,
    remotePatterns: [
      { protocol: "https", hostname: "res.cloudinary.com" },
      { protocol: "https", hostname: "lh3.googleusercontent.com" },
      { protocol: "https", hostname: "i.ytimg.com", pathname: "/vi/**" },
      { protocol: "https", hostname: "i.ytimg.com", pathname: "/vi_webp/**" },
    ],
  },
  async headers() {
    return [
      {
        source: "/(.*)",
        headers: [
          { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
          { key: "X-Content-Type-Options", value: "nosniff" },
          { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=()" },
          { key: "Cross-Origin-Opener-Policy", value: "same-origin-allow-popups" },
        ],
      },
      {
        // The proxy handles the one dedicated listener document and denies
        // every non-document/query variant of that route. All other paths
        // retain the existing DENY header, including API/static/admin.
        source: "/((?!embed/study-desktop$).*)",
        headers: [{ key: "X-Frame-Options", value: "DENY" }],
      },
      // Next removes Flight headers/internal _rsc before proxy sees them.
      // These rules match the original request and deny non-document variants.
      ...["rsc", "next-router-state-tree", "next-router-prefetch", "next-router-segment-prefetch"].map((key) => ({
        source: "/embed/study-desktop",
        has: [{ type: "header" as const, key }],
        headers: [{ key: "X-Frame-Options", value: "DENY" }, { key: "Content-Security-Policy", value: "default-src 'none'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'" }],
      })),
      ...["purpose", "sec-purpose"].map((key) => ({
        source: "/embed/study-desktop",
        has: [{ type: "header" as const, key, value: ".*(?:prefetch|prerender).*" }],
        headers: [{ key: "X-Frame-Options", value: "DENY" }, { key: "Content-Security-Policy", value: "default-src 'none'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'" }],
      })),
      {
        source: "/embed/study-desktop",
        has: [{ type: "query", key: "_rsc", value: ".*" }],
        headers: [{ key: "X-Frame-Options", value: "DENY" }, { key: "Content-Security-Policy", value: "default-src 'none'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'" }],
      },
      {
        // Cover framework-generated errors/method responses as well as the
        // routes' explicit no-store JSON responses.
        source: "/api/admin/:path*",
        headers: [{ key: "Cache-Control", value: "private, no-store" }],
      },
      {
        source: "/api/auth/session",
        headers: [{ key: "Cache-Control", value: "private, no-store" }],
      },
      {
        source: "/embed/study-desktop-sw.js",
        headers: [
          { key: "Content-Type", value: "application/javascript; charset=utf-8" },
          { key: "Cache-Control", value: "no-cache, no-store, must-revalidate" },
          { key: "Service-Worker-Allowed", value: "/embed/study-desktop" },
        ],
      },
      {
        source: "/sw.js",
        headers: [
          { key: "Content-Type", value: "application/javascript; charset=utf-8" },
          { key: "Cache-Control", value: "no-cache, no-store, must-revalidate" },
          { key: "Service-Worker-Allowed", value: "/" },
        ],
      },
      {
        source: "/pod-encoder-v013/:path*",
        headers: [
          { key: "Content-Security-Policy", value: "default-src 'self'; script-src 'self' 'wasm-unsafe-eval'; connect-src 'self' blob: data:" },
          { key: "Cache-Control", value: "no-cache, must-revalidate" },
        ],
      },
    ];
  },
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
};

export default nextConfig;


