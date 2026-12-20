export const maxAudioBytes = 100 * 1024 * 1024;
export const b2Region = "us-east-005";
export const b2Bucket = "dc-pod-audio";
const mimeTypes: Record<string, string> = {
  mp3: "audio/mpeg", m4a: "audio/mp4", aac: "audio/aac", ogg: "audio/ogg",
  opus: "audio/ogg", wav: "audio/wav", flac: "audio/flac", webm: "audio/webm",
};
export const audioKeyPattern = /^pod\/audio\/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.(mp3|m4a|aac|ogg|opus|wav|flac|webm)$/;
export function audioType(filename: string) {
  const extension = filename.toLowerCase().match(/\.([a-z0-9]+)$/)?.[1] ?? "";
  return Object.hasOwn(mimeTypes, extension) ? { extension, contentType: mimeTypes[extension] } : null;
}
export function b2Host(region: string | undefined) {
  return region && /^[a-z]{2}-[a-z]+-[0-9]{3}$/.test(region) ? `https://s3.${region}.backblazeb2.com` : null;
}

export function b2AudioPath(episodeId: string, key: string) {
  if (!/^[a-zA-Z0-9_-]{1,120}$/.test(episodeId) || !audioKeyPattern.test(key)) throw new Error("Invalid Pod audio reference.");
  const revision = key.slice("pod/audio/".length, "pod/audio/".length + 36);
  return `/api/audio/${episodeId}?v=${revision}`;
}

