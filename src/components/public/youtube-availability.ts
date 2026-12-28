"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import type { YoutubeAvailability } from "@/lib/youtube-link";
const unavailable: YoutubeAvailability = { visible: false, available: false };
const initial: YoutubeAvailability = { ...unavailable, checking: true };
const SESSION_KEY = "pod_youtube_availability_v1";

function readSessionStatus(): YoutubeAvailability | null {
  try {
    const raw = window.sessionStorage.getItem(SESSION_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<YoutubeAvailability> | null;
    if (
      !parsed ||
      typeof parsed.visible !== "boolean" ||
      typeof parsed.available !== "boolean"
    ) {
      return null;
    }
    return {
      visible: parsed.visible,
      available: parsed.available,
      ...(typeof parsed.contact === "string" ? { contact: parsed.contact } : {}),
    };
  } catch {
    return null;
  }
}

function writeSessionStatus(next: YoutubeAvailability) {
  try {
    window.sessionStorage.setItem(
      SESSION_KEY,
      JSON.stringify({
        visible: next.visible,
        available: next.available,
        ...(next.contact ? { contact: next.contact } : {}),
      }),
    );
  } catch {
    // Ignore storage errors (private mode, quota, disabled storage).
  }
}

function sameStatus(a: YoutubeAvailability, b: YoutubeAvailability) {
  return (
    a.visible === b.visible &&
    a.available === b.available &&
    Boolean(a.checking) === Boolean(b.checking) &&
    Boolean(a.connectionError) === Boolean(b.connectionError) &&
    a.contact === b.contact
  );
}

export function useYoutubeAvailability(enabled: boolean, interval = 0, onUnavailable?: () => void) {
  const [status, setStatus] = useState<YoutubeAvailability>(initial);
  const refreshRef = useRef<() => void>(() => {});
  const refresh = useCallback(() => refreshRef.current(), []);
  useEffect(() => {
    if (!enabled) return;
    let alive = true, controller: AbortController | null = null;
    let lastVisible: boolean | undefined = readSessionStatus()?.visible;
    const check = async (force = false) => {
      if (document.visibilityState !== "visible" || (controller && !force)) return;
      controller?.abort();
      const current = new AbortController();
      controller = current;
      const timeout = window.setTimeout(() => current.abort(), 18_000);
      const interrupted = () => {
        if (!alive || controller !== current) return;
        onUnavailable?.();
        // Preserve a known visible tab on temporary transport errors, but
        // stop and disallow playback until the server confirms access again.
        setStatus((prev) => {
          const next: YoutubeAvailability = {
            visible: lastVisible ?? true,
            available: false,
            checking: false,
            connectionError: true,
          };
          return sameStatus(prev, next) ? prev : next;
        });
      };
      try {
        const response = await fetch("/api/youtube", { cache: "no-store", signal: current.signal, credentials: "omit" });
        const value = await response.json();
        if (!alive || controller !== current) return;
        if (!response.ok || typeof value.visible !== "boolean" || typeof value.available !== "boolean") { interrupted(); return; }
        lastVisible = value.visible;
        if (!value.visible || !value.available) onUnavailable?.();
        const next: YoutubeAvailability = value.visible
          ? {
              visible: true,
              available: value.available,
              checking: false,
              ...(typeof value.contact === "string" ? { contact: value.contact } : {}),
            }
          : { ...unavailable, checking: false };
        writeSessionStatus(next);
        setStatus((prev) => (sameStatus(prev, next) ? prev : next));
      } catch { interrupted(); }
      finally { window.clearTimeout(timeout); if (controller === current) controller = null; }
    };
    refreshRef.current = () => { setStatus((previous) => ({ ...previous, checking: true })); void check(true); };
    const checkVisible = () => { if (document.visibilityState === "visible") void check(true); };
    const timer = interval > 0 ? window.setInterval(() => void check(), interval) : undefined;
    document.addEventListener("visibilitychange", checkVisible);
    void check();
    return () => {
      alive = false;
      controller?.abort();
      refreshRef.current = () => {};
      if (timer !== undefined) window.clearInterval(timer);
      document.removeEventListener("visibilitychange", checkVisible);
    };
  }, [enabled, interval, onUnavailable]);
  return { ...(enabled ? status : unavailable), refresh };
}
