/** Per-request bounds, including response body reading. A transport failure
 * cannot establish whether a mutating server operation completed. */
export const ADMIN_CONTENT_WAIT_MS = { catalog: 45_000, mutation: 120_000 } as const;
export const ADMIN_SESSION_MESSAGE = "Your admin session has expired or could not be verified. Keep this tab open, sign in again in another tab, then refresh the library before retrying.";
type RequestKind = "catalog" | "mutation";
type ErrorKind = "session" | "ambiguous" | "rejected" | "catalog" | "cancelled";
export class AdminContentError extends Error {
  constructor(message: string, readonly kind: ErrorKind) { super(message); this.name = "AdminContentError"; }
}
const endpoint = "/api/admin/content";
function uncertain(kind: RequestKind, detail: string) {
  return new AdminContentError(kind === "mutation"
    ? `Could not confirm the content change: ${detail} The change may have completed. Any selected files and form details are kept. Refresh the content library and check the result before manually retrying.`
    : "Couldn’t load content. " + detail, kind === "mutation" ? "ambiguous" : "catalog");
}
function record(value: unknown): value is Record<string, unknown> { return Boolean(value && typeof value === "object" && !Array.isArray(value)); }

async function requestJson(kind: RequestKind, init: RequestInit = {}, signal?: AbortSignal): Promise<Record<string, unknown>> {
  const controller = new AbortController();
  let timer: ReturnType<typeof setTimeout> | undefined;
  let cancel: (() => void) | undefined;
  try {
    const deadline = new Promise<never>((_, reject) => {
      cancel = () => { reject(new AdminContentError("Request stopped.", "cancelled")); controller.abort(); };
      if (signal?.aborted) { cancel(); return; }
      signal?.addEventListener("abort", cancel, { once: true });
      timer = setTimeout(() => {
        reject(uncertain(kind, "The response wait timed out."));
        controller.abort();
      }, ADMIN_CONTENT_WAIT_MS[kind]);
    });
    if (signal?.aborted) return await deadline;
    const work = (async () => {
      const response = await fetch(endpoint, { ...init, signal: controller.signal });
      // The server checks admin authorization before all content operations.
      if (response.status === 401) {
        // Authorization rejection is definitive; discard a potentially stuck body.
        controller.abort();
        throw new AdminContentError(ADMIN_SESSION_MESSAGE, "session");
      }
      let payload: unknown;
      try { payload = await response.json(); } catch { throw uncertain(kind, "The response was unreadable."); }
      if (!record(payload)) throw uncertain(kind, "The response was incomplete.");
      if (!response.ok) {
        const error = typeof payload.error === "string" && payload.error.trim() ? payload.error : "";
        // Only the existing explicit pre-write validation/origin/conflict
        // statuses count as a definitive rejection. Never infer from 5xx/408.
        if (kind === "mutation" && [400,403,404,409,415].includes(response.status) && error) throw new AdminContentError(error, "rejected");
        throw uncertain(kind, error || `HTTP ${response.status}.`);
      }
      return payload;
    })();
    return await Promise.race([work, deadline]);
  } catch (error) {
    if (error instanceof AdminContentError) throw error;
    throw uncertain(kind, "The connection was interrupted.");
  } finally {
    if (timer !== undefined) clearTimeout(timer);
    if (cancel) signal?.removeEventListener("abort", cancel);
  }
}

export async function readAdminCatalog(signal?: AbortSignal) {
  const result = await requestJson("catalog", { cache: "no-store" }, signal);
  for (const key of ["category", "podcast", "playlist", "episode"]) {
    if (!Array.isArray(result[key]) || !(result[key] as unknown[]).every(v => record(v) && typeof v.id === "string" && v.id.length > 0)) throw uncertain("catalog", "The library response was incomplete.");
  }
  return result;
}

export async function mutateAdminContent(method: "POST" | "PATCH", payload: Record<string, unknown>) {
  const result = await requestJson("mutation", { method, headers: { "Content-Type": "application/json" }, body: JSON.stringify(payload) });
  // POST returns a specific entity ID. PATCH returns only an acknowledgement.
  if (result.ok !== true || (method === "POST" && (typeof result.id !== "string" || !result.id || (payload.action !== "create" && result.id !== payload.id)))) {
    throw uncertain("mutation", "The completion receipt was incomplete.");
  }
}
