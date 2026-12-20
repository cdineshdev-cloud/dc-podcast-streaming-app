import { cert, getApp, getApps, initializeApp, type App } from "firebase-admin/app";
import { getAuth } from "firebase-admin/auth";
import { initializeFirestore, type Firestore } from "firebase-admin/firestore";

function serviceAccount() {
  const encoded = process.env.FIREBASE_SERVICE_ACCOUNT_BASE64;
  if (encoded) return JSON.parse(Buffer.from(encoded, "base64").toString("utf8"));
  const projectId = process.env.FIREBASE_PROJECT_ID ?? process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID;
  const clientEmail = process.env.FIREBASE_CLIENT_EMAIL;
  const privateKey = process.env.FIREBASE_PRIVATE_KEY?.replace(/\\n/g, "\n");
  if (!projectId || !clientEmail || !privateKey) throw new Error("Firebase Admin credentials are not configured.");
  return { projectId, clientEmail, privateKey };
}

let adminApp: App | undefined;
let firestore: Firestore | undefined;

export function getFirebaseAdmin() {
  adminApp = adminApp ?? (getApps().length ? getApp() : initializeApp({ credential: cert(serviceAccount()) }));
  return { app: adminApp, auth: getAuth(adminApp), firestore: (firestore ??= initializeFirestore(adminApp, { preferRest: true })) };
}

export function isAllowedAdmin(email?: string | null, customClaim?: unknown): boolean {
  if (customClaim === true) return true;
  const allowed = (process.env.ADMIN_EMAILS ?? "")
    .split(",")
    .map((value) => value.trim().toLowerCase())
    .filter(Boolean);
  return Boolean(email && allowed.includes(email.toLowerCase()));
}
