# Architecture

## Trust boundaries

1. **Public browser:** can read only Firestore documents whose `status` is `published`. Listener history, reactions and offline media remain on the device.
2. **Admin browser:** signs in with Google, but all privileged requests still require a verified `httpOnly` Firebase session cookie.
3. **Next.js server:** verifies the session, validates input with Zod, signs Cloudinary uploads and performs Firestore mutations.
4. **Cloudinary:** stores audio and cover assets. The browser receives a short-lived signature, never the API secret.
5. **Firestore:** stores structured catalog metadata and append-only audit entries, never binary audio.

## Data flow

- Published catalog: Firestore → Firebase web SDK → public UI.
- Audio streaming: Cloudinary delivery URL → browser audio element.
- Offline download: Cloudinary response → Cache Storage; record → IndexedDB.
- Admin login: Google popup → Firebase ID token → `/api/auth/session` → verified Firebase session cookie.
- Admin upload: `/api/admin/upload-signature` → signed direct browser upload → Cloudinary URL/public ID → `/api/admin/content` → Firestore.

## Main collections

- `categories`
- `podcasts`
- `playlists`
- `episodes`
- `adminSettings`
- `uploadRecords`
- `adminAuditLogs`

Every content document uses a stable Firestore ID, integer `order` and `draft` or `published` status. Episodes keep their Cloudinary public ID so authorized deletion can remove the asset and metadata consistently.

## Local listener data

IndexedDB database `dc-podcast-listener-v1` stores episode progress, completion, reactions, preferences and download records. Cache Storage `dc-podcast-audio-v1` stores user-requested offline audio. The public site has no listener identity database.
