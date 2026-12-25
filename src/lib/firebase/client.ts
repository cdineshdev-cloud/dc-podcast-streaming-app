import { getApp, getApps, initializeApp, type FirebaseApp } from "firebase/app";
import { getAuth, type Auth } from "firebase/auth";
import { getFirestore, type Firestore } from "firebase/firestore";

const firebaseConfig = {
  apiKey: process.env.NEXT_PUBLIC_FIREBASE_API_KEY,
  authDomain: process.env.NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN,
  projectId: process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID,
  storageBucket: process.env.NEXT_PUBLIC_FIREBASE_STORAGE_BUCKET,
  messagingSenderId: process.env.NEXT_PUBLIC_FIREBASE_MESSAGING_SENDER_ID,
  appId: process.env.NEXT_PUBLIC_FIREBASE_APP_ID,
};

export const isFirebaseConfigured = Boolean(firebaseConfig.apiKey && firebaseConfig.authDomain && firebaseConfig.projectId && firebaseConfig.appId);

let clientApp: FirebaseApp | undefined;
let publicApp: FirebaseApp | undefined;
const PUBLIC_CATALOG_APP = "pod-public-catalog";

function configuredApp(): FirebaseApp {
  if (!isFirebaseConfigured) throw new Error("Firebase public configuration is missing.");
  clientApp = clientApp ?? (getApps().some(app => app.name === "[DEFAULT]") ? getApp() : initializeApp(firebaseConfig));
  return clientApp;
}

/** Anonymous catalog loading does not initialize the Firebase Auth client. */
export function getPublicFirestore(): Firestore {
  if (!isFirebaseConfigured) throw new Error("Firebase public configuration is missing.");
  // A named app isolates the public catalog even if another default Firebase
  // client exists in this browsing partition with an authenticated admin.
  publicApp ??= getApps().find(app => app.name === PUBLIC_CATALOG_APP) ?? initializeApp(firebaseConfig, PUBLIC_CATALOG_APP);
  return getFirestore(publicApp);
}

export function getFirebaseClient(): { app: FirebaseApp; auth: Auth; firestore: Firestore } {
  const app = configuredApp();
  return { app, auth: getAuth(app), firestore: getFirestore(app) };
}
