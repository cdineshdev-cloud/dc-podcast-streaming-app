"use client";

import Link from "next/link";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { browserLocalPersistence, GoogleAuthProvider, setPersistence, signInWithPopup, signOut } from "firebase/auth";
import { ArrowLeft, Headphones, LogIn, ShieldCheck } from "lucide-react";
import { ThemePicker } from "@/components/public/theme-picker";
import { getAdminSignInFeedback } from "@/lib/admin-sign-in-feedback";
import { getFirebaseClient, isFirebaseConfigured } from "@/lib/firebase/client";

export function AdminLogin() {
  const [feedback, setFeedback] = useState<ReturnType<typeof getAdminSignInFeedback> | null>(null);
  const [busy, setBusy] = useState(false);
  const [checking, setChecking] = useState(false);
  const [emailError, setEmailError] = useState<string | null>(null);
  const [email, setEmail] = useState("");
  const [chosenEmail, setChosenEmail] = useState("");
  const dialogRef = useRef<HTMLDialogElement>(null);

  function showEmailPrompt() {
    setEmail(chosenEmail);
    setEmailError(null);
    const dialog = dialogRef.current;
    if (dialog && !dialog.open) dialog.showModal();
  }

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!isFirebaseConfigured || !dialog) return;
    if (!dialog.open) dialog.showModal();
    return () => { if (dialog.open) dialog.close(); };
  }, []);

  async function confirmEmail(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const value = email.trim().toLowerCase();
    if (!value || checking) return;
    setChecking(true);
    setEmailError(null);
    try {
      const response = await fetch("/api/auth/admin-email", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email: value }),
        cache: "no-store",
      });
      if (response.status === 403) {
        setEmailError("Ithu admin oda email illa🤨");
      } else if (!response.ok) {
        setEmailError("Couldn’t check your email. Please try again.");
      } else {
        setChosenEmail(value);
        setFeedback(null);
        dialogRef.current?.close();
      }
    } catch {
      setEmailError("Couldn’t check your email. Please try again.");
    } finally { setChecking(false); }
  }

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
        {chosenEmail ? <>
          <button className="admin-primary" disabled={busy} onClick={() => void login()}><LogIn aria-hidden="true" /> {busy ? "Signing in…" : "Continue with Google"}</button>
          <button type="button" className="admin-secondary" disabled={busy} onClick={showEmailPrompt}>Change email</button>
        </> : <button className="admin-primary" onClick={showEmailPrompt} aria-haspopup="dialog">Enter admin email</button>}
      </div> : <div className="admin-error">Firebase is not configured yet. Complete the environment setup before admin sign-in.</div>}{feedback ? <div className={feedback.kind === "notice" ? "admin-notice" : "admin-error"} role={feedback.kind === "notice" ? "status" : "alert"}>{feedback.message}</div> : null}</section>
      {isFirebaseConfigured ? <dialog ref={dialogRef} className="admin-email-dialog" aria-labelledby="admin-email-title" aria-describedby="admin-email-help" onCancel={(event) => { if (checking) event.preventDefault(); }}>
        <form onSubmit={confirmEmail}>
          <h2 id="admin-email-title">Guess admin email</h2>
          <p id="admin-email-help">Ithu admin oda login😁</p>
          <label htmlFor="admin-email">Email address</label>
          <input id="admin-email" type="email" name="email" autoComplete="email" autoCapitalize="none" spellCheck={false} maxLength={254} required disabled={checking} value={email} aria-invalid={emailError ? true : undefined} aria-describedby={emailError ? "admin-email-error" : undefined} onChange={(event) => { setEmail(event.target.value); setEmailError(null); }} />
          {emailError ? <div id="admin-email-error" className="admin-error" role="alert">{emailError}</div> : null}
          <div className="admin-email-actions">
            <button type="button" className="admin-secondary" disabled={checking} onClick={() => dialogRef.current?.close()}>Cancel</button>
            <button type="submit" className="admin-primary" disabled={checking}>{checking ? "Checking…" : "Continue"}</button>
          </div>
        </form>
      </dialog> : null}
    </main>
  );
}
