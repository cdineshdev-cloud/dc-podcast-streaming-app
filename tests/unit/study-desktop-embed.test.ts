import { describe, expect, it } from "vitest";
import { isStudyDesktopEmbedDocument, makeStudyDesktopPodState, readStudyDesktopParentMessage, STUDY_DESKTOP_EMBED_PATH, STUDY_DESKTOP_ORIGIN } from "../../src/lib/study-desktop-embed";

describe("Study Desktop listener boundary", () => {
  const request = { pathname: STUDY_DESKTOP_EMBED_PATH, search: "", method: "GET", headers: new Headers() };
  it("allows only the exact listener document", () => {
    expect(isStudyDesktopEmbedDocument(request)).toBe(true);
    expect(isStudyDesktopEmbedDocument({ ...request, method: "HEAD" })).toBe(true);
    for (const pathname of ["/", "/admin", "/api/auth", "/EMBED/STUDY-DESKTOP", STUDY_DESKTOP_EMBED_PATH + "/"]) {
      expect(isStudyDesktopEmbedDocument({ ...request, pathname })).toBe(false);
    }
    expect(isStudyDesktopEmbedDocument({ ...request, search: "?admin=1" })).toBe(false);
    expect(isStudyDesktopEmbedDocument({ ...request, method: "POST" })).toBe(false);
    for (const key of ["rsc", "next-router-state-tree", "next-router-prefetch", "next-router-segment-prefetch", "purpose", "sec-purpose"]) {
      expect(isStudyDesktopEmbedDocument({ ...request, headers: new Headers({ [key]: "prefetch" }) })).toBe(false);
    }
  });
  it("requires the exact parent origin, window and fixed command shape", () => {
    const parent = {};
    const event = { origin: STUDY_DESKTOP_ORIGIN, source: parent };
    const hello = { type: "study-desktop-pod-hello", v: 1 };
    expect(readStudyDesktopParentMessage({ ...event, data: hello }, parent)).toEqual(hello);
    for (const action of ["play", "pause", "previous", "next"]) {
      const data = { type: "study-desktop-pod-command", v: 1, action };
      expect(readStudyDesktopParentMessage({ ...event, data }, parent)).toEqual(data);
      expect(readStudyDesktopParentMessage({ ...event, data: { ...data, url: "https://invalid.example" } }, parent)).toBeNull();
    }
    expect(readStudyDesktopParentMessage({ ...event, origin: STUDY_DESKTOP_ORIGIN + ".invalid.example", data: hello }, parent)).toBeNull();
    expect(readStudyDesktopParentMessage({ ...event, source: {}, data: hello }, parent)).toBeNull();
    expect(readStudyDesktopParentMessage({ ...event, data: { ...hello, action: "play" } }, parent)).toBeNull();
    expect(readStudyDesktopParentMessage({ ...event, data: { type: "study-desktop-pod-command", v: 1, action: "seek" } }, parent)).toBeNull();
    const seek = { type: "study-desktop-pod-command", v: 1, action: "seek", seconds: 10.5 };
    expect(readStudyDesktopParentMessage({ ...event, data: seek }, parent)).toEqual(seek);
    for (const seconds of [-1, NaN, Infinity, 30*24*60*60+1, "10"]) {
      expect(readStudyDesktopParentMessage({ ...event, data: { ...seek, seconds } }, parent)).toBeNull();
    }
    for (const v of [0,2,"1",undefined]) expect(readStudyDesktopParentMessage({ ...event, data: { ...hello, v } }, parent)).toBeNull();
    expect(readStudyDesktopParentMessage({ ...event, data: { ...seek, token: "fake" } }, parent)).toBeNull();
  });
  it("reports bounded actual state without IDs, media URLs or bidi/control codes", () => {
    const current = { id: "synthetic-a", title: "\u202e" + "𐐀".repeat(200) };
    const state = makeStudyDesktopPodState({ current, queue: [current, { id: "synthetic-b" }], playing: true, currentTime: 120, duration: 100 });
    expect(state).toEqual({ type: "study-desktop-pod-state", v: 1, playing: true, loading: false, failed: false, hasTrack: true, title: "𐐀".repeat(160), canPrevious: false, canNext: true, canSeek: true, elapsedSeconds: 100, durationSeconds: 100 });
    expect(makeStudyDesktopPodState({ current, queue: [current], playing: false, currentTime: Infinity, duration: NaN })).toMatchObject({ playing: false, elapsedSeconds: 0, durationSeconds: null });
    expect(makeStudyDesktopPodState({ current: null, queue: [], playing: true, currentTime: 5, duration: 10 })).toEqual({ type: "study-desktop-pod-state", v: 1, playing: false, loading: false, failed: false, hasTrack: false, title: "", canPrevious: false, canNext: false, canSeek: false, elapsedSeconds: 0, durationSeconds: null });
  });
});
