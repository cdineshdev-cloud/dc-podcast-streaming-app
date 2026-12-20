// @vitest-environment node

import { afterEach, expect, it, vi } from "vitest";
vi.mock("server-only", () => ({}));
import { POST } from "@/app/api/auth/admin-email/route";

const site = "https://pod.example.test";
function request(body: unknown, origin = site) {
  return new Request(site + "/api/auth/admin-email", {
    method: "POST", headers: { origin, "Content-Type": "application/json" }, body: JSON.stringify(body),
  });
}
afterEach(() => vi.unstubAllEnvs());

it("compares the server list without returning an email or issuing an authenticated session", async () => {
  vi.stubEnv("ADMIN_EMAILS", " admin@example.test , another@example.test");
  const accepted = await POST(request({ email: " ADMIN@EXAMPLE.TEST " }));
  const denied = await POST(request({ email: "listener@example.test" }));
  expect(accepted.status).toBe(204);
  expect(denied.status).toBe(403);
  expect(accepted.headers.get("set-cookie")).toMatch(/^dc_pod_email_gate=.*HttpOnly/);
  expect(accepted.headers.get("set-cookie")).not.toContain("dc_podcast_admin");
  expect(denied.headers.get("set-cookie")).toBeNull();
  for (const result of [accepted, denied]) {
    expect(await result.text()).toBe("");
    expect(result.headers.get("cache-control")).toBe("no-store");
  }
});
it("rejects invalid, cross-origin and unconfigured requests", async () => {
  vi.stubEnv("ADMIN_EMAILS", "");
  expect((await POST(request({ email: "admin@example.test" }))).status).toBe(403);
  expect((await POST(request({ email: "invalid" }))).status).toBe(400);
  expect((await POST(request({ email: "admin@example.test" }, "https://other.example.test"))).status).toBe(400);
});
