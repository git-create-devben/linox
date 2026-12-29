import { z } from 'zod';
import { AdminActionError } from '@/lib/admin-actions/errors';
import { findOrders, FULL_ORDER_NUMBER_RE } from '@/lib/admin-actions/orders';
import { isValidOrderId } from '@/lib/orders-store';

/** How every tool names one order. */
export const orderRef = z
  .string()
  .max(40)
  .refine((value) => FULL_ORDER_NUMBER_RE.test(value.toUpperCase()) || isValidOrderId(value), {
    error: 'Give the id from find_orders, or a complete number such as LNX-2612-123456.',
  })
  .describe('The id from find_orders, or a complete order number such as LNX-2612-123456.');

export const orderNotFound = () =>
  new AdminActionError('ORDER_NOT_FOUND', 'No paid order matches. Search with find_orders.');

/** The id behind an `orderRef`. An id is returned as it is, so the order may still not exist. */
export async function resolveOrderId(wanted: string): Promise<string> {
  if (isValidOrderId(wanted)) return wanted;
  const { orders } = await findOrders({ query: wanted });
  if (orders.length > 1) {
    throw new AdminActionError(
      'AMBIGUOUS_ORDER',
      'More than one order has that number. Ask which one, then use its id from find_orders.'
    );
  }
  if (orders.length === 0) throw orderNotFound();
  return orders[0].id;
}
