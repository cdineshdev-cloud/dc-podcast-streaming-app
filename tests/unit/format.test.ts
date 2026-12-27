import { describe, expect, it } from "vitest";
import { formatBytes, formatTime } from "@/lib/format";

describe("formatTime", () => {
  it("formats minutes", () => expect(formatTime(65)).toBe("1:05"));
  it("formats long podcast durations", () => expect(formatTime(7_445)).toBe("2:04:05"));
  it("handles invalid values safely", () => expect(formatTime(Number.NaN)).toBe("0:00"));
});

describe("formatBytes", () => {
  it("uses readable units", () => expect(formatBytes(1_048_576)).toBe("1.0 MB"));
});


it("renders duplicate numbered or Markdown episode descriptions without exposing markup",async()=>{
  const {displayEpisodeDescription}=await import("@/lib/format");
  expect(displayEpisodeDescription("Ikigai (生き甲斐)","1. Ikigai (生き甲斐)")).toBe("");
  expect(displayEpisodeDescription("Kaizen","**Kaizen**")).toBe("");
  expect(displayEpisodeDescription("Kaizen","Learn **small habits** today")).toBe("Learn small habits today");
});
