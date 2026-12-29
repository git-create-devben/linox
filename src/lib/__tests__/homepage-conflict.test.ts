import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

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

import { getHomePageConfig, HOMEPAGE_DOC_PATH, saveHomePageConfig, updateHomePageConfig } from '@/lib/homepage-store';
import { replayEdits } from '@/lib/replay-edits';
import { getLookbookConfig, LOOKBOOK_DOC_PATH, saveLookbookConfig } from '@/lib/lookbook-store';
import { settlePaidOrderStock } from '@/lib/stock';
import type { HomePageConfig } from '@/types/homepage';
import type { LinoxOrder } from '@/types/orders';

const OPENED = '2026-01-01T00:00:00.000Z';
const TEE = 'Rail Tee';

function seed(extra: object = { updatedAt: OPENED }) {
  db.docs.set(HOMEPAGE_DOC_PATH, {
    railCategories: {
      shirts: {
        key: 'shirts',
        label: 'Shirts',
        title: 'Shirts.',
        items: [{ name: TEE, price: '₦40,000', spriteIndex: 3, availablePieces: 5 }],
      },
    },
    shelfProducts: { caps: [{ id: 'c1', name: TEE, price: 40000 }] },
    ...extra,
  });
}
const shirt = async () => (await getHomePageConfig()).railCategories.shirts.items[0];
const stored = () => structuredClone(db.docs.get(HOMEPAGE_DOC_PATH)) as { updatedAt?: string };
async function sell(quantity: number) {
  const order = {
    id: `ord-${quantity}`,
    orderNumber: `LNX-${quantity}`,
    paymentStatus: 'paid',
    stockState: 'held',
    items: [{ id: 'rail-shirts-3-M-BLACK', name: TEE, quantity, price: 40000 }],
  } as LinoxOrder;
  db.docs.set(`orders/${order.id}`, order);
  await settlePaidOrderStock(order);
}

beforeEach(() => {
  db.docs.clear();
  db.versions.clear();
  db.failNextCommit = false;
});
afterEach(() => vi.useRealTimers());

describe('stale saves', () => {
  it('refuses a homepage save based on an older edit', async () => {
    seed();
    const opened = await getHomePageConfig();
    await saveHomePageConfig(opened, 'first@linox.test', { baseUpdatedAt: opened.updatedAt });
    const before = stored();
    opened.hero.title = 'Older tab';
    await expect(
      saveHomePageConfig(opened, 'second@linox.test', { baseUpdatedAt: opened.updatedAt })
    ).rejects.toMatchObject({ code: 'STALE_SAVE' });
    expect(stored()).toEqual(before);
  });

  it('accepts a save after a sale, keeps the edit and the sold count', async () => {
    seed();
    const opened = await getHomePageConfig();
    await sell(2);
    opened.railCategories.shirts.items[0].price = '₦45,000';
    const { config, stockKept } = await saveHomePageConfig(opened, undefined, {
      baseUpdatedAt: opened.updatedAt,
    });
    expect(config.railCategories.shirts.items[0]).toMatchObject({ price: '₦45,000', availablePieces: 3 });
    expect(await shirt()).toMatchObject({ price: '₦45,000', availablePieces: 3 });
    expect(stockKept).toBe(true);
  });

  it('stockKept is false when nothing was sold', async () => {
    seed();
    const opened = await getHomePageConfig();
    expect((await saveHomePageConfig(opened)).stockKept).toBe(false);
  });

  it('a sale does not change updatedAt', async () => {
    seed();
    await sell(1);
    expect(stored().updatedAt).toBe(OPENED);
  });

  it('a sale does not add updatedAt to a document that has none', async () => {
    seed({});
    await sell(1);
    expect(stored()).not.toHaveProperty('updatedAt');
  });

  it('two edits in the same millisecond get different updatedAt values', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    seed();
    const first = (await updateHomePageConfig((c) => c, 'a')).updatedAt;
    const second = (await updateHomePageConfig((c) => c, 'a')).updatedAt;
    expect(Date.parse(second)).toBe(Date.parse(first) + 1);
    const look = await saveLookbookConfig({ title: 'One' });
    expect((await saveLookbookConfig(look)).updatedAt).not.toBe(look.updatedAt);
  });

  it('accepts a first save when no document exists, and a save over a document that has no updatedAt', async () => {
    const fresh = await getHomePageConfig();
    await saveHomePageConfig(fresh, undefined, { baseUpdatedAt: fresh.updatedAt });
    expect(db.docs.has(HOMEPAGE_DOC_PATH)).toBe(true);
    seed({});
    const opened = await getHomePageConfig();
    await saveHomePageConfig(opened, undefined, { baseUpdatedAt: OPENED });
    expect(stored().updatedAt).toBeTruthy();
  });

  it('updateHomePageConfig changes only what the callback changes, and keeps stock sold just before it', async () => {
    seed();
    const before = await getHomePageConfig();
    await sell(2);
    const next = await updateHomePageConfig((current) => {
      current.hero.title = 'New drop';
      return current;
    }, 'ai@linox.test');
    expect(next.hero.title).toBe('New drop');
    expect(next.updatedBy).toBe('ai@linox.test');
    expect(next.updatedAt).not.toBe(OPENED);
    expect(next.stockSold).toEqual({ 'rail:shirts:3': 2 });
    expect(next.railCategories.shirts.items[0].availablePieces).toBe(3);
    expect(next.storefront).toEqual(before.storefront);
    expect(next.shelfProducts).toEqual(before.shelfProducts);
    expect(stored()).toEqual(JSON.parse(JSON.stringify(next)));
  });

  it('updateHomePageConfig does not subtract old sales again if the callback drops stockSold', async () => {
    seed();
    await sell(2);
    const next = await updateHomePageConfig((current) => {
      delete current.stockSold;
      return current;
    }, 'ai');
    expect(next.railCategories.shirts.items[0].availablePieces).toBe(3);
    expect(next.stockSold).toEqual({ 'rail:shirts:3': 2 });
  });

  it('updateHomePageConfig keeps linked product prices equal', async () => {
    seed();
    const next = await updateHomePageConfig((current) => {
      current.railCategories.shirts.items[0].price = '₦50,000';
      return current;
    }, 'ai');
    expect(next.shelfProducts.caps[0].price).toBe(50000);
  });

  it('lets only one of two simultaneous saves from the same version through', async () => {
    seed();
    const opened = await getHomePageConfig();
    const save = () => saveHomePageConfig(opened, undefined, { baseUpdatedAt: opened.updatedAt });
    const results = await Promise.allSettled([save(), save()]);
    expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
    expect(results.filter((r) => r.status === 'rejected')).toMatchObject([
      { reason: { code: 'STALE_SAVE' } },
    ]);
  });

  it('keeps a linked price when an edit lands while the price is being published', async () => {
    seed();
    const opened = await getHomePageConfig();
    const sent = structuredClone(opened);
    sent.railCategories.shirts.items[0].price = '₦50,000';
    const { config: saved } = await saveHomePageConfig(sent, undefined, {
      baseUpdatedAt: opened.updatedAt,
    });
    const lateEdit = (prev: HomePageConfig): HomePageConfig => ({
      ...prev,
      announcement: { ...prev.announcement, message: 'Late banner' },
    });

    const draft = replayEdits(saved, [lateEdit]);
    const { config } = await saveHomePageConfig(draft, undefined, {
      baseUpdatedAt: saved.updatedAt,
    });

    expect(config.railCategories.shirts.items[0].price).toBe('₦50,000');
    expect(config.shelfProducts.caps[0].price).toBe(50000);
    expect(config.announcement.message).toBe('Late banner');
  });

  it('refuses a lookbook save based on an older edit', async () => {
    const opened = await saveLookbookConfig({ title: 'Opened' });
    await saveLookbookConfig({ ...opened, title: 'Newer' }, 'a', { baseUpdatedAt: opened.updatedAt });
    const before = structuredClone(db.docs.get(LOOKBOOK_DOC_PATH));
    await expect(
      saveLookbookConfig({ ...opened, title: 'Older' }, 'b', { baseUpdatedAt: opened.updatedAt })
    ).rejects.toMatchObject({ code: 'STALE_SAVE' });
    expect(db.docs.get(LOOKBOOK_DOC_PATH)).toEqual(before);
    expect((await getLookbookConfig()).title).toBe('Newer');
  });
});
