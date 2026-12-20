# Vercel deployment

1. Create a private GitHub repository and push the reviewed source.
2. Import that repository into a new Vercel project.
3. Add every key from `.env.example` to Development, Preview and Production as appropriate. Use Secret type for service-account and Cloudinary credentials.
4. Add the production domain to Firebase authorized domains.
5. Deploy Firestore Rules and indexes separately with Firebase CLI.
6. Run the full quality gate before production promotion.
7. Test the preview deployment, then promote the tested production build.

## Production verification

- Public home loads without login.
- Admin login accepts only the approved account.
- A test draft remains private.
- A published episode streams with seek and range behavior.
- Offline download survives app close/reopen on supported devices.
- Security headers, service worker and manifest are present.
- Vercel logs contain no runtime errors after the smoke test.

## Cloudflare Workers production

Use the existing `dc-podcast-streaming-app` Worker, linked to this repository's
`main` branch (root `/`). Use Node.js 24 and install from the committed lockfile.
In Workers Builds, set the build command to `npm run build:workers` and the
deploy command to `npm run deploy:workers`. Build and deploy are separate so
the Next.js build is not repeated. Leave production builds enabled.

The checked-in Wrangler file points both the script and its
`WORKER_SELF_REFERENCE` binding at the same Worker. The Cloudinary asset
folder is separate and must not be renamed. This configuration does not
provision R2, KV, Durable Objects, Cloudflare Images, or any paid resource.

- Build variables: the six public `NEXT_PUBLIC_FIREBASE_*` values listed in
  `.env.example`. Next.js embeds these into the client bundle. Confirm the
  Worker hostname is an authorized domain in the app's Firebase Authentication settings.
- Worker **runtime secrets**, not build variables or Git files:
  `FIREBASE_SERVICE_ACCOUNT_BASE64` (or the three server-only Firebase
  alternatives listed in `.env.example`), `CLOUDINARY_CLOUD_NAME`,
  `CLOUDINARY_API_KEY`, and `CLOUDINARY_API_SECRET`. Set `ADMIN_EMAILS` at
  runtime only if using an explicit allowlist rather than a Firebase
  `admin: true` custom claim. An allowlisted email must be verified.
  Keep the settings encrypted and never include their values in source or logs.
- If server credentials were previously entered into Workers Builds, provision
  the runtime bindings first, verify the app, then remove redundant build
  copies. Do not remove the public Firebase build settings.

Before releasing, run `npm ci`, `npm run lint`, `npm run typecheck`,
`npm test`, and `npm run build:workers`. Use `npm run preview:workers`
on the built output to exercise Workers runtime. A build alone does not verify
Firebase Admin, Cloudinary, audio, or the service worker. On the exact deployed
Git commit, verify listener playback, signed-in admin access, non-admin denial,
signed upload and deletion of one disposable test audio, and downloaded playback
after going offline. Do not use existing episodes as deletion fixtures.

For a one-time migration when **all five runtime values already exist in this project's encrypted or authorized Cloudflare Build settings**, set the production deploy command to `node scripts/migrate-worker-secrets.mjs` for the initial release. It transfers only the five named values to the same Worker's encrypted runtime, never prints them, and removes its private temporary file. After confirming the runtime bindings, restore `npm run deploy:workers`. This bootstrap is not for previews or routine deploys.

The Workers adapter's minifier chain (four npm audit findings from one advisory) is pinned to the patched Terser 5.51.3 under `@node-minify/terser`. Remove the override only after upstream resolves [GHSA-6jpm-p5cq-9q44](https://github.com/advisories/GHSA-6jpm-p5cq-9q44) in its dependency chain. ESLint 9.39.5 is a compatibility pin; it is an end-of-life tooling line, so revisit when the Next.js lint plugins support ESLint 10.
