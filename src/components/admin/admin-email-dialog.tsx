"use client";

import "./pod-admin.css";

import { useEffect, useRef, useState, type FormEvent } from "react";

export function AdminEmailDialog() {
  const [email, setEmail] = useState("");
  const [checking, setChecking] = useState(false);
  const [emailError, setEmailError] = useState<string | null>(null);
  const dialogRef = useRef<HTMLDialogElement>(null);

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
        // This gate lives on /admin. A new document reads the verified cookie.
        window.location.replace(new URL("/admin", window.location.origin).href);
        return;
      }
    } catch {
      setEmailError("Couldn’t check your email. Please try again.");
    } finally { setChecking(false); }
  }

  useEffect(() => {
    const dialog = dialogRef.current;
    if (dialog && !dialog.open) dialog.showModal();
  }, []);

  return (
      <dialog ref={dialogRef} className="admin-email-dialog" aria-labelledby="admin-email-title" aria-describedby="admin-email-help" onClose={() => window.location.replace(new URL("/", window.location.origin).href)} onCancel={(event) => { if (checking) event.preventDefault(); }}>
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
      </dialog>
  );
}
