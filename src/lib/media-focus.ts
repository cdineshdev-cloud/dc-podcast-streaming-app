/** Synchronous single-owner fence. An audio intent destroys an old video
 * before HTMLAudio can start; in-flight video lookups subscribe and abort. */
let stopVideo: (() => void) | null = null;
let youtubeOwnsPlayback = false;
export function claimYoutube() { youtubeOwnsPlayback = true; }
export function isYoutubeOwner() { return youtubeOwnsPlayback; }
const audioListeners = new Set<() => void>();
export function registerYoutubeStop(stop: () => void) {
  stopVideo = stop;
  return () => { if (stopVideo === stop) stopVideo = null; };
}
export function claimPodAudio() {
  youtubeOwnsPlayback = false;
  const stop = stopVideo;
  stopVideo = null;
  stop?.();
  for (const listener of audioListeners) listener();
}
export function subscribePodAudioIntent(listener: () => void) {
  audioListeners.add(listener);
  return () => { audioListeners.delete(listener); };
}
