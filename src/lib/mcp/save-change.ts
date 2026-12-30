/** Saves an approved change, and says exactly what is known to have been saved. */
import { revalidatePath } from 'next/cache';
import { AdminActionError } from '@/lib/admin-actions/errors';
import {
  applyOfflineOrder,
  applyOrderChange,
  applyOrderMessage,
} from '@/lib/admin-actions/orders';
import { applyProductEdits } from '@/lib/admin-actions/products';
import type { ProductDiff, ProductResult } from '@/lib/admin-actions/products';
import { MAY_BE_SAVED } from '@/lib/mcp/activity';
import { logFailure } from '@/lib/mcp/http';
import type { Change, ProposalView, ResultView } from '@/lib/mcp/proposals';

export type SaveOutcome = Omit<ResultView, 'proposalId'> & {
  /** Products known not to have been saved, for the history to leave out. */
  unsavedIds?: string[];
};

const isHomeProduct = (id: string) => !id.startsWith('studio:');

/**
 * For apps on an older protocol version this may run after the reply has begun, when Next.js may
 * ignore it. Nothing depends on it today, because the home page is `force-dynamic`.
 */
function refreshHomePage(): void {
  try {
    revalidatePath('/');
  } catch (err) {
    logFailure('Refreshing the home page', err);
  }
}

/** `SAVE_FAILED` means that the write broke off, so it may still have gone through. */
const isUnsure = (result: ProductResult) => result.code === 'SAVE_FAILED';

function describeProducts(results: ProductResult[]): Pick<ResultView, 'status' | 'summary'> {
  const total = results.length;
  const saved = results.filter((result) => result.ok).length;
  const unsure = results.filter(isUnsure).length;
  const unsaved = total - saved - unsure;
  const things = total === 1 ? 'product' : 'products';
  if (saved === total) {
    return { status: 'applied', summary: `Saved the change to ${total} ${things}.` };
  }
  if (unsaved === total) {
    const reasons = new Set(results.map((result) => result.error));
    const [reason] = reasons;
    return {
      status: 'failed',
      summary: `Nothing was saved.${reasons.size === 1 && reason ? ` ${reason}` : ''}`,
    };
  }
  const were = (count: number) => (count === 1 ? 'was' : 'were');
  return {
    // Without a sure answer the change stays unfinished: "failed" would promise nothing was saved.
    status: saved > 0 ? 'applied' : 'applying',
    summary: [
      `Saved ${saved} of ${total} ${things}.`,
      unsaved > 0 && `${unsaved} ${were(unsaved)} not saved.`,
      unsure > 0 && `${unsure} ${MAY_BE_SAVED}.`,
    ]
      .filter(Boolean)
      .join(' '),
  };
}

async function saveProducts(
  change: Extract<Change, { type: 'products' }>,
  diffs: ProductDiff[],
  actor: string
): Promise<SaveOutcome> {
  // It throws only before the first write; after that, each product has its own result.
  const edited = await applyProductEdits(change.edits, change.expected, actor);
  const home = edited.filter((result) => isHomeProduct(result.id));
  if (home.some((result) => result.ok || isUnsure(result))) refreshHomePage();
  // Linked products are saved in the same write as the home page products that were edited.
  const together = home.find((result) => result.ok) ?? home.find(isUnsure) ?? home[0];
  const results = diffs.map(
    ({ id }) => edited.find((result) => result.id === id) ?? { ...together, id }
  );
  return {
    ...describeProducts(results),
    items: results.map((item, i) => ({
      name: diffs[i].name,
      ok: item.ok,
      ...(isUnsure(item) ? { unsure: true as const } : {}),
      ...(item.error ? { error: item.error } : {}),
    })),
    unsavedIds: results.filter((result) => !result.ok && !isUnsure(result)).map(({ id }) => id),
  };
}

const EMAIL_WORDS = {
  sent: 'The customer was emailed.',
  failed: 'The customer was not emailed, because the email could not be sent.',
  not_needed: 'The customer was not emailed.',
} as const;

async function save(
  change: Change,
  preview: ProposalView['preview'],
  actor: string,
  origin: string
): Promise<SaveOutcome> {
  switch (change.type) {
    case 'products':
      return saveProducts(change, preview.type === 'products' ? preview.diffs : [], actor);
    case 'order':
    case 'message': {
      const { order, email } =
        change.type === 'order'
          ? await applyOrderChange(change.id, change.patch, change.expectedUpdatedAt, origin)
          : await applyOrderMessage(change.id, change.message, change.expectedUpdatedAt, origin);
      const what = change.type === 'order' ? 'Saved order' : 'Saved the message on order';
      return {
        status: 'applied',
        summary: `${what} ${order.orderNumber}. ${EMAIL_WORDS[email]}`,
        items: [{ name: order.orderNumber, ok: true }],
        email,
      };
    }
    case 'offline-order': {
      const { orderNumber } = await applyOfflineOrder(change.input);
      return {
        status: 'applied',
        summary: `Saved order ${orderNumber} as paid. Stock was not reduced. ${EMAIL_WORDS.not_needed}`,
        items: [{ name: orderNumber, ok: true }],
        email: 'not_needed',
      };
    }
  }
}

function namesOf(preview: ProposalView['preview']): string[] {
  switch (preview.type) {
    case 'products':
      return preview.diffs.map((diff) => diff.name);
    case 'offline-order':
      return ['Offline order'];
    default:
      return [preview.before.orderNumber];
  }
}

/** Never throws: by now something may have been saved, and the caller has to hear about it. */
export async function saveChange(
  change: Change,
  preview: ProposalView['preview'],
  actor: string,
  origin: string
): Promise<SaveOutcome> {
  try {
    return await save(change, preview, actor, origin);
  } catch (err) {
    const refused = err instanceof AdminActionError;
    if (!refused) logFailure(`Saving a change (${change.type})`, err);
    const error = refused ? err.message : `This ${MAY_BE_SAVED}.`;
    return {
      status: refused ? 'failed' : 'applying',
      summary: refused ? `Nothing was saved. ${error}` : `This change ${MAY_BE_SAVED}.`,
      items: namesOf(preview).map((name) => ({
        name,
        ok: false,
        ...(refused ? {} : { unsure: true as const }),
        error,
      })),
    };
  }
}
