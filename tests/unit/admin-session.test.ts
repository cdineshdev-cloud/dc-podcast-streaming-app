import { beforeEach, describe, expect, it, vi } from "vitest";

const firebase = vi.hoisted(() => ({
  verifyIdToken: vi.fn(),
  createSessionCookie: vi.fn(),
  getFirebaseAdmin: vi.fn(),
  isAllowedAdmin: vi.fn(),
}));
vi.mock("@/lib/auth", () => ({ SESSION_COOKIE: "test-session" }));
vi.mock("@/lib/firebase/admin", () => ({
  getFirebaseAdmin: firebase.getFirebaseAdmin,
  isAllowedAdmin: firebase.isAllowedAdmin,
}));

import { POST, DELETE } from "@/app/api/auth/session/route";

const site = "https://example.invalid";
function request(headers: Record<string,string> = { origin: site, "Content-Type": "application/json" }) {
  return new Request("https://example.invalid/api/auth/session", {
    method: "POST",
    headers,
    body: JSON.stringify({ idToken: "fixture-token-".repeat(10) }),
  });
}

beforeEach(() => {
  vi.resetAllMocks();
  firebase.getFirebaseAdmin.mockReturnValue({ auth: firebase });
  firebase.verifyIdToken.mockResolvedValue({ email: "account@example.invalid", email_verified: true, auth_time: Math.floor(Date.now() / 1000) });
});

describe("admin session responses", () => {
  it("rejects cross-origin, same-site sibling, missing or null origins before Firebase, even with parseable text/plain JSON", async () => {
    const untrusted: Record<string,string>[] = [
      { origin: "https://other.invalid", "Content-Type": "text/plain" },
      { origin: "https://sibling.example.invalid", "Content-Type": "application/json", "sec-fetch-site": "same-site" },
      { "Content-Type": "application/json" },
      { origin: "null", "Content-Type": "application/json" },
      { origin: site, "Content-Type": "application/json", "sec-fetch-site": "cross-site" },
      { origin: "http://example.invalid", "Content-Type": "application/json" },
      { origin: "https://other.invalid", host: "example.invalid", "x-forwarded-host": "other.invalid", "Content-Type": "application/json" },
      { origin: "https://example.invalid:444", host: "example.invalid", "Content-Type": "application/json" },
    ];
    for (const headers of untrusted) {
      const response = await POST(request(headers));
      expect(response.status).toBe(403);
      expect(response.headers.get("cache-control")).toBe("private, no-store");
      expect(response.headers.get("set-cookie")).toBeNull();
    }
    expect(firebase.getFirebaseAdmin).not.toHaveBeenCalled();
  });

  it("accepts the exact request Host when Next normalizes its internal URL hostname", async () => {
    const actual = new Request("http://localhost:49291/api/auth/session", { method: "POST", headers: { origin: "http://127.0.0.1:49291", host: "127.0.0.1:49291", "sec-fetch-site": "same-origin", "Content-Type": "application/json" }, body: "{}" });
    expect((await POST(actual)).status).toBe(400);
    expect(firebase.getFirebaseAdmin).not.toHaveBeenCalled();
  });

  it("requires JSON and rejects extra fields before token verification", async () => {
    for (const contentType of ["text/plain", "application/x-www-form-urlencoded", "multipart/form-data"]) {
      expect((await POST(request({ origin: site, "Content-Type": contentType }))).status).toBe(415);
    }
    const extra = new Request(site + "/api/auth/session", { method: "POST", headers: { origin: site, "Content-Type": "application/json" }, body: JSON.stringify({ idToken: "fixture-token-".repeat(10), arbitrary: true }) });
    expect((await POST(extra)).status).toBe(400);
    expect(firebase.getFirebaseAdmin).not.toHaveBeenCalled();
  });

  it("still creates a real route session cookie for same-origin approved recent verified sign-in", async () => {
    firebase.isAllowedAdmin.mockReturnValue(true);
    firebase.createSessionCookie.mockResolvedValue("synthetic-session-cookie");
    const response = await POST(request({ origin: site, "sec-fetch-site": "same-origin", "Content-Type": "application/json; charset=UTF-8" }));
    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toBe("private, no-store");
    expect(response.headers.get("set-cookie")).toContain("test-session=synthetic-session-cookie");
    expect(response.headers.get("set-cookie")).toContain("HttpOnly");
    expect(firebase.verifyIdToken).toHaveBeenLastCalledWith(expect.any(String), true);
    expect(firebase.createSessionCookie).toHaveBeenCalledOnce();
  });

  it("only clears the admin session on an explicit same-origin DELETE", async () => {
    const untrusted: Record<string,string>[] = [{ origin: "https://other.invalid" }, {}, { origin: "null" }, { origin: site, "sec-fetch-site": "same-site" }];
    for (const headers of untrusted) {
      const response = await DELETE(new Request(site + "/api/auth/session", { method: "DELETE", headers }));
      expect(response.status).toBe(403);
      expect(response.headers.get("set-cookie")).toBeNull();
    }
    const response = await DELETE(new Request(site + "/api/auth/session", { method: "DELETE", headers: { origin: site, "sec-fetch-site": "same-origin" } }));
    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toBe("private, no-store");
    expect(response.headers.get("set-cookie")).toMatch(/test-session=;.*Max-Age=0/);
    expect(firebase.getFirebaseAdmin).not.toHaveBeenCalled();
  });

  it("returns 403 for a verified but unapproved Google account without creating a session", async () => {
    firebase.isAllowedAdmin.mockReturnValue(false);
    expect((await POST(request())).status).toBe(403);
    expect(firebase.verifyIdToken).toHaveBeenCalledTimes(1);
    expect(firebase.createSessionCookie).not.toHaveBeenCalled();
  });

  it("checks revocation before granting an approved account a session", async () => {
    firebase.isAllowedAdmin.mockReturnValue(true);
    firebase.verifyIdToken.mockResolvedValueOnce({ email: "account@example.invalid", email_verified: true, auth_time: Math.floor(Date.now() / 1000) })
      .mockRejectedValueOnce({ code: "auth/id-token-revoked" });
    expect((await POST(request())).status).toBe(401);
    expect(firebase.verifyIdToken).toHaveBeenLastCalledWith(expect.any(String), true);
    expect(firebase.createSessionCookie).not.toHaveBeenCalled();
  });

  it("separates backend setup failure from a wrong account without exposing internals", async () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    try {
      firebase.getFirebaseAdmin.mockImplementation(() => { throw new Error("private configuration details"); });
      const response = await POST(request());
      expect(response.status).toBe(503);
      expect(await response.json()).toEqual({ error: "Admin sign-in is temporarily unavailable." });
    } finally {
      log.mockRestore();
    }
  });
});
