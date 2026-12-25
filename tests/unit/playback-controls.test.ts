import { describe, expect, it } from "vitest";
import { displayRemainingTime, playbackPositionText, queueNavigation } from "@/components/player/playback-controls";

describe("playback control semantics", () => {
  const queue = [{ id: "a" }, { id: "b" }, { id: "c" }];
  it("does not advertise navigation past either end or for an unknown current item", () => {
    expect(queueNavigation(queue, "a")).toEqual({ canPrevious: false, canNext: true });
    expect(queueNavigation(queue, "b")).toEqual({ canPrevious: true, canNext: true });
    expect(queueNavigation(queue, "c")).toEqual({ canPrevious: true, canNext: false });
    expect(queueNavigation(queue, "missing")).toEqual({ canPrevious: false, canNext: false });
    expect(queueNavigation([{ id: "a" }], "a")).toEqual({ canPrevious: false, canNext: false });
    expect(queueNavigation([], undefined)).toEqual({ canPrevious: false, canNext: false });
  });
  it("communicates elapsed and remaining without fabricating an unknown duration", () => {
    expect(playbackPositionText(1, 40)).toBe("1 second elapsed, 39 seconds remaining");
    expect(playbackPositionText(3661, 7322)).toBe("1 hour 1 minute 1 second elapsed, 1 hour 1 minute 1 second remaining");
    expect(playbackPositionText(50, 40)).toBe("40 seconds elapsed, 0 seconds remaining");
    expect(playbackPositionText(3, 0)).toBe("3 seconds elapsed, duration unavailable");
    expect(playbackPositionText(NaN, Infinity)).toBe("0 seconds elapsed, duration unavailable");
    expect(displayRemainingTime(1, 40)).toBe("-0:39");
    expect(displayRemainingTime(0, 0)).toBe("—");
  });
});
