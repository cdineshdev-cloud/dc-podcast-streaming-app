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

export async function saveB2Block(job: string, index: number, data: Uint8Array) {
  const { client, Bucket } = storage();
  const Key = `pod/staging/${job}/${index}`;
  const result = await client.send(new PutObjectCommand({ Bucket, Key, Body: data, ContentLength: data.length, ContentType: "application/octet-stream" }));
  if (!result.VersionId) throw new Error("Backblaze did not identify the upload block.");
  return result.VersionId;
}

export async function assembleB2Audio(
  job: string, key: string, size: number,
  blocks: Array<{ index: number; size: number; version: string }>,
) {
  const format = audioType(key);
  if (!format || !audioKeyPattern.test(key)) throw new Error("Invalid audio destination.");
  const { client, Bucket } = storage();
  const body = Buffer.alloc(size);
  let offset = 0;
  for (const block of blocks) {
    const Key = `pod/staging/${job}/${block.index}`;
    const result = await client.send(new GetObjectCommand({ Bucket, Key, VersionId: block.version }));
    const bytes = await result.Body?.transformToByteArray();
    if (!bytes || bytes.length !== block.size || offset + bytes.length > size) throw new Error("Upload block length does not match.");
    body.set(bytes, offset);
    offset += bytes.length;
  }
  if (offset !== size) throw new Error("Audio upload is incomplete.");
  await client.send(new PutObjectCommand({ Bucket, Key: key, Body: body, ContentLength: size, ContentType: format.contentType }));
  return format;
}

export async function cleanB2Blocks(job: string, blocks: Array<{ index: number; version: string }>) {
  const { client, Bucket } = storage();
  const outcomes = await Promise.allSettled(blocks.map(({index, version}) => client.send(new DeleteObjectCommand({ Bucket, Key: `pod/staging/${job}/${index}`, VersionId: version }))));
  return outcomes.every(x => x.status === "fulfilled");
}
