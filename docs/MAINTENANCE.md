# Maintenance

## Each release

1. Review dependency updates and release notes.
2. Run the full quality gate and Playwright tests.
3. Verify Firebase Rules with emulator tests before deploying changes.
4. Test one real audio upload, publish, stream, offline download and deletion.
5. Check for orphaned Cloudinary public IDs and Firestore episode records.
6. Review append-only admin audit logs.
7. Verify service-worker cache version when changing shell behavior.

## Data consistency

Episode deletion first removes the Cloudinary asset, then metadata. Parent podcast/playlist deletion is rejected when children exist. For bulk operations, use a reviewed server script with a dry-run report and explicit confirmation.
