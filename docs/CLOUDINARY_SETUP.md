# Cloudinary setup

1. Use the dedicated Cloudinary cloud selected for this project.
2. Store `CLOUDINARY_CLOUD_NAME`, `CLOUDINARY_API_KEY` and `CLOUDINARY_API_SECRET` as server-only Vercel variables. The secret must never use a `NEXT_PUBLIC_` prefix.
3. The server creates upload signatures for folders:
   - `dc-podcast-studio/audio`
   - `dc-podcast-studio/covers`
4. Audio uploads use Cloudinary's `video` resource type, as required for audio assets.
5. Large files upload directly from the browser to Cloudinary. This avoids Vercel function body limits. For assets above the Cloudinary single-request threshold, add a resumable chunked uploader before production use.

## Security notes

- Only a verified admin session can request a signature.
- Signatures use a timestamp, a generated public ID and fixed application folders.
- Deletion rejects public IDs outside `dc-podcast-studio/`.
- Draft metadata is blocked by Firestore rules. If draft audio itself must be non-public, configure authenticated/private Cloudinary delivery and return short-lived signed playback URLs.

## CORS and offline downloads

Confirm Cloudinary responses are readable by the production origin. Offline downloads require a CORS-readable response so the browser can place the blob in Cache Storage.
