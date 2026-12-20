// @vitest-environment jsdom

import { createElement } from "react";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";

const auth = vi.hoisted(() => ({ popup: vi.fn(), setPersistence: vi.fn() }));
vi.mock("firebase/auth", () => ({
  browserLocalPersistence: {},
  GoogleAuthProvider: class {},
  setPersistence: auth.setPersistence,
  signInWithPopup: auth.popup,
}));
vi.mock("@/lib/firebase/client", () => ({
  getFirebaseClient: () => ({ auth: {} }),
  isFirebaseConfigured: true,
}));

import { AdminLogin } from "@/components/admin/admin-login";

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

it("shows a neutral cancellation notice and re-enables the Google button", async () => {
  auth.popup.mockRejectedValueOnce({ code: "auth/popup-closed-by-user", message: "Firebase: Error (auth/popup-closed-by-user)." });
  auth.popup.mockRejectedValueOnce({ code: "auth/popup-blocked" });
  render(createElement(AdminLogin));

  fireEvent.click(screen.getByRole("button", { name: "Continue with Google" }));
  expect(await screen.findByRole("status")).toHaveTextContent("Sign-in cancelled. You can try again.");
  expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  expect(screen.queryByText(/Firebase: Error/)).not.toBeInTheDocument();
  const retry = screen.getByRole("button", { name: "Continue with Google" });
  expect(retry).toBeEnabled();

  fireEvent.click(retry);
  expect(await screen.findByRole("alert")).toHaveTextContent("Allow pop-ups");
  expect(screen.queryByRole("status")).not.toBeInTheDocument();
  expect(auth.popup).toHaveBeenCalledTimes(2);
});
