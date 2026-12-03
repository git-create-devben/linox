import './studio-runtime.mjs';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import sharp from 'sharp';

const CANVAS_W = 900;
const CANVAS_H = 1140;

const HANGER_BOX = {
  shoulder: { top: 82, maxW: 840, maxH: 960 },
  tank: { top: 28, maxW: 720, maxH: 1040 },
  clip: { top: 40, maxW: 780, maxH: 1060 },
};

const CAMPAIGN_PIECES = [
  {
    key: 'campaign-black-sunburst-tee',
    name: 'LINØX Black Sunburst Graphic Tee',
    source: 'public/assets/campaign/pieces/black-graphic-tee.webp',
    outUrl: '/assets/drop/collection/campaign-black-sunburst-tee.webp',
    railCats: ['shirts'],
    studioCat: 't',
    gender: 'male',
    hanger: 'shoulder',
    swatch: '#161616',
    label: 'Jet Black',
    tags: ['street', 'casual'],
  },
  {
    key: 'campaign-illustrated-rib-tank',
    name: 'LINØX Illustrated Rib Tank',
    source: 'public/assets/campaign/pieces/white-graphic-tank.webp',
    outUrl: '/assets/drop/collection/campaign-illustrated-rib-tank.webp',
    railCats: ['shirts'],
    studioCat: 't',
    gender: 'male',
    hanger: 'tank',
    swatch: '#f5f5f3',
    label: 'Optic White',
    tags: ['street', 'casual'],
  },
  {
    key: 'campaign-white-sunburst-tee',
    name: 'LINØX White Sunburst Tee',
    source: 'public/assets/campaign/pieces/white-lx-tee.webp',
    outUrl: '/assets/drop/collection/campaign-white-sunburst-tee.webp',
    railCats: ['shirts'],
    studioCat: 't',
    gender: 'male',
    hanger: 'shoulder',
    swatch: '#f5f5f3',
    label: 'Optic White',
    tags: ['street', 'casual'],
  },
  {
    key: 'campaign-black-eyelet-jorts',
    name: 'LINØX Black Eyelet Jorts',
    source: 'public/assets/campaign/pieces/black-eyelet-jorts.webp',
    outUrl: '/assets/drop/collection/campaign-black-eyelet-jorts.webp',
    railCats: ['trousers', 'jorts'],
    studioCat: 'k',
    gender: 'male',
    hanger: 'clip',
    swatch: '#161616',
    label: 'Jet Black',
    tags: ['street', 'denim'],
  },
  {
    key: 'campaign-embellished-wide-jeans',
    name: 'LINØX Embellished Wide Jeans',
    source: 'public/assets/campaign/pieces/embellished-jeans.webp',
    outUrl: '/assets/drop/collection/campaign-embellished-wide-jeans.webp',
    railCats: ['trousers'],
    studioCat: 'k',
    gender: 'male',
    hanger: 'clip',
    swatch: '#3c5878',
    label: 'Washed Indigo',
    tags: ['street', 'denim'],
  },
];

async function cleanAndFramePiece(piece) {
  const { data, info } = await sharp(piece.source)
    .ensureAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true });

  const w = info.width;
  const h = info.height;
  const total = w * h;
  const buf = Buffer.from(data);

  // Strip faint alpha dust and gently decontaminate edge pixels against white studio matte
  for (let i = 0; i < total; i++) {
    const p = i * 4;
    if (buf[p + 3] < 14) buf[p + 3] = 0;
  }

  const copy = Buffer.from(buf);
  for (let y = 2; y < h - 2; y++) {
    for (let x = 2; x < w - 2; x++) {
      const i = y * w + x;
      const p = i * 4;
      const a = copy[p + 3];
      if (a === 0 || a >= 242) continue;

      let sumR = 0, sumG = 0, sumB = 0, count = 0;
      for (let dy = -2; dy <= 2; dy++) {
        for (let dx = -2; dx <= 2; dx++) {
          const np = ((y + dy) * w + (x + dx)) * 4;
          if (copy[np + 3] >= 245) {
            sumR += copy[np];
            sumG += copy[np + 1];
            sumB += copy[np + 2];
            count++;
          }
        }
      }
      if (count > 0) {
        const fgR = sumR / count;
        const fgG = sumG / count;
        const fgB = sumB / count;
        const nearWhite = copy[p] > 235 && copy[p + 1] > 235 && copy[p + 2] > 235;
        if (nearWhite && Math.max(fgR, fgG, fgB) < 180) {
          buf[p] = Math.round(fgR);
          buf[p + 1] = Math.round(fgG);
          buf[p + 2] = Math.round(fgB);
        } else {
          const blend = (242 - a) / 242;
          buf[p] = Math.round(copy[p] * (1 - blend * 0.5) + fgR * (blend * 0.5));
          buf[p + 1] = Math.round(copy[p + 1] * (1 - blend * 0.5) + fgG * (blend * 0.5));
          buf[p + 2] = Math.round(copy[p + 2] * (1 - blend * 0.5) + fgB * (blend * 0.5));
        }
      }
    }
  }

  let minX = w, maxX = -1, minY = h, maxY = -1;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      if (buf[(y * w + x) * 4 + 3] > 20) {
        if (x < minX) minX = x;
        if (x > maxX) maxX = x;
        if (y < minY) minY = y;
        if (y > maxY) maxY = y;
      }
    }
  }

  const pad = 2;
  const exLeft = Math.max(0, minX - pad);
  const exTop = Math.max(0, minY - pad);
  const exW = Math.min(w - exLeft, maxX - minX + 1 + pad * 2);
  const exH = Math.min(h - exTop, maxY - minY + 1 + pad * 2);

  const trimmed = await sharp(buf, { raw: { width: w, height: h, channels: 4 } })
    .extract({ left: exLeft, top: exTop, width: exW, height: exH })
    .png()
    .toBuffer();

  const box = HANGER_BOX[piece.hanger];
  const resized = await sharp(trimmed)
    .resize(box.maxW, box.maxH, { fit: 'inside', kernel: 'lanczos3' })
    .png()
    .toBuffer({ resolveWithObject: true });

  const left = Math.round((CANVAS_W - resized.info.width) / 2);
  const outPath = `public${piece.outUrl}`;
  await sharp({
    create: {
      width: CANVAS_W,
      height: CANVAS_H,
      channels: 4,
      background: { r: 0, g: 0, b: 0, alpha: 0 },
    },
  })
    .composite([{ input: resized.data, left, top: box.top }])
    .webp({ quality: 96, alphaQuality: 100 })
    .toFile(outPath);

  return outPath;
}

async function buildContactSheet(items) {
  await mkdir('tmp', { recursive: true });
  const cellW = 240;
  const cellH = 320;
  const cols = 4;
  const rows = Math.ceil(items.length / cols);
  const composites = [];

  for (let i = 0; i < items.length; i++) {
    const col = i % cols;
    const row = Math.floor(i / cols);
    const x = col * cellW;
    const y = row * cellH;
    const thumb = await sharp(items[i].file)
      .resize(cellW - 20, cellH - 42, { fit: 'inside' })
      .png()
      .toBuffer({ resolveWithObject: true });
    composites.push({
      input: thumb.data,
      left: x + Math.round((cellW - thumb.info.width) / 2),
      top: y + 8 + Math.round((cellH - 42 - thumb.info.height) / 2),
    });
    const svgLabel = Buffer.from(
      `<svg width="${cellW}" height="28"><text x="${cellW / 2}" y="18" text-anchor="middle" font-family="monospace" font-size="11" fill="#161A1C">${items[i].label.replace(/&/g, '&amp;')}</text></svg>`
    );
    composites.push({ input: svgLabel, left: x, top: y + cellH - 30 });
  }

  await sharp({
    create: { width: cols * cellW, height: rows * cellH, channels: 4, background: { r: 220, g: 227, b: 232, alpha: 1 } },
  })
    .composite(composites)
    .png()
    .toFile('tmp/runway-pieces-qa.png');
  console.log('QA sheet written: tmp/runway-pieces-qa.png');
}

const DEFAULT_COLORWAY_PROMOTIONS = {
  shirts: {
    'LINØX "Beyond The Limit" Star Tee': 'soft-pink',
  },
  trousers: {
    'LINØX Carpenter Jorts (Classic Edition)': 'black-neon',
    'LINØX Carpenter Jorts (Slash Edition)': 'ash-grey',
  },
  jorts: {
    'LINØX Carpenter Jorts (Classic Edition)': 'black-neon',
    'LINØX Carpenter Jorts (Slash Edition)': 'ash-grey',
  },
};

const FRONT_ITEM_ORDER = {
  shirts: [
    'LINØX Black Sunburst Graphic Tee',
    'LINØX Illustrated Rib Tank',
    'LINØX White Sunburst Tee',
    'LINØX Vintage Washed Tee — Washed Charcoal',
    'LINØX "Beyond The Limit" Star Tee',
    'LINØX "Beyond The Limit" Cartoon Cap Tee',
  ],
  trousers: [
    'LINØX Black Eyelet Jorts',
    'LINØX Camo Zip Cargo Jorts',
    'LINØX Embellished Wide Jeans',
    'LINØX Carpenter Jorts (Classic Edition)',
    'LINØX Carpenter Jorts (Slash Edition)',
  ],
  jorts: [
    'LINØX Black Eyelet Jorts',
    'LINØX Camo Zip Cargo Jorts',
    'LINØX Carpenter Jorts (Classic Edition)',
    'LINØX Carpenter Jorts (Slash Edition)',
  ],
};

function promoteDefaultColorway(item, targetKey) {
  if (!item || !Array.isArray(item.colorways) || item.colorways.length === 0) {
    return item;
  }
  const idx = item.colorways.findIndex((cw) => cw.key === targetKey);
  if (idx < 0) return item;
  const target = item.colorways[idx];
  const reorderedColorways = [
    target,
    ...item.colorways.filter((_, i) => i !== idx),
  ];
  const next = {
    ...item,
    imageUrl: target.imageUrl,
    colorways: reorderedColorways,
  };
  if (target.backImageUrl) {
    next.backImageUrl = target.backImageUrl;
  } else {
    delete next.backImageUrl;
  }
  return next;
}

function reorderCategoryFront(items, preferredNames) {
  const remaining = [...items];
  const front = [];
  for (const name of preferredNames) {
    const idx = remaining.findIndex((item) => item?.name === name);
    if (idx >= 0) {
      front.push(remaining.splice(idx, 1)[0]);
    }
  }
  return [...front, ...remaining];
}

async function main() {
  await mkdir('public/assets/drop/collection', { recursive: true });
  const qaItems = [];
  for (const piece of CAMPAIGN_PIECES) {
    const outPath = await cleanAndFramePiece(piece);
    qaItems.push({ file: outPath, label: piece.key });
  }
  qaItems.push({ file: 'public/assets/drop/linox-washed-charcoal-bucket-hat.webp', label: 'bucket-hat' });
  qaItems.push({ file: 'public/assets/drop/linox-camo-utility-crossbody.webp', label: 'camo-crossbody' });
  await buildContactSheet(qaItems);

  if (!process.argv.includes('--apply')) {
    console.log(JSON.stringify({ dryRun: true, framed: CAMPAIGN_PIECES.length }));
    process.exit(0);
  }

  const { getFirebaseAdminDb } = await import('../src/lib/firebase-admin.ts');
  const { normalizeStudioProduct } = await import('../src/lib/studio-types.ts');
  const db = getFirebaseAdminDb();
  const homeRef = db.doc('site/homepage');
  const homeSnap = await homeRef.get();
  if (!homeSnap.exists) throw new Error('Homepage catalog missing.');
  const original = homeSnap.data();
  const studioSnap = await db.collection('studio_products').get();

  await mkdir('.backups/clothing-catalog', { recursive: true });
  await writeFile(
    `.backups/clothing-catalog/runway-pieces-${Date.now()}.json`,
    JSON.stringify(
      { homepage: original, studio: studioSnap.docs.map((d) => ({ id: d.id, ...d.data() })) },
      null,
      2
    )
  );

  for (const piece of CAMPAIGN_PIECES) {
    await readFile(resolve(`public${piece.outUrl}`));
  }
  await readFile(resolve('public/assets/drop/linox-washed-charcoal-bucket-hat.webp'));
  await readFile(resolve('public/assets/drop/linox-camo-utility-crossbody.webp'));

  const timestamp = new Date().toISOString();
  const summary = await db.runTransaction(async (tx) => {
    const currentHome = (await tx.get(homeRef)).data();
    const currentStudio = await tx.get(db.collection('studio_products'));
    const studioById = new Map(currentStudio.docs.map((d) => [d.id, d.data()]));
    let nextOrder = Math.min(0, ...[...studioById.values()].map((d) => d.order ?? 0));

    const updatedCategories = { ...currentHome.railCategories };
    for (const piece of CAMPAIGN_PIECES) {
      const colorways = [
        {
          key: piece.key,
          label: piece.label,
          swatch: piece.swatch,
          imageUrl: piece.outUrl,
        },
      ];
      for (const catKey of piece.railCats) {
        const cat = updatedCategories[catKey] ?? {
          key: catKey,
          label: catKey.charAt(0).toUpperCase() + catKey.slice(1),
          title: `${catKey.charAt(0).toUpperCase() + catKey.slice(1)}.`,
          items: [],
        };
        const items = [...(cat.items ?? [])];
        const existingIdx = items.findIndex(
          (item) => item.name === piece.name || item.imageUrl === piece.outUrl
        );
        const nextItem = {
          ...(existingIdx >= 0 ? items[existingIdx] : { price: '₦0', spriteIndex: 0 }),
          name: piece.name,
          imageUrl: piece.outUrl,
          colorways,
        };
        if (existingIdx >= 0) items[existingIdx] = nextItem;
        else items.push(nextItem);
        updatedCategories[catKey] = { ...cat, items };
      }

      // Ensure studio_products record exists (match by key or legacy source image)
      const existingEntry =
        studioById.get(piece.key) ??
        [...studioById.values()].find(
          (d) => d.product?.imageUrl === `/${piece.source.replace(/^public\//, '')}`
        );
      if (!existingEntry) {
        const product = normalizeStudioProduct({
          key: piece.key,
          name: piece.name,
          cat: piece.studioCat,
          gender: piece.gender,
          price: 0,
          store: 'linox',
          storeLabel: 'LINØX',
          c: 0,
          r: 0,
          imageUrl: piece.outUrl,
          tags: piece.tags,
          model3d: {
            style: piece.studioCat === 'k' ? 'wide-pant' : 'tshirt',
            color: piece.swatch,
            fabric: 'cotton',
            swatches: [piece.swatch],
          },
          source: 'admin',
          published: true,
          budgetEligible: true,
          maxBudgetTier: 600000,
          garmentPhotoType: 'flat-lay',
          assets: {
            originalUrl: piece.outUrl,
            cutoutUrl: piece.outUrl,
            thumbUrl: piece.outUrl,
            overrides: { cutout: true },
            spinFrames: [{ angleDeg: 0, url: piece.outUrl, kind: 'garment', source: 'uploaded' }],
          },
          createdAt: timestamp,
          updatedAt: timestamp,
        });
        tx.set(
          db.doc(`studio_products/${piece.key}`),
          JSON.parse(JSON.stringify({ order: --nextOrder, product }))
        );
      }
    }

    // Promote Runway-worn colorways to default index 0 and surface Runway pieces up front
    for (const [catKey, promotions] of Object.entries(DEFAULT_COLORWAY_PROMOTIONS)) {
      const cat = updatedCategories[catKey];
      if (!cat || !Array.isArray(cat.items)) continue;
      updatedCategories[catKey] = {
        ...cat,
        items: cat.items.map((item) => {
          const targetKey = promotions[item?.name];
          return targetKey ? promoteDefaultColorway(item, targetKey) : item;
        }),
      };
    }

    for (const [catKey, preferredNames] of Object.entries(FRONT_ITEM_ORDER)) {
      const cat = updatedCategories[catKey];
      if (!cat || !Array.isArray(cat.items)) continue;
      updatedCategories[catKey] = {
        ...cat,
        items: reorderCategoryFront(cat.items, preferredNames),
      };
    }

    // Normalize legacy `image` -> `imageUrl` on shelfProducts.caps & shelfProducts.bags
    const updatedShelf = { ...(currentHome.shelfProducts ?? {}) };
    for (const dept of ['caps', 'bags', 'shoes']) {
      const list = Array.isArray(updatedShelf[dept]) ? updatedShelf[dept] : [];
      updatedShelf[dept] = list.map((entry) => {
        if (!entry || typeof entry !== 'object') return entry;
        const next = { ...entry };
        if (!next.imageUrl && typeof next.image === 'string') {
          next.imageUrl = next.image;
        }
        delete next.image;
        if (next.id === 'linox-washed-charcoal-bucket-hat') {
          next.imageUrl = '/assets/drop/linox-washed-charcoal-bucket-hat.webp';
        }
        if (next.id === 'linox-camo-utility-crossbody') {
          next.imageUrl = '/assets/drop/linox-camo-utility-crossbody.webp';
        }
        return next;
      });
    }

    tx.update(homeRef, {
      railCategories: updatedCategories,
      shelfProducts: updatedShelf,
      updatedAt: timestamp,
    });

    return Object.fromEntries(
      Object.entries(updatedCategories).map(([k, v]) => [k, v.items.length])
    );
  });

  const checkHome = (await homeRef.get()).data();
  const summarizeFront = (catKey, count) =>
    (checkHome.railCategories?.[catKey]?.items ?? []).slice(0, count).map((item, idx) => ({
      index: idx,
      name: item.name,
      defaultColorway: item.colorways?.[0]?.label ?? null,
      imageUrl: item.imageUrl,
    }));

  console.log(
    JSON.stringify(
      {
        saved: true,
        railCounts: summary,
        frontSummary: {
          shirts: summarizeFront('shirts', 6),
          trousers: summarizeFront('trousers', 5),
          jorts: summarizeFront('jorts', 4),
        },
        caps0ImageUrl: checkHome.shelfProducts?.caps?.[0]?.imageUrl,
        bags0ImageUrl: checkHome.shelfProducts?.bags?.[0]?.imageUrl,
      },
      null,
      2
    )
  );
  process.exit(0);
}

await main();
