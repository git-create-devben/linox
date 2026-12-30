import React, { useEffect, useRef, useState } from 'react';
import { Shortage } from '@/components/mcp/OrderView';
import { ResultItems } from '@/components/mcp/ResultView';
import {
  count,
  createGate,
  deletionsFirst,
  describeReach,
  orderChanges,
  productChanges,
  proposalWords,
  shopperPrice,
  stageLabel,
  stockWords,
  uncheckedWords,
  unseenChange,
} from '@/components/mcp/view-words';
import {
  Banner,
  Changes,
  ContactDetails,
  Customer,
  Items,
  Notes,
  Photo,
  Said,
  Tag,
  Timeline,
} from '@/components/mcp/ViewParts';
import type { ProductDiff, ProductSummary } from '@/lib/admin-actions/products';
import { statusEmailLines } from '@/lib/email/order-email-templates';
import type { ApprovalDecision } from '@/lib/mcp/approval-answer';
import type { Contact } from '@/lib/mcp/contact-details';
import type {
  OrderPreview,
  ProposalView as Proposal,
  ResultView,
} from '@/lib/mcp/proposals';
import { formatMoney } from '@/lib/money';
import { ORDER_STAGES } from '@/types/orders';

/** Rejects with an Error whose message says in plain words what went wrong. */
export type OnAction = (decision: ApprovalDecision) => Promise<void>;
/** Asks the server for the change as it is now. */
export interface Recheck {
  run: () => void;
  busy: boolean;
  /** The change may be old, so the buttons wait until the server has said how it stands. */
  isNeeded?: boolean;
  /** Offer it at any time, because the change may be answered elsewhere. */
  isOffered?: boolean;
  /** Why the last check failed. */
  problem?: string;
}
/** The way from a card to the page where a person approves. */
export interface Review {
  open: () => void;
  isOpened: boolean;
  /** The page's address, set when the app would not open it. */
  address?: string;
}

function EditedValues({ before, after }: { before: ProductSummary; after: ProductSummary }) {
  const changes = productChanges(before, after);
  return changes.length > 0 ? <Changes changes={changes} /> : <p>{unseenChange(before, after)}</p>;
}

/** `isPending` in these parts means that the change can still be saved. */
function ProductChange({ diff, isPending }: { diff: ProductDiff; isPending: boolean }) {
  const { name, imageUrl, crop, linked, before, after } = diff;
  return (
    <li className="mcpv-row">
      <Photo imageUrl={imageUrl} crop={crop} name={name} />
      <div>
        <h3>
          <Said>{name}</Said>
        </h3>
        <p className="mcpv-mute">
          {before.places.length > 0 ? before.places.join(', ') : 'Not placed in the store'}
        </p>
        {linked && <p>Also changes, because it shares this price</p>}
        {after ? (
          <EditedValues before={before} after={after} />
        ) : (
          <>
            <p>
              <Tag tone="bad">{isPending ? 'Will be deleted for good' : 'Deletion'}</Tag>
            </p>
            <p>
              Now: {shopperPrice(before)}, stock {stockWords(before).toLowerCase()}
            </p>
          </>
        )}
      </div>
    </li>
  );
}

/** What the customer receives. `children` is the email's own text. */
function Email({ isPending, children }: { isPending: boolean; children: React.ReactNode }) {
  return (
    <section>
      <h2>{isPending ? 'The customer will be emailed' : 'Text of the email'}</h2>
      <div className="mcpv-letter">{children}</div>
    </section>
  );
}

function StageEmail({ order, isPending }: { order: OrderPreview; isPending: boolean }) {
  const { carrier, link, delivery } = statusEmailLines(order);
  const description = ORDER_STAGES.find(({ key }) => key === order.status)?.description;
  return (
    <Email isPending={isPending}>
      <strong>
        {stageLabel(order.status)}: order {order.orderNumber}
      </strong>
      <p>{description}</p>
      {[carrier, link, delivery].filter(Boolean).map((line) => (
        <p key={line}>
          <Said>{line}</Said>
        </p>
      ))}
    </Email>
  );
}

function OrderChange({
  before,
  after,
  isPending,
  children,
}: {
  before: OrderPreview;
  after: OrderPreview;
  isPending: boolean;
  /** The email or message, shown before the smaller details. */
  children?: React.ReactNode;
}) {
  const known = new Set(before.timeline.map(({ id }) => id));
  const added = after.timeline.filter(({ id }) => !known.has(id));
  const changes = orderChanges(before, after);
  return (
    <>
      <Customer name={before.customerName} />
      <p>
        Order <strong>{before.orderNumber}</strong>, {formatMoney(before.total)}, {count(before.itemCount, 'piece')}
      </p>
      <Shortage shortage={before.stockShortage} />
      {changes.length > 0 && (
        <section>
          <h2>Changes to the order</h2>
          <Changes changes={changes} />
        </section>
      )}
      {children}
      {added.length > 0 && (
        <section>
          <h2>
            {isPending
              ? 'The customer will see on their order page'
              : 'Text for the customer’s order page'}
          </h2>
          <div className="mcpv-letter">
            {added.map(({ id, title, note }) => (
              <div key={id}>
                <strong>
                  <Said>{title}</Said>
                </strong>
                {note && (
                  <p className="mcpv-text">
                    <Said>{note}</Said>
                  </p>
                )}
              </div>
            ))}
          </div>
        </section>
      )}
    </>
  );
}

function Preview({
  proposal: { preview, emailsCustomer },
  contact,
  isPending,
}: {
  proposal: Proposal;
  contact?: Contact | null;
  isPending: boolean;
}) {
  switch (preview.type) {
    case 'products':
      return (
        <section>
          <h2>{describeReach(preview.diffs)}</h2>
          <ul className="mcpv-list">
            {deletionsFirst(preview.diffs).map((diff) => (
              <ProductChange key={diff.id} diff={diff} isPending={isPending} />
            ))}
          </ul>
        </section>
      );
    case 'order':
      return (
        <OrderChange before={preview.before} after={preview.after} isPending={isPending}>
          {emailsCustomer && <StageEmail order={preview.after} isPending={isPending} />}
        </OrderChange>
      );
    case 'message': {
      const message = (
        <>
          <strong>
            <Said>{preview.title}</Said>
          </strong>
          <p className="mcpv-text">
            <Said>{preview.body}</Said>
          </p>
          {emailsCustomer && preview.emailDelivery && <p>{preview.emailDelivery}</p>}
        </>
      );
      return (
        <OrderChange before={preview.before} after={preview.after} isPending={isPending}>
          {emailsCustomer ? (
            <Email isPending={isPending}>{message}</Email>
          ) : (
            <section>
              <h2>Message on the customer’s order page</h2>
              <div className="mcpv-letter">{message}</div>
            </section>
          )}
        </OrderChange>
      );
    }
    case 'offline-order':
      return (
        <>
          <Customer name={preview.customerName} />
          {contact && (
            <section>
              <h2>Deliver to</h2>
              <ContactDetails contact={contact} />
            </section>
          )}
          <section>
            <h2>Items</h2>
            {/* A new order has no bag ids yet. */}
            <Items items={preview.items.map((item) => ({ ...item, id: '' }))} />
            <p>
              Total: <strong>{formatMoney(preview.total)}</strong>
            </p>
          </section>
        </>
      );
  }
}

/** True once the time has passed on this device. The server has the last word in any case. */
function useTimeIsUp(expiresAt: string, isPending: boolean): boolean {
  const [isUp, setIsUp] = useState(false);
  useEffect(() => {
    if (!isPending) return;
    const end = Date.parse(expiresAt);
    const look = () => setIsUp(Date.now() >= end);
    look();
    const timer = setTimeout(() => setIsUp(true), Math.max(0, end - Date.now()));
    // Timers pause while a phone sleeps.
    document.addEventListener('visibilitychange', look);
    return () => {
      clearTimeout(timer);
      document.removeEventListener('visibilitychange', look);
    };
  }, [expiresAt, isPending]);
  return isUp;
}

/** Another device may have approved or cancelled the change, and only the server can say. */
function useRecheckOnce(isDue: boolean, recheck: Recheck | undefined): void {
  const isDone = useRef(false);
  useEffect(() => {
    // Offline, it would fail, and a browser would replace the page with its own error.
    if (!isDue || !recheck || isDone.current || navigator.onLine === false) return;
    isDone.current = true;
    recheck.run();
  }, [isDue, recheck]);
}

/** An app chooses its own name, so the name may not close the quotes around it. */
const quotable = (name: string) =>
  name.replace(
    /[\p{Quotation_Mark}\u02ba\u02dd\u02ee\u02f6\u05f4\u2033\u2036\u275d\u275e\u3003\u{1f676}-\u{1f678}]/gu,
    "'"
  );

function deletes({ preview }: Proposal): boolean {
  return preview.type === 'products' && preview.diffs.some((diff) => !diff.after);
}

export function ProposalView({
  proposal,
  result = null,
  contact,
  clientName,
  onAction,
  recheck,
  review,
}: {
  proposal: Proposal;
  result?: ResultView | null;
  contact?: Contact | null;
  clientName?: string;
  onAction?: OnAction;
  recheck?: Recheck;
  review?: Review;
}) {
  const isPending = proposal.status === 'pending';
  const [gate] = useState(createGate);
  const [sending, setSending] = useState<ApprovalDecision | null>(null);
  const [error, setError] = useState('');
  const hasAnswered = useRef(false);
  const banner = useRef<HTMLDivElement | null>(null);
  const isBusy = sending !== null;
  const hasRunOut = useTimeIsUp(proposal.expiresAt, isPending);
  // An answer may have counted while it is on its way or after its reply was lost. Then only the
  // server can say, so the buttons stay.
  const isTimeUp = hasRunOut && isPending && !isBusy && error === '';
  useRecheckOnce(isTimeUp, recheck);
  const canBeSaved = isPending && !isTimeUp;
  const isUnchecked = canBeSaved && Boolean(recheck?.isNeeded);
  const isLocked = isBusy || isUnchecked;
  const isDangerous = deletes(proposal);
  const busyLabel = proposal.actionLabel.startsWith('Delete') ? 'Deleting…' : 'Saving…';

  // The pressed button is gone, so take the reader to the outcome.
  useEffect(() => {
    if (isPending || !hasAnswered.current) return;
    hasAnswered.current = false;
    banner.current?.focus();
  }, [isPending]);

  const answer = async (decision: ApprovalDecision) => {
    const pending = onAction && !isUnchecked && gate(() => onAction(decision));
    if (!pending) return;
    hasAnswered.current = true;
    setSending(decision);
    setError('');
    try {
      await pending;
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Something went wrong. Try again.');
    }
    setSending(null);
  };

  let progress = '';
  if (sending === 'approve') progress = 'Saving. Keep this open.';
  else if (sending === 'cancel') progress = 'Cancelling.';
  else if (isTimeUp) progress = 'The time is up, so this change can no longer be saved here.';
  else if (review?.isOpened) {
    progress = 'Approve it on the LINØX page, then come back here.';
  }

  return (
    <>
      <h1 tabIndex={-1}>{canBeSaved ? `${proposal.actionLabel}?` : proposal.actionLabel}</h1>
      <Banner
        words={
          isUnchecked && recheck
            ? uncheckedWords(recheck.busy)
            : proposalWords(proposal, result, isTimeUp)
        }
        focusRef={banner}
      >
        {recheck && <p role="alert">{recheck.problem}</p>}
        {recheck && (result?.saving || isTimeUp || recheck.isOffered) && (
          <button
            type="button"
            className="mcpv-btn"
            aria-disabled={recheck.busy}
            onClick={() => !recheck.busy && recheck.run()}
          >
            {recheck.busy ? 'Checking…' : 'Check again'}
          </button>
        )}
      </Banner>
      {result && <ResultItems items={result.items} />}
      <Preview
        proposal={proposal}
        contact={hasRunOut ? null : contact}
        isPending={canBeSaved}
      />
      {/* They say what saving will do. Afterwards the result says what happened. */}
      {canBeSaved && <Notes title="Good to know" notes={proposal.notes} />}
      {'before' in proposal.preview && (
        <details>
          <summary>Order history</summary>
          <Timeline events={proposal.preview.before.timeline} />
        </details>
      )}
      {isPending && onAction && (
        <div className="mcpv-answer">
          {/* Always here, even when empty, so screen readers notice new text. */}
          <p role="alert" className="mcpv-error">
            {error}
          </p>
          <p role="status">{progress}</p>
          {!isTimeUp && (
            <>
              {clientName && (
                <p>
                  Prepared through “<Said>{quotable(clientName)}</Said>”
                </p>
              )}
              {review && <p>A person must approve this on LINØX, signed in as an admin.</p>}
              {review?.address && (
                <p>
                  This app did not open the page. Copy this address into your browser:{' '}
                  <strong>{review.address}</strong>
                </p>
              )}
              <p>Only save this if you asked for it.</p>
              <div className="mcpv-actions">
                {review ? (
                  <button
                    type="button"
                    className="mcpv-btn mcpv-btn--primary"
                    aria-disabled={isLocked}
                    onClick={() => !isLocked && review.open()}
                  >
                    Review and approve on LINØX
                  </button>
                ) : (
                  <button
                    type="button"
                    className={`mcpv-btn ${isDangerous ? 'mcpv-btn--danger' : 'mcpv-btn--primary'}`}
                    aria-disabled={isLocked}
                    onClick={() => void answer('approve')}
                  >
                    {sending === 'approve' ? busyLabel : proposal.actionLabel}
                  </button>
                )}
                <button
                  type="button"
                  className="mcpv-btn"
                  aria-disabled={isLocked}
                  onClick={() => void answer('cancel')}
                >
                  {sending === 'cancel' ? 'Cancelling…' : 'Don’t save'}
                </button>
              </div>
            </>
          )}
        </div>
      )}
    </>
  );
}
