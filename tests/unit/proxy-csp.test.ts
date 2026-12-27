// @vitest-environment node
import { NextRequest } from "next/server";
import { expect, it } from "vitest";
import nextConfig from "../../next.config";
import { config, proxy } from "@/proxy";

it("allows wasm-unsafe-eval without unsafe-eval in production admin CSP", () => {
  const response = proxy(new NextRequest("https://pod.example.invalid/admin", { method: "GET" }));
  const csp = response.headers.get("Content-Security-Policy") ?? "";
  expect(csp).toContain("script-src 'self' 'nonce-");
  expect(csp).toContain("'strict-dynamic' 'wasm-unsafe-eval'");
  expect(csp).not.toContain("'unsafe-eval'");
  expect(csp).toContain("worker-src 'self' blob:");
});

it("keeps study-desktop embed CSP strict without wasm-unsafe-eval", () => {
  const response = proxy(new NextRequest("https://pod.example.invalid/embed/study-desktop", {
    method: "GET",
    headers: { "sec-fetch-dest": "iframe", "sec-fetch-mode": "navigate" },
  }));
  const csp = response.headers.get("Content-Security-Policy") ?? "";
  expect(csp).toContain("script-src 'self' 'nonce-");
  expect(csp).toContain("'strict-dynamic'");
  expect(csp).not.toContain("'wasm-unsafe-eval'");
  expect(csp).not.toContain("'unsafe-eval'");
  expect(csp).toContain("worker-src 'self'");
});

it("excludes pod-encoder-v013 from proxy nonce matcher and sets dedicated WASM CSP in next.config", async () => {
  const sources = config.matcher.map((entry) => entry.source);
  expect(sources.some((source) => source.includes("pod-encoder-v013"))).toBe(true);

  const rules = (await nextConfig.headers?.()) ?? [];
  const encoderRule = rules.find((rule) => rule.source === "/pod-encoder-v013/:path*");
  expect(encoderRule).toBeDefined();
  const cspHeader = encoderRule?.headers.find((h) => h.key === "Content-Security-Policy")?.value ?? "";
  const cacheHeader = encoderRule?.headers.find((h) => h.key === "Cache-Control")?.value ?? "";
  expect(cspHeader).toContain("script-src 'self' 'wasm-unsafe-eval'");
  expect(cspHeader).not.toContain("'unsafe-eval'");
  expect(cacheHeader).toContain("no-cache");
});
