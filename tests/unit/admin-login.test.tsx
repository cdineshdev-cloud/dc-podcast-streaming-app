import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

const auth = vi.hoisted(() => ({ popup: vi.fn(), setPersistence: vi.fn(), params: vi.fn(), signOut: vi.fn() }));
vi.mock("firebase/auth", () => ({
  browserLocalPersistence: {},
  GoogleAuthProvider: class { setCustomParameters = auth.params; },
  setPersistence: auth.setPersistence,
  signInWithPopup: auth.popup,
  signOut: auth.signOut,
}));
vi.mock("@/lib/firebase/client", () => ({
  getFirebaseClient: () => ({ auth: {} }),
  isFirebaseConfigured: true,
}));

import { AdminLogin } from "@/components/admin/admin-login";

beforeEach(() => {
  vi.stubGlobal("fetch", vi.fn());
  auth.signOut.mockResolvedValue(undefined);
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  vi.resetAllMocks();
});

const email = "admin@example.test";
function signIn() { fireEvent.click(screen.getByRole("button", { name: "Continue with Google" })); }

it("keeps Google sign-in and removes Change email from the sign-in page", () => {
  render(<AdminLogin chosenEmail={email} />);
  expect(screen.getByRole("button", { name: "Continue with Google" })).toBeVisible();
  expect(screen.queryByRole("button", { name: "Change email" })).not.toBeInTheDocument();
  expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
});

it("keeps cancellation neutral and re-enables the Google button", async () => {
  auth.popup.mockRejectedValueOnce({ code: "auth/popup-closed-by-user" });
  render(<AdminLogin chosenEmail={email} />);
  signIn();
  expect(await screen.findByRole("status")).toHaveTextContent("Sign-in cancelled. You can try again.");
  expect(auth.params).toHaveBeenCalledWith({ login_hint: email });
  expect(fetch).not.toHaveBeenCalled();
  expect(screen.getByRole("button", { name: "Continue with Google" })).toBeEnabled();
});

it("requires a Firebase token and handles an authorization change", async () => {
  const getIdToken = vi.fn().mockResolvedValue("synthetic-id-token");
  auth.popup.mockResolvedValue({ user: { email, getIdToken } });
  vi.mocked(fetch).mockResolvedValue(new Response(null, { status: 403 }));
  render(<AdminLogin chosenEmail={email} />);
  signIn();
  expect(await screen.findByRole("alert")).toHaveTextContent("Ithu admin oda email illa🤨");
  expect(fetch).toHaveBeenCalledExactlyOnceWith("/api/auth/session", expect.objectContaining({ body: JSON.stringify({ idToken: "synthetic-id-token" }) }));
  expect(auth.signOut).toHaveBeenCalledOnce();
});

it("does not request an admin session if Google returned a different account", async () => {
  const getIdToken = vi.fn();
  auth.popup.mockResolvedValue({ user: { email: "different@example.test", getIdToken } });
  render(<AdminLogin chosenEmail={email} />);
  signIn();
  expect(await screen.findByRole("alert")).toHaveTextContent("Choose the same Google account");
  expect(getIdToken).not.toHaveBeenCalled();
  expect(fetch).not.toHaveBeenCalled();
  await waitFor(() => expect(auth.signOut).toHaveBeenCalledOnce());
});
