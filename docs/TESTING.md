# Testing

## Automated layers

- `npm run lint`: ESLint and Next.js rules.
- `npm run typecheck`: strict TypeScript validation.
- `npm test`: Vitest unit and catalog integrity checks.
- `npm run build`: production Next.js compilation.
- `npm run test:e2e`: Playwright on desktop Chromium and Pixel 7 emulation.
- `npm audit --audit-level=high`: dependency vulnerability gate.

## Manual device matrix

Verify before calling a release complete:

- Android Chrome browser and installed PWA
- iPhone Safari and Add to Home Screen
- Desktop Chrome, Edge, Firefox and Safari where available
- Bluetooth/headset controls and lock screen
- Incoming call/audio interruption recovery
- One-to-three-hour real episodes
- Slow and interrupted network
- Offline launch after fully closing the PWA
- Low storage and quota rejection
- Firebase authorized and unauthorized Google accounts
- Upload retry, replacement, deletion and Firestore/Cloudinary consistency

Browser and OS limitations must be recorded rather than marked as passed without a physical-device result.
