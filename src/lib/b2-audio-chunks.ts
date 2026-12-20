export const audioChunkBytes = 3 * 1024 * 1024;
export const relayMaxAudioBytes = 24 * 1024 * 1024;
const jobPattern = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/;
export const validAudioJob = (value: string) => jobPattern.test(value);
export function audioChunkSize(total: number, index: number) {
  if (!Number.isSafeInteger(total) || total < 1 || total > relayMaxAudioBytes || !Number.isSafeInteger(index) || index < 0 || index >= Math.ceil(total / audioChunkBytes)) return 0;
  return Math.min(audioChunkBytes, total - index * audioChunkBytes);
}
