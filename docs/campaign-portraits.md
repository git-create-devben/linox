# Campaign hero portraits

Three user-supplied photographs were processed with the built-in imagegen tool on 2026-11-29. Final cutouts are lossless WebP with alpha; no artificial upscaling was applied during export.

| Asset | Pixels | Framing |
| --- | --- | --- |
| `public/assets/campaign/street-uniform.webp` | 1024 × 1536 | Full body, black tee and eyelet jorts |
| `public/assets/campaign/graphic-rib.webp` | 1024 × 1536 | Original head-to-thigh crop; no invented legs |
| `public/assets/campaign/embellished-denim.webp` | 871 × 1806 | Full body; woman removed |

These are AI-cleaned photo derivatives. Fine detail and partially obscured edges can be reconstructed; they are not untouched photographic extractions. The original photos remain unchanged.

## Image prompts

Shared prompt: Isolate the male model on transparent background. Preserve identity, clothing, pose, logos and artwork. Remove the street, sky, all other people, floor and cast shadows. Restore neutral whites, rich blacks, natural skin and fabric detail; remove the dull cyan cast without plastic smoothing or crunchy oversharpening. Keep the subject opaque and the surrounding pixels transparent, with no glow or vignette. Use a tall portrait canvas with small transparent margins and the highest available resolution.

- Black tee: Keep the central male, his black graphic tee, silver-eyelet black jorts with the original embroidered logo, white socks and wheat boots. Preserve hair through soles.
- White tank: Keep the man's head-to-thigh crop, turned head, graphic tank, belt and desert camouflage trousers. Keep the illustrated women printed on the shirt. Do not invent missing legs or shoes.
- White tee: Remove the female model and all bystanders. Keep the taller man, white tee, low camera angle, embellished wide jeans, patches, rhinestones and footwear. Reconstruct only small silhouette areas hidden by the woman.
- White tee cleanup pass: Remove stray colored fragments outside the male silhouette and restore the fine rays around the small chest emblem; preserve the rest of the cutout.

## Rendering and rollout

`CAMPAIGN_LOOKS` records intrinsic dimensions, framing and explicitly empty product tags. Empty tags render an editorial collection link, avoiding unrelated products and fabricated prices. Admins can attach actual catalog products later.

Local `.env.local` enables `LINOX_CAMPAIGN_PREVIEW=1`. The preview is restricted to `NODE_ENV=development` and never writes its pending asset URLs into the shared CMS. The local preview uses the explicit six-avatar selection and excludes the archived prototypes.

Deploy the code and public assets together before running:

```sh
node scripts/import-campaign-portraits.mjs --apply --assets-origin=https://YOUR_DEPLOYED_SITE
```

The import verifies deployed image dimensions, backs up the CMS under `.backups/photo-hero/`, and installs the six-avatar selection in a transaction while preserving products and prices. Re-running does not duplicate campaign entries. A dry run omits `--apply`.

The runway no longer blurs neighboring models, and the clothing rail no longer darkens resting garments. The existing older 640-pixel assets retain their source resolution.


## Six-avatar revision

The active selection is now exactly six: the three supplied-photo men, the existing charcoal look, and two additional generated male models wearing the supplied pink-star/neon-black and ash-cartoon/ash-slash outfits. The old six prototype looks are retained in `ARCHIVED_RUNWAY_LOOKS` and are excluded from the selection. The CMS import now replaces the look list with this explicit selection; it does not append the prototypes.

New assets:
- `public/assets/campaign/pink-star.webp`: 1024 × 1536.
- `public/assets/campaign/ash-cartoon.webp`: 887 × 1774.

Final generation prompt additions: slightly taller lean adult male proportions; match the referenced garments' intended fit, with the boxy cropped tee ending at the upper hip and relaxed jorts just below the knees; simple off-white low-top sneakers and white ankle socks; no bag, hat or additional accessories. Preserve the exact supplied graphic designs, washes and seams. Sharp studio photography, full head to soles, true transparent background. User clarified that the avatars should wear shoes; footwear and bags are not added as shoppable products for the new generated looks.

The rail now uses fixed 300-unit spacing and a looping carousel. Desktop shows five garments and mobile shows the centered piece with adjacent previews. Arrows, horizontal dragging, trackpad scrolling and keyboard arrows advance the selection, wrapping between first and last. Category changes reset to the first piece.

## Sidebar and styling refinement

All six looks now carry matching `outfitPieces` imagery. The five looks without catalog product pins use the same sidebar item-card layout, with garment photos, names and piece counts. The charcoal look retains its existing catalog-linked product cards. Reference-only garment cards do not invent product prices or checkout variants; they link to the collection through the footer CTA.

The two new AI models now use the old prototype poses as references only: loosely folded arms with offset feet for the pink outfit, and a low streetwear crouch for the ash outfit. Identities and LINØX garments are retained. The crouching figure renders at 70% of standing height so its head does not become oversized. The charcoal model's plain black bag was replaced with the supplied olive woodland camouflage utility crossbody, preserving its black strap, flap trim, zippers and buckle.

Final avatar assets (built-in imagegen, lossless WebP export):
- `public/assets/campaign/charcoal-camo-bag-v2.webp`: 1024 × 1536.
- `public/assets/campaign/pink-star-styled-v2.webp`: 1024 × 1536.
- `public/assets/campaign/ash-cartoon-crouch-v2.webp`: 1146 × 1372.

Pose prompt set: preserve exact model identity and clothes; use the archived grey-knit model only as a folded-arms/offset-feet pose reference, and the archived red outfit's crouching model only as a low-crouch pose reference. Retain the original prints, fit and white sneakers. One person, no extra accessories, fully opaque isolated subject, true alpha background, no floor, cast shadow, halo or vignette.

Bag prompt: change only the charcoal model's black bag body to the exact supplied olive woodland camo crossbody, including black trim, flap, buckle, shape and proportions; retain the original person, pose, strap, tee, jorts, hat and footwear.

Garment cutout prompt set: extract only each matching garment from the supplied-photo avatar, remove all skin/hands/body/other clothes, reconstruct only concealed matching fabric, preserve logos, artwork, colors, stitching and proportions, front-facing isolated catalog photograph, true transparency, no mannequin or hanger. Garments: black sunburst tee; black eyelet embroidered jorts; white illustrated rib tank; desert camo waist-to-thigh detail (unseen length is not invented); white sunburst tee; embellished wide denim jeans.

Rail refinement: 220-unit slots, a 48-degree resting angle and 76-unit hover clearance replace the previous 300-unit slots. About seven garments fit across desktop with small gaps; carousel arrows, wraparound and mobile swiping remain enabled.

## Standing models and original sidebar restored — 2026-11-30

- Replaced the crouching ash avatar with `public/assets/campaign/ash-cartoon-standing-v3.webp` (1024×1536, alpha). Prompt: same identity and exact ash cartoon tee/slash jorts; fully upright, tall slim natural proportions, one hand in pocket, white socks/sneakers, full body, sharp transparent studio cutout. No sitting/crouching/bag.
- Replaced the cropped tank portrait with `public/assets/campaign/graphic-rib-standing-v3.webp` (1024×1536, alpha): different adult male, full standing pose, same illustrated tank, supplied woodland zip cargo jorts, white socks/sneakers, no bag. The prior portrait and crouch assets remain archived and are not selected.
- Removed the alternate reference-card branch. Campaign garments now use the existing price, numbered image badge, plus/size picker, Add to bag and full-look bundle markup. Enabled numbered garment hotspots on the active hero, including keyboard focus.
- `buildCampaignCatalog` maps each outfit image to a product, preserves existing admin prices/variants/availability, and gives new pieces ₦0 admin placeholders with local size variants. Checkout continues rejecting unpriced items; adding to the styling bag remains available.
- Sprite-only old dummy clothing is excluded from the campaign rail; original CMS data is retained. Empty clothing categories are hidden.
- Local development preview only until code/assets are deployed and the import script is explicitly applied. Dry run reads/backups CMS but does not publish. The apply path now installs matching products, looks and rails together.
