# Firebase setup

1. Create a new Firebase project dedicated to this app. Do not reuse the Vocabs project.
2. Add a Web App and copy its public config into the `NEXT_PUBLIC_FIREBASE_*` variables.
3. In Authentication, enable Google as a sign-in provider.
4. Add local and production domains under Authentication → Settings → Authorized domains.
5. Create Firestore in the region closest to the audience. Keep the region immutable decision documented.
6. Deploy rules and indexes from this repository:

```bash
firebase use <project-id>
firebase deploy --only firestore:rules,firestore:indexes
```

7. Create a least-privilege service account for the Next.js server. Encode the JSON without printing it and store it as `FIREBASE_SERVICE_ACCOUNT_BASE64`, or set the three individual server fields.
8. Put the approved Google email in the server-only `ADMIN_EMAILS` variable for initial setup.

## Custom claim option

For stronger role administration, set `admin: true` through a trusted Admin SDK script, then force the user to sign in again. Firestore Rules use the custom claim. The server accepts either this claim or the environment allowlist; neither is editable by a public client.

## Verification

- A signed-out browser can query published documents.
- A signed-out browser cannot read draft documents or write any content.
- An authenticated non-admin cannot access `/api/admin/*`.
- The approved admin can create a draft, publish it and see it appear publicly.
