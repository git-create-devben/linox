/**
 * Product actions shared by admin interfaces: find, preview, apply.
 * A person approves the preview, so applying refuses anything they did not see.
 */
import { createHash } from 'node:crypto';
import { AdminActionError } from '@/lib/admin-actions/errors';
import { takePage } from '@/lib/admin-actions/paging';
import {
  getProductSizing,
  listAdminProducts,
  matchesStatus,
  removeProduct,
  setProductDiscount,
  setProductHidden,
  setProductPieces,
  setProductPrice,
  setProductSizes,
  setProductSoldOut,
  type AdminProductRow,
  type ProductRef,
  type ProductStatusFilter,
} from '@/lib/admin-products';
import {
  getHomePageForEdit,
  previewHomePageUpdate,
  updateHomePageConfig,
} from '@/lib/homepage-store';
import { MAX_PRODUCT_PRICE_NGN } from '@/lib/money';
import { MAX_AVAILABLE_PIECES, normalizeCustomSizeToken } from '@/lib/product-availability';
import {
  deleteStudioProduct,
  getStudioProducts,
  updateStudioProduct,
} from '@/lib/studio-catalog-store';
import { LOCAL_CATALOG } from '@/lib/catalog';
import { photoCrop, type PhotoCrop } from '@/lib/photo-crop';
import { normalizeStudioProduct, type StudioProduct } from '@/lib/studio-types';
import type { HomePageConfig } from '@/types/homepage';

/** runway:<id> | rail:<cat>:<spriteIndex> | shelf:<dept>:<id> | studio:<key> */
export type ProductId = string;

export interface ProductSummary {
  id: ProductId;
  name: string;
  imageUrl?: string;
  /** Where the store finds the photo of a rail piece that has no image of its own. */
  crop?: PhotoCrop;
  places: string[];
  price: number;
  discountPct: number;
  pieces?: number;
  sizes: string[];
  /** Those of `sizes` that shoppers cannot buy. Left out when there are none. */
  offSizes?: string[];
  soldOut: boolean;
  hidden: boolean;
  processing?: 'queued' | 'processing' | 'ready' | 'failed';
}

export type ProductEdit = { id: ProductId } & (
  | {
      action: 'update';
      price?: number;
      discountPct?: number;
      pieces?: number | null;
      sizes?: string[];
      soldOut?: boolean;
      hidden?: boolean;
    }
  | { action: 'delete' }
);

type UpdateEdit = Extract<ProductEdit, { action: 'update' }>;

export interface ProductDiff {
  id: ProductId;
  name: string;
  imageUrl?: string;
  crop?: PhotoCrop;
  /** Changed only because it shares a price with an edited product. */
  linked: boolean;
  before: ProductSummary;
  after: ProductSummary | null;
  /** Opaque approval of this change: the state it started from and the state shown after it. */
  fingerprint: string;
}

export interface ProductResult {
  id: ProductId;
  ok: boolean;
  code?: string;
  error?: string;
}

const STUDIO_PREFIX = 'studio:';
const STUDIO_PLACE = '360° Studio';
const DEFAULT_LIMIT = 50;
const MAX_SIZES = 16;
const STALE_MESSAGE = 'This product changed after the preview. Preview the change again.';
const LINKED_STALE_MESSAGE =
  'A product that shares a price changed after the preview, so no home page product was saved. Preview the change again.';
/** A failed write may still have reached the database, so this does not say that it did not. */
const SAVE_FAILED_MESSAGE = 'This product may have been saved, check before retrying.';

interface Entry {
  summary: ProductSummary;
  fingerprint: string;
}
/** A list per id, because unsaved default data can repeat a rail index. */
type Catalog = Map<ProductId, Entry[]>;

function toEntry(summary: ProductSummary): Entry {
  const editable = [
    summary.name,
    summary.imageUrl ?? null,
    summary.price,
    summary.discountPct,
    summary.pieces ?? null,
    summary.soldOut,
    summary.hidden,
    summary.sizes,
    summary.offSizes ?? [],
    summary.places,
  ];
  return {
    summary,
    fingerprint: createHash('sha256').update(JSON.stringify(editable)).digest('hex'),
  };
}

function homeId(config: HomePageConfig, ref: ProductRef): ProductId {
  if (ref.source === 'runway') return `runway:${ref.id}`;
  if (ref.source === 'rail') {
    return `rail:${ref.cat}:${config.railCategories[ref.cat].items[ref.idx].spriteIndex}`;
  }
  return `shelf:${ref.dept}:${config.shelfProducts[ref.dept][ref.idx].id}`;
}

/** Only pieces that the store shows this way have one. */
function railCrop(config: HomePageConfig, { ref, image }: AdminProductRow): { crop?: PhotoCrop } {
  if (ref.source !== 'rail' || image) return {};
  const { spriteIndex } = config.railCategories[ref.cat].items[ref.idx];
  return { crop: photoCrop(LOCAL_CATALOG.railSheetUrl, spriteIndex) };
}

function homeEntry(config: HomePageConfig, row: AdminProductRow): Entry {
  const sizing = getProductSizing(config, row.ref);
  return toEntry({
    id: homeId(config, row.ref),
    name: row.name,
    imageUrl: row.image,
    ...railCrop(config, row),
    places: row.spotLabels,
    price: row.price,
    discountPct: row.discountPct,
    pieces: row.pieces,
    sizes: sizing?.sizes ?? [],
    ...(sizing?.offSizes.length ? { offSizes: sizing.offSizes } : {}),
    soldOut: row.soldOut,
    hidden: row.hidden,
  });
}

function studioEntry(product: StudioProduct): Entry {
  return toEntry({
    id: `${STUDIO_PREFIX}${product.key}`,
    name: product.name,
    imageUrl: product.imageUrl ?? product.assets.thumbUrl,
    places: [STUDIO_PLACE],
    price: product.price,
    discountPct: product.discountPct ?? 0,
    pieces: product.availablePieces,
    sizes: [],
    soldOut: product.availablePieces === 0,
    hidden: Boolean(product.archived),
    processing: product.processing.status,
  });
}

function toCatalog(entries: Entry[]): Catalog {
  const catalog: Catalog = new Map();
  for (const entry of entries) {
    catalog.set(entry.summary.id, [...(catalog.get(entry.summary.id) ?? []), entry]);
  }
  return catalog;
}

const homeCatalog = (config: HomePageConfig): Catalog =>
  toCatalog(listAdminProducts(config).map((row) => homeEntry(config, row)));

function lookup(catalog: Catalog, id: ProductId): Entry | undefined {
  const entries = catalog.get(id);
  if (entries && entries.length > 1) {
    throw new AdminActionError(
      'AMBIGUOUS_PRODUCT',
      `More than one product answers to ${id}. Open the admin panel, save the home page, then try again.`
    );
  }
  return entries?.[0];
}

const signature = (catalog: Catalog, id: ProductId) =>
  (catalog.get(id) ?? []).map((entry) => entry.fingerprint).join();

const changedIds = (before: Catalog, after: Catalog) =>
  [...before.keys()].filter((id) => signature(before, id) !== signature(after, id));

const isStudio = (id: ProductId) => id.startsWith(STUDIO_PREFIX);

const notFound = (id: ProductId) =>
  new AdminActionError(
    'PRODUCT_NOT_FOUND',
    `No product has the id ${id}. Search for the product again.`
  );

function cleanSizes(sizes: string[]): string[] {
  const tokens = Array.isArray(sizes) ? sizes.map(normalizeCustomSizeToken) : [];
  const unique = [...new Set(tokens.filter((token): token is string => token !== null))];
  if (tokens.length === 0 || tokens.includes(null) || unique.length > MAX_SIZES) {
    throw new AdminActionError(
      'INVALID_SIZES',
      `Give between 1 and ${MAX_SIZES} sizes, each up to 16 letters or numbers.`
    );
  }
  return unique;
}

function validateUpdate(edit: UpdateEdit): UpdateEdit {
  const { price, discountPct, pieces, sizes, soldOut } = edit;
  // Prices are stored to 2 decimals, so anything that rounds to 0 is refused too.
  if (price !== undefined && !(Number(price.toFixed(2)) > 0 && price <= MAX_PRODUCT_PRICE_NGN)) {
    throw new AdminActionError(
      'INVALID_PRICE',
      `Enter a price above 0 and no more than ${MAX_PRODUCT_PRICE_NGN} naira.`
    );
  }
  if (
    discountPct !== undefined &&
    !(Number.isInteger(discountPct) && discountPct >= 0 && discountPct <= 90)
  ) {
    throw new AdminActionError('INVALID_DISCOUNT', 'Enter a whole discount from 0 to 90 percent.');
  }
  if (
    pieces !== undefined &&
    pieces !== null &&
    !(Number.isInteger(pieces) && pieces >= 0 && pieces <= MAX_AVAILABLE_PIECES)
  ) {
    throw new AdminActionError(
      'INVALID_PIECES',
      `Enter a whole number of pieces from 0 to ${MAX_AVAILABLE_PIECES}.`
    );
  }
  if (soldOut === true && pieces !== undefined && pieces !== 0) {
    throw new AdminActionError('UNSUPPORTED_EDIT', 'Choose either sold out or a piece count.');
  }
  if (isStudio(edit.id)) {
    if (sizes !== undefined) {
      throw new AdminActionError('UNSUPPORTED_EDIT', '360° Studio products have no sizes to change.');
    }
    if (soldOut === false) {
      throw new AdminActionError(
        'UNSUPPORTED_EDIT',
        'Set a piece count to put a 360° Studio product back on sale.'
      );
    }
  }
  return sizes === undefined ? edit : { ...edit, sizes: cleanSizes(sizes) };
}

function validateEdits(edits: ProductEdit[]): ProductEdit[] {
  if (edits.length === 0) {
    throw new AdminActionError('NOTHING_TO_CHANGE', 'Choose at least one product to change.');
  }
  const seen = new Set<ProductId>();
  return edits.map((edit) => {
    if (seen.has(edit.id)) {
      throw new AdminActionError(
        'DUPLICATE_EDIT',
        `${edit.id} appears twice. Combine its changes into one.`
      );
    }
    seen.add(edit.id);
    return edit.action === 'update' ? validateUpdate(edit) : edit;
  });
}

function findRef(config: HomePageConfig, id: ProductId): ProductRef {
  const row = listAdminProducts(config).find((entry) => homeId(config, entry.ref) === id);
  if (!row) throw notFound(id);
  return row.ref;
}

function applyHomeEdit(config: HomePageConfig, edit: ProductEdit): HomePageConfig {
  // Found afresh each time, since an earlier delete moves list positions.
  const ref = findRef(config, edit.id);
  if (edit.action === 'delete') return removeProduct(config, ref);

  let next = config;
  if (edit.price !== undefined) next = setProductPrice(next, ref, edit.price.toFixed(2));
  if (edit.discountPct !== undefined) next = setProductDiscount(next, ref, edit.discountPct);
  if (edit.sizes !== undefined) next = setProductSizes(next, ref, edit.sizes);
  if (edit.pieces !== undefined) next = setProductPieces(next, ref, edit.pieces);
  if (edit.soldOut === true) next = setProductSoldOut(next, ref, true);
  if (edit.soldOut === false) {
    if (getProductSizing(next, ref)?.item.availablePieces === 0) {
      throw new AdminActionError(
        'UNSUPPORTED_EDIT',
        'No pieces are left. Set a piece count above 0 to put this product back on sale.'
      );
    }
    next = setProductSoldOut(next, ref, false);
    if (homeCatalog(next).get(edit.id)?.some((entry) => entry.summary.soldOut)) {
      throw new AdminActionError(
        'UNSUPPORTED_EDIT',
        'Every size of this product is turned off. Turn a size on in the admin panel first.'
      );
    }
  }
  if (edit.hidden !== undefined) next = setProductHidden(next, ref, edit.hidden);
  return next;
}

const applyHomeEdits = (config: HomePageConfig, edits: ProductEdit[]) =>
  edits.reduce(applyHomeEdit, config);

function changeStudio(product: StudioProduct, edit: UpdateEdit): StudioProduct {
  const next: StudioProduct = { ...product };
  if (edit.price !== undefined) next.price = Number(edit.price.toFixed(2));
  if (edit.discountPct !== undefined) next.discountPct = edit.discountPct;
  if (edit.pieces === null) delete next.availablePieces;
  else if (edit.pieces !== undefined) next.availablePieces = edit.pieces;
  if (edit.soldOut) next.availablePieces = 0;
  if (edit.hidden !== undefined) next.archived = edit.hidden;
  return normalizeStudioProduct(next);
}

const isRunway = ({ id }: ProductSummary) => id.startsWith('runway:');

async function loadStudio(needed: boolean): Promise<StudioProduct[]> {
  return needed ? getStudioProducts({ includeUnpublished: true }) : [];
}

export async function findProducts(input: {
  /** Only these products, in this order. */
  ids?: ProductId[];
  query?: string;
  status?: ProductStatusFilter;
  limit?: number;
  /** From 1. */
  page?: number;
}): Promise<{ products: ProductSummary[]; total: number }> {
  const [config, studio] = await Promise.all([getHomePageForEdit(), loadStudio(true)]);
  const query = input.query?.trim().toLowerCase() ?? '';
  const { ids } = input;
  const home = [...homeCatalog(config).values()].flat().map((entry) => entry.summary);
  // These are stored by id, and a database may return such records in any order.
  const runway = home.filter(isRunway).sort((a, b) => (a.id < b.id ? -1 : 1));
  const all = [
    ...runway,
    ...home.filter((summary) => !isRunway(summary)),
    ...studio.map((product) => studioEntry(product).summary),
  ];
  const chosen = ids ? ids.flatMap((id) => all.filter((summary) => summary.id === id)) : all;
  const matches = chosen
    .filter(
      (summary) =>
        summary.name.toLowerCase().includes(query) && matchesStatus(summary, input.status ?? 'all')
    );
  return {
    products: takePage(matches, input.page, input.limit ?? DEFAULT_LIMIT),
    total: matches.length,
  };
}

/** Price linking can override a value. Refuse, so every saved value is one that was asked for. */
function assertKept(edit: UpdateEdit, after: ProductSummary): void {
  const priceLost = edit.price !== undefined && after.price !== Number(edit.price.toFixed(2));
  const discountLost = edit.discountPct !== undefined && after.discountPct !== edit.discountPct;
  if (priceLost || discountLost) {
    throw new AdminActionError(
      'UNSUPPORTED_EDIT',
      `${after.name} shares its ${priceLost ? 'price' : 'discount'} with another product. Give them all the same value.`
    );
  }
}

const DELETED = 'deleted';

const approval = (before: Entry, after: Entry | undefined) =>
  `${before.fingerprint}:${after?.fingerprint ?? DELETED}`;

const approvedBefore = (token: string | undefined) => token?.split(':')[0];
const approvedAfter = (token: string | undefined) => token?.split(':')[1];

function toDiff(before: Entry, after: Entry | undefined, linked: boolean): ProductDiff {
  const { id, name, imageUrl, crop } = before.summary;
  return {
    id,
    name,
    imageUrl,
    ...(crop && { crop }),
    linked,
    before: before.summary,
    after: after?.summary ?? null,
    fingerprint: approval(before, after),
  };
}

export async function previewProductEdits(edits: ProductEdit[]): Promise<ProductDiff[]> {
  const valid = validateEdits(edits);
  const homeEdits = valid.filter((edit) => !isStudio(edit.id));
  const [config, studio] = await Promise.all([
    getHomePageForEdit(),
    loadStudio(valid.some((edit) => isStudio(edit.id))),
  ]);
  const before = homeCatalog(config);
  for (const edit of homeEdits) if (!lookup(before, edit.id)) throw notFound(edit.id);
  const after = homeCatalog(
    previewHomePageUpdate(config, (current) => applyHomeEdits(current, homeEdits))
  );

  const diffs = valid.map((edit) => {
    let was: Entry | undefined;
    let next: Entry | undefined;
    if (isStudio(edit.id)) {
      const product = studio.find((p) => `${STUDIO_PREFIX}${p.key}` === edit.id);
      if (product) {
        was = studioEntry(product);
        if (edit.action === 'update') next = studioEntry(changeStudio(product, edit));
      }
    } else {
      was = lookup(before, edit.id);
      next = lookup(after, edit.id);
    }
    if (!was) throw notFound(edit.id);
    // Judged on the result, so an edit that price linking would undo is refused too.
    if (edit.action === 'update' && next?.fingerprint === was.fingerprint) {
      throw new AdminActionError('NOTHING_TO_CHANGE', `${was.summary.name} would not change.`);
    }
    if (edit.action === 'update' && next) assertKept(edit, next.summary);
    return toDiff(was, next, false);
  });

  const edited = new Set(valid.map((edit) => edit.id));
  const linked = changedIds(before, after)
    .filter((id) => !edited.has(id))
    .map((id) => toDiff(lookup(before, id)!, lookup(after, id), true));
  return [...diffs, ...linked];
}

const stale = (id: ProductId, message = STALE_MESSAGE): ProductResult => ({
  id,
  ok: false,
  code: 'STALE_CHANGE',
  error: message,
});

function saveFailed(id: ProductId, err: unknown): ProductResult {
  console.error(
    '[LINOX Admin] Product save failed:',
    id,
    err instanceof Error ? err.name : typeof err
  );
  return { id, ok: false, code: 'SAVE_FAILED', error: SAVE_FAILED_MESSAGE };
}

/** Thrown inside the home page transaction to leave the document untouched. */
class NothingToWrite extends Error {}

/** One transaction for every home page edit, with the approval checked inside it. */
async function applyHomePage(
  edits: ProductEdit[],
  expected: Record<ProductId, string>,
  actor: string
): Promise<ProductResult[]> {
  const edited = new Set(edits.map((edit) => edit.id));
  const approvedLinked = Object.keys(expected).filter((id) => !edited.has(id) && !isStudio(id));
  let results: ProductResult[] = [];

  try {
    await updateHomePageConfig((current) => {
      const before = homeCatalog(current);
      const fresh = edits.filter(
        (edit) => signature(before, edit.id) === approvedBefore(expected[edit.id])
      );
      const next = applyHomeEdits(structuredClone(current), fresh);
      const after = homeCatalog(previewHomePageUpdate(current, () => next));
      const freshIds = new Set(fresh.map((edit) => edit.id));

      // Whatever is edited, approved as linked or changed must end up as the preview showed.
      const reached = [...freshIds, ...approvedLinked, ...changedIds(before, after)];
      const unapproved =
        fresh.length > 0 &&
        !reached.every(
          (id) => (signature(after, id) || DELETED) === approvedAfter(expected[id])
        );

      results = edits.map(({ id }) => {
        if (unapproved) return stale(id, LINKED_STALE_MESSAGE);
        return freshIds.has(id) ? { id, ok: true } : stale(id);
      });
      if (unapproved || fresh.length === 0) throw new NothingToWrite();
      // The saved state can match while an edit's own value was overridden by linking.
      for (const edit of fresh) {
        const saved = lookup(after, edit.id);
        if (edit.action === 'update' && saved) assertKept(edit, saved.summary);
      }
      return next;
    }, actor);
  } catch (err) {
    if (err instanceof AdminActionError) throw err;
    if (!(err instanceof NothingToWrite)) return edits.map(({ id }) => saveFailed(id, err));
  }
  return results;
}

async function applyStudio(
  edit: ProductEdit,
  token: string | undefined
): Promise<ProductResult> {
  const key = edit.id.slice(STUDIO_PREFIX.length);
  const assertApproved = (product: StudioProduct) => {
    const current = normalizeStudioProduct(product);
    const next =
      edit.action === 'update' ? studioEntry(changeStudio(current, edit)) : undefined;
    if (current.deleted || approval(studioEntry(current), next) !== token) {
      throw new AdminActionError('STALE_CHANGE', STALE_MESSAGE);
    }
  };
  try {
    const saved =
      edit.action === 'delete'
        ? await deleteStudioProduct(key, {
            guard: assertApproved,
            onAssetError: () =>
              console.error('[LINOX Admin] Files left behind for deleted product:', edit.id),
          })
        : await updateStudioProduct(key, (product) => {
            assertApproved(product);
            return changeStudio(normalizeStudioProduct(product), edit);
          });
    return saved ? { id: edit.id, ok: true } : stale(edit.id);
  } catch (err) {
    return err instanceof AdminActionError ? stale(edit.id) : saveFailed(edit.id, err);
  }
}

export async function applyProductEdits(
  edits: ProductEdit[],
  expected: Record<ProductId, string>,
  actor: string
): Promise<ProductResult[]> {
  const valid = validateEdits(edits);
  const [config, studio] = await Promise.all([
    getHomePageForEdit(),
    loadStudio(valid.some((edit) => isStudio(edit.id))),
  ]);
  const before = homeCatalog(config);
  // Refuse bad input before any write. A product deleted since the preview is only stale.
  for (const edit of valid) {
    const found = isStudio(edit.id)
      ? studio.some((p) => `${STUDIO_PREFIX}${p.key}` === edit.id)
      : Boolean(lookup(before, edit.id));
    if (!found && !expected[edit.id]) throw notFound(edit.id);
    if (!isStudio(edit.id) && signature(before, edit.id) === approvedBefore(expected[edit.id])) {
      applyHomeEdit(structuredClone(config), edit);
    }
  }

  const homeEdits = valid.filter((edit) => !isStudio(edit.id));
  const results = homeEdits.length > 0 ? await applyHomePage(homeEdits, expected, actor) : [];
  for (const edit of valid.filter((entry) => isStudio(entry.id))) {
    results.push(await applyStudio(edit, expected[edit.id]));
  }
  return valid.map(({ id }) => results.find((result) => result.id === id)!);
}
