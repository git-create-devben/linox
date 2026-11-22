# Handoff: move LINOX file storage to Firebase (for App Hosting deploy)

Doing: replacing local-disk storage so the app can deploy to Firebase App Hosting (serverless, no persistent disk).
Paystack checkout (NGN) is done, tested and committed; orders already live in Firestore (`src/lib/orders-store.ts`).
Git: branch `main`, clean after the studio security commits. Data in `.linox-data/` is dummy, so no data migration — just switch storage.

Disk users to replace (DATA_ROOT/CACHE_ROOT):
- `src/lib/homepage-store.ts` -> Firestore doc (homepage.json). Checkout prices come from here.
- `src/lib/studio-store.ts` -> Firestore collections (catalog.json products, jobs.json, look-cache.json); cache files -> Firebase Storage.
- `src/lib/fal-studio.ts`, `src/lib/asset-processor.ts`, `src/app/api/studio/assets/[...path]/route.ts` -> read/write images/GLBs via Storage.
- `src/app/api/admin/homepage/upload/route.ts` writes into `public/` -> Storage.
- `src/lib/studio-worker.ts` is a long-running poller: needs a Cloud Run job, or disable heavy studio features at launch (ask user).

Next action: read `src/lib/homepage-store.ts`, add `src/lib/firebase-storage.ts` (Admin SDK bucket helper), then port homepage-store to Firestore `site/homepage` keeping its exported API; run `pnpm test && npx tsc --noEmit`.
Rules: write new code split by responsibility (user hates big files / no DRY/SRP). Never commit `linox-fsa.json` (key file) or `.env*`. No AI attribution in commits.
Open questions: studio worker at launch — Cloud Run job or switch off? Storage bucket name/rules to confirm with user.
**Autostart:** no
