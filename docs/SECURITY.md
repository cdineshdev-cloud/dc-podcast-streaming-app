# Security model

- Default-deny Firestore rules; only published content is public.
- Firebase Admin verifies ID tokens and session cookies with revocation checks.
- Every admin mutation repeats server authorization and Zod validation.
- Cloudinary secrets exist only in server environment variables.
- Direct uploads are signed and scoped to application folders.
- Parent deletion is blocked while children exist.
- Audit logs are append-only from the client perspective.
- CSP, clickjacking, MIME-sniffing, referrer and browser-permission headers are configured.
- CI runs lint, type checks, unit tests, production build and high-severity dependency audit.

## Response checklist

If a credential is exposed: rotate it, remove it from Vercel and Git history, revoke sessions, inspect audit logs and redeploy. If an audio asset is replaced maliciously: unpublish its Firestore metadata, invalidate/delete the Cloudinary public ID and inspect admin access logs.
