# Admin setup

The discreet `/admin` route is the only login surface. Public listeners never sign in.

## Authorization

- Google proves identity through Firebase Authentication.
- The browser sends a fresh Firebase ID token to `/api/auth/session`.
- The server rejects tokens older than five minutes for session creation.
- The server authorizes using `admin: true` or an email in `ADMIN_EMAILS`.
- A five-day `httpOnly`, `sameSite=lax`, secure-in-production session cookie protects the dashboard and every admin API.

## Safe first-admin flow

1. Add only the owner's exact Google email to `ADMIN_EMAILS` in Vercel.
2. Deploy and sign in once.
3. Optionally set the Firebase custom claim.
4. Remove stale or unnecessary allowlisted addresses.

Never store an admin email or role in a user-editable Firestore document and never rely on hiding the admin UI.
