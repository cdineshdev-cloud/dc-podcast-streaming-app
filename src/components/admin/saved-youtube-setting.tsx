"use client";
import { useState } from "react";
export function SavedYoutubeSetting() {
  const [value, setValue] = useState<boolean | null>(null), [busy, setBusy] = useState(false), [message, setMessage] = useState("");
  async function request(next?: boolean) {
    if (busy) return;
    setBusy(true); setMessage("");
    try {
      const response = await fetch("/api/admin/saved-youtube", { ...(next === undefined ? {} : { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ visible: next }) }), cache: "no-store", signal: AbortSignal.timeout(15_000) });
      const data = await response.json();
      if (!response.ok || typeof data.visible !== "boolean" || (next !== undefined && data.visible !== next)) throw Error(response.status === 401 ? "Admin session expired. Sign in again." : "Could not confirm the setting.");
      setValue(data.visible); setMessage(next === undefined ? "" : data.visible ? "Saved YouTube tab is visible." : "Saved YouTube tab is hidden.");
    } catch (error) {
      setValue(null); setMessage((error instanceof Error ? error.message : "Setting unavailable.") + " Refresh the setting before retrying.");
    } finally { setBusy(false); }
  }
  return <details className="youtube-admin-setting"><summary>Saved YouTube settings</summary><p>Once signed in as Admin, open the Listener app (without signing out) to save or remove Admin cloud videos directly in the Listener app.</p>
    {value === null ? <button type="button" className="admin-secondary" disabled={busy} onClick={() => void request()}>{busy ? "Checking…" : "Load / refresh Saved YouTube setting"}</button> : <label><input type="checkbox" checked={value} disabled={busy} onChange={e => void request(e.target.checked)} /> Show Saved YouTube tab</label>}
    {message && <p role="status">{message}</p>}
  </details>;
}
