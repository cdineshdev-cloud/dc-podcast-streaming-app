"use client";
import { useEffect, useState } from "react";
import type { YoutubeAvailability } from "@/lib/youtube-link";
const unavailable: YoutubeAvailability = { visible: false, available: false };
export function useYoutubeAvailability(enabled: boolean, interval = 120_000, onUnavailable?: () => void) {
  const [status, setStatus] = useState<YoutubeAvailability | null>(null);
  useEffect(() => {
    if (!enabled) return;
    let alive = true, controller: AbortController | null = null;
    const check = async () => {
      if (document.visibilityState !== "visible") return;
      controller?.abort();
      const current = new AbortController();
      controller = current;
      const timeout = window.setTimeout(() => current.abort(), 8000);
      try {
        const response = await fetch("/api/youtube", { cache: "no-store", signal: current.signal, credentials: "omit" });
        const value = await response.json();
        if (alive && controller === current) {
          if (!response.ok || value.visible !== true || value.available !== true) onUnavailable?.();
          setStatus(response.ok && value.visible === true ? { visible: true, available: value.available === true, ...(typeof value.contact === "string" ? { contact: value.contact } : {}) } : unavailable);
        }
      } catch { if (alive && controller === current) { onUnavailable?.(); setStatus(unavailable); } }
      finally { window.clearTimeout(timeout); }
    };
    const timer = window.setInterval(() => void check(), interval);
    document.addEventListener("visibilitychange", check);
    void check();
    return () => { alive = false; controller?.abort(); window.clearInterval(timer); document.removeEventListener("visibilitychange", check); };
  }, [enabled, interval, onUnavailable]);
  // Initial status is unknown until the server responds; never grant access while checking.
  return { ...(enabled && status ? status : unavailable), checking: enabled && status === null };
}
