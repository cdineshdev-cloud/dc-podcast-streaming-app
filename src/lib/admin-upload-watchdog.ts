/** Cloudinary upload inactivity, not a total file deadline. A progress
 * event that does not advance bytes must not keep a hung request alive. */
export const CLOUDINARY_INACTIVITY_MS = 120_000;
const unknownOutcome = "The upload may or may not have reached the provider. Check before retrying.";

export function uploadCloudinaryForm(url: string, form: FormData, progress: (value: number) => void): Promise<Record<string, unknown>> {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    let settled = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let lastBytes = 0;
    let lastReadyState = 0;
    let uploadFinished = false;

    const cleanup = () => {
      if (timer !== undefined) clearTimeout(timer);
      timer = undefined;
      xhr.upload.onprogress = null;
      xhr.upload.onload = null;
      xhr.onreadystatechange = null;
      xhr.onload = null;
      xhr.onerror = null;
      xhr.ontimeout = null;
      xhr.onabort = null;
    };
    const fail = (message: string) => {
      if (settled) return false;
      settled = true;
      cleanup();
      reject(new Error(message));
      return true;
    };
    const arm = () => {
      if (settled) return;
      if (timer !== undefined) clearTimeout(timer);
      timer = setTimeout(() => {
        if (!fail("Upload stopped after two minutes without progress. " + unknownOutcome)) return;
        // Rejection and handler cleanup happen before abort: browsers may
        // synchronously dispatch abort/error events. Never retry or delete.
        try { xhr.abort(); } catch { /* Outcome remains explicitly unknown. */ }
      }, CLOUDINARY_INACTIVITY_MS);
    };

    try {
      xhr.open("POST", url);
      lastReadyState = xhr.readyState;
      xhr.onreadystatechange = () => {
        if (xhr.readyState > lastReadyState) {
          lastReadyState = xhr.readyState;
          arm();
        }
      };
      xhr.upload.onprogress = (event) => {
        if (settled || uploadFinished || !Number.isFinite(event.loaded) || event.loaded <= lastBytes) return;
        lastBytes = event.loaded;
        arm();
        // 100% means a valid successful provider response, not merely body sent.
        progress(event.lengthComputable && Number.isFinite(event.total) && event.total > 0
          ? Math.max(0, Math.min(99, Math.round((event.loaded / event.total) * 100))) : 1);
      };
      xhr.upload.onload = () => {
        if (settled || uploadFinished) return;
        uploadFinished = true;
        arm();
        progress(99);
      };
      xhr.onerror = () => { fail("Upload failed. Check the connection. " + unknownOutcome); };
      xhr.ontimeout = () => { fail("Upload timed out. " + unknownOutcome); };
      xhr.onabort = () => { fail("Upload was interrupted. " + unknownOutcome); };
      xhr.onload = () => {
        if (settled) return;
        const success = xhr.status >= 200 && xhr.status < 300;
        let payload: unknown;
        try { payload = JSON.parse(xhr.responseText || "{}"); }
        catch {
          fail(success ? "Cloudinary returned an unreadable upload response. " + unknownOutcome :
            "Cloudinary upload failed (HTTP " + xhr.status + "). " + unknownOutcome);
          return;
        }
        const result = payload && typeof payload === "object" && !Array.isArray(payload)
          ? payload as Record<string, unknown> : null;
        if (!success) {
          const detail = result?.error;
          const message = detail && typeof detail === "object" && "message" in detail && typeof detail.message === "string"
            ? detail.message : "Cloudinary upload failed (HTTP " + xhr.status + ").";
          fail(xhr.status >= 500 || xhr.status === 0 ? message + " " + unknownOutcome : message);
          return;
        }
        if (!result || typeof result.secure_url !== "string" || !result.secure_url.trim()) {
          fail("Cloudinary returned an incomplete upload response. " + unknownOutcome);
          return;
        }
        settled = true;
        cleanup();
        resolve(result);
        progress(100);
      };
      arm();
      xhr.send(form);
    } catch {
      fail("Upload could not start or continue. " + unknownOutcome);
    }
  });
}
