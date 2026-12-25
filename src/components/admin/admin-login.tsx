"use client";

import "./pod-admin.css";

import Link from "next/link";
import { useState } from "react";
import { browserLocalPersistence, GoogleAuthProvider, setPersistence, signInWithPopup, signOut } from "firebase/auth";
import { ArrowLeft, Headphones, LogIn, ShieldCheck } from "lucide-react";
import { ThemePicker } from "@/components/public/theme-picker";
import { getAdminSignInFeedback } from "@/lib/admin-sign-in-feedback";
import { getFirebaseClient, isFirebaseConfigured } from "@/lib/firebase/client";

export function AdminLogin({ chosenEmail }: { chosenEmail: string }) {
  const [feedback, setFeedback] = useState<ReturnType<typeof getAdminSignInFeedback> | null>(null);
  const [busy, setBusy] = useState(false);
  async function login() {
    if (!chosenEmail || busy) return;
    setBusy(true);
    setFeedback(null);
    try {
      const { auth } = getFirebaseClient();
      await setPersistence(auth, browserLocalPersistence);
      const provider = new GoogleAuthProvider();
      provider.setCustomParameters({ login_hint: chosenEmail });
      const credential = await signInWithPopup(auth, provider);
      if (credential.user.email?.trim().toLowerCase() !== chosenEmail) {
        await signOut(auth).catch(() => undefined);
        setFeedback({ kind: "error", message: "Choose the same Google account as the email you entered." });
        setBusy(false);
        return;
      }
      const response = await fetch("/api/auth/session", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ idToken: await credential.user.getIdToken(true) }) });
      if (!response.ok) {
        if (response.status === 403) {
          await signOut(auth).catch(() => undefined);
          setFeedback({ kind: "error", message: "Ithu admin oda email illa🤨" });
        } else setFeedback(getAdminSignInFeedback(null, response.status));
        setBusy(false);
        return;
      }
      window.location.reload();
    } catch (reason) {
      setFeedback(getAdminSignInFeedback(reason));
      setBusy(false);
    }
  }
  return (
    <main className="admin-login">
      <header className="admin-login-top"><Link href="/" prefetch={false}><ArrowLeft aria-hidden="true" /> Back to podcasts</Link><ThemePicker /></header>
      <section><div className="admin-logo"><Headphones /></div><span className="eyebrow">Restricted area</span><h1>Pod Admin</h1><p>Only approved Google accounts can upload, publish, edit or delete content.</p><div className="security-note"><ShieldCheck /><span><strong>Server-verified access</strong><small>Firebase session cookies and server-side authorization protect every admin action.</small></span></div>{isFirebaseConfigured ? <div className="admin-email-actions">
        <button className="admin-primary" disabled={busy} onClick={() => void login()}><LogIn aria-hidden="true" /> {busy ? "Signing in…" : "Continue with Google"}</button>
      </div> : <div className="admin-error">Firebase is not configured yet. Complete the environment setup before admin sign-in.</div>}{feedback ? <div className={feedback.kind === "notice" ? "admin-notice" : "admin-error"} role={feedback.kind === "notice" ? "status" : "alert"}>{feedback.message}</div> : null}</section>
    </main>
  );
}
