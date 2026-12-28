import { beforeEach, describe, expect, it, vi } from 'vitest';

/** In-memory Firestore whose transactions conflict and retry, so races behave like the real one. */
const db = vi.hoisted(() => ({
  docs: new Map<string, unknown>(),
  versions: new Map<string, number>(),
  failNextCommit: false,
}));

vi.mock('@/lib/firebase-admin', () => {
  const tick = () => new Promise((resolve) => setTimeout(resolve, 0));
  const read = (path: string) => {
    const value = structuredClone(db.docs.get(path));
    return { exists: value !== undefined, data: () => value };
  };
  const write = (path: string, value: unknown) => {
    db.docs.set(path, JSON.parse(JSON.stringify(value)));
    db.versions.set(path, (db.versions.get(path) ?? 0) + 1);
  };
  const doc = (path: string) => ({ path, get: async () => read(path) });
  type Ref = ReturnType<typeof doc>;
  return {
    getFirebaseAdminDb: () => ({
      doc,
      runTransaction: async <T,>(fn: (tx: unknown) => Promise<T>): Promise<T> => {
        for (;;) {
          const seen = new Map<string, number>();
          const writes: [string, unknown][] = [];
          const result = await fn({
            get: async (ref: Ref) => {
              if (writes.length > 0) throw new Error('Firestore requires all reads before writes');
              seen.set(ref.path, db.versions.get(ref.path) ?? 0);
              const snap = read(ref.path);
              await tick();
              return snap;
            },
            set: (ref: Ref, value: unknown) => void writes.push([ref.path, value]),
          });
          await tick();
          if ([...seen].some(([path, version]) => (db.versions.get(path) ?? 0) !== version)) continue;
          if (db.failNextCommit) {
            db.failNextCommit = false;
            throw new Error('commit failed');
          }
          for (const [path, value] of writes) write(path, value);
          return result;
        }
      },
    }),
  };
});

import { getHomePageConfig, HOMEPAGE_DOC_PATH, saveHomePageConfig } from '@/lib/homepage-store';
import { filterPublicHomePageConfig } from '@/lib/product-availability';
import {
  holdStock,
  needsStockSettlement,
  releaseStock,
  settlePaidOrderStock,
  STOCK_HOLD_MS,
  STOCK_HOLDS_DOC_PATH,
} from '@/lib/stock';
import type { LinoxOrder } from '@/types/orders';

const SHIRT = 'rail-shirts-3-M-BLACK';
const T0 = 1_000_000;

function stockShirt(availablePieces: number) {
  db.docs.set(HOMEPAGE_DOC_PATH, {
    railCategories: {
      shirts: {
        key: 'shirts',
        label: 'Shirts',
        title: 'Shirts.',
        items: [{ name: 'Rail Tee', price: '₦40,000', spriteIndex: 3, availablePieces }],
      },
    },
  });
}
const shirt = async () => (await getHomePageConfig()).railCategories.shirts.items[0];
const hold = (who: string, quantity = 1, now = T0, id = SHIRT) =>
  holdStock({ orderId: `ord-${who}`, uid: who, items: [{ id, quantity }], now });
function paidOrder(who: string, quantity = 1, id = SHIRT): LinoxOrder {
  const order = {
    id: `ord-${who}`,
    orderNumber: `LNX-${who}`,
    paymentStatus: 'paid',
    stockState: 'held',
    items: [{ id, name: 'Rail Tee', quantity, price: 40000 }],
  } as LinoxOrder;
  db.docs.set(`orders/${order.id}`, order);
  return order;
}
const storedOrder = (who: string) => db.docs.get(`orders/ord-${who}`) as LinoxOrder;
const holds = () =>
  Object.keys((db.docs.get(STOCK_HOLDS_DOC_PATH) as { holds: object } | undefined)?.holds ?? {});

beforeEach(() => {
  db.docs.clear();
  db.versions.clear();
  db.failNextCommit = false;
  vi.spyOn(console, 'error').mockImplementation(() => {});
});

describe('holding stock', () => {
  it('lets exactly as many simultaneous buyers through as there are pieces', async () => {
    stockShirt(3);
    const results = await Promise.all(Array.from({ length: 12 }, (_, i) => hold(`buyer${i}`)));
    expect(results.filter((r) => r.ok)).toHaveLength(3);
    expect(holds()).toHaveLength(3);
  });

  it('counts sizes and colors of one product together, across bag lines', async () => {
    stockShirt(2);
    const result = await holdStock({
      orderId: 'ord-a',
      uid: 'a',
      items: [{ id: SHIRT, quantity: 1 }, { id: 'rail-shirts-3-XL-WHITE', quantity: 2 }],
      now: T0,
    });
    expect(result.ok).toBe(false);
  });

  it('explains the wait, then frees the piece when the hold runs out', async () => {
    stockShirt(1);
    expect(await hold('a')).toEqual({ ok: true });
    const blocked = await hold('b', 1, T0 + STOCK_HOLD_MS - 5 * 60_000);
    expect(blocked).toEqual({
      ok: false,
      message: "Rail Tee is in another customer's checkout right now. Try again in about 5 minutes.",
    });
    expect(await hold('b', 1, T0 + STOCK_HOLD_MS)).toEqual({ ok: true });
  });

  it('never blocks a customer with their own abandoned checkout, and allows one hold each', async () => {
    stockShirt(1);
    await holdStock({ orderId: 'ord-old', uid: 'a', items: [{ id: SHIRT, quantity: 1 }], now: T0 });
    expect(await hold('a')).toEqual({ ok: true });
    expect(holds()).toEqual(['ord-a']);
  });

  it('gives pieces back when the payment page could not be opened', async () => {
    stockShirt(1);
    await hold('a');
    await releaseStock('ord-a');
    expect(await hold('b')).toEqual({ ok: true });
  });

  it('holds studio pieces too, and ignores products with no count', async () => {
    db.docs.set('studio_products/tee', { order: 1, product: { key: 'tee', name: 'Tee', availablePieces: 1 } });
    expect((await hold('a', 1, T0, 'studio-tee')).ok).toBe(true);
    expect((await hold('b', 1, T0, 'studio-tee')).ok).toBe(false);
    db.docs.set('studio_products/free', { order: 2, product: { key: 'free', name: 'Free' } });
    expect((await hold('c', 20, T0, 'studio-free')).ok).toBe(true);
  });
});

describe('settling a paid order', () => {
  it('takes stock once, even when the webhook and the return page run together', async () => {
    stockShirt(5);
    await hold('a', 2);
    const order = paidOrder('a', 2);
    await Promise.all([settlePaidOrderStock(order), settlePaidOrderStock(order)]);
    await settlePaidOrderStock(order);
    expect((await shirt()).availablePieces).toBe(3);
    expect(holds()).toEqual([]);
    expect(storedOrder('a').stockState).toBe('settled');
  });

  it('stays due after a failure so a retry can finish it', async () => {
    stockShirt(1);
    const order = paidOrder('a');
    db.failNextCommit = true;
    await expect(settlePaidOrderStock(order)).rejects.toThrow('commit failed');
    expect(needsStockSettlement(storedOrder('a'))).toBe(true);
    await settlePaidOrderStock(order);
    expect((await shirt()).soldOut).toBe(true);
    expect(needsStockSettlement(storedOrder('a'))).toBe(false);
  });

  it('flags an order paid after its hold ran out and the piece was sold', async () => {
    stockShirt(1);
    await settlePaidOrderStock(paidOrder('a'));
    await settlePaidOrderStock(paidOrder('late'));
    expect(storedOrder('a').stockShortage).toBeUndefined();
    expect(storedOrder('late').stockShortage).toEqual([{ name: 'Rail Tee', pieces: 1 }]);
    expect((await shirt()).availablePieces).toBe(0);
  });

  it('hides a studio piece once the last one is sold', async () => {
    db.docs.set('studio_products/tee', {
      order: 1,
      product: { key: 'tee', name: 'Tee', availablePieces: 1, published: true },
    });
    await settlePaidOrderStock(paidOrder('a', 1, 'studio-tee'));
    expect(db.docs.get('studio_products/tee')).toMatchObject({
      order: 1,
      product: { availablePieces: 0, published: false },
    });
  });
});

describe('admin saves', () => {
  it('keeps sales made while the admin page was open, without repeating them', async () => {
    stockShirt(5);
    const opened = await getHomePageConfig();
    await settlePaidOrderStock(paidOrder('a', 2));
    const { config: saved } = await saveHomePageConfig(opened);
    expect(saved.railCategories.shirts.items[0].availablePieces).toBe(3);
    const { config: again } = await saveHomePageConfig(saved);
    expect(again.railCategories.shirts.items[0].availablePieces).toBe(3);
  });

  it('survives a sale landing during the save itself', async () => {
    stockShirt(5);
    const opened = await getHomePageConfig();
    await Promise.all([saveHomePageConfig(opened), settlePaidOrderStock(paidOrder('a', 2))]);
    expect((await shirt()).availablePieces).toBe(3);
  });

  it('lets an admin restock', async () => {
    stockShirt(1);
    await settlePaidOrderStock(paidOrder('a'));
    const config = await getHomePageConfig();
    const item = config.railCategories.shirts.items[0];
    item.availablePieces = 10;
    delete item.soldOut;
    await saveHomePageConfig(config);
    expect((await shirt()).availablePieces).toBe(10);
    expect((await hold('b')).ok).toBe(true);
  });

  it('does not show sales figures to shoppers', async () => {
    stockShirt(5);
    await settlePaidOrderStock(paidOrder('a', 2));
    const config = await getHomePageConfig();
    expect(config.stockSold).toEqual({ 'rail:shirts:3': 2 });
    expect(filterPublicHomePageConfig(config)).not.toHaveProperty('stockSold');
  });
});
