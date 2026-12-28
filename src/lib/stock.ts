import { getFirebaseAdminDb } from '@/lib/firebase-admin';
import { getDefaultHomePageConfig, normalizeHomePageConfig } from '@/lib/homepage-normalize';
import type { StudioProduct } from '@/lib/studio-types';
import type { RailCategoryKey } from '@/types/catalog';
import type { HomePageConfig } from '@/types/homepage';
import type { LinoxOrder, StockShortage } from '@/types/orders';

/** Firestore location of the single Home Page CMS document. */
export const HOMEPAGE_DOC_PATH = 'site/homepage';
/**
 * Pieces set aside for customers who are on the Paystack page right now. One document, so a
 * check and a hold are atomic across every item in a bag. Server-only (default-deny rule).
 */
export const STOCK_HOLDS_DOC_PATH = 'stock_holds/active';
/** How long an unfinished payment keeps its pieces. */
export const STOCK_HOLD_MS = 30 * 60 * 1000;

interface StockHold {
  uid: string;
  expiresAt: number;
  /** Stock key -> pieces held. */
  pieces: Record<string, number>;
}
type StockHolds = Record<string, StockHold>;

/** Anything with an optional piece count. No count means the product is not stock limited. */
export interface StockTarget {
  name: string;
  availablePieces?: number;
  soldOut?: boolean;
}

type StockItem = Pick<LinoxOrder['items'][number], 'id' | 'quantity'>;

/** Every home page product by stock key. The key names the product, not the size or color. */
export function homepageStockTargets(config: HomePageConfig): Map<string, StockTarget> {
  const targets = new Map<string, StockTarget>();
  for (const [id, product] of Object.entries(config.runwayProducts)) {
    targets.set(`runway:${id}`, product);
  }
  for (const [category, { items }] of Object.entries(config.railCategories)) {
    for (const item of items) {
      const key = `rail:${category}:${item.spriteIndex}`;
      // Checkout sells the first match for an index, so stock must follow the same one.
      if (!targets.has(key)) targets.set(key, item);
    }
  }
  for (const [dept, products] of Object.entries(config.shelfProducts)) {
    for (const product of products) {
      const key = `shelf:${dept}:${product.id}`;
      if (!targets.has(key)) targets.set(key, product);
    }
  }
  return targets;
}

/** Stock key for an order line id (`rw-…`, `rail-…`, `shelf-…`, `studio-…`). */
function stockKeyForItem(itemId: string, config: HomePageConfig): string | null {
  if (itemId.startsWith('studio-')) return itemId.replace('studio-', 'studio:');

  if (itemId.startsWith('rw-')) {
    const variantId = itemId.slice('rw-'.length);
    const found = Object.entries(config.runwayProducts).find(([, product]) =>
      product.variants?.some((variant) => String(variant.id) === variantId)
    );
    return found ? `runway:${found[0]}` : null;
  }

  const rail = /^rail-([a-z]+)-(\d+)-/.exec(itemId);
  if (rail) {
    const items = config.railCategories[rail[1] as RailCategoryKey]?.items;
    const index = Number(rail[2]);
    const item = items?.find((it) => it.spriteIndex === index) ?? items?.[index];
    return item ? `rail:${rail[1]}:${item.spriteIndex}` : null;
  }

  if (itemId.startsWith('shelf-')) {
    const rest = itemId.slice('shelf-'.length);
    // Longest id wins, so `cap-1-black` is never counted against `cap-1`.
    const match = Object.entries(config.shelfProducts)
      .flatMap(([dept, products]) => products.map((product) => ({ dept, id: product.id })))
      .filter(({ id }) => rest.startsWith(`${id}-`))
      .sort((a, b) => b.id.length - a.id.length)[0];
    return match ? `shelf:${match.dept}:${match.id}` : null;
  }
  return null;
}

/** Returns true when the count of a stock-limited product went down. */
function takePieces(target: StockTarget, quantity: number): boolean {
  const before = target.availablePieces;
  if (typeof before !== 'number') return false;
  target.availablePieces = Math.max(0, before - quantity);
  if (target.availablePieces === 0) target.soldOut = true;
  return target.availablePieces < before;
}

/** Load the stock-limited products behind `items`, plus current holds. All reads, no writes. */
async function readStock(tx: FirebaseFirestore.Transaction, items: readonly StockItem[]) {
  const db = getFirebaseAdminDb();
  const homepageRef = db.doc(HOMEPAGE_DOC_PATH);
  const holdsRef = db.doc(STOCK_HOLDS_DOC_PATH);
  const [homepageSnap, holdsSnap] = await Promise.all([tx.get(homepageRef), tx.get(holdsRef)]);
  const raw = homepageSnap.exists ? (homepageSnap.data() as Partial<HomePageConfig>) : null;
  const config = raw ? normalizeHomePageConfig(raw) : getDefaultHomePageConfig();
  const holds = holdsSnap.exists ? ((holdsSnap.data() as { holds?: StockHolds }).holds ?? {}) : {};

  const wanted = new Map<string, number>();
  for (const item of items) {
    const quantity = Math.max(0, Math.floor(Number(item.quantity) || 0));
    const key = stockKeyForItem(item.id, config);
    if (key && quantity > 0) wanted.set(key, (wanted.get(key) ?? 0) + quantity);
  }

  const targets = homepageStockTargets(config);
  const studio = await Promise.all(
    [...wanted.keys()]
      .filter((key) => key.startsWith('studio:'))
      .map(async (key) => {
        const ref = db.doc(`studio_products/${key.slice('studio:'.length)}`);
        const snap = await tx.get(ref);
        return { key, ref, doc: snap.exists ? (snap.data() as { product: StudioProduct }) : null };
      })
  );
  for (const { key, doc } of studio) if (doc) targets.set(key, doc.product);

  const lines = [...wanted].flatMap(([key, quantity]) => {
    const target = targets.get(key);
    return target && typeof target.availablePieces === 'number'
      ? [{ key, quantity, target, available: target.availablePieces }]
      : [];
  });
  return {
    homepageRef,
    homepageExists: homepageSnap.exists,
    storedUpdatedAt: raw?.updatedAt,
    config,
    holdsRef,
    holds,
    studio,
    lines,
  };
}

export type HoldStockResult = { ok: true } | { ok: false; message: string };

function shortfallMessage(name: string, available: number, held: number, waitMs: number): string {
  if (available <= 0) return `${name} has just sold out. Remove it from your bag and try again.`;
  const free = Math.max(0, available - held);
  if (held === 0) {
    return `Only ${free} ${free === 1 ? 'piece' : 'pieces'} of ${name} available. Reduce the quantity in your bag and try again.`;
  }
  const minutes = Math.max(1, Math.ceil(waitMs / 60_000));
  const wait = `Try again in about ${minutes} ${minutes === 1 ? 'minute' : 'minutes'}.`;
  return free === 0
    ? `${name} is in another customer's checkout right now. ${wait}`
    : `Only ${free} of ${name} can be bought right now, because another customer is checking out. Reduce the quantity, or wait. ${wait}`;
}

/**
 * Set pieces aside before sending a customer to Paystack, or refuse if others got there first.
 * An account has one hold at a time: starting checkout again replaces its earlier one, so
 * nobody is blocked by their own abandoned payment or can pile up holds.
 */
export async function holdStock(input: {
  orderId: string;
  uid: string;
  items: readonly StockItem[];
  now?: number;
}): Promise<HoldStockResult> {
  const now = input.now ?? Date.now();
  return getFirebaseAdminDb().runTransaction<HoldStockResult>(async (tx) => {
    const { holdsRef, holds, lines } = await readStock(tx, input.items);
    const others = Object.entries(holds).filter(
      ([, hold]) => hold.expiresAt > now && hold.uid !== input.uid
    );

    for (const { key, quantity, target, available } of lines) {
      const blocking = others.map(([, hold]) => hold).filter((hold) => hold.pieces[key] > 0);
      const held = blocking.reduce((sum, hold) => sum + hold.pieces[key], 0);
      if (target.soldOut || quantity > available - held) {
        const nextFree = Math.min(...blocking.map((hold) => hold.expiresAt)) - now;
        return {
          ok: false,
          message: shortfallMessage(target.name, target.soldOut ? 0 : available, held, nextFree),
        };
      }
    }

    const next: StockHolds = Object.fromEntries(others);
    if (lines.length > 0) {
      next[input.orderId] = {
        uid: input.uid,
        expiresAt: now + STOCK_HOLD_MS,
        pieces: Object.fromEntries(lines.map(({ key, quantity }) => [key, quantity])),
      };
    }
    if (lines.length > 0 || others.length !== Object.keys(holds).length) {
      tx.set(holdsRef, { holds: next });
    }
    return { ok: true };
  });
}

/** Give held pieces back, for a checkout that never reached Paystack. */
export async function releaseStock(orderId: string): Promise<void> {
  const db = getFirebaseAdminDb();
  const ref = db.doc(STOCK_HOLDS_DOC_PATH);
  await db.runTransaction(async (tx) => {
    const snap = await tx.get(ref);
    const holds = snap.exists ? { ...(snap.data() as { holds?: StockHolds }).holds } : {};
    if (!holds[orderId]) return;
    delete holds[orderId];
    tx.set(ref, { holds });
  });
}

/** True when a paid order still has to be taken out of stock (an earlier attempt failed). */
export function needsStockSettlement(order: LinoxOrder): boolean {
  return order.paymentStatus === 'paid' && order.stockState === 'held';
}

/**
 * Take a paid order's pieces out of stock and drop its hold, exactly once.
 * The order is marked in the same transaction, so a retry can never deduct twice. A payment that
 * arrives after its hold ran out may find the pieces gone; that is recorded for the admin.
 */
export async function settlePaidOrderStock(paid: LinoxOrder): Promise<void> {
  const db = getFirebaseAdminDb();
  const orderRef = db.doc(`orders/${paid.id}`);
  const shortages = await db.runTransaction<StockShortage[]>(async (tx) => {
    const orderSnap = await tx.get(orderRef);
    const order = orderSnap.exists ? (orderSnap.data() as LinoxOrder) : null;
    if (order?.stockState === 'settled') return [];
    const stock = await readStock(tx, paid.items ?? []);

    const short: StockShortage[] = [];
    const sold = { ...stock.config.stockSold };
    let homepageChanged = false;
    for (const { key, quantity, target, available } of stock.lines) {
      if (quantity > available) short.push({ name: target.name, pieces: quantity - available });
      const studioDoc = stock.studio.find((entry) => entry.key === key);
      if (studioDoc?.doc) {
        const left = Math.max(0, available - quantity);
        tx.set(studioDoc.ref, {
          ...studioDoc.doc,
          product: {
            ...studioDoc.doc.product,
            availablePieces: left,
            ...(left === 0 ? { published: false } : {}),
            updatedAt: new Date().toISOString(),
          },
        });
        continue;
      }
      takePieces(target, quantity);
      sold[key] = (sold[key] ?? 0) + quantity;
      homepageChanged = true;
    }

    if (homepageChanged && stock.homepageExists) {
      // `updatedAt` is the time of the last admin edit, so a sale leaves it as stored.
      const next: Partial<HomePageConfig> = { ...stock.config, stockSold: sold };
      if (!stock.storedUpdatedAt) delete next.updatedAt;
      tx.set(stock.homepageRef, next);
    }
    if (stock.holds[paid.id]) {
      const holds = { ...stock.holds };
      delete holds[paid.id];
      tx.set(stock.holdsRef, { holds });
    }
    if (order) {
      tx.set(orderRef, {
        ...order,
        stockState: 'settled',
        ...(short.length > 0 ? { stockShortage: short } : {}),
      });
    }
    return short;
  });
  if (shortages.length > 0) {
    console.error(
      `[LINOX Stock] ${paid.orderNumber} was paid after its pieces sold out:`,
      shortages.map((s) => `${s.pieces} x ${s.name}`).join(', ')
    );
  }
}

/**
 * Subtract sales made since an admin opened the page they are now saving. Their copy still has
 * the old counts, and saving those as they are would put sold pieces back on sale.
 * Returns true when pieces were subtracted from a stock-limited product.
 */
export function applySalesSince(
  next: HomePageConfig,
  current: HomePageConfig | null,
  seenSold: HomePageConfig['stockSold']
): boolean {
  delete next.stockSold;
  if (!current?.stockSold) return false;
  next.stockSold = current.stockSold;
  const targets = homepageStockTargets(next);
  let subtracted = false;
  for (const [key, total] of Object.entries(current.stockSold)) {
    const target = targets.get(key);
    const missed = total - (seenSold?.[key] ?? 0);
    if (target && missed > 0 && takePieces(target, missed)) subtracted = true;
  }
  return subtracted;
}
