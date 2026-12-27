"use client";

import { useEffect, useMemo, useRef } from "react";
import { ChevronDown, Clock3, Download, Headphones, Pause, Play, Repeat2, RotateCcw, RotateCw, SkipBack, SkipForward, ThumbsDown, ThumbsUp, X } from "lucide-react";
import { SPEEDS, usePlayer, usePlayerProgress } from "@/components/player/player-provider";
import { CoverArt } from "@/components/public/cover-art";
import { displayEpisodeDescription, formatTime } from "@/lib/format";
import { usePlaybackScrub } from "./use-playback-scrub";
import { displayRemainingTime, queueNavigation } from "./playback-controls";
import { CopyLink, useMinimizeSwipe } from "./watch-ui";
import { makeEpisodePodLink } from "@/lib/episode-pod-link";

export function NowPlaying() {
  const player = usePlayer();
  const progress = usePlayerProgress();
  const duration = progress.duration || player.current?.duration || 0;
  const scrub = usePlaybackScrub(player.current ? player.current.id + ':' + player.current.audioUrl : undefined, progress.currentTime, duration, player.seek);
  const playRequested = player.playing || player.loading;
  const queue = player.queue, currentId = player.current?.id;
  const { canPrevious, canNext } = useMemo(() => queueNavigation(queue, currentId), [queue, currentId]);
  const dialogRef = useRef<HTMLDialogElement>(null);
  const isOpen = player.expanded && Boolean(player.current);
  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog || !isOpen) return;
    dialog.showModal();
    return () => dialog.close();
  }, [isOpen]);
  const swipe = useMinimizeSwipe(closePlayer, isOpen);
  if (!isOpen || !player.current) return null;
  function closePlayer() {
    dialogRef.current?.close();
    player.toggleExpanded();
  }
  const reaction = player.states[player.current.id]?.reaction;
  const description=displayEpisodeDescription(player.current.title,player.current.description);
  const downloaded = player.downloads.some((item) => item.episodeId === player.current?.id && item.audioUrl === player.current?.audioUrl);
  const shareUrl = player.current.playlistId ? makeEpisodePodLink(player.current.id) : null;
  const index = queue.findIndex(item => item.id === currentId);
  const upNext = index >= 0 ? queue.slice(index + 1) : [];
  return (
    <dialog ref={dialogRef} className="now-playing pod-audio-now" data-playing={player.playing} aria-label="Now Playing" aria-modal="true" onCancel={(event) => { event.preventDefault(); closePlayer(); }}>
      <header {...swipe}>
        <button onClick={closePlayer} aria-label="Close Now Playing"><ChevronDown /></button>
        <span>Now Playing</span>
        <Headphones aria-hidden="true" />
      </header>
      <div className="now-playing-body">
        <div className="pod-audio-stage" role="img" aria-label={player.current.title + " audio artwork"}><CoverArt src={player.current.coverUrl} title={player.current.title} size="hero" decorative /><span className="pod-stage-label"><Headphones aria-hidden="true" size={14}/> Audio</span></div>
        <div className="pod-audio-details">
        <div className="now-playing-copy"><h2>{player.current.title}</h2><div className="pod-watch-meta">{player.current.playlistTitle ? <span>{player.current.playlistTitle}</span> : null}<span>{formatTime(duration)} · Audio</span>{downloaded && player.canDownload(player.current) ? <span>Offline ready</span> : player.isOnlineOnly(player.current) ? <span>Online only</span> : null}</div></div>
        <div className="now-playing-tools" role="group" aria-label="Episode actions">
          <button className={reaction === "like" ? "active" : ""} aria-pressed={reaction === "like"} onClick={() => void player.react(player.current!.id, "like")}><ThumbsUp /> Like</button>
          <button className={reaction === "dislike" ? "active" : ""} aria-pressed={reaction === "dislike"} onClick={() => void player.react(player.current!.id, "dislike")}><ThumbsDown /> Not for me</button>
          <button className={player.repeat ? "active" : ""} aria-pressed={player.repeat} onClick={player.toggleRepeat}><Repeat2 /> Repeat</button>
          {(player.canDownload(player.current) || !!player.downloadProgress[player.current.id]) && (!downloaded && player.downloadProgress[player.current.id] ? <button onClick={() => player.cancelDownload(player.current!.id)}><X /> Cancel download</button> : <button title={downloaded ? undefined : "Download once to listen offline without streaming."} disabled={downloaded} onClick={() => void player.download(player.current!)}><Download /> {downloaded ? "Offline ready" : "Download"}</button>)}
          {shareUrl && <CopyLink key={shareUrl} url={shareUrl}/>}
        </div>
        {player.downloadErrors[player.current.id] ? <p className="episode-download-error" role="status">{player.downloadErrors[player.current.id]}</p> : null}
        {player.playbackError ? <p className="episode-download-error" role="status">{player.playbackError}</p> : null}
        <div className="full-progress">
          <p className="player-buffer-status" role="status">{player.loading && !player.playbackError ? "Buffering…" : ""}</p>
          <input type="range" min="0" {...scrub.inputProps} aria-label="Playback position" />
          <div><span aria-hidden="true">{formatTime(scrub.position)}</span><span aria-hidden="true">{displayRemainingTime(scrub.position, duration)}</span></div>
        </div>
        <div className="full-controls">
          <button onClick={() => { if (canPrevious) void player.previous(); }} aria-label="Previous episode" aria-disabled={!canPrevious || undefined}><SkipBack /></button>
          <button onClick={() => player.skip(-10)} aria-label="Rewind 10 seconds"><RotateCcw /><small aria-hidden="true">10</small></button>
          <button className="primary-control" onClick={() => void player.togglePlay()} aria-label={playRequested ? "Pause" : "Play"}>{playRequested ? <Pause /> : <Play />}</button>
          <button onClick={() => player.skip(10)} aria-label="Forward 10 seconds"><RotateCw /><small aria-hidden="true">10</small></button>
          <button onClick={() => { if (canNext) void player.next(); }} aria-label="Next episode" aria-disabled={!canNext || undefined}><SkipForward /></button>
        </div>
        <div className="player-options">
          <label>Speed<select value={player.speed} onChange={(event) => player.setSpeed(Number(event.target.value))}>{SPEEDS.map((value) => <option key={value} value={value}>{value}x</option>)}</select></label>
          <label><Clock3 /> Sleep<select aria-label="Sleep timer" value={player.sleepTimer ?? ""} onChange={(event) => player.setSleepTimer(event.target.value ? Number(event.target.value) : null)}><option value="">Off</option><option value="15">15 min</option><option value="30">30 min</option><option value="60">60 min</option></select></label>
        </div>
        {description ? <details className="pod-audio-description"><summary>Description</summary><p>{description}</p></details> : null}
        </div>
        <section className="pod-up-next" aria-label="Up next">
          <div className="pod-up-next-heading"><h3>Up Next</h3>{upNext.length ? <span>{upNext.length} episode{upNext.length === 1 ? "" : "s"}</span> : null}</div>
          {upNext.length ? upNext.map(episode => <button key={episode.id} type="button" className="pod-queue-row" onClick={() => void player.playEpisode(episode, queue)} aria-label={"Play next " + episode.title}>
            <div className="pod-next-thumbnail"><CoverArt src={episode.coverUrl} title={episode.title} size="card" decorative /><small>{formatTime(episode.duration)}</small></div>
            <span><strong>{episode.title}</strong><small>{episode.playlistTitle || "Audio episode"}</small></span><Play size={18} aria-hidden="true"/>
          </button>) : <p>No more episodes in this queue.</p>}
        </section>
      </div>
    </dialog>
  );
}




