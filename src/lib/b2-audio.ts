import "server-only";
import { randomUUID } from "node:crypto";
import { DeleteObjectCommand, GetObjectCommand, HeadObjectCommand, PutObjectCommand, S3Client } from "@aws-sdk/client-s3";
import { getSignedUrl } from "@aws-sdk/s3-request-presigner";
import { audioKeyPattern, audioType, b2Host, maxAudioBytes } from "./b2-audio-format";

export const uploadToB2 = () => process.env.POD_AUDIO_PROVIDER === "b2";
let client: S3Client | undefined;
function storage() {
  const region = process.env.B2_AUDIO_REGION?.trim();
  const endpoint = b2Host(region);
  const Bucket = process.env.B2_AUDIO_BUCKET?.trim();
  const accessKeyId = process.env.B2_AUDIO_KEY_ID?.trim();
  const secretAccessKey = process.env.B2_AUDIO_APPLICATION_KEY?.trim();
  if (!region || !endpoint || !Bucket || !/^[a-zA-Z0-9-]{6,63}$/.test(Bucket) || !accessKeyId || !secretAccessKey) throw new Error("B2 audio storage is not configured.");
  client ??= new S3Client({ region, endpoint, forcePathStyle: true, credentials: { accessKeyId, secretAccessKey }, requestChecksumCalculation: "WHEN_REQUIRED", responseChecksumValidation: "WHEN_REQUIRED" });
  return { client, Bucket };
}

export async function signAudioUpload(filename: string, size: number) {
  const format = audioType(filename);
  if (!format || !Number.isSafeInteger(size) || size < 1 || size > maxAudioBytes) throw new Error("Choose a supported audio file under 100 MB.");
  const { client, Bucket } = storage();
  const key = `pod/audio/${randomUUID()}.${format.extension}`;
  const uploadUrl = await getSignedUrl(client, new PutObjectCommand({ Bucket, Key: key, ContentType: format.contentType, ContentLength: size }), { expiresIn: 600, signableHeaders: new Set(["content-type", "content-length"]) });
  return { provider: "b2", uploadUrl, key, ...format };
}

export async function checkB2Audio(Key: string) {
  const format = audioType(Key);
  if (!audioKeyPattern.test(Key) || !format) throw new Error("Invalid audio key.");
  const { client, Bucket } = storage();
  const object = await client.send(new HeadObjectCommand({ Bucket, Key }));
  const size = object.ContentLength ?? 0;
  if (size < 1 || size > maxAudioBytes || object.ContentType !== format.contentType) throw new Error("Uploaded audio did not pass validation.");
  return { size, extension: format.extension, versionId: object.VersionId };
}

export async function b2PlaybackUrl(Key: string) {
  if (!audioKeyPattern.test(Key)) throw new Error("Invalid audio key.");
  const { client, Bucket } = storage();
  return getSignedUrl(client, new GetObjectCommand({ Bucket, Key }), { expiresIn: 3600 });
}

export async function removeB2Audio(Key: string) {
  if (!audioKeyPattern.test(Key)) throw new Error("Invalid audio key.");
  const { client, Bucket } = storage();
  let versionId: string | undefined;
  try { versionId = (await client.send(new HeadObjectCommand({ Bucket, Key }))).VersionId; }
  catch (error) { if ((error as { $metadata?: { httpStatusCode?: number } }).$metadata?.httpStatusCode === 404) return; throw error; }
  if (!versionId) throw new Error("Cannot confirm the Backblaze file version for deletion.");
  await client.send(new DeleteObjectCommand({ Bucket, Key, VersionId: versionId }));
}
