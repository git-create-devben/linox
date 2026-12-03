# LINØX New Arrivals

Source: user-supplied `LINØX New Arrivals Tracksuit Lookbook.pdf`, seven pages. Product names, SKUs, colors and construction descriptions come from the PDF. Embedded 896×1200 JPEG artwork was extracted directly with Poppler; front/back garment regions were exported as WebP in `public/assets/new-arrivals/`. No replacement garment designs or prices were invented.

The section follows the user's circular carousel reference on LINØX ice blue: seven upright sets move around a full 360-degree orbit, with the selected set enlarged at the front. Drag, previous/next buttons and arrow keys rotate it; it advances while visible unless hovered, focused, paused, reduced-motion is enabled, or its dialog is open. Only the selected name and price appear beneath the orbit.

Clicking a set or its caption opens the existing `RailDetailModal`, hosted in a native modal dialog. It uses the same hanging color tags, size pills, front/back control and glass Add to bag button. Actual front/back artwork is swapped rather than mirrored. Color changes stay within the selected short/long/reflective family. Native dialog focus trapping and Escape dismissal are retained. IDs are namespaced to avoid collisions with the clothing rail's mounted modal. Existing rail/shelf behavior remains the default.

## Catalog

- LNX-TRK-S01-BLKRED — Jet Black / Crimson Red
- LNX-TRK-S01-BLKWHT — Jet Black / Optic White
- LNX-TRK-S01-BLUYEL — Royal Blue / Solar Yellow
- LNX-TRK-S01-WHTBLU — Optic White / Royal Blue
- LNX-TRK-L01-RSTBLK — Burnt Rust Orange / Black
- LNX-TRK-L01-GRNBLK — Forest Pine Green / Black
- LNX-TRK-L02-BLKREF — Jet Black / Reflective Piping

Each set has a stable local catalog ID and reserved size variant IDs. New prices remain ₦0 for admin entry; existing admin prices/variants/availability are preserved. The styling bag accepts selections; existing server checkout continues rejecting unpriced products.

## Integration

`src/lib/new-arrivals.ts` owns the seven definitions and original image paths. `buildCampaignCatalog` adds their product records to the local campaign preview, preserving saved records. `scripts/import-campaign-portraits.mjs` validates all 14 arrival images and installs them with the campaign catalog only when explicitly applied after deployment. It remains a dry run by default. At that stage no deployment or shared CMS write was performed.

The section sits between RunwaySection and ClothingRailSection. New Arrivals links appear on desktop/mobile home and studio/admin headers. Clothing's fixed department switcher now only appears while the clothing section occupies the center of the viewport.

## Modal and carousel corrections

The user clarified the popup should fill the view like the existing rail detail overlay, with the collection blurred behind it. Removed the inset rounded dialog shell, kept the original shared controls, and moved the orbit arrows below the selected name/price. The department switcher stays hidden and inert unless ClothingRailSection occupies the center of the viewport.

The two light-panel colorways use transparent front/back siblings (`black-white-*-cutout-v2.webp`, `white-blue-*-cutout-v2.webp`) so their white fabric remains intact over the blurred overlay. Built-in imagegen background-removal prompts specified retaining the original design, white panels, folds, logos and front/back orientation, and removing only the pale PDF background. Original PDF crops remain available. Other colorways use a narrow PDF-paper color key at render time in the popup. At that stage no shared CMS write or deployment was performed.

Final placement refinement: color tags use a compact single row on the right on desktop and mobile; mobile product art starts below the tag labels. The Jorts category tab is temporarily filtered from the store department metadata while retaining its catalog data. The charcoal bucket-hat hotspot now uses x=50%, y=4% on the updated portrait, putting marker 1 on the crown rather than the face.

## Database save — 2026-11-30

The user subsequently authorized the database save. `scripts/save-clothing-catalog.mjs --apply` saved the canonical homepage catalog and studio clothing, preserving existing prices and metadata. See `studio-catalog-and-glb.md` for verified counts and outstanding GLB/asset deployment limitations.
