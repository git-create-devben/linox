# Clothing catalog and GLB status — 2026-11-30

The user explicitly authorized saving the catalog to the database. `scripts/save-clothing-catalog.mjs --apply` saved six homepage looks and 20 homepage products and added 30 studio records. Firestore readback confirmed 65 studio products with zero malformed catalog records. Existing prices and metadata were preserved; new products remain unpriced. Before-write backups are in `.backups/clothing-catalog/`.

The studio catalog normalizes legacy imports on reads and upserts. Missing tags, model descriptors and asset arrays receive defaults. The builder also normalizes incoming products and guards tag access in recommendations, search and fit scoring, preventing the reported undefined `includes` crash.

The seven tracksuit sets have separate front/back jacket and bottom crops under `public/assets/new-arrivals/studio/`. These are image crops, not new garment designs.

## Local pregenerated 3D `.glb` previews ($0 workflow)

All 45 published admin `t` (tops) and `k` (bottoms) products in `studio_products` now have pregenerated, content-hashed `.glb` files in `public/assets/3d/local/` (~4.65 MB total, largest file ~152 KB) indexed by `public/assets/3d/local/manifest.json` and synced to Firestore.

- **Generator (`scripts/local-garment-mesh.mjs`, `scripts/build-local-garments.mjs`):** Builds closed-volume 3D previews across six reusable garment patterns (`tee`, `crop`, `tank`, `jacket`, `shorts`, `trousers`) using Three.js and Sharp locally at `$0` cost (no hosted AI 3D generation API or runtime generation). When a product has no back photo (`180°` spin frame), plain fabric color is used on the back rather than inventing back artwork. These are approximate 3D previews, not rigged or avatar-fitted garments.
- **Deployment & caching:** Files live as static assets under `public/assets/3d/local/` and deploy with the Next.js site to CDN (`Cache-Control: public, max-age=31536000, immutable` for content-hashed `*.glb` files in `next.config.ts`). `GlbSpinViewer.tsx` keeps the WebGL viewer mounted across product swaps and caches recent GLB buffers in `src/lib/glb-buffer-cache.ts`.
- **Pre-build gate:** `package.json` runs `node scripts/verify-local-garments.mjs` in `prebuild` to verify every manifest entry's GLB header, mesh/images, SHA-256 content hash, and absence of stale unreferenced `.glb` files on disk.
- **Legacy AI reference:** One earlier hosted AI mesh (`/assets/3d/garments/linox-vintage-washed-tee-charcoal.glb`) remains unused in favor of the local pregenerated pipeline; `scripts/generate-studio-glbs.mjs` is retained only if paid hosted AI generation is ever opted into later.

## Pre-baked per-garment avatar layers ($0 runtime swap)

`BuilderPhotoStage.tsx` now composites pre-baked per-garment transparent WebP overlays (`public/assets/studio-layers/<influencerId>/<productKey>.webp`, indexed in `public/assets/studio-layers/manifest.json`) directly onto Marcus and Sora in Photo mode using the same 420ms sweep animation as Sora's built-in pieces.

- **Loader & wiring:** `src/lib/studio-avatar-layers.ts`, `src/lib/studio-avatar-layers-server.ts`, `src/app/builder/page.tsx`, `src/components/OutfitBuilderSection.tsx`, `src/components/builder/BuilderStage.tsx`, and `src/components/builder/BuilderPhotoStage.tsx`.
- **Pre-baker (`scripts/prebake-avatar-layers.mjs`, `pnpm run studio:avatar-layers`):** Uses free Hugging Face Virtual Try-On (`franciszzj/Leffa` with `steps >= 30`, fallback `yisol/IDM-VTON` for tops), caches raw renders in `.linox-cache/avatar-raw/`, extracts a clean feathered garment-only WebP (preserving face, hands, accessories, and transparent backdrop), and writes `manifest.json` after each item.
- **Current status:** `1/45` admin garments baked (`linox-tracksuit-white-blue-jacket` on Marcus, verified live in Aside browser). The remaining `44` paused when anonymous Hugging Face ZeroGPU hit its daily IP quota; set a free `HF_TOKEN` in `.env.local` (or run after quota reset) and run `pnpm run studio:avatar-layers` to finish the rest at `$0`.

Verification: `pnpm test`, `pnpm lint`, `pnpm build` (including `prebuild` GLB verification), and Aside browser visual checks on `/`, `/builder` (both 3D `.glb` previews and live avatar cloth swap on Marcus and Sora) passed. Avatar fitting/rigging for 3D `.glb` meshes is not part of the approximate local preview workflow.
