import { afterEach, expect, it, vi } from "vitest";

const mock = vi.hoisted(() => ({ app: { name: "[DEFAULT]" }, publicApp: { name: "pod-public-catalog" }, auth: {}, firestore: {}, getAuth: vi.fn(), getFirestore: vi.fn(), initializeApp: vi.fn() }));
vi.mock("firebase/app", () => ({ getApps: () => [], getApp: () => mock.app, initializeApp: mock.initializeApp }));
vi.mock("firebase/auth", () => ({ getAuth: mock.getAuth }));
vi.mock("firebase/firestore", () => ({ getFirestore: mock.getFirestore }));
afterEach(() => { vi.unstubAllEnvs(); vi.resetModules(); vi.clearAllMocks(); });

it("public catalog obtains Firestore without initializing Firebase Auth; admin path still initializes Auth", async () => {
  vi.stubEnv("NEXT_PUBLIC_FIREBASE_API_KEY", "synthetic");
  vi.stubEnv("NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN", "synthetic.invalid");
  vi.stubEnv("NEXT_PUBLIC_FIREBASE_PROJECT_ID", "synthetic");
  vi.stubEnv("NEXT_PUBLIC_FIREBASE_APP_ID", "synthetic");
  mock.initializeApp.mockImplementation((_: unknown, name?: string) => name === "pod-public-catalog" ? mock.publicApp : mock.app);
  mock.getFirestore.mockReturnValue(mock.firestore);
  mock.getAuth.mockReturnValue(mock.auth);
  const { getPublicFirestore, getFirebaseClient } = await import("@/lib/firebase/client");
  expect(getPublicFirestore()).toBe(mock.firestore);
  expect(mock.getAuth).not.toHaveBeenCalled();
  expect(mock.getFirestore).toHaveBeenCalledWith(mock.publicApp);
  expect(getFirebaseClient()).toEqual({ app: mock.app, auth: mock.auth, firestore: mock.firestore });
  expect(mock.getAuth).toHaveBeenCalledTimes(1);
  expect(mock.getAuth).toHaveBeenCalledWith(mock.app);
});
