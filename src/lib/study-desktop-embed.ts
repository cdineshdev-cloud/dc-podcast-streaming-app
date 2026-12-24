/** Fixed integration boundary. Never derive a trusted origin or player
 * command from URLs, query parameters, referrers or message payloads. */
export const STUDY_DESKTOP_ORIGIN = "https://project-8bwkj.vercel.app";
export const STUDY_DESKTOP_EMBED_PATH = "/embed/study-desktop";
export const STUDY_DESKTOP_MAX_SECONDS = 30 * 24 * 60 * 60;
export const STUDY_DESKTOP_MAX_TITLE = 160;

export function isStudyDesktopEmbedDocument(request: {
  pathname: string; search: string; method: string; headers: Headers;
}) {
  if (request.pathname !== STUDY_DESKTOP_EMBED_PATH || request.search !== "" ||
      !["GET", "HEAD"].includes(request.method)) return false;
  // The exception is only the standalone listener HTML, not Next RSC,
  // prefetch data, redirects, admin/auth routes or query variants.
  return !request.headers.has("rsc") &&
    !request.headers.has("next-router-state-tree") &&
    !request.headers.has("next-router-prefetch") &&
    !request.headers.has("next-router-segment-prefetch") &&
    !/prefetch|prerender/i.test((request.headers.get("purpose") ?? "") + " " + (request.headers.get("sec-purpose") ?? ""));
}

export type StudyDesktopPodAction = "play" | "pause" | "previous" | "next";
type ParentMessage = { type: "study-desktop-pod-hello" } |
  { type: "study-desktop-pod-command"; action: StudyDesktopPodAction };
export type StudyDesktopPodState = {
  type: "study-desktop-pod-state";
  playing: boolean; hasTrack: boolean; title: string;
  canPrevious: boolean; canNext: boolean;
  elapsedSeconds: number; durationSeconds: number | null;
};

export function readStudyDesktopParentMessage(event: {
  origin: string; source: unknown; data: unknown;
}, parent: unknown): ParentMessage | null {
  if (!parent || event.origin !== STUDY_DESKTOP_ORIGIN || event.source !== parent ||
      !event.data || typeof event.data !== "object" || Array.isArray(event.data)) return null;
  const data = event.data as Record<string, unknown>;
  const keys = Object.keys(data);
  if (keys.length === 1 && Object.hasOwn(data, "type") && data.type === "study-desktop-pod-hello") {
    return { type: "study-desktop-pod-hello" };
  }
  if (keys.length !== 2 || !Object.hasOwn(data, "type") || !Object.hasOwn(data, "action") ||
      data.type !== "study-desktop-pod-command") return null;
  const action = data.action;
  if (action !== "play" && action !== "pause" && action !== "previous" && action !== "next") return null;
  return { type: "study-desktop-pod-command", action };
}

const boundedSeconds = (n: unknown) => typeof n === "number" && Number.isFinite(n) && n > 0
  ? Math.min(STUDY_DESKTOP_MAX_SECONDS, Math.floor(n)) : 0;

export function makeStudyDesktopPodState(input: {
  playing: boolean; current: { id: string; title?: string } | null;
  queue: readonly { id: string }[];
  currentTime: number; duration: number;
}): StudyDesktopPodState {
  const current = input.current;
  const index = current ? input.queue.findIndex(track => track.id === current.id) : -1;
  const title = current && typeof current.title === "string"
    ? Array.from(current.title.replace(/[\u0000-\u001f\u007f-\u009f\u202a-\u202e\u2066-\u2069]/g, " ").trim()).slice(0, STUDY_DESKTOP_MAX_TITLE).join("")
    : "";
  const durationSeconds = current ? boundedSeconds(input.duration) || null : null;
  const elapsed = current ? boundedSeconds(input.currentTime) : 0;
  return {
    type: "study-desktop-pod-state",
    playing: Boolean(current && input.playing), hasTrack: Boolean(current), title,
    canPrevious: index > 0, canNext: index >= 0 && index < input.queue.length - 1,
    elapsedSeconds: durationSeconds === null ? elapsed : Math.min(elapsed, durationSeconds),
    durationSeconds,
  };
}
