# Body-hug lookbook import — 2026-11-30

Source: user-supplied LINOX_lookbook_logo_updated.pdf, five raster pages. Original embedded 1190×1684 artwork extracted with Poppler; front/back garment regions cropped with Sharp without inventing logos or garment designs. Five color/gender records: men's soft pink Plain Body-Hug Tee; women's Body-Hug Crop Top in Crisp White, Jet Black, Washed Ash Grey, Soft Pink.

Saved to Firestore site/homepage under Shirts as two garment styles (one and four color options) and five studio_products top records, with front/back spin frames and matching male/female filters. Import is idempotent and preserves existing studio records and rail prices. Prices are unprovided and remain zero. No pants or accessories in model photographs were imported as standalone products.

Script: scripts/import-body-hug-lookbook.mjs. Dry run by default, --apply saves after backing up the catalog to .backups/clothing-catalog/. Input intermediates live under tmp/pdfs/new-lookbook/. Ten WebP images live in public/assets/drop/body-hug/. Deployment must include them; no deployment was performed.

Verification: original five pages visually reviewed; representative front/back crops inspected; Firestore readback confirmed two Shirts entries with 1+4 colors and five studio records; TypeScript and whitespace checks passed. Aside browser confirmed women's crop tops and men's fitted tee appear in their builder filters. No new GLBs were generated and no paid generation service was used.

GLB is a free file format. Locally authored/procedural models can be exported without per-model service fees, but accurate garment meshes, UV textures, rigging and avatar fit still need authoring. The previous photo-to-3D workflow used a hosted AI service with a free quota; pre-generation avoids runtime generation but does not itself make hosted compute free.
