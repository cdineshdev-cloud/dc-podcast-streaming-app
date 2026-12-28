"use client";

import { useId, useMemo, useRef, useState, type PointerEvent } from "react";
import { ChevronUp, Headphones, Minimize2, Music, Pause, Play, RotateCcw, RotateCw, SkipBack, SkipForward, Volume2, VolumeX, X } from "lucide-react";
import { usePlayer, usePlayerProgress } from "@/components/player/player-provider";
import { CoverArt } from "@/components/public/cover-art";
import { formatTime } from "@/lib/format";
import { usePlaybackScrub } from "./use-playback-scrub";
import { displayRemainingTime, queueNavigation } from "./playback-controls";
import { PlaybackStrip } from "./watch-ui";

export function MiniPlayer() {
  const player = usePlayer();
  const summaryDescriptionId = useId();
  const progress = usePlayerProgress();
  const duration = progress.duration || player.current?.duration || 0;
  const scrub = usePlaybackScrub(player.current ? player.current.id + ":" + player.current.audioUrl : undefined, progress.currentTime, duration, player.seek);
  const playRequested = player.playing || player.loading;
  const queue = player.queue, currentId = player.current?.id;
  const { canPrevious, canNext } = useMemo(() => queueNavigation(queue, currentId), [queue, currentId]);
  const lastAudibleVolume = useRef(0.5);
  const sectionRef = useRef<HTMLElement>(null);
  const [offset, setOffset] = useState({ x: 0, y: 0 });
  const [dragging, setDragging] = useState(false);
  const [circleMode, setCircleMode] = useState(false);
  const dragRef = useRef<{ startX: number; startY: number; origX: number; origY: number; minX: number; maxX: number; minY: number; maxY: number; moved: boolean } | null>(null);

  function changeVolume(value: number) {
    if (value > 0) lastAudibleVolume.current = value;
    else if (player.volume > 0) lastAudibleVolume.current = player.volume;
    player.setVolume(value);
  }
  function toggleMute() {
    if (player.volume > 0) {
      lastAudibleVolume.current = player.volume;
      player.setVolume(0);
    } else player.setVolume(lastAudibleVolume.current);
  }
  function onDragStart(event: PointerEvent<HTMLElement>) {
    if (event.button !== 0 && event.pointerType === "mouse") return;
    const box = sectionRef.current?.getBoundingClientRect();
    if (!box) return;
    const margin = 12;
    const baseLeft = box.left - offset.x;
    const baseTop = box.top - offset.y;
    dragRef.current = {
      startX: event.clientX,
      startY: event.clientY,
      origX: offset.x,
      origY: offset.y,
      minX: margin - baseLeft,
      maxX: window.innerWidth - margin - (baseLeft + box.width),
      minY: margin - baseTop,
      maxY: window.innerHeight - margin - (baseTop + box.height),
      moved: false,
    };
    event.currentTarget.setPointerCapture(event.pointerId);
    setDragging(true);
  }
  function onDragMove(event: PointerEvent<HTMLElement>) {
    const d = dragRef.current;
    if (!d) return;
    const dx = event.clientX - d.startX;
    const dy = event.clientY - d.startY;
    if (Math.abs(dx) > 4 || Math.abs(dy) > 4) d.moved = true;
    const nextX = Math.min(d.maxX, Math.max(d.minX, d.origX + dx));
    const nextY = Math.min(d.maxY, Math.max(d.minY, d.origY + dy));
    setOffset({ x: Math.round(nextX), y: Math.round(nextY) });
  }
  function onDragEnd(event: PointerEvent<HTMLElement>, expandOnTap = false) {
    const d = dragRef.current;
    if (!d) return;
    const wasTap = !d.moved;
    dragRef.current = null;
    if (event.currentTarget.hasPointerCapture(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId);
    }
    setDragging(false);
    if (expandOnTap && wasTap) setCircleMode(false);
  }

  if (!player.current) return null;
  const seekPercent = duration > 0 ? Math.min(100, Math.max(0, (scrub.position / duration) * 100)) : 0;
  const volumePercent = Math.min(100, Math.max(0, player.volume * 100));
  const ringCircumference = 163.36;

  if (circleMode) {
    return (
      <section
        ref={sectionRef}
        className={`mini-player pod-circle-island${playRequested ? " is-playing" : ""}${dragging ? " is-dragging" : ""}`}
        style={offset.x || offset.y ? { transform: `translate3d(${offset.x}px, ${offset.y}px, 0)` } : undefined}
        aria-label="Audio player"
      >
        <button
          type="button"
          className="pod-circle-island-btn"
          onPointerDown={onDragStart}
          onPointerMove={onDragMove}
          onPointerUp={(e) => onDragEnd(e, true)}
          onPointerCancel={(e) => onDragEnd(e, false)}
          onDoubleClick={() => setOffset({ x: 0, y: 0 })}
          aria-label={`Expand audio player: ${player.current.title}`}
          title="Tap to expand player · Drag to move"
        >
          <svg viewBox="0 0 60 60" className="pod-circle-island-svg" aria-hidden="true">
            <circle className="pod-circle-island-track" cx="30" cy="30" r="26" />
            <circle
              className="pod-circle-island-fill"
              cx="30"
              cy="30"
              r="26"
              strokeDasharray={ringCircumference}
              strokeDashoffset={ringCircumference * (1 - seekPercent / 100)}
            />
          </svg>
          <span className="pod-circle-island-icon" aria-hidden="true"><Music size={22} /></span>
        </button>
      </section>
    );
  }

  return (
    <section
      ref={sectionRef}
      className={`mini-player pod-audio-mini${dragging ? " is-dragging" : ""}`}
      style={offset.x || offset.y ? { transform: `translate3d(${offset.x}px, ${offset.y}px, 0)` } : undefined}
      aria-label="Audio player"
    >
      <div
        className="pod-audio-mini-stage"
        onPointerDown={onDragStart}
        onPointerMove={onDragMove}
        onPointerUp={(e) => onDragEnd(e, false)}
        onPointerCancel={(e) => onDragEnd(e, false)}
        onDoubleClick={() => setOffset({ x: 0, y: 0 })}
        title="Drag to move player (double-click to reset)"
        aria-hidden="true"
      >
        <CoverArt src={player.current.coverUrl} title={player.current.title} size="hero" decorative />
        <span><Headphones size={13} /> Audio</span>
      </div>
      <div className="pod-audio-mini-heading">
        <button className="now-playing-summary" onClick={player.toggleExpanded} aria-label="Open Now Playing" aria-describedby={summaryDescriptionId} aria-haspopup="dialog">
          <span id={summaryDescriptionId}><strong>{player.current.title}</strong>{player.playbackError ? <small role="status">Playback unavailable. Tap Play to retry.</small> : player.loading ? <small role="status">Buffering…</small> : player.current.description.trim() !== player.current.title.trim() ? <small>{player.current.description}</small> : null}</span>
          <ChevronUp aria-hidden="true" />
        </button>
        <button className="pod-audio-mini-circle" onClick={() => setCircleMode(true)} aria-label="Minimize to Circle Island" title="Minimize to Circle Island"><Minimize2 size={15} aria-hidden="true" /></button>
        <button className="pod-audio-mini-close" onClick={player.dismiss} aria-label="Close audio player"><X aria-hidden="true" /></button>
      </div>
      <div className="player-center">
        <div className="player-controls">
          <button onClick={() => { if (canPrevious) void player.previous(); }} aria-label="Previous episode" aria-disabled={!canPrevious || undefined}><SkipBack /></button>
          <button onClick={() => player.skip(-10)} aria-label="Rewind 10 seconds"><RotateCcw /><small>10</small></button>
          <button className="primary-control" onClick={() => void player.togglePlay()} aria-label={playRequested ? "Pause" : "Play"}>{playRequested ? <Pause /> : <Play />}</button>
          <button onClick={() => player.skip(10)} aria-label="Forward 10 seconds"><RotateCw /><small>10</small></button>
          <button onClick={() => { if (canNext) void player.next(); }} aria-label="Next episode" aria-disabled={!canNext || undefined}><SkipForward /></button>
        </div>
        <div className="player-progress">
          <span aria-hidden="true">{formatTime(scrub.position)}</span>
          <input
            type="range"
            min="0"
            {...scrub.inputProps}
            className={`apple-slider${player.loading && !player.playbackError ? " is-loading" : ""}`}
            style={{ ...scrub.inputProps.style, ["--apple-slider-pct" as string]: `${seekPercent}%` }}
            aria-label="Playback position"
          />
          <span aria-hidden="true">{displayRemainingTime(scrub.position, duration)}</span>
        </div>
      </div>
      <div className="volume-control">
        <button onClick={toggleMute} aria-label={player.volume ? "Mute" : "Unmute"}>{player.volume ? <Volume2 /> : <VolumeX />}</button>
        <input
          type="range"
          min="0"
          max="1"
          step="0.05"
          value={player.volume}
          onChange={(event) => changeVolume(Number(event.target.value))}
          className="apple-slider"
          style={{ ["--apple-slider-pct" as string]: `${volumePercent}%` }}
          aria-label="Volume"
          aria-valuetext={Math.round(player.volume * 100) + "%"}
        />
      </div>
      <PlaybackStrip elapsed={progress.currentTime} duration={duration} />
    </section>
  );
}
