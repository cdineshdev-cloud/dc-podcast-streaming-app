/** Fixed integration boundary. Never derive a trusted origin or player
 * command from URLs, query parameters, referrers or message payloads. */
export const STUDY_DESKTOP_ORIGIN = "https://study-desktop-dc.vercel.app";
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

export const STUDY_DESKTOP_PROTOCOL_VERSION = 1 as const;
export type StudyDesktopPodAction = "play" | "pause" | "previous" | "next" | "seek" | "speed";
type ActionPayload = { action: Exclude<StudyDesktopPodAction, "seek" | "speed"> } |
  { action: "seek"; seconds: number } | { action: "speed"; rate: number };
type AudioCommand = { type: "study-desktop-pod-command"; v: 1 } & ActionPayload;
type VideoCommand = { type: "study-desktop-pod-video-command"; v: 1; playbackEpoch: number } & ActionPayload;
type ParentMessage = { type: "study-desktop-pod-hello"; v: 1 } | AudioCommand | VideoCommand;
export type StudyDesktopPodState = {
  type: "study-desktop-pod-state"; v: 1;
  playing: boolean; loading: boolean; failed: boolean; hasTrack: boolean; title: string;
  canPrevious: boolean; canNext: boolean; canSeek: boolean;
  elapsedSeconds: number; durationSeconds: number | null;
};

export function readStudyDesktopParentMessage(event: {
  origin: string; source: unknown; data: unknown;
}, parent: unknown): ParentMessage | null {
  if (!parent || event.origin !== STUDY_DESKTOP_ORIGIN || event.source !== parent ||
      !event.data || typeof event.data !== "object" || Array.isArray(event.data) || Object.getPrototypeOf(event.data) !== Object.prototype) return null;
  const data = event.data as Record<string, unknown>;
  const keys = Object.keys(data);
  const shape = (expected: string[]) => keys.length === expected.length && expected.every(key => Object.hasOwn(data,key));
  if (data.v !== STUDY_DESKTOP_PROTOCOL_VERSION) return null;
  if (shape(["type","v"]) && data.type === "study-desktop-pod-hello") {
    return { type: "study-desktop-pod-hello", v: 1 };
  }
  const video=data.type==="study-desktop-pod-video-command";
  if (!video && data.type !== "study-desktop-pod-command") return null;
  if(video && (typeof data.playbackEpoch!=="number"||!Number.isInteger(data.playbackEpoch)||data.playbackEpoch<1||data.playbackEpoch>4294967295))return null;
  const command=video?{type:"study-desktop-pod-video-command" as const,v:1 as const,playbackEpoch:data.playbackEpoch as number}:{type:"study-desktop-pod-command" as const,v:1 as const};
  const base=video?["type","v","playbackEpoch","action"]:["type","v","action"];
  const action = data.action;
  if (action === "speed") {
    if (!shape([...base,"rate"]) || typeof data.rate !== "number" || !Number.isFinite(data.rate) || data.rate < 0.25 || data.rate > 4) return null;
    return {...command,action,rate:data.rate};
  }
  if (action === "seek") {
    if (!shape([...base,"seconds"]) || typeof data.seconds !== "number" ||
        !Number.isFinite(data.seconds) || data.seconds < 0 || data.seconds > STUDY_DESKTOP_MAX_SECONDS) return null;
    return { ...command, action, seconds: data.seconds };
  }
  if (!shape(base) || (action !== "play" && action !== "pause" && action !== "previous" && action !== "next")) return null;
  return { ...command, action };
}

export type StudyDesktopVideoState = Omit<StudyDesktopPodState,"type"> & { type:"study-desktop-pod-video-state"; rate:number; rates:number[]; playbackEpoch:number };
export type StudyDesktopPlayerCommand = Exclude<ParentMessage,{type:"study-desktop-pod-hello"}>;

const boundedSeconds = (n: unknown) => typeof n === "number" && Number.isFinite(n) && n > 0
  ? Math.min(STUDY_DESKTOP_MAX_SECONDS, Math.floor(n)) : 0;

export function makeStudyDesktopPodState(input: {
  playing: boolean; loading?: boolean; failed?: boolean; current: { id: string; title?: string } | null;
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
    type: "study-desktop-pod-state", v: 1,
    playing: Boolean(current && input.playing), loading: Boolean(current && input.loading), failed: Boolean(current && input.failed), hasTrack: Boolean(current), title,
    canPrevious: index > 0, canNext: index >= 0 && index < input.queue.length - 1, canSeek: durationSeconds !== null,
    elapsedSeconds: durationSeconds === null ? elapsed : Math.min(elapsed, durationSeconds),
    durationSeconds,
  };
}

