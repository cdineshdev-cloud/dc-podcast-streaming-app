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
