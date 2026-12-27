/** Synchronous single-owner fence. An audio intent destroys an old video
 * before HTMLAudio can start; in-flight video lookups subscribe and abort. */
let stopVideo: (() => void) | null = null;
let youtubeOwnsPlayback = false;
const ownerListeners = new Set<()=>void>();
function setYoutubeOwner(value:boolean) {
  if(youtubeOwnsPlayback===value)return;
  youtubeOwnsPlayback=value;
  for(const listener of ownerListeners)listener();
}
export function claimYoutube() { setYoutubeOwner(true); }
export function releaseYoutube() { setYoutubeOwner(false); }
export function subscribeMediaOwner(listener:()=>void){ownerListeners.add(listener);return()=>{ownerListeners.delete(listener);};}
export function isYoutubeOwner() { return youtubeOwnsPlayback; }
const audioListeners = new Set<() => void>();
export function registerYoutubeStop(stop: () => void) {
  stopVideo = stop;
  return () => { if (stopVideo === stop) stopVideo = null; };
}
export function claimPodAudio() {
  setYoutubeOwner(false);
  const stop = stopVideo;
  stopVideo = null;
  stop?.();
  for (const listener of audioListeners) listener();
}
export function subscribePodAudioIntent(listener: () => void) {
  audioListeners.add(listener);
  return () => { audioListeners.delete(listener); };
}

