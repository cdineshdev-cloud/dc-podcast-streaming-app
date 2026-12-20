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
  Object.defineProperties(HTMLDialogElement.prototype, {
    showModal: { configurable: true, value(this: HTMLDialogElement) { this.setAttribute("open", ""); } },
    close: { configurable: true, value(this: HTMLDialogElement) { this.removeAttribute("open"); } },
  });
  vi.stubGlobal("fetch", vi.fn(async () => new Response(null, { status: 204 })));
  auth.signOut.mockResolvedValue(undefined);
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  vi.resetAllMocks();
});

const email = "listener@example.test";
async function enterEmail(value = email) {
  expect(screen.getByRole("dialog", { name: "Guess admin email" })).toBeVisible();
  fireEvent.change(screen.getByLabelText("Email address"), { target: { value } });
  fireEvent.click(screen.getByRole("button", { name: "Continue" }));
  await screen.findByRole("button", { name: "Continue with Google" });
}
function signIn() { fireEvent.click(screen.getByRole("button", { name: "Continue with Google" })); }

it("opens the prompt, cancels cleanly and can reopen it", () => {
  render(<AdminLogin />);
  expect(screen.getByRole("dialog", { name: "Guess admin email" })).toHaveAccessibleDescription("Ithu admin oda login😁");
  expect(screen.queryByRole("button", { name: "Continue with Google" })).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
  expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "Enter admin email" }));
  expect(screen.getByLabelText("Email address")).toBeVisible();
  expect(fetch).not.toHaveBeenCalled();
});

it("shows a neutral cancellation notice and re-enables the Google button", async () => {
  auth.popup.mockRejectedValueOnce({ code: "auth/popup-closed-by-user", message: "Firebase: Error (auth/popup-closed-by-user)." });
  auth.popup.mockRejectedValueOnce({ code: "auth/popup-blocked" });
  render(<AdminLogin />);
  await enterEmail();
  signIn();
  expect(await screen.findByRole("status")).toHaveTextContent("Sign-in cancelled. You can try again.");
  expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  expect(screen.queryByText(/Firebase: Error/)).not.toBeInTheDocument();
  expect(auth.params).toHaveBeenCalledWith({ login_hint: email });
  expect(fetch).toHaveBeenCalledTimes(1);
  expect(screen.getByRole("button", { name: "Continue with Google" })).toBeEnabled();
  signIn();
  expect(await screen.findByRole("alert")).toHaveTextContent("Allow pop-ups");
});

it("still requires a Firebase token and handles an authorization change after precheck", async () => {
  const getIdToken = vi.fn().mockResolvedValue("synthetic-id-token");
  auth.popup.mockResolvedValue({ user: { email, getIdToken } });
  vi.mocked(fetch).mockResolvedValueOnce(new Response(null, { status: 204 })).mockResolvedValueOnce(new Response(null, { status: 403 }));
  render(<AdminLogin />);
  await enterEmail(email.toUpperCase());
  expect(fetch).toHaveBeenCalledOnce();
  signIn();
  expect(await screen.findByRole("alert")).toHaveTextContent("Ithu admin oda email illa🤨");
  expect(fetch).toHaveBeenLastCalledWith("/api/auth/session", expect.objectContaining({ body: JSON.stringify({ idToken: "synthetic-id-token" }) }));
  expect(auth.signOut).toHaveBeenCalledOnce();
});

it("does not request an admin session if Google returned a different account", async () => {
  const getIdToken = vi.fn();
  auth.popup.mockResolvedValue({ user: { email: "different@example.test", getIdToken } });
  render(<AdminLogin />);
  await enterEmail();
  signIn();
  expect(await screen.findByRole("alert")).toHaveTextContent("Choose the same Google account");
  expect(getIdToken).not.toHaveBeenCalled();
  expect(fetch).toHaveBeenCalledOnce();
  await waitFor(() => expect(auth.signOut).toHaveBeenCalledOnce());
});

it("rejects an unlisted address in the dialog without opening Google or asking for a session", async () => {
  vi.mocked(fetch).mockResolvedValueOnce(new Response(null, { status: 403 }));
  render(<AdminLogin />);
  fireEvent.change(screen.getByLabelText("Email address"), { target: { value: "other@example.test" } });
  fireEvent.click(screen.getByRole("button", { name: "Continue" }));
  expect(await screen.findByRole("alert")).toHaveTextContent("Ithu admin oda email illa🤨");
  expect(screen.getByRole("dialog", { name: "Guess admin email" })).toBeVisible();
  expect(screen.queryByRole("button", { name: "Continue with Google" })).not.toBeInTheDocument();
  expect(auth.popup).not.toHaveBeenCalled();
  expect(fetch).toHaveBeenCalledExactlyOnceWith("/api/auth/admin-email", expect.objectContaining({ body: '{"email":"other@example.test"}' }));
});
