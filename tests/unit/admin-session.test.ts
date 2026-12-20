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

import { POST } from "@/app/api/auth/session/route";

function request() {
  return new Request("https://example.invalid/api/auth/session", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ idToken: "fixture-token-".repeat(10) }),
  });
}

beforeEach(() => {
  vi.resetAllMocks();
  firebase.getFirebaseAdmin.mockReturnValue({ auth: firebase });
  firebase.verifyIdToken.mockResolvedValue({ email: "account@example.invalid", email_verified: true, auth_time: Math.floor(Date.now() / 1000) });
});

describe("admin session responses", () => {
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
