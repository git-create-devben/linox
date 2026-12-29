import { beforeEach, describe, expect, it, vi } from 'vitest';
import { db, resetMemoryFirestore } from './helpers/memory-firestore';

vi.mock('@/lib/firebase-admin', async () =>
  (await import('./helpers/memory-firestore')).memoryFirebaseAdmin()
);

import { getStoreOverview } from '@/lib/admin-actions/overview';
import { findProducts } from '@/lib/admin-actions/products';
import { HOMEPAGE_DOC_PATH } from '@/lib/homepage-store';
import type { LinoxOrder } from '@/types/orders';
import type { StudioJob } from '@/lib/studio-types';

const NOW = new Date('2026-12-21T12:00:00.000Z');
let count = 0;

function put(over: Partial<LinoxOrder>) {
  const id = `ord-${String(++count).padStart(20, '0')}`;
  db.docs.set(`orders/${id}`, {
    id,
    paymentStatus: 'paid',
    paidAt: NOW.toISOString(),
    createdAt: NOW.toISOString(),
    subtotal: 100,
    status: 'confirmed',
    estimatedDelivery: '2099-01-01',
    ...over,
  });
}

function job(id: string, status: StudioJob['status'], minutesAgo: number) {
  const createdAt = new Date(NOW.getTime() - minutesAgo * 60_000).toISOString();
  db.docs.set(`studio_jobs/${id}`, { id, status, createdAt, updatedAt: createdAt });
}

beforeEach(() => {
  resetMemoryFirestore();
});

describe('store overview', () => {
  it('counts sales by paidAt using Lagos midnight', async () => {
    put({ paidAt: '2026-12-20T23:30:00Z', subtotal: 1000 }); // 21 December in Lagos
    put({ paidAt: '2026-12-20T22:30:00Z', subtotal: 200 }); // 20 December in Lagos
    put({ paidAt: '2026-12-19T22:59:00Z', subtotal: 30 }); // 19 December in Lagos
    put({ paymentStatus: 'pending', subtotal: 5 });
    expect(await getStoreOverview({ days: 1, now: NOW })).toMatchObject({
      days: 1,
      sales: 1000,
      paidOrders: 1,
    });
    expect(await getStoreOverview({ days: 2, now: NOW })).toMatchObject({
      sales: 1200,
      paidOrders: 2,
    });
    expect(
      await getStoreOverview({ days: 1, now: new Date('2026-12-20T23:45:00Z') })
    ).toMatchObject({ sales: 1000, paidOrders: 1 });
  });

  it('counts stages and late orders over every order read, using today in Lagos', async () => {
    const old = '2020-01-01T00:00:00.000Z';
    put({ paidAt: old, estimatedDelivery: '2026-12-20' });
    put({ paidAt: old, estimatedDelivery: '2026-12-21', status: 'shipped' });
    put({ paidAt: old, estimatedDelivery: '2020-01-01', status: 'delivered' });
    put({ paymentStatus: 'pending', estimatedDelivery: '2020-01-01' });
    const overview = await getStoreOverview({ days: 7, now: NOW });
    expect(overview.byStage).toEqual({
      confirmed: 1,
      preparing: 0,
      shipped: 1,
      out_for_delivery: 0,
      delivered: 1,
    });
    expect(overview).toMatchObject({ late: 1, sales: 0, paidOrders: 0, partial: false });
    // 23:30 UTC on the 21st is already the 22nd in Lagos.
    const later = await getStoreOverview({ days: 7, now: new Date('2026-12-21T23:30:00Z') });
    expect(later.late).toBe(2);
  });

  it('sets partial when 500 orders were read', async () => {
    for (let i = 0; i < 499; i++) put({});
    expect((await getStoreOverview({ days: 1, now: NOW })).partial).toBe(false);
    put({ paymentStatus: 'pending' });
    expect((await getStoreOverview({ days: 1, now: NOW })).partial).toBe(true);
  });

  it('counts a job queued for over 30 minutes as stuck', async () => {
    job('old', 'queued', 31);
    job('edge', 'queued', 30);
    job('new', 'queued', 1);
    job('running', 'running', 90);
    job('failed', 'failed', 90);
    expect((await getStoreOverview({ days: 1, now: NOW })).stuckJobs).toBe(1);
  });

  it('lists low stock and counts sold-out products', async () => {
    const item = (name: string, spriteIndex: number, availablePieces: number) => ({
      name,
      price: '₦1,000',
      spriteIndex,
      availablePieces,
    });
    db.docs.set(HOMEPAGE_DOC_PATH, {
      updatedAt: '2026-01-01T00:00:00.000Z',
      looks: [],
      runwayProducts: {},
      railCategories: Object.fromEntries(
        ['shirts', 'trousers', 'jorts', 'hoodies', 'tracksuits', 'outerwear'].map((key) => [
          key,
          {
            key,
            label: key,
            title: key,
            items:
              key === 'shirts' ? [item('Low', 1, 5), item('Plenty', 2, 6), item('Gone', 3, 0)] : [],
          },
        ])
      ),
      shelfProducts: { caps: [], bags: [], shoes: [] },
    });
    const overview = await getStoreOverview({ days: 1, now: NOW });
    expect(overview.lowStock.map((p) => p.name)).toEqual(['Low']);
    const soldOut = await findProducts({ status: 'soldout', limit: 1000 });
    expect(soldOut.products.map((p) => p.name)).toContain('Gone');
    expect(overview.soldOut).toBe(soldOut.total);
  });
});
