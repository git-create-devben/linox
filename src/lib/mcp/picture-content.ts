/**
 * What a picture says, as plain data. A picture may be forwarded or kept by anyone, so it never
 * holds an email, phone or address, nor the text of a message or note about an order. It says in
 * words what it leaves out.
 */
import {
  count,
  deletionsFirst,
  deliveryWords,
  describeReach,
  orderChanges,
  productChanges,
  proposalWords,
  resultWords,
  shopperPrice,
  shownWords,
  showDay,
  showTime,
  stageLabel,
  stockWords,
  unseenChange,
} from '@/components/mcp/view-words';
import type { Change, Tone, Words } from '@/components/mcp/view-words';
import type { OrderSummary, ShownItem } from '@/lib/admin-actions/orders';
import type { ProductDiff, ProductSummary } from '@/lib/admin-actions/products';
import {
  contactOf,
  isHidden,
  keepCarrier,
  keepName,
  keepReference,
  keepText,
  NOBODY,
} from '@/lib/mcp/contact-details';
import { keepDiff, keepOrders, keepProduct, KEPT_MESSAGE, keptEmailLines } from '@/lib/mcp/kept-form';
import type { PhotoRef } from '@/lib/mcp/picture-photos';
import type { OrderPreview, ProposalView, ResultView } from '@/lib/mcp/proposals';
import type { McpView, ShownOrder, ShownOverview } from '@/lib/mcp/view-data';
import { formatMoney } from '@/lib/money';
import { ORDER_STAGE_INDEX, ORDER_STAGES } from '@/types/orders';
import type { StockShortage } from '@/types/orders';

export type Block =
  | { type: 'heading' | 'strong' | 'text' | 'mute'; text: string }
  /** The text is someone else's, so it stands apart from the label. */
  | { type: 'fact'; label: string; text: string }
  | { type: 'change'; label: string; before: string; after: string }
  | { type: 'tag'; tone: Tone; text: string }
  | { type: 'banner'; tone: Tone; title: string; lines: string[] }
  | { type: 'tiles'; tiles: { label: string; value: string; tone: Tone }[] }
  | { type: 'bars'; bars: { label: string; value: number; share: number }[] }
  /** One product, order or message. `photo` is a place in the list of photos. */
  | { type: 'entry'; photo?: number; blocks: Block[] };

export interface PictureContent {
  title: string;
  blocks: Block[];
  photos: PhotoRef[];
}

const heading = (text: string): Block => ({ type: 'heading', text });
const strong = (text: string): Block => ({ type: 'strong', text });
const line = (text: string): Block => ({ type: 'text', text });
const mute = (text: string): Block => ({ type: 'mute', text });
const fact = (label: string, text: string): Block => ({ type: 'fact', label, text });
const tag = (tone: Tone, text: string): Block => ({ type: 'tag', tone, text });
const banner = ({ tone, title, text }: Words): Block => ({
  type: 'banner',
  tone,
  title,
  lines: [text],
});
const change = (changes: Change[]): Block[] =>
  changes.map((entry) => ({ type: 'change', ...entry }));
const when = (isTrue: unknown, ...blocks: Block[]): Block[] => (isTrue ? blocks : []);

const asOf = (time: string | undefined) =>
  when(time, mute(`As of ${showTime(time ?? '')}, Lagos time.`));
const customer = (name: string | null, contact = NOBODY) =>
  fact('Customer', keepName(name ?? '', contact) || 'Not known');
const PARTIAL: Block = {
  type: 'banner',
  tone: 'warn',
  title: 'Only the most recent orders were read',
  lines: ['Older orders are not counted.'],
};

/** Draws one view with at most `most` entries in each list. */
class Composer {
  readonly photos: PhotoRef[] = [];

  constructor(private readonly most: number) {}

  private photo({ imageUrl, crop }: PhotoRef): number {
    return this.photos.push({ imageUrl, crop }) - 1;
  }

  /** The first entries, and how many more there are. */
  private some<T>(
    entries: T[],
    draw: (entry: T) => Block,
    rest: (left: T[]) => string = (left) => `and ${left.length} more`
  ): Block[] {
    const left = entries.slice(this.most);
    return [
      ...entries.slice(0, this.most).map(draw),
      ...when(left.length > 0, strong(rest(left))),
    ];
  }

  private product = (raw: ProductSummary): Block => {
    const product = keepProduct(raw);
    const { price, discountPct, places, soldOut, hidden, processing, sizes, offSizes } = product;
    const off = discountPct > 0 ? ` after ${discountPct}% off ${formatMoney(price)}` : '';
    return {
      type: 'entry',
      photo: this.photo(raw),
      blocks: [
        strong(product.name),
        line(price > 0 ? `${shopperPrice(product)}${off}` : 'No price set'),
        line(`Stock: ${stockWords(product).toLowerCase()}`),
        ...when(sizes.length > 0, line(`Sizes: ${sizes.join(', ')}`)),
        ...when(offSizes?.length, line(`Turned off: ${offSizes?.join(', ')}`)),
        mute(places.length > 0 ? `Shown in ${places.join(', ')}` : 'Not placed in the store'),
        ...when(soldOut, tag('bad', 'Sold out')),
        ...when(hidden, tag('plain', 'Hidden from shoppers')),
        ...when(processing === 'failed', tag('bad', 'Image failed')),
        ...when(
          processing === 'queued' || processing === 'processing',
          tag('warn', 'Image being made')
        ),
      ],
    };
  };

  overview(overview: ShownOverview, time?: string): Block[] {
    const { days, late, stuckJobs, byStage, lowStock, lowStockTotal } = overview;
    const most = Math.max(1, ...ORDER_STAGES.map(({ key }) => byStage[key]));
    const shown = Math.min(lowStock.length, this.most);
    return [
      ...asOf(time),
      line(`Sales and paid orders cover ${count(days, 'day')}, today included, in Lagos time.`),
      ...when(overview.partial, PARTIAL),
      {
        type: 'tiles',
        tiles: [
          { label: 'Sales', value: formatMoney(overview.sales), tone: 'plain' },
          { label: 'Paid orders', value: String(overview.paidOrders), tone: 'plain' },
          { label: 'Late orders now', value: String(late), tone: late > 0 ? 'warn' : 'plain' },
          { label: 'Sold-out products now', value: String(overview.soldOut), tone: 'plain' },
          {
            label: 'Image jobs waiting over 30 minutes',
            value: String(stuckJobs),
            tone: stuckJobs > 0 ? 'warn' : 'plain',
          },
        ],
      },
      heading('Orders by stage'),
      {
        type: 'bars',
        bars: ORDER_STAGES.map(({ key, label }) => ({
          label,
          value: byStage[key],
          share: byStage[key] / most,
        })),
      },
      heading('Low stock'),
      line(
        lowStockTotal === 0
          ? 'No products are low in stock.'
          : shown < lowStockTotal
            ? `Showing the lowest ${shown} of ${count(lowStockTotal, 'product')}.`
            : count(lowStockTotal, 'product')
      ),
      ...lowStock.slice(0, this.most).map(this.product),
      ...when(shown < lowStockTotal, strong(`and ${lowStockTotal - shown} more`)),
    ];
  }

  /** One page of a list. Only its first entries are drawn. */
  private page<T>(
    entries: T[],
    { total, first = 1 }: { total: number; first?: number },
    thing: string,
    draw: (entry: T) => Block
  ): Block[] {
    const shown = Math.min(entries.length, this.most);
    const left = shown > 0 ? total - (first - 1) - shown : 0;
    return [
      line(shownWords({ total, first }, shown, thing)),
      ...entries.slice(0, shown).map(draw),
      ...when(left > 0, strong(`and ${left} more`)),
    ];
  }

  products({ products, ...place }: Extract<McpView, { kind: 'products' }>['data']): Block[] {
    return this.page(products, place, 'product', this.product);
  }

  orders({ orders, partial, ...place }: Extract<McpView, { kind: 'orders' }>['data']): Block[] {
    const draw = (order: OrderSummary): Block => ({
      type: 'entry',
      blocks: [
        strong(order.orderNumber),
        tag(order.status === 'delivered' ? 'ok' : 'plain', stageLabel(order.status)),
        ...when(order.late, tag('bad', 'Late')),
        customer(order.customerName),
        line(`${formatMoney(order.total)}, ${count(order.itemCount, 'piece')}`),
        mute(`Ordered ${showTime(order.createdAt)}. ${deliveryWords(order)}.`),
      ],
    });
    return [...when(partial, PARTIAL), ...this.page(orders, place, 'order', draw)];
  }

  private items(items: ShownItem[], contact = NOBODY): Block[] {
    return this.some(items, (item) => ({
      type: 'entry',
      photo: this.photo(item),
      blocks: [
        strong(keepText(item.name, contact)),
        ...when(item.size, fact('Size', keepText(item.size ?? '', contact))),
        ...when(item.category, fact('Category', keepText(item.category ?? '', contact))),
        line(`${item.quantity} × ${formatMoney(item.price)}`),
      ],
    }));
  }

  private shortage(shortage: StockShortage[] | null | undefined, contact = NOBODY): Block[] {
    if (!shortage?.length) return [];
    const left = shortage.length - this.most;
    return [
      {
        type: 'banner',
        tone: 'warn',
        title: 'Paid for but out of stock: restock or refund',
        lines: [
          ...shortage
            .slice(0, this.most)
            .map(({ name, pieces }) => `${keepText(name, contact)}: ${count(pieces, 'piece')}`),
          ...(left > 0 ? [`and ${left} more`] : []),
        ],
      },
    ];
  }

  order(order: ShownOrder): Block[] {
    const contact = contactOf(order);
    const { carrier, trackingNumber, trackingUrl, previousEstimatedDelivery: moved } = order;
    return [
      customer(order.customerName, contact),
      line(
        `${formatMoney(order.total)}, ${count(order.itemCount, 'piece')}, ordered ${showTime(order.createdAt)}`
      ),
      heading(stageLabel(order.status)),
      ...when(order.late, tag('bad', 'Late')),
      ...when(order.deliveryExtended, tag('warn', 'Delayed')),
      line(
        `Stage ${ORDER_STAGE_INDEX[order.status] + 1} of ${ORDER_STAGES.length}. ${deliveryWords(order)}${moved ? `, moved from ${showDay(moved)}` : ''}.`
      ),
      ...this.shortage(order.stockShortage, contact),
      heading('Items'),
      ...this.items(order.items, contact),
      heading('Courier'),
      ...when(carrier, fact('Courier', keepCarrier(carrier ?? '', contact))),
      ...when(
        trackingNumber,
        fact('Tracking number', keepReference(trackingNumber ?? '', contact))
      ),
      ...when(trackingUrl, fact('Tracking link', keepReference(trackingUrl ?? '', contact))),
      ...when(!carrier && !trackingNumber && !trackingUrl, line('No courier details yet.')),
      mute(
        'The customer’s email, phone and address, the bag ids, the messages and the history are on the LINØX page.'
      ),
    ];
  }

  private diff = (isPending: boolean) => (raw: ProductDiff): Block => {
    const diff = keepDiff(raw);
    const { before, after } = diff;
    const edits = after ? productChanges(before, after) : [];
    return {
      type: 'entry',
      photo: this.photo(raw),
      blocks: [
        strong(diff.name),
        mute(before.places.length > 0 ? before.places.join(', ') : 'Not placed in the store'),
        ...when(diff.linked, line('Also changes, because it shares this price')),
        ...(after
          ? edits.length > 0
            ? change(edits)
            : [line(unseenChange(before, after))]
          : [
              tag('bad', isPending ? 'Will be deleted for good' : 'Deletion'),
              line(`Now: ${shopperPrice(before)}, stock ${stockWords(before).toLowerCase()}`),
            ]),
      ],
    };
  };

  private orderChange(before: OrderPreview, after: OrderPreview, isPending: boolean, sent: Block[]) {
    const known = new Set(before.timeline.map(({ id }) => id));
    const added = after.timeline.filter(({ id }) => !known.has(id));
    const changes = orderChanges(before, after);
    return [
      customer(before.customerName),
      line(
        `Order ${before.orderNumber}, ${formatMoney(before.total)}, ${count(before.itemCount, 'piece')}`
      ),
      ...this.shortage(before.stockShortage),
      ...when(changes.length > 0, heading('Changes to the order'), ...change(changes)),
      ...sent,
      ...when(
        added.length > 0,
        heading(
          isPending
            ? 'The customer will see on their order page'
            : 'Text for the customer’s order page'
        ),
        ...this.some(added, ({ title, note }) => ({
          type: 'entry',
          blocks: [strong(title), ...when(note, line(isPending ? 'Note: added, on the LINØX page' : (note ?? '')))],
        }))
      ),
      mute('The order’s history is on the LINØX page.'),
    ];
  }

  private preview({ preview, emailsCustomer }: ProposalView, isPending: boolean): Block[] {
    const emailHeading = heading(isPending ? 'The customer will be emailed' : 'Text of the email');
    switch (preview.type) {
      case 'products':
        return [
          heading(describeReach(preview.diffs)),
          ...this.some(deletionsFirst(preview.diffs), this.diff(isPending), (left) => {
            const deleted = left.filter(({ after }) => !after).length;
            const warning = deleted > 0 ? `, ${count(deleted, 'deletion')} among them` : '';
            return `and ${left.length} more${warning}, on the LINØX page`;
          }),
        ];
      case 'order': {
        const [before, after] = keepOrders(preview.before, preview.after);
        const description = ORDER_STAGES.find(({ key }) => key === after.status)?.description;
        const email: Block = {
          type: 'entry',
          blocks: [
            strong(`${stageLabel(after.status)}: order ${after.orderNumber}`),
            ...when(description, line(description ?? '')),
            ...keptEmailLines(after).map(line),
          ],
        };
        return this.orderChange(before, after, isPending, when(emailsCustomer, emailHeading, email));
      }
      case 'message': {
        const { emailDelivery } = preview;
        const [before, after] = keepOrders(preview.before, preview.after);
        return this.orderChange(before, after, isPending, [
          emailsCustomer ? emailHeading : heading('Message on the customer’s order page'),
          {
            type: 'entry',
            blocks: [
              ...(isPending
                ? [strong('Message: added, on the LINØX page')]
                : [strong(KEPT_MESSAGE.title), line(KEPT_MESSAGE.body)]),
              ...when(emailsCustomer && emailDelivery, line(emailDelivery ?? '')),
            ],
          },
        ]);
      }
      case 'offline-order':
        return [
          customer(preview.customerName),
          heading('Items'),
          ...this.items(preview.items),
          strong(`Total: ${formatMoney(preview.total)}`),
          mute('The customer’s email, phone and address are on the LINØX page. Check them there.'),
        ];
    }
  }

  private results(items: ResultView['items']): Block[] {
    if (items.length < 2) return [];
    // What went wrong comes first, so that it cannot hide in a long list.
    const ordered = [...items.filter(({ ok }) => !ok), ...items.filter(({ ok }) => ok)];
    return [
      heading('Each product'),
      ...this.some(
        ordered,
        ({ name, ok, unsure, error }) => {
          const problem =
            error ?? (unsure ? 'Not confirmed as saved. Check the LINØX page.' : 'Not saved');
          return {
            type: 'entry',
            blocks: [strong(keepText(name)), line(ok ? 'Saved' : keepText(problem))],
          };
        },
        (left) => {
          const failed = left.filter(({ ok, unsure }) => !ok && !unsure).length;
          const unsure = left.filter((item) => !item.ok && item.unsure).length;
          const parts = [
            failed > 0 && `${failed} of them not saved`,
            unsure > 0 && `${unsure} of them not confirmed as saved`,
          ].filter(Boolean);
          return `and ${left.length} more, ${parts.join(', ') || 'all saved'}`;
        }
      ),
    ];
  }

  proposal(proposal: ProposalView, result: ResultView | null): Block[] {
    const isPending = proposal.status === 'pending' && !result;
    const { notes } = proposal;
    return [
      isPending
        ? {
            type: 'banner',
            tone: 'plain',
            title: 'Not saved yet',
            lines: [
              proposal.sensitive
                ? 'A person must approve this on the LINØX page, signed in as an admin.'
                : 'It is saved when the app says that the admin agreed.',
              `This change expires at ${showTime(proposal.expiresAt)}, Lagos time.`,
            ],
          }
        : banner(proposalWords(proposal, result)),
      ...(result ? this.results(result.items) : []),
      ...this.preview(proposal, isPending),
      ...when(
        isPending && notes.length > 0,
        heading('Good to know'),
        ...this.some(notes, (note) => line(keepReference(note)))
      ),
    ];
  }

  result(result: ResultView): Block[] {
    const words = resultWords(result);
    return [banner({ ...words, text: keepText(words.text) }), ...this.results(result.items)];
  }
}

function compose(view: McpView, composer: Composer): { title: string; blocks: Block[] } {
  switch (view.kind) {
    case 'overview':
      return { title: 'Store overview', blocks: composer.overview(view.data, view.asOf) };
    case 'products':
      return { title: 'Products', blocks: [...asOf(view.asOf), ...composer.products(view.data)] };
    case 'orders':
      return { title: 'Orders', blocks: [...asOf(view.asOf), ...composer.orders(view.data)] };
    case 'order':
      return {
        title: `Order ${view.data.orderNumber}`,
        blocks: [...asOf(view.asOf), ...composer.order(view.data)],
      };
    case 'proposal': {
      const { data, result = null } = view;
      const isPending = data.status === 'pending' && !result;
      return {
        title: isPending ? `${data.actionLabel}?` : data.actionLabel,
        blocks: composer.proposal(data, result),
      };
    }
    case 'result':
      return { title: 'Result of the change', blocks: composer.result(view.data) };
  }
}

/** A proposal must come as it is kept, without contact details, and not as the admin approves it. */
export function pictureContent(view: McpView, mostEntries: number): PictureContent {
  const composer = new Composer(mostEntries);
  const { title, blocks } = compose(view, composer);
  const isHiding = isHidden(JSON.stringify(blocks));
  // Once a change is settled, its page keeps no contact details either.
  const where =
    view.kind === 'result' || (view.kind === 'proposal' && view.data.status !== 'pending')
      ? 'The product or order in the LINØX admin has this text.'
      : 'The LINØX page has this text.';
  return {
    title,
    blocks: [
      ...blocks,
      ...when(isHiding, mute(`Pictures never show contact details. ${where}`)),
    ],
    photos: composer.photos,
  };
}
