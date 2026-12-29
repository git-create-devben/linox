/** A summary of the store: recent sales, order stages, stock and image jobs. */
import { findProducts, type ProductSummary } from '@/lib/admin-actions/products';
import { isOrderLate, matchesStatus } from '@/lib/admin-products';
import { addDays, lagosDay } from '@/lib/lagos-time';
import { readPaidOrders } from '@/lib/orders-store';
import { listStudioJobs, MAX_STORED_JOBS } from '@/lib/studio-jobs-store';
import type { OrderStatus } from '@/types/orders';

export interface StoreOverview {
  days: number;
  sales: number;
  paidOrders: number;
  byStage: Record<OrderStatus, number>;
  late: number;
  lowStock: ProductSummary[];
  soldOut: number;
  stuckJobs: number;
  partial: boolean;
}

const STUCK_AFTER_MS = 30 * 60 * 1000;

export async function getStoreOverview(input: {
  days: number;
  now?: Date;
}): Promise<StoreOverview> {
  const now = input.now ?? new Date();
  const [{ orders, limitReached }, { products }, jobs] = await Promise.all([
    readPaidOrders(),
    findProducts({ limit: Number.MAX_SAFE_INTEGER }),
    listStudioJobs(MAX_STORED_JOBS),
  ]);

  const today = lagosDay(now);
  const firstDay = addDays(today, 1 - input.days);
  const sold = orders.filter((order) => {
    if (!order.paidAt) return false;
    const day = lagosDay(new Date(order.paidAt));
    return day >= firstDay && day <= today;
  });

  const byStage: Record<OrderStatus, number> = {
    confirmed: 0,
    preparing: 0,
    shipped: 0,
    out_for_delivery: 0,
    delivered: 0,
  };
  for (const order of orders) byStage[order.status] += 1;

  return {
    days: input.days,
    sales: Number(sold.reduce((sum, order) => sum + order.subtotal, 0).toFixed(2)),
    paidOrders: sold.length,
    byStage,
    late: orders.filter((order) => isOrderLate(order, today)).length,
    lowStock: products.filter((product) => matchesStatus(product, 'low')),
    soldOut: products.filter((product) => matchesStatus(product, 'soldout')).length,
    stuckJobs: jobs.filter(
      (job) => job.status === 'queued' && now.getTime() - Date.parse(job.createdAt) > STUCK_AFTER_MS
    ).length,
    partial: limitReached,
  };
}
