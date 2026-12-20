// @vitest-environment node
import { afterEach, expect, it, vi } from "vitest";
import { b2PlaybackUrl, signAudioUpload } from "@/lib/b2-audio";
vi.mock("server-only", () => ({}));
afterEach(() => vi.unstubAllEnvs());

it("produces a short-lived PUT with size and type bound to the upload", async () => {
  vi.stubEnv("B2_AUDIO_REGION", "us-east-005");
  vi.stubEnv("B2_AUDIO_BUCKET", "test-pod-audio");
  vi.stubEnv("B2_AUDIO_KEY_ID", "test-id");
  vi.stubEnv("B2_AUDIO_APPLICATION_KEY", "not-a-real-key");
  const upload = await signAudioUpload("தமிழ்.MP3", 1234);
  const request = new URL(upload.uploadUrl);
  expect(request.origin).toBe("https://s3.us-east-005.backblazeb2.com");
  expect(request.pathname).toBe(`/test-pod-audio/${upload.key}`);
  expect(request.searchParams.get("X-Amz-Expires")).toBe("600");
  expect(request.searchParams.get("X-Amz-SignedHeaders")).toBe("content-length;content-type;host");
  expect(upload.uploadUrl).not.toContain("not-a-real-key");
  expect(await b2PlaybackUrl(upload.key)).toContain("X-Amz-Expires=3600");
  await expect(signAudioUpload("fake.html", 12)).rejects.toThrow();
  await expect(signAudioUpload("audio.mp3", 100 * 1024 ** 2 + 1)).rejects.toThrow();
});
