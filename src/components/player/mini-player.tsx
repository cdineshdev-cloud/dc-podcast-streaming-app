"use client";

import { useCallback, useEffect, useId, useRef, useState, type PointerEvent } from "react";
import { Maximize2, Pause, Play, RotateCcw, RotateCw, Volume2, VolumeX, X } from "lucide-react";
import { usePlayer, usePlayerProgress } from "@/components/player/player-provider";
import { CoverArt } from "@/components/public/cover-art";
import { formatTime } from "@/lib/format";
import { usePlaybackScrub } from "./use-playback-scrub";
import { displayRemainingTime } from "./playback-controls";
import { PlaybackStrip } from "./watch-ui";

const DEFAULT_WIDTH = 224;
const MIN_WIDTH = 180;
const MAX_WIDTH = 380;
const PRESET_WIDTHS = [224, 264, 328] as const;

export function MiniPlayer() {
  const player = usePlayer();
  const summaryDescriptionId = useId();
  const progress = usePlayerProgress();
  const duration = progress.duration || player.current?.duration || 0;
  const scrub = usePlaybackScrub(player.current ? player.current.id + ":" + player.current.audioUrl : undefined, progress.currentTime, duration, player.seek);
  const playRequested = player.playing || player.loading;
  const lastAudibleVolume = useRef(0.5);
  const sectionRef = useRef<HTMLElement>(null);
  const [offset, setOffset] = useState({ x: 0, y: 0 });
  const offsetRef = useRef({ x: 0, y: 0 });
  const [width, setWidth] = useState(DEFAULT_WIDTH);
  const widthRef = useRef(DEFAULT_WIDTH);
  const [dragging, setDragging] = useState(false);
  const [resizing, setResizing] = useState(false);
  const dragRef = useRef<{ startX: number; startY: number; origX: number; origY: number; minX: number; maxX: number; minY: number; maxY: number } | null>(null);
  const resizeRef = useRef<{ startX: number; startWidth: number; moved: boolean } | null>(null);

  const clampWidth = useCallback((candidate: number) => {
    const viewportCap = typeof window !== "undefined" ? Math.max(MIN_WIDTH, window.innerWidth - 24) : MAX_WIDTH;
    return Math.round(Math.min(Math.min(MAX_WIDTH, viewportCap), Math.max(MIN_WIDTH, candidate)));
  }, []);

  const clampToViewport = useCallback((candidate: { x: number; y: number }) => {
    const el = sectionRef.current;
    if (!el) return candidate;
    const box = el.getBoundingClientRect();
    const margin = 12;
    const baseLeft = box.left - offsetRef.current.x;
    const baseTop = box.top - offsetRef.current.y;
    const minX = margin - baseLeft;
    const maxX = Math.max(minX, window.innerWidth - margin - (baseLeft + box.width));
    const minY = margin - baseTop;
    const maxY = Math.max(minY, window.innerHeight - margin - (baseTop + box.height));
    return {
      x: Math.round(Math.min(maxX, Math.max(minX, candidate.x))),
      y: Math.round(Math.min(maxY, Math.max(minY, candidate.y))),
    };
  }, []);

  useEffect(() => {
    offsetRef.current = offset;
  }, [offset]);

  useEffect(() => {
    widthRef.current = width;
  }, [width]);

  useEffect(() => {
    const reclamp = () => {
      setWidth((prev) => clampWidth(prev));
      setOffset((prev) => {
        if (!prev.x && !prev.y) return prev;
        const clamped = clampToViewport(prev);
        return clamped.x === prev.x && clamped.y === prev.y ? prev : clamped;
      });
    };
    window.addEventListener("resize", reclamp);
    const el = sectionRef.current;
    const observer = typeof ResizeObserver !== "undefined" && el ? new ResizeObserver(reclamp) : null;
    if (el && observer) observer.observe(el);
    return () => {
      window.removeEventListener("resize", reclamp);
      observer?.disconnect();
    };
  }, [clampToViewport, clampWidth, player.current?.id]);

  function toggleMute() {
    if (player.volume > 0) {
      lastAudibleVolume.current = player.volume;
      player.setVolume(0);
    } else player.setVolume(lastAudibleVolume.current);
  }

  function onDragStart(event: PointerEvent<HTMLElement>) {
    const target = event.target as HTMLElement | null;
    if (target?.closest("button, input, a")) return;
    if (event.button !== 0 && event.pointerType === "mouse") return;
    event.preventDefault();
    const box = sectionRef.current?.getBoundingClientRect();
    if (!box) return;
    const margin = 12;
    const baseLeft = box.left - offsetRef.current.x;
    const baseTop = box.top - offsetRef.current.y;
    const minX = margin - baseLeft;
    const maxX = Math.max(minX, window.innerWidth - margin - (baseLeft + box.width));
    const minY = margin - baseTop;
    const maxY = Math.max(minY, window.innerHeight - margin - (baseTop + box.height));
    dragRef.current = {
      startX: event.clientX,
      startY: event.clientY,
      origX: offsetRef.current.x,
      origY: offsetRef.current.y,
      minX,
      maxX,
      minY,
      maxY,
    };
    event.currentTarget.setPointerCapture(event.pointerId);
    setDragging(true);
  }
  function onDragMove(event: PointerEvent<HTMLElement>) {
    const d = dragRef.current;
    if (!d) return;
    const nextX = Math.min(d.maxX, Math.max(d.minX, d.origX + (event.clientX - d.startX)));
    const nextY = Math.min(d.maxY, Math.max(d.minY, d.origY + (event.clientY - d.startY)));
    setOffset({ x: Math.round(nextX), y: Math.round(nextY) });
  }
  function onDragEnd(event: PointerEvent<HTMLElement>) {
    if (!dragRef.current) return;
    dragRef.current = null;
    if (event.currentTarget.hasPointerCapture(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId);
    }
    setDragging(false);
    setOffset((prev) => clampToViewport(prev));
  }

  function onResizeStart(event: PointerEvent<HTMLButtonElement>) {
    event.stopPropagation();
    if (event.button !== 0 && event.pointerType === "mouse") return;
    event.preventDefault();
    resizeRef.current = { startX: event.clientX, startWidth: widthRef.current, moved: false };
    event.currentTarget.setPointerCapture(event.pointerId);
    setResizing(true);
  }
  function onResizeMove(event: PointerEvent<HTMLButtonElement>) {
    const r = resizeRef.current;
    if (!r) return;
    const dx = r.startX - event.clientX;
    if (Math.abs(dx) > 4) r.moved = true;
    setWidth(clampWidth(r.startWidth + dx));
  }
  function onResizeEnd(event: PointerEvent<HTMLButtonElement>) {
    const r = resizeRef.current;
    if (!r) return;
    resizeRef.current = null;
    if (event.currentTarget.hasPointerCapture(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId);
    }
    setResizing(false);
    if (!r.moved) {
      const nextPreset = PRESET_WIDTHS.find((preset) => preset > widthRef.current + 8) ?? PRESET_WIDTHS[0];
      setWidth(clampWidth(nextPreset));
    }
    setOffset((prev) => clampToViewport(prev));
  }

  if (!player.current) return null;
  const seekPercent = duration > 0 ? Math.min(100, Math.max(0, (scrub.position / duration) * 100)) : 0;
  const tier = width >= 292 ? 3 : width >= 236 ? 2 : 1;
  const iconSize = tier === 3 ? 16 : tier === 2 ? 17 : 19;

  return (
    <section
      ref={sectionRef}
      className={`mini-player pod-audio-mini pod-mac-pip${dragging ? " is-dragging" : ""}${resizing ? " is-resizing" : ""}`}
      data-pip-tier={tier}
      style={{
        width: `${width}px`,
        ...(offset.x || offset.y ? { transform: `translate3d(${offset.x}px, ${offset.y}px, 0)` } : {}),
      }}
      onDragStart={(event) => event.preventDefault()}
      onPointerDown={onDragStart}
      onPointerMove={onDragMove}
      onPointerUp={onDragEnd}
      onPointerCancel={onDragEnd}
      onDoubleClick={(event) => {
        const target = event.target as HTMLElement | null;
        if (target?.closest("button, input, a")) return;
        setOffset({ x: 0, y: 0 });
      }}
      aria-label="Audio player"
    >
      <div className="pod-mac-pip-topbar">
        <button
          type="button"
          className="pod-mac-pip-resize"
          onPointerDown={onResizeStart}
          onPointerMove={onResizeMove}
          onPointerUp={onResizeEnd}
          onPointerCancel={onResizeEnd}
          onKeyDown={(event) => {
            if (event.key === "Enter" || event.key === " ") {
              event.preventDefault();
              const nextPreset = PRESET_WIDTHS.find((preset) => preset > widthRef.current + 8) ?? PRESET_WIDTHS[0];
              setWidth(clampWidth(nextPreset));
            }
          }}
          aria-label="Resize mini player"
          title="Drag or tap to resize"
        >
          <span aria-hidden="true" />
        </button>
        <div className="pod-mac-pip-grip" title="Drag to move (double-click to reset)" aria-hidden="true">
          <span />
        </div>
      </div>

      <div className="pod-audio-mini-stage pod-mac-pip-stage" aria-hidden="true">
        <CoverArt src={player.current.coverUrl} title={player.current.title} size="hero" decorative />
      </div>

      <div className="pod-mac-pip-dock">
        <div className="player-progress pod-mac-pip-progress">
          <span aria-hidden="true">{formatTime(scrub.position)}</span>
          <input
            type="range"
            min="0"
            {...scrub.inputProps}
            className={`apple-slider pod-2027-slider${player.loading && !player.playbackError ? " is-loading" : ""}`}
            style={{ ...scrub.inputProps.style, ["--apple-slider-pct" as string]: `${seekPercent}%` }}
            aria-label="Playback position"
          />
          <span aria-hidden="true">{displayRemainingTime(scrub.position, duration)}</span>
        </div>

        <div className="pod-mac-pip-icons">
          {tier >= 3 ? (
            <button onClick={() => player.skip(-10)} aria-label="Rewind 10 seconds">
              <RotateCcw size={iconSize} strokeWidth={1.65} />
              <small aria-hidden="true">10</small>
            </button>
          ) : null}

          <button className="primary-control" onClick={() => void player.togglePlay()} aria-label={playRequested ? "Pause" : "Play"}>
            {playRequested ? <Pause size={iconSize + 1} strokeWidth={1.75} /> : <Play size={iconSize + 1} strokeWidth={1.75} />}
          </button>

          {tier >= 3 ? (
            <button onClick={() => player.skip(10)} aria-label="Forward 10 seconds">
              <RotateCw size={iconSize} strokeWidth={1.65} />
              <small aria-hidden="true">10</small>
            </button>
          ) : null}

          <button
            className="now-playing-summary pod-mac-pip-expand"
            onClick={player.toggleExpanded}
            aria-label="Open Now Playing"
            aria-describedby={summaryDescriptionId}
            aria-haspopup="dialog"
          >
            <Maximize2 size={iconSize - 1} strokeWidth={1.65} aria-hidden="true" />
            <span id={summaryDescriptionId} className="sr-only">
              {player.current.title}
              {player.playbackError ? " Playback unavailable. Tap Play to retry." : player.loading ? " Buffering…" : player.current.description.trim() !== player.current.title.trim() ? ` ${player.current.description}` : ""}
            </span>
          </button>

          {tier >= 2 ? (
            <button onClick={toggleMute} aria-label={player.volume ? "Mute" : "Unmute"}>
              {player.volume ? <Volume2 size={iconSize} strokeWidth={1.65} /> : <VolumeX size={iconSize} strokeWidth={1.65} />}
            </button>
          ) : null}

          <button onClick={player.dismiss} aria-label="Close audio player">
            <X size={iconSize} strokeWidth={1.65} aria-hidden="true" />
          </button>
        </div>
      </div>

      <PlaybackStrip elapsed={progress.currentTime} duration={duration} />
    </section>
  );
}
