import { audioChunkBytes, validAudioJob } from "./b2-audio-chunks";
import { audioKeyPattern } from "./b2-audio-format";

/** Bound each individual request, including the JSON body. Fetch cannot
 * reliably expose upload byte progress, so these are conservative per-step
 * response windows, not a whole-file deadline. A local abort does not
 * establish whether a server-side upload operation completed. */
export const UPLOAD_WAIT_MS = {
  signature: 90_000,
  start: 120_000,
  chunk: 180_000,
  finish: 240_000,
  cancel: 90_000,
} as const;
type UploadStep = keyof typeof UPLOAD_WAIT_MS;

class UploadRequestError extends Error {
  constructor(message: string, readonly ambiguous: boolean, readonly status?: number) {
    super(message);
    this.name = "UploadRequestError";
  }
}
const kept = "Your selected file and details are kept.";
function uncertain(step: UploadStep, reason: string) {
  if (step === "signature") return new UploadRequestError("Could not confirm upload authorization: " + reason + ". No media upload was started for this authorization request. " + kept, true);
  if (step === "start") return new UploadRequestError("Could not confirm B2 upload preparation: " + reason + ". An upload job may have been created; no audio blocks were sent by this form. " + kept + " Check the outcome before starting again.", true);
  if (step === "chunk") return new UploadRequestError("Could not confirm B2 upload block: " + reason + ". An audio block may have reached storage; finalization was not requested. " + kept + " Check the outcome before retrying.", true);
  if (step === "cancel") return new UploadRequestError("Could not confirm B2 staging cleanup: " + reason + ". Staging blocks may remain. " + kept + " Check the outcome before retrying.", true);
  return new UploadRequestError("Could not confirm B2 upload completion: " + reason + ". The audio upload may have completed, but details were not saved. " + kept + " Check the outcome before retrying.", true);
}

export async function requestUploadJson(url: string, init: RequestInit, step: UploadStep): Promise<Record<string, unknown>> {
  const controller = new AbortController();
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    const deadline = new Promise<never>((_, reject) => {
      timer = setTimeout(() => {
        // Reject first, so an abort-induced fetch/body rejection cannot replace
        // the specific deadline outcome. No automatic retry is made.
        reject(uncertain(step, "the response wait timed out"));
        controller.abort();
      }, UPLOAD_WAIT_MS[step]);
    });
    const work = (async () => {
      const response = await fetch(url, { ...init, signal: controller.signal });
      let payload: unknown;
      try { payload = await response.json(); }
      catch { throw uncertain(step, "the response was unreadable"); }
      if (!payload || typeof payload !== "object" || Array.isArray(payload)) throw uncertain(step, "the response was incomplete");
      const result = payload as Record<string, unknown>;
      if (!response.ok) {
        const message = typeof result.error === "string" && result.error.trim() ? result.error : null;
        // Only an explicit parsed 4xx rejection before finalization is a
        // definite failure. A 5xx or any finish failure may be post-commit.
        if (step !== "finish" && response.status >= 400 && response.status < 500 && message) {
          throw new UploadRequestError(message, false, response.status);
        }
        throw uncertain(step, message || "the server returned HTTP " + response.status);
      }
      return result;
    })();
    return await Promise.race([work, deadline]);
  } catch (error) {
    if (error instanceof UploadRequestError) throw error;
    throw uncertain(step, "the connection was interrupted");
  } finally {
    if (timer !== undefined) clearTimeout(timer);
  }
}

const relay = "/api/admin/audio-relay";
const postJson = (data: unknown): RequestInit => ({ method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(data) });
const post = { method: "POST" } as const;

/** Successful relay contract is unchanged. No retry, and no cancellation of
 * an unknown response or a started finish: the backend may still be active.
 * Only an explicit documented pre-finish block rejection can trigger
 * best-effort cleanup of known staging blocks. */
export async function uploadB2Relay(file: File, progress: (value: number) => void, readDuration: (file: File) => Promise<number>): Promise<Record<string, unknown>> {
  const start = await requestUploadJson(relay + "?action=start", postJson({ filename: file.name, size: file.size }), "start");
  if (typeof start.job !== "string" || !validAudioJob(start.job) || typeof start.chunkBytes !== "number" ||
      !Number.isSafeInteger(start.chunkBytes) || start.chunkBytes < 1 || start.chunkBytes > audioChunkBytes) {
    throw uncertain("start", "the upload job response was incomplete");
  }
  const job = encodeURIComponent(start.job);
  const chunkBytes = start.chunkBytes;
  for (let offset = 0, part = 0; offset < file.size; offset += chunkBytes, part++) {
    const end = Math.min(file.size, offset + chunkBytes);
    try {
      const response = await requestUploadJson(`${relay}?action=chunk&job=${job}&part=${part}`, {
        method: "POST", headers: { "Content-Type": "application/octet-stream" }, body: file.slice(offset, end),
      }, "chunk");
      if (response.ok !== true) throw uncertain("chunk", "the block acknowledgement was incomplete");
    } catch (error) {
      // The relay returns these exact 400 responses before saveB2Block.
      // No finish has begun; cancellation only cleans known staging versions.
      if (error instanceof UploadRequestError && !error.ambiguous && error.status === 400 &&
          ["Invalid upload block.", "Audio block is incomplete."].includes(error.message)) {
        try {
          const cancelled = await requestUploadJson(`${relay}?action=cancel&job=${job}`, post, "cancel");
          if (cancelled.ok !== true) throw uncertain("cancel", "the cleanup acknowledgement was incomplete");
        } catch {
          throw new Error(error.message + " Staging cleanup could not be confirmed. " + kept + " Check the outcome before retrying.");
        }
      }
      throw error;
    }
    progress(Math.min(95, Math.round(end / file.size * 95)));
  }

  // Once finish is requested, both a network failure and an HTTP failure can
  // have happened after the provider committed. Do not automatically cancel.
  const out = await requestUploadJson(`${relay}?action=finish&job=${job}`, post, "finish");
  if (typeof out.key !== "string" || !audioKeyPattern.test(out.key) || typeof out.format !== "string" ||
      out.key !== `pod/audio/${start.job}.${out.format}` || out.bytes !== file.size) {
    throw uncertain("finish", "the completion acknowledgement was incomplete");
  }
  progress(100);
  let duration: number;
  try { duration = await readDuration(file); }
  catch { throw new Error("Audio upload completed, but local audio details could not be prepared. Details were not saved. " + kept + " Check before re-uploading."); }
  return { b2AudioKey: out.key, secure_url: "/api/audio/pending", bytes: out.bytes, format: out.format, duration };
}
