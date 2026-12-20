# DC Podcast Studio

A mobile-first podcast streaming PWA built with Next.js, TypeScript, Firebase and Cloudinary. Public listeners browse, stream, react, resume and download episodes inside the app without creating an account. Only server-authorized administrators can manage content.

## Product highlights

- Category → Podcast → Playlist → Episode catalog
- Persistent global player with mini and full-screen views
- Play/pause, queue, previous/next, ±10 seconds, seek, volume, repeat, speed 0.5×–3× and sleep timer
- Media Session metadata and headset/lock-screen actions where supported
- Device-local listening history, reactions, progress and preferences
- In-app offline audio stored with Cache Storage plus IndexedDB metadata
- Installable PWA shell with safe service-worker updates
- Google admin sign-in backed by a Firebase server session
- Server-side admin authorization through custom claim or a protected environment allowlist
- Signed direct Cloudinary uploads; API secret never reaches the browser
- Firestore rules for published public reads and admin-only writes
- Admin CRUD, drafts/publishing, upload progress, audit logging and guarded parent deletion
- Responsive dark/light UI, keyboard focus, reduced-motion support and semantic controls

The app uses a visible demo catalog when Firebase is not configured, so UI and player work can be reviewed safely. Production content is loaded from Firestore when the environment is present.

## Local setup

Requirements: Node.js 24 and npm 11+.

1. Copy `.env.example` to `.env.local` and add the required values. Never commit `.env.local`.
2. Install dependencies with `npm ci`.
3. Run `npm run dev`.
4. Open `http://localhost:3000` and `/admin`.

## Quality commands

```bash
npm run lint
npm run typecheck
npm test
npm run build
npm run test:e2e
```

## Setup documentation

- [Architecture](docs/ARCHITECTURE.md)
- [Firebase setup](docs/FIREBASE_SETUP.md)
- [Cloudinary setup](docs/CLOUDINARY_SETUP.md)
- [Admin setup](docs/ADMIN_SETUP.md)
- [Testing](docs/TESTING.md)
- [Deployment](docs/DEPLOYMENT.md)
- [Platform limitations](docs/PLATFORM_LIMITATIONS.md)
- [Maintenance](docs/MAINTENANCE.md)
- [Security](docs/SECURITY.md)

## Repository safety

This is an isolated project. It does not import, deploy or modify Vocabs or any other application. Secrets belong only in local/Vercel environment variables.
