import { describe, expect, it } from "vitest";
import { getAdminSignInFeedback } from "@/lib/admin-sign-in-feedback";

describe("admin Google sign-in feedback", () => {
  it.each(["auth/popup-closed-by-user", "auth/cancelled-popup-request", "auth/user-cancelled"])("treats %s as cancellation, not an error", (code) => {
    expect(getAdminSignInFeedback({ code })).toEqual({ kind: "notice", message: "Sign-in cancelled. You can try again." });
  });

  it("explains what to do if pop-ups are blocked", () => {
    expect(getAdminSignInFeedback({ code: "auth/popup-blocked" })).toMatchObject({ kind: "error", message: expect.stringContaining("Allow pop-ups") });
  });

  it("keeps an unapproved account rejection meaningful", () => {
    expect(getAdminSignInFeedback(null, 403)).toMatchObject({ kind: "error", message: expect.stringContaining("approved Google account") });
  });

  it("does not expose SDK internals", () => {
    expect(getAdminSignInFeedback(new Error("Internal Firebase details"))).toEqual({ kind: "error", message: "Couldn't sign in. Please try again." });
  });
});
