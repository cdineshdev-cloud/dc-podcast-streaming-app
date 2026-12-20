# Pod health check

## Changes
- Admin and listener share one theme preference. The initial document and page transition metadata both use that theme; an existing local theme is carried forward without affecting login or session cookies.
- Track changes invalidate older asynchronous loads, stop the previous source, and discard unused temporary audio URLs. Progress is checkpointed per episode (including seeks, pauses and completion). Playback failures offer a retry using the existing Play control.
- Playback position now has its own context, separate from the catalog. Progress and reactions are persisted with atomic IndexedDB updates, and reopening Now Playing shows the active sleep timer.
- The offline banner no longer covers page navigation. Invalid or partial offline responses are rejected. An installed service worker update waits for older tabs to close before replacing their shell; existing audio storage is untouched.
- Admin create/edit and the audit entry commit together. Error responses no longer disclose service internals. Existing Firebase authorization, storage provider settings, and production data are unchanged.

## Verification and limits
- A synthetic JSDOM comparison with the previous live player measured four catalog re-renders for four playback position updates versus zero in the candidate. This isolates playback ticks between progress checkpoints; it is not a device CPU or Lighthouse benchmark.
- Tests use synthetic playback and fixture admin requests. They do not upload, edit, or delete production media. Production dependencies were checked with npm audit; this is not a complete security certification.
- A browser and viewport emulation do not verify physical Chrome/Android or Safari/iOS, native status-bar rendering, Bluetooth, phone calls, lock-screen playback, battery usage, or multi-hour playback.
- Media deletion still spans Firestore and the audio provider; a failure between systems can need reconciliation. Abandoned upload staging objects need an independently reviewed retention/cleanup policy. No retention or provider setting was changed.
- Repeatable in production: open Home and a published playlist, play/seek briefly, change a theme, verify Admin navigation and the expected unauthenticated response, and verify the manifest/icons without writing production content.
