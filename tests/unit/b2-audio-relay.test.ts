// @vitest-environment node
import { expect, it } from "vitest";
import { audioChunkBytes, audioChunkSize, relayMaxAudioBytes, validAudioJob } from "@/lib/b2-audio-chunks";

it("splits the real upload size into individually accepted request sizes", () => {
  const size = 7_093_205;
  const blocks = [0, 1, 2].map(index => audioChunkSize(size, index));
  expect(blocks).toEqual([audioChunkBytes, audioChunkBytes, 801749]);
  expect(blocks.every(value => value < 4_500_000)).toBe(true);
  expect(blocks.reduce((a, b) => a + b, 0)).toBe(size);
  expect(audioChunkSize(size, 3)).toBe(0);
});

it("rejects invalid boundaries and arbitrary staging identifiers", () => {
  expect(audioChunkSize(relayMaxAudioBytes + 1, 0)).toBe(0);
  expect(audioChunkSize(123, -1)).toBe(0);
  expect(audioChunkSize(123, 0.5)).toBe(0);
  expect(validAudioJob("../../existing-record")).toBe(false);
  expect(validAudioJob("b640090d-a209-4da1-ad53-de13b336e924")).toBe(true);
});
