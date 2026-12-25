"use client";

import { useRef, useState, type ChangeEvent, type PointerEvent, type CSSProperties } from "react";
import { hasKnownDuration, playbackPositionText } from "./playback-controls";

export function usePlaybackScrub(track: string | undefined, time: number, duration: number, seek: (seconds: number) => void) {
  const drag = useRef<{ track: string | undefined; pointer: number; target: number | null } | null>(null);
  const [preview, setPreview] = useState<{ track: string | undefined; time: number } | null>(null);
  function finish(event: PointerEvent<HTMLInputElement>, commit: boolean) {
    const active = drag.current;
    if (!active || active.pointer !== event.pointerId) return;
    drag.current = null;
    setPreview(null);
    if (commit && active.track === track && active.target !== null) seek(active.target);
  }
  function onPointerDown(event: PointerEvent<HTMLInputElement>) {
    if (!event.isPrimary || event.button !== 0) return;
    drag.current = { track, pointer: event.pointerId, target: null };
    event.currentTarget.setPointerCapture(event.pointerId);
  }
  function onChange(event: ChangeEvent<HTMLInputElement>) {
    const target = event.currentTarget.valueAsNumber;
    if (!Number.isFinite(target)) return;
    if (drag.current?.track === track && drag.current) {
      drag.current.target = target;
      setPreview({ track, time: target });
    } else seek(target);
  }
  const max = hasKnownDuration(duration) ? duration : 1;
  const rawPosition = preview && preview.track === track ? preview.time : time;
  const position = Math.min(Math.max(0, Number.isFinite(rawPosition) ? rawPosition : 0), max);
  // Presentation follows the exact existing scrub preview/committed value.
  // Unknown duration exposes no invented progress; the native range stays.
  const progressPercent = hasKnownDuration(duration) ? position / max * 100 : 0;
  const style = { "--pod-range-progress": `${progressPercent}%` } as CSSProperties;
  return { position, inputProps: {
    value: position, max, style, "aria-valuetext": playbackPositionText(position, duration), onChange, onPointerDown,
    onPointerUp: (event: PointerEvent<HTMLInputElement>) => finish(event, true),
    onPointerCancel: (event: PointerEvent<HTMLInputElement>) => finish(event, false),
    onLostPointerCapture: (event: PointerEvent<HTMLInputElement>) => finish(event, false),
  } };
}
