import { b2Host, b2Region } from "@/lib/b2-audio-format";
import { NextRequest, NextResponse } from "next/server";
import { isStudyDesktopEmbedDocument, STUDY_DESKTOP_EMBED_PATH, STUDY_DESKTOP_ORIGIN } from "@/lib/study-desktop-embed";

function getFirebaseAuthOrigin() {
  const domain = process.env.NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN?.trim();
  if (!domain || !/^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/i.test(domain)) return "";
  return ` https://${domain}`;
}

export function proxy(request: NextRequest) {
  const embedDocument = isStudyDesktopEmbedDocument({ pathname: request.nextUrl.pathname, search: request.nextUrl.search, method: request.method, headers: request.headers });
  const publicListenerDocument = request.nextUrl.pathname === "/" && ["GET", "HEAD"].includes(request.method) && !request.headers.has("rsc");
  const youtubeDocument = request.nextUrl.pathname === "/youtube" && request.nextUrl.search === "" && ["GET", "HEAD"].includes(request.method) && !request.headers.has("rsc");
  const nonce = Buffer.from(crypto.randomUUID()).toString("base64");
  const isDev = process.env.NODE_ENV === "development";
  const firebaseAuthOrigin = getFirebaseAuthOrigin();
  const b2 = b2Host(b2Region);
  const audioStorage = b2 ? ` ${b2}` : "";
  const csp = [
    "default-src 'self'",
    `script-src 'self' 'nonce-${nonce}' 'strict-dynamic'${embedDocument ? "" : " 'wasm-unsafe-eval'"}${isDev ? " 'unsafe-eval'" : ""}`,
    "style-src 'self' 'unsafe-inline'",
    `img-src 'self' blob: data: https://res.cloudinary.com https://lh3.googleusercontent.com${embedDocument || youtubeDocument || publicListenerDocument ? " https://i.ytimg.com" : ""}`,
    `media-src 'self' blob: https://res.cloudinary.com${audioStorage}`,
    "font-src 'self' data:",
    embedDocument ? "frame-src https://www.youtube.com https://www.youtube-nocookie.com" : youtubeDocument || publicListenerDocument ? `frame-src 'self'${firebaseAuthOrigin} https://www.youtube.com` : `frame-src 'self'${firebaseAuthOrigin}`,
    `connect-src 'self' https://api.cloudinary.com https://res.cloudinary.com https://*.googleapis.com https://*.firebaseio.com https://*.firebaseapp.com wss://*.firebaseio.com${firebaseAuthOrigin}${audioStorage}`,
    embedDocument ? "worker-src 'self'" : "worker-src 'self' blob:",
    "object-src 'none'",
    "base-uri 'self'",
    embedDocument ? "form-action 'none'" : "form-action 'self'",
    `frame-ancestors ${embedDocument ? STUDY_DESKTOP_ORIGIN : "'none'"}`,
    "upgrade-insecure-requests",
  ].join("; ");
  const headers = new Headers(request.headers);
  headers.set("x-nonce", nonce);
  headers.set("Content-Security-Policy", csp);
  const response = NextResponse.next({ request: { headers } });
  response.headers.set("Content-Security-Policy", csp);
  // No conflicting XFO on the opted-in public document. Deny query,
  // RSC and prefetch variants even when Next skips the ordinary matcher.
  if (request.nextUrl.pathname.toLowerCase() === STUDY_DESKTOP_EMBED_PATH) {
    if (!embedDocument) response.headers.set("X-Frame-Options", "DENY");
    response.headers.set("Cache-Control", "private, no-store, max-age=0");
  }
  return response;
}

export const config = {
  matcher: [
    { source: "/embed/study-desktop", missing: [
      { type: "header", key: "rsc" }, { type: "header", key: "next-router-state-tree" },
      { type: "header", key: "next-router-prefetch" }, { type: "header", key: "next-router-segment-prefetch" },
      { type: "header", key: "purpose", value: ".*(?:prefetch|prerender).*" },
      { type: "header", key: "sec-purpose", value: ".*(?:prefetch|prerender).*" },
      { type: "query", key: "_rsc", value: ".*" },
    ] },
    { source: "/((?!api|_next/static|_next/image|favicon.ico|icons|sw.js|pod-encoder-v013|embed/study-desktop(?:/|$)).*)", missing: [{ type: "header", key: "next-router-prefetch" }, { type: "header", key: "purpose", value: "prefetch" }] }],
};




