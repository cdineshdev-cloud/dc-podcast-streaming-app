"use client";
import { useState } from "react";
export function YoutubeVisibilitySetting() {
  const [value, setValue] = useState<boolean | null>(null), [busy, setBusy] = useState(false), [message, setMessage] = useState("");
  async function request(next?: boolean) {
    if (busy) return;
    setBusy(true); setMessage("");
    try {
      const response = await fetch("/api/admin/youtube-visibility", { ...(next === undefined ? {} : { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ visible: next }) }), cache: "no-store", signal: AbortSignal.timeout(15_000) });
      const data = await response.json();
      if (!response.ok || typeof data.visible !== "boolean" || (next !== undefined && data.visible !== next)) throw Error(response.status === 401 ? "Admin session expired. Sign in again." : "Could not confirm the setting.");
      setValue(data.visible); setMessage(next === undefined ? "" : data.visible ? "YouTube tab is visible." : "YouTube tab is hidden.");
    } catch (error) {
      // A timed-out write might have completed. Don't retry automatically, and
      // don't leave an old checkbox misleadingly presented as verified.
      setValue(null); setMessage((error instanceof Error ? error.message : "Setting unavailable.") + " Refresh the setting before retrying.");
    } finally { setBusy(false); }
  }
  return <details className="youtube-admin-setting"><summary>Listener settings</summary><p>Show YouTube tab to public listeners. Default off. Search and embedding also require the configured YouTube Data API and privacy contact.</p>
    {value === null ? <button type="button" className="admin-secondary" disabled={busy} onClick={() => void request()}>{busy ? "Checking…" : "Load / refresh YouTube setting"}</button> : <label><input type="checkbox" checked={value} disabled={busy} onChange={e => void request(e.target.checked)} /> Show YouTube tab</label>}
    {message && <p role="status">{message}</p>}
  </details>;
}
