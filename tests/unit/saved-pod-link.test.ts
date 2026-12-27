import { expect, it } from "vitest";
import { makeSavedPodLink, readSavedPodLink } from "../../src/lib/saved-pod-link";

it("round-trips a public saved episode list without URLs, tokens or audio", () => {
  const link = new URL(makeSavedPodLink(["episode_1", "episode-2", "episode_1"])!);
  expect(link.origin).toBe("https://dc-podcast-streaming-app-hygu.vercel.app");
  expect(link.search).toBe("?view=downloads");
  expect(readSavedPodLink(link.hash)).toEqual(["episode_1", "episode-2"]);
});
it("rejects arbitrary URLs, malformed or excessive lists", () => {
  for (const hash of ["#saved=https://other.example/audio", "#saved=a,,b", "#saved=%2Fa", "#other=a", "#saved="]) expect(readSavedPodLink(hash)).toEqual([]);
  expect(makeSavedPodLink(["https://other.example/a"])).toBeNull();
  expect(makeSavedPodLink(Array.from({ length: 101 }, (_, i) => String(i)))).toBeNull();
});
