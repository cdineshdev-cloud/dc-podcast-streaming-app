"use client";

import { useState, type FormEvent } from "react";
import type { YoutubeResult } from "@/lib/youtube-link";

export function SavedYoutubeSetting() {
  const [loaded, setLoaded] = useState(false);
  const [value, setValue] = useState(false);
  const [items, setItems] = useState<YoutubeResult[]>([]);
  const [url, setUrl] = useState("");
  const [title, setTitle] = useState("");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");

  async function load() {
    setBusy(true);
    setMessage("");
    try {
      const res = await fetch("/api/admin/saved-youtube", { cache: "no-store" });
      const data = (await res.json().catch(() => null)) as {
        visible?: boolean;
        items?: YoutubeResult[];
        error?: string;
      } | null;
      if (!res.ok) {
        setMessage(data?.error || "Failed to load saved YouTube settings.");
        return;
      }
      setValue(Boolean(data?.visible));
      setItems(Array.isArray(data?.items) ? data.items : []);
      setLoaded(true);
    } catch {
      setMessage("Failed to load saved YouTube settings.");
    } finally {
      setBusy(false);
    }
  }

  async function toggleVisible(next: boolean) {
    setBusy(true);
    setMessage("");
    try {
      const res = await fetch("/api/admin/saved-youtube", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ visible: next }),
      });
      const data = (await res.json().catch(() => null)) as {
        visible?: boolean;
        error?: string;
      } | null;
      if (!res.ok) {
        setMessage(data?.error || "Failed to update visibility.");
        return;
      }
      setValue(Boolean(data?.visible));
      setMessage(data?.visible ? "Saved YouTube tab is now visible." : "Saved YouTube tab is now hidden.");
    } catch {
      setMessage("Failed to update visibility.");
    } finally {
      setBusy(false);
    }
  }

  async function addVideo(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const trimmedUrl = url.trim();
    if (!trimmedUrl) {
      setMessage("Paste a YouTube video link first.");
      return;
    }
    setBusy(true);
    setMessage("");
    try {
      const res = await fetch("/api/admin/saved-youtube", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "add",
          url: trimmedUrl,
          ...(title.trim() ? { title: title.trim() } : {}),
        }),
      });
      const data = (await res.json().catch(() => null)) as {
        items?: YoutubeResult[];
        error?: string;
      } | null;
      if (!res.ok) {
        setMessage(data?.error || "Failed to add video.");
        return;
      }
      setItems(Array.isArray(data?.items) ? data.items : []);
      setUrl("");
      setTitle("");
      setMessage("Video saved.");
    } catch {
      setMessage("Failed to add video.");
    } finally {
      setBusy(false);
    }
  }

  async function removeVideo(id: string) {
    setBusy(true);
    setMessage("");
    try {
      const res = await fetch("/api/admin/saved-youtube", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "remove", id }),
      });
      const data = (await res.json().catch(() => null)) as {
        items?: YoutubeResult[];
        error?: string;
      } | null;
      if (!res.ok) {
        setMessage(data?.error || "Failed to remove video.");
        return;
      }
      setItems(Array.isArray(data?.items) ? data.items : []);
      setMessage("Video removed.");
    } catch {
      setMessage("Failed to remove video.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <details className="youtube-admin-setting">
      <summary>Saved YouTube settings</summary>
      <div style={{ display: "grid", gap: "0.75rem", marginTop: "0.75rem" }}>
        <div>
          <button type="button" onClick={() => void load()} disabled={busy}>
            {loaded ? "Refresh" : "Load settings"}
          </button>
        </div>

        {loaded && (
          <>
            <label>
              <input
                type="checkbox"
                checked={value}
                disabled={busy}
                onChange={(e) => void toggleVisible(e.target.checked)}
              />{" "}
              Show Saved YouTube tab
            </label>

            <form onSubmit={(e) => void addVideo(e)} style={{ display: "flex", flexWrap: "wrap", gap: "0.5rem" }}>
              <input
                type="url"
                placeholder="https://www.youtube.com/watch?v=..."
                value={url}
                disabled={busy}
                onChange={(e) => setUrl(e.target.value)}
                required
              />
              <input
                type="text"
                placeholder="Optional title"
                value={title}
                disabled={busy}
                onChange={(e) => setTitle(e.target.value)}
              />
              <button type="submit" disabled={busy}>
                Add video
              </button>
            </form>

            {items.length === 0 ? (
              <p style={{ margin: 0 }}>No saved YouTube videos yet.</p>
            ) : (
              <ul style={{ display: "grid", gap: "0.5rem", listStyle: "none", margin: 0, padding: 0 }}>
                {items.map((item) => (
                  <li
                    key={item.id}
                    style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: "0.75rem" }}
                  >
                    <span>
                      <strong>{item.title}</strong> — {item.channel}
                    </span>
                    <button type="button" disabled={busy} onClick={() => void removeVideo(item.id)}>
                      Remove
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </>
        )}

        {message && <p style={{ margin: 0 }}>{message}</p>}
      </div>
    </details>
  );
}
