"use client";

import Link from "next/link";
import { useState } from "react";
import { browserLocalPersistence, GoogleAuthProvider, setPersistence, signInWithPopup } from "firebase/auth";
import { ArrowLeft, Headphones, LogIn, ShieldCheck } from "lucide-react";
import { getFirebaseClient, isFirebaseConfigured } from "@/lib/firebase/client";

export function AdminLogin() {
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  async function login() {
    setBusy(true);
    setError("");
    try {
      const { auth } = getFirebaseClient();
      await setPersistence(auth, browserLocalPersistence);
      const credential = await signInWithPopup(auth, new GoogleAuthProvider());
      const response = await fetch("/api/auth/session", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ idToken: await credential.user.getIdToken(true) }) });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error ?? "Admin login failed.");
      window.location.reload();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Admin login failed.");
      setBusy(false);
    }
  }
  return (
    <main className="admin-login">
      <Link href="/"><ArrowLeft /> Back to podcasts</Link>
      <section><div className="admin-logo"><Headphones /></div><span className="eyebrow">Restricted area</span><h1>Podcast Admin</h1><p>Only approved Google accounts can upload, publish, edit or delete content.</p><div className="security-note"><ShieldCheck /><span><strong>Server-verified access</strong><small>Firebase session cookies and server-side authorization protect every admin action.</small></span></div>{isFirebaseConfigured ? <button className="admin-primary" disabled={busy} onClick={() => void login()}><LogIn /> {busy ? "Signing in…" : "Continue with Google"}</button> : <div className="admin-error">Firebase is not configured yet. Complete the environment setup before admin sign-in.</div>}{error ? <div className="admin-error" role="alert">{error}</div> : null}</section>
    </main>
  );
}
