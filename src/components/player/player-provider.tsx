"use client";

import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import {
  downloadEpisode as saveDownload,
  getDownloads,
  getEpisodeState,
  getEpisodeStates,
  getPlayableUrl,
  getPreference,
  removeDownload as deleteDownload,
  saveProgress,
  setPreference,
  setReaction,
} from "@/lib/listener-store";
import type { DownloadRecord, Episode, ListenerEpisodeState, Playlist, Reaction } from "@/types/podcast";
import { claimPodAudio, isYoutubeOwner, subscribeMediaOwner } from "@/lib/media-focus";
import { queueNavigation } from "./playback-controls";

import { canDownloadEpisode, emptyPolicy, isOnlineOnly, isOfflineOnly, readOnlineOnlyPolicy, rememberOnlineOnlyPolicy, updateOnlineOnlyPolicy } from "@/lib/playlist-availability";

const SPEEDS = [0.5, 0.75, 1, 1.25, 1.5, 1.75, 2, 2.5, 3] as const;

interface PlayerContextValue {
  current: Episode | null;
  queue: Episode[];
  playing: boolean;
  loading: boolean;
  playbackError: string | null;
  sleepTimer: number | null;
  speed: number;
  volume: number;
  repeat: boolean;
  expanded: boolean;
  states: Record<string, ListenerEpisodeState>;
  downloads: DownloadRecord[];
  downloadProgress: Record<string, number>;
  playEpisode: (episode: Episode, queue?: Episode[]) => Promise<void>;
  togglePlay: () => Promise<void>;
  dismiss: () => void;
  setPlayback: (play: boolean) => Promise<void>;
  seek: (seconds: number) => void;
  skip: (delta: number) => void;
  next: () => Promise<void>;
  previous: () => Promise<void>;
  setSpeed: (speed: number) => void;
  setVolume: (volume: number) => void;
  toggleRepeat: () => void;
  toggleExpanded: () => void;
  react: (episodeId: string, reaction: Exclude<Reaction, null>) => Promise<void>;
  canDownload: (episode: Episode) => boolean;
  isOnlineOnly: (episode: Episode) => boolean;
  isOfflineOnly?: (episode: Episode) => boolean;
  updateAvailability: (playlists: Playlist[], episodes: Episode[]) => void;
  download: (episode: Episode) => Promise<boolean>;
  cancelDownload: (episodeId: string) => void;
  downloadErrors: Record<string, string>;
  removeDownload: (episode: Episode) => Promise<void>;
  setSleepTimer: (minutes: number | null) => void;
}

const PlayerContext = createContext<PlayerContextValue | null>(null);
const PlayerProgress = createContext({ currentTime: 0, duration: 0 });

export function PlayerProvider({ children }: { children: React.ReactNode; embedded?: boolean }) {
  const audioRef = useRef<HTMLAudioElement>(null);
  const youtubeOwns = useSyncExternalStore(subscribeMediaOwner,isYoutubeOwner,()=>false);
  const generation = useRef(0);
  const playCommand = useRef(0);
  const pendingLoad = useRef<number | null>(null);
  const selected = useRef<Episode | null>(null);
  const queueRef = useRef<Episode[]>([]);
  const wantsPlay = useRef(false);
  const source = useRef<{ episode: Episode; url: string; object: boolean; seek: number | null } | null>(null);
  const waitingRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const clearWaiting = useCallback(() => {
    if (waitingRef.current !== null) clearTimeout(waitingRef.current);
    waitingRef.current = null;
  }, []);
  useEffect(() => clearWaiting, [clearWaiting]);
  const sleepRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const sleepDeadline = useRef<{ at: number } | null>(null);
  const lastSavedRef = useRef<number>(0);
  const dismissCheckpoint = useRef<{ id: string; saved: Promise<unknown> } | null>(null);
  const [current, setCurrent] = useState<Episode | null>(null);
  const [queue, setQueue] = useState<Episode[]>([]);
  const [playing, setPlaying] = useState(false);
  const [loading, setLoading] = useState(false);
  const [playbackError, setPlaybackError] = useState<string | null>(null);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [speed, setSpeedState] = useState(1);
  const [volume, setVolumeState] = useState(1);
  const [repeat, setRepeat] = useState(false);
  const [expanded, setExpanded] = useState(false);
  const [sleepTimer, setSleepTimerState] = useState<number | null>(null);
  const [states, setStates] = useState<Record<string, ListenerEpisodeState>>({});
  const [downloads, setDownloads] = useState<DownloadRecord[]>([]);
  const persistenceRequested = useRef(false);
  const policyRef = useRef(emptyPolicy);
  const [policy, setPolicy] = useState(emptyPolicy);
  const policyLoaded = useRef(false);
  const pendingDownloads = useRef(new Map<string, { episode: Episode; url: string; promise: Promise<boolean>; controller: AbortController }>());
  const [downloadErrors, setDownloadErrors] = useState<Record<string, string>>({});
  const [downloadProgress, setDownloadProgress] = useState<Record<string, number>>({});

  useEffect(() => {
    let active = true;
    void Promise.all([getEpisodeStates().catch(() => []), getDownloads().catch(() => []), getPreference("speed", 1).catch(() => 1), getPreference("volume", 1).catch(() => 1)]).then(([savedStates, savedDownloads, savedSpeed, savedVolume]) => {
      if (!active) return;
      setStates((recent) => ({ ...Object.fromEntries(savedStates.map((state) => [state.episodeId, state])), ...recent }));
      setDownloads((recent) => [...recent, ...savedDownloads.filter((record) => !recent.some((item) => item.episodeId === record.episodeId))]);
      setSpeedState(savedSpeed);
      setVolumeState(savedVolume);
    });
    return () => { active = false; };
  }, []);

  const journal = useCallback((audio: HTMLAudioElement, ended = false) => {
    const active = source.current;
    if (!active || audio.currentSrc !== active.url || audio.readyState < 1 || !Number.isFinite(audio.currentTime)) return;
    const time = audio.currentTime;
    const duration = Number.isFinite(audio.duration) ? audio.duration : active.episode.duration;
    const id = active.episode.id;
    lastSavedRef.current = time;
    const completed = ended || (duration > 0 && time >= duration);
    const lastPlayedAt = new Date().toISOString();
    setStates((previous) => ({
      ...previous, [id]: { episodeId: id, progress: time, completed, lastPlayedAt, reaction: previous[id]?.reaction ?? null },
    }));
    return saveProgress(id, time, duration, ended).catch(() => undefined);
  }, []);

  const requestPlay = useCallback(async (audio: HTMLAudioElement, token: number) => {
    const command = ++playCommand.current;
    try { await audio.play(); }
    catch (error) {
      if (token !== generation.current || command !== playCommand.current || !wantsPlay.current) return;
      if (error instanceof DOMException && error.name === "AbortError") return;
      wantsPlay.current = false;
      setPlaying(false);
      setLoading(false);
      setPlaybackError("Couldn’t play this episode. Check your connection and tap Play to retry.");
    }
  }, []);

  const updateAvailability = useCallback((playlists: Playlist[], episodes: Episode[]) => {
    const prior = policyLoaded.current ? policyRef.current : readOnlineOnlyPolicy();
    policyLoaded.current = true;
    const next = updateOnlineOnlyPolicy(prior, playlists, episodes);
    if (JSON.stringify(next) !== JSON.stringify(policyRef.current)) {
      policyRef.current = next;
      setPolicy(next);
      rememberOnlineOnlyPolicy(next);
    }
    for (const pending of pendingDownloads.current.values()) {
      if (isOnlineOnly(next, pending.episode)) pending.controller.abort();
    }
    const active = source.current;
    const audio = audioRef.current;
    if (selected.current && isOnlineOnly(next, selected.current) && audio && (active?.object || pendingLoad.current !== null)) {
      ++generation.current;
      ++playCommand.current;
      pendingLoad.current = null;
      wantsPlay.current = false;
      journal(audio);
      source.current = null;
      audio.pause();
      audio.removeAttribute("src");
      audio.load();
      if (active?.object) URL.revokeObjectURL(active.url);
      clearWaiting();
      setPlaying(false); setLoading(false);
      setPlaybackError("This playlist is online only. Tap Play to stream.");
    }
    if (selected.current && isOfflineOnly(next, selected.current) && audio && (!active?.object || pendingLoad.current !== null)) {
      ++generation.current;
      ++playCommand.current;
      pendingLoad.current = null;
      wantsPlay.current = false;
      journal(audio);
      source.current = null;
      audio.pause();
      audio.removeAttribute("src");
      audio.load();
      if (active?.object) URL.revokeObjectURL(active.url);
      clearWaiting();
      setPlaying(false); setLoading(false);
      setPlaybackError("This playlist is offline only. Download the episode first to listen.");
    }
  }, [clearWaiting, journal]);
  const canDownload = useCallback((episode: Episode) => canDownloadEpisode(policy, episode), [policy]);
  const onlineOnly = useCallback((episode: Episode) => isOnlineOnly(policy, episode), [policy]);
  const offlineOnly = useCallback((episode: Episode) => isOfflineOnly(policy, episode), [policy]);

  const loadEpisode = useCallback(async (episode: Episode) => {
    if (episode.youtubeVideoId || !episode.audioUrl) return;
    const audio = audioRef.current;
    if (!audio) return;
    claimPodAudio();
    clearWaiting();
    const token = ++generation.current;
    pendingLoad.current = token;
    ++playCommand.current;
    journal(audio);
    const previous = source.current;
    source.current = null;
    audio.pause();
    audio.removeAttribute("src");
    audio.load();
    if (previous?.object) URL.revokeObjectURL(previous.url);

    selected.current = episode;
    wantsPlay.current = true;
    lastSavedRef.current = 0;
    setCurrent(episode);
    setPlaying(false);
    setLoading(true);
    setPlaybackError(null);
    setCurrentTime(0);
    setDuration(episode.duration || 0);

    try {
      const [playable, saved] = await Promise.all([
        (isOnlineOnly(policyRef.current, episode) ? Promise.resolve({ url: episode.audioUrl, revoke: false }) : getPlayableUrl(episode.audioUrl)).catch(() => ({ url: episode.audioUrl, revoke: false })),
        (dismissCheckpoint.current?.id === episode.id ? dismissCheckpoint.current.saved : Promise.resolve()).then(() => getEpisodeState(episode.id)).catch(() => undefined),
      ]);
      if (token !== generation.current || audioRef.current !== audio) {
        if (playable.revoke) URL.revokeObjectURL(playable.url);
        return;
      }
      if (isOfflineOnly(policyRef.current, episode) && !playable.revoke) {
        pendingLoad.current = null;
        wantsPlay.current = false;
        setPlaying(false); setLoading(false);
        setPlaybackError("This playlist is offline only. Download the episode first to listen.");
        return;
      }
      const url = new URL(playable.url, window.location.href).href;
      const resume = saved && !saved.completed && Number.isFinite(saved.progress) ? Math.max(0, saved.progress) : 0;
      lastSavedRef.current = resume;
      pendingLoad.current = null;
      source.current = { episode, url, object: playable.revoke, seek: resume || null };
      audio.src = url;
      audio.load();
      if (wantsPlay.current) await requestPlay(audio, token);
    } catch {
      if (token !== generation.current) return;
      pendingLoad.current = null;
      wantsPlay.current = false;
      setPlaying(false); setLoading(false);
      setPlaybackError("Couldn’t open this episode. Tap Play to retry.");
    }
  }, [clearWaiting, journal, requestPlay]);

  // Closing a floating player is not a delete operation. Fence late loads
  // and save the selected track before releasing only the playback session.
  const dismiss = useCallback(() => {
    const audio = audioRef.current;
    const active = source.current;
    const selectedEpisode = selected.current;
    if (audio && selectedEpisode) {
      const saved = journal(audio);
      if (saved) dismissCheckpoint.current = { id: selectedEpisode.id, saved };
    }
    ++generation.current;
    ++playCommand.current;
    pendingLoad.current = null;
    wantsPlay.current = false;
    clearWaiting();
    selected.current = null;
    source.current = null;
    if (audio) {
      audio.pause();
      audio.removeAttribute("src");
      audio.load();
    }
    if (active?.object) URL.revokeObjectURL(active.url);
    if (sleepRef.current !== null) clearTimeout(sleepRef.current);
    sleepRef.current = null;
    sleepDeadline.current = null;
    setSleepTimerState(null);
    queueRef.current = [];
    setQueue([]);
    setCurrent(null);
    setExpanded(false);
    setPlaying(false);
    setLoading(false);
    setPlaybackError(null);
    setCurrentTime(0);
    setDuration(0);
  }, [clearWaiting, journal]);

  const setPlayback = useCallback(async (play: boolean) => {
    const audio = audioRef.current;
    if (!audio || !selected.current) return;
    const active = selected.current;
    if (play) claimPodAudio();
    wantsPlay.current = play;
    if (!play) {
      ++playCommand.current;
      audio.pause();
      setPlaying(false);
      setLoading(false);
      journal(audio);
    } else if (audio.error || (!source.current && pendingLoad.current === null)) {
      await loadEpisode(active);
    } else if (source.current) {
      setPlaybackError(null);
      setLoading(audio.readyState < 3);
      await requestPlay(audio, generation.current);
    } else {
      setLoading(true);
    }
  }, [journal, loadEpisode, requestPlay]);

  const togglePlay = useCallback(() => setPlayback(!wantsPlay.current), [setPlayback]);

  const playEpisode = useCallback(async (episode: Episode, nextQueue?: Episode[]) => {
    if (episode.youtubeVideoId || !episode.audioUrl) return;
    if (nextQueue || !selected.current) {
      const audioQueue = (nextQueue ?? [episode]).filter(item => !item.youtubeVideoId && item.audioUrl);
      queueRef.current = audioQueue;
      setQueue(audioQueue);
    }
    if (selected.current?.id === episode.id && selected.current.audioUrl === episode.audioUrl) {
      await togglePlay();
    } else await loadEpisode(episode);
  }, [loadEpisode, togglePlay]);

  const seek = useCallback((seconds: number) => {
    const audio = audioRef.current;
    const active = source.current;
    if (!audio || !active || !Number.isFinite(seconds)) return;
    const max = Number.isFinite(audio.duration) && audio.duration > 0 ? audio.duration : active.episode.duration || seconds;
    const target = Math.max(0, Math.min(seconds, max));
    if (audio.readyState < 1) {
      active.seek = target;
      setCurrentTime(Math.floor(target));
    } else if (audio.currentSrc === active.url) {
      audio.currentTime = target;
      setCurrentTime(Math.floor(target));
    }
  }, []);

  const skip = useCallback((delta: number) => seek((source.current?.seek ?? audioRef.current?.currentTime ?? 0) + delta), [seek]);

  const moveQueue = useCallback(async (direction: 1 | -1) => {
    const index = queueRef.current.findIndex((episode) => episode.id === selected.current?.id);
    const episode = index < 0 ? undefined : queueRef.current[index + direction];
    if (episode) await loadEpisode(episode);
  }, [loadEpisode]);

  const next = useCallback(() => moveQueue(1), [moveQueue]);
  const previous = useCallback(() => moveQueue(-1), [moveQueue]);

  const updateSpeed = useCallback((value: number) => {
    if (!SPEEDS.includes(value as (typeof SPEEDS)[number])) return;
    setSpeedState(value);
    if (audioRef.current) audioRef.current.playbackRate = value;
    void setPreference("speed", value).catch(() => undefined);
  }, []);

  const updateVolume = useCallback((value: number) => {
    const nextValue = Math.max(0, Math.min(1, value));
    setVolumeState(nextValue);
    if (audioRef.current) audioRef.current.volume = nextValue;
    void setPreference("volume", nextValue).catch(() => undefined);
  }, []);

  const react = useCallback(async (episodeId: string, reaction: Exclude<Reaction, null>) => {
    const nextReaction = states[episodeId]?.reaction === reaction ? null : reaction;
    void setReaction(episodeId, nextReaction).catch(() => undefined);
    setStates((previousStates) => ({
      ...previousStates,
      [episodeId]: { episodeId, progress: previousStates[episodeId]?.progress ?? 0, completed: previousStates[episodeId]?.completed ?? false, lastPlayedAt: previousStates[episodeId]?.lastPlayedAt ?? new Date().toISOString(), reaction: nextReaction },
    }));
  }, [states]);

  const download = useCallback((episode: Episode): Promise<boolean> => {
    if (!canDownloadEpisode(policyRef.current, episode)) return Promise.resolve(false);
    const pending = pendingDownloads.current.get(episode.id);
    if (pending) return pending.url === episode.audioUrl ? pending.promise : Promise.resolve(false);
    const controller = new AbortController();
    const promise = Promise.resolve().then(async () => {
      try {
        controller.signal.throwIfAborted();
        if (!canDownloadEpisode(policyRef.current, episode)) return false;
        setDownloadErrors((value) => {
          const next = { ...value }; delete next[episode.id]; return next;
        });
        setDownloadProgress((value) => ({ ...value, [episode.id]: 1 }));
        if (!persistenceRequested.current) {
          persistenceRequested.current = true;
          void navigator.storage?.persist?.().catch(() => undefined);
        }
        const record = await saveDownload(
          { episodeId: episode.id, audioUrl: episode.audioUrl, title: episode.title },
          controller.signal,
          (progress) => setDownloadProgress((value) => ({ ...value, [episode.id]: progress || value[episode.id] || 1 })),
        );
        setDownloads((items) => [record, ...items.filter((item) => item.episodeId !== episode.id)]);
        return true;
      } catch (error) {
        const message = controller.signal.aborted ? "Download canceled. Tap Download to retry." : error instanceof DOMException && error.name === "QuotaExceededError"
          ? "Not enough device storage." : "Couldn’t download this episode. Check your connection and try again.";
        setDownloadErrors((value) => ({ ...value, [episode.id]: message }));
        return false;
      } finally {
        pendingDownloads.current.delete(episode.id);
        setDownloadProgress((value) => {
          const next = { ...value }; delete next[episode.id]; return next;
        });
      }
    });
    pendingDownloads.current.set(episode.id, { episode, url: episode.audioUrl, promise, controller });
    return promise;
  }, []);

  const cancelDownload = useCallback((episodeId: string) => {
    pendingDownloads.current.get(episodeId)?.controller.abort();
  }, []);

  useEffect(() => {
    const pending = pendingDownloads.current;
    return () => { for (const item of pending.values()) item.controller.abort(); };
  }, []);

  const removeDownload = useCallback(async (episode: Episode) => {
    if (pendingDownloads.current.has(episode.id)) return;
    try {
      await deleteDownload(episode.id);
      setDownloads((items) => items.filter((item) => item.episodeId !== episode.id));
    } catch {
      setDownloadErrors((value) => ({ ...value, [episode.id]: "Couldn’t remove this download. Try again." }));
    }
  }, []);

  const expireSleepTimer = useCallback((timerFired = false) => {
    const deadline = sleepDeadline.current;
    if (!deadline || (!timerFired && Date.now() < deadline.at)) return false;
    sleepDeadline.current = null;
    if (sleepRef.current !== null) clearTimeout(sleepRef.current);
    sleepRef.current = null;
    setSleepTimerState(null);
    void setPlayback(false);
    return true;
  }, [setPlayback]);

  const setSleepTimer = useCallback((minutes: number | null) => {
    if (minutes !== null && (!Number.isFinite(minutes) || minutes <= 0)) return;
    if (sleepRef.current !== null) clearTimeout(sleepRef.current);
    sleepRef.current = null;
    const deadline = minutes === null ? null : { at: Date.now() + minutes * 60_000 };
    sleepDeadline.current = deadline;
    setSleepTimerState(minutes);
    if (deadline !== null && minutes !== null) {
      sleepRef.current = setTimeout(() => {
        // A cleared/replaced timer must never pause a later session.
        if (sleepDeadline.current === deadline) expireSleepTimer(true);
      }, minutes * 60_000);
    }
  }, [expireSleepTimer]);

  useEffect(() => {
    const audio = audioRef.current;
    if (!audio) return;
    audio.playbackRate = speed;
    audio.volume = volume;
  }, [speed, volume]);

  const { canPrevious, canNext } = queueNavigation(queue, current?.id);
  useEffect(() => {
    if (!current || youtubeOwns || !("mediaSession" in navigator) || typeof MediaMetadata === "undefined") return;
    navigator.mediaSession.metadata = new MediaMetadata({ title: current.title, artist: "Pod", album: current.playlistTitle || "Pod", artwork: current.coverUrl ? [{ src: current.coverUrl }] : [] });
    // Mirror the in-app queue controls: hardware/lock-screen Next/Previous
    // must not advertise a registered no-op at either end. Queue replacement
    // can change availability even when the current episode is unchanged.
    const actions: Array<[MediaSessionAction, MediaSessionActionHandler | null]> = [
      ["play", () => void setPlayback(true)],
      ["pause", () => void setPlayback(false)],
      ["previoustrack", canPrevious ? () => void previous() : null],
      ["nexttrack", canNext ? () => void next() : null],
      ["seekbackward", (details) => skip(-(details.seekOffset ?? 10))],
      ["seekforward", (details) => skip(details.seekOffset ?? 10)],
      ["seekto", (details) => details.seekTime !== undefined && seek(details.seekTime)],
    ];
    for (const [action, handler] of actions) {
      try { navigator.mediaSession.setActionHandler(action, handler); } catch { /* unsupported action */ }
    }
    return () => {
      for (const [action] of actions) {
        try { navigator.mediaSession.setActionHandler(action, null); } catch { /* unsupported action */ }
      }
      navigator.mediaSession.metadata = null;
      try { navigator.mediaSession.playbackState="none";navigator.mediaSession.setPositionState?.(); } catch { /* unsupported */ }
    };
  }, [current, youtubeOwns, canPrevious, canNext, next, previous, seek, setPlayback, skip]);

  useEffect(()=>{
    if(!current||youtubeOwns||!("mediaSession" in navigator))return;
    try {
      navigator.mediaSession.playbackState=playing?"playing":"paused";
      if(Number.isFinite(duration)&&duration>0)navigator.mediaSession.setPositionState?.({duration,position:Math.max(0,Math.min(currentTime,duration)),playbackRate:speed});
      else navigator.mediaSession.setPositionState?.();
    } catch { /* Device/browser may not support explicit position state. */ }
  },[current,youtubeOwns,playing,duration,currentTime,speed]);

  const invalidatePlayback = useCallback(() => { ++generation.current; ++playCommand.current; }, []);

  useEffect(() => {
    const checkpoint = () => { if (audioRef.current) journal(audioRef.current); };
    const reconcileDeadline = () => { expireSleepTimer(); };
    const onVisibility = () => {
      if (!expireSleepTimer() && document.visibilityState === "hidden") checkpoint();
    };
    window.addEventListener("pagehide", checkpoint);
    window.addEventListener("pageshow", reconcileDeadline);
    document.addEventListener("visibilitychange", onVisibility);
    return () => {
      invalidatePlayback();
      window.removeEventListener("pagehide", checkpoint);
      window.removeEventListener("pageshow", reconcileDeadline);
      document.removeEventListener("visibilitychange", onVisibility);
      if (source.current?.object) URL.revokeObjectURL(source.current.url);
      if (sleepRef.current !== null) clearTimeout(sleepRef.current);
      sleepRef.current = null;
      sleepDeadline.current = null;
    };
  }, [expireSleepTimer, invalidatePlayback, journal]);

  const value = useMemo<PlayerContextValue>(() => ({
    current, queue, playing, loading, playbackError, sleepTimer, speed, volume, repeat, expanded, states, downloads, downloadProgress, downloadErrors,
    playEpisode, togglePlay, dismiss, setPlayback, seek, skip, next, previous, setSpeed: updateSpeed, setVolume: updateVolume,
    toggleRepeat: () => setRepeat((value) => !value), toggleExpanded: () => setExpanded((value) => !value),
    react, download, cancelDownload, removeDownload, setSleepTimer, canDownload, isOnlineOnly: onlineOnly, isOfflineOnly: offlineOnly, updateAvailability,
  }), [current, queue, playing, loading, playbackError, sleepTimer, speed, volume, repeat, expanded, states, downloads, downloadProgress, downloadErrors, playEpisode, togglePlay, dismiss, setPlayback, seek, skip, next, previous, updateSpeed, updateVolume, react, download, cancelDownload, removeDownload, setSleepTimer, canDownload, onlineOnly, offlineOnly, updateAvailability]);

  const progress = useMemo(() => ({ currentTime, duration }), [currentTime, duration]);
  return (
    <PlayerContext.Provider value={value}>
      <PlayerProgress.Provider value={progress}>{children}</PlayerProgress.Provider>
      <audio
        ref={audioRef}
        preload="metadata"
        onPlaying={({ currentTarget: audio }) => {
          if (audio.currentSrc !== source.current?.url) return;
          if (expireSleepTimer()) return;
          if (!wantsPlay.current) { audio.pause(); return; }
          clearWaiting();
          setPlaying(true);
          setLoading(false);
        }}
        onWaiting={({ currentTarget: audio }) => {
          const active = source.current;
          if (!active || audio.currentSrc !== active.url || !wantsPlay.current || waitingRef.current !== null) return;
          waitingRef.current = setTimeout(() => {
            waitingRef.current = null;
            if (source.current === active && wantsPlay.current && audio.readyState < 3) setLoading(true);
          }, 300);
        }}
        onCanPlay={({ currentTarget: audio }) => {
          if (audio.currentSrc === source.current?.url) clearWaiting();
        }}
        onPause={({ currentTarget: audio }) => {
          if (audio.currentSrc !== source.current?.url || !audio.paused) return;
          clearWaiting();
          wantsPlay.current = false;
          setPlaying(false); setLoading(false);
          if (!audio.ended) journal(audio);
        }}
        onLoadedMetadata={({ currentTarget: audio }) => {
          const active = source.current;
          if (!active || audio.currentSrc !== active.url) return;
          setDuration(Number.isFinite(audio.duration) ? audio.duration : active.episode.duration || 0);
          const target = active.seek;
          active.seek = null;
          if (target !== null) seek(target);
          if (!wantsPlay.current) setLoading(false);
        }}
        onTimeUpdate={({ currentTarget: audio }) => {
          if (audio.currentSrc !== source.current?.url) return;
          if (expireSleepTimer() || audio.seeking) return;
          const time = audio.currentTime;
          setCurrentTime(Math.floor(time));
          if (Math.abs(time - lastSavedRef.current) >= 5) journal(audio);
        }}
        onSeeked={({ currentTarget: audio }) => {
          if (audio.currentSrc !== source.current?.url) return;
          if (audio.readyState >= 3) { clearWaiting(); setLoading(false); }
          setCurrentTime(Math.floor(audio.currentTime));
          journal(audio);
        }}
        onError={({ currentTarget: audio }) => {
          if (!audio.error || audio.src !== source.current?.url) return;
          wantsPlay.current = false;
          setPlaying(false); setLoading(false);
          setPlaybackError("Couldn’t load this episode. Check your connection and tap Play to retry.");
        }}
        onEnded={({ currentTarget: audio }) => {
          if (audio.currentSrc !== source.current?.url) return;
          if (expireSleepTimer()) return;
          if (isYoutubeOwner()) { journal(audio, true); wantsPlay.current = false; setPlaying(false); setLoading(false); return; }
          const following = queueRef.current.findIndex((episode) => episode.id === selected.current?.id) + 1;
          if (repeat) {
            audio.currentTime = 0;
            wantsPlay.current = true;
            void requestPlay(audio, generation.current);
          } else {
            journal(audio, true);
            if (following > 0 && following < queueRef.current.length) void next();
            else { wantsPlay.current = false; setPlaying(false); setLoading(false); }
          }
        }}
      />
    </PlayerContext.Provider>
  );
}

export function usePlayer() {
  const context = useContext(PlayerContext);
  if (!context) throw new Error("usePlayer must be used inside PlayerProvider");
  return context;
}

export const usePlayerProgress = () => useContext(PlayerProgress);
export { SPEEDS };




