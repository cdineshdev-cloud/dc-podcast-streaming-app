"use client";

import { useId, useMemo, useRef } from "react";
import { ChevronUp, Pause, Play, RotateCcw, RotateCw, SkipBack, SkipForward, Volume2, VolumeX, X, Headphones } from "lucide-react";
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
  const scrub = usePlaybackScrub(player.current ? player.current.id + ':' + player.current.audioUrl : undefined, progress.currentTime, duration, player.seek);
  const playRequested = player.playing || player.loading;
  const queue = player.queue, currentId = player.current?.id;
  const { canPrevious, canNext } = useMemo(() => queueNavigation(queue, currentId), [queue, currentId]);
  // Mute is temporary, not a volume reset. Keep a safe session-local
  // fallback if the listener opens the app with a saved volume of zero.
  const lastAudibleVolume = useRef(0.5);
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
  if (!player.current) return null;
  return (
    <section className="mini-player pod-audio-mini" aria-label="Audio player">
      <div className="pod-audio-mini-stage" aria-hidden="true"><CoverArt src={player.current.coverUrl} title={player.current.title} size="hero" decorative /><span><Headphones size={13}/> Audio</span></div>
      <div className="pod-audio-mini-heading">
      <button className="now-playing-summary" onClick={player.toggleExpanded} aria-label="Open Now Playing" aria-describedby={summaryDescriptionId} aria-haspopup="dialog">
        <span id={summaryDescriptionId}><strong>{player.current.title}</strong>{player.playbackError ? <small role="status">Playback unavailable. Tap Play to retry.</small> : player.loading ? <small role="status">Buffering…</small> : player.current.description.trim() !== player.current.title.trim() ? <small>{player.current.description}</small> : null}</span>
        <ChevronUp aria-hidden="true" />
      </button>
      <button className="pod-audio-mini-close" onClick={player.dismiss} aria-label="Close audio player"><X aria-hidden="true"/></button>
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
          <input type="range" min="0" {...scrub.inputProps} aria-label="Playback position" />
          <span aria-hidden="true">{displayRemainingTime(scrub.position, duration)}</span>
        </div>
      </div>
      <div className="volume-control">
        <button onClick={toggleMute} aria-label={player.volume ? "Mute" : "Unmute"}>{player.volume ? <Volume2 /> : <VolumeX />}</button>
        <input type="range" min="0" max="1" step="0.05" value={player.volume} onChange={(event) => changeVolume(Number(event.target.value))} aria-label="Volume" aria-valuetext={Math.round(player.volume * 100) + "%"} />
      </div>
    <PlaybackStrip elapsed={progress.currentTime} duration={duration}/>
    </section>
  );
}

