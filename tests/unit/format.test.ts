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
