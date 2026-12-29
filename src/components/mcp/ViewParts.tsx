/** Small pieces shared by the views. */
import React, { useEffect, useRef, useState } from 'react';
import { showTime, stageLabel } from '@/components/mcp/view-words';
import type { Change, Tone, Words } from '@/components/mcp/view-words';
import type { OrderItem, OrderTimelineEvent } from '@/types/orders';
import { formatMoney } from '@/lib/money';

/** Text the server did not write. It stays plain text and cannot reorder the words around it. */
export const Said = ({ children }: { children: string }) => <bdi>{children}</bdi>;

export const Tag = ({ tone = 'plain', children }: { tone?: Tone; children: React.ReactNode }) => (
  <span className={`mcpv-tag mcpv-tag--${tone}`}>{children}</span>
);

/** A photo in a fixed tile. The tile stays, with words, when there is no photo or it is broken. */
export function Photo({ src, name }: { src?: string; name: string }) {
  const image = useRef<HTMLImageElement | null>(null);
  const [broken, setBroken] = useState<string | null>(null);
  useEffect(() => {
    // It may have failed before React was listening.
    const { current } = image;
    if (src && current?.complete && current.naturalWidth === 0) setBroken(src);
  }, [src]);
  if (!src || broken === src) return <span className="mcpv-photo">No photo</span>;
  return (
    <span className="mcpv-photo">
      <img
        ref={image}
        src={src}
        alt={`Photo of ${name}`}
        width={72}
        height={90}
        referrerPolicy="no-referrer"
        onError={() => setBroken(src)}
      />
    </span>
  );
}

export function Changes({ changes }: { changes: Change[] }) {
  return (
    <dl className="mcpv-changes">
      {changes.map(({ label, before, after }) => (
        <div key={label}>
          <dt>{label}</dt>
          <dd>
            <span className="mcpv-was">
              <span className="mcpv-sr">Before: </span>
              <Said>{before}</Said>
            </span>
            <span aria-hidden="true"> → </span>
            <span className="mcpv-now">
              <span className="mcpv-sr">After: </span>
              <Said>{after}</Said>
            </span>
          </dd>
        </div>
      ))}
    </dl>
  );
}

export function Banner({
  words,
  focusRef,
  children,
}: {
  words: Words;
  focusRef?: React.Ref<HTMLDivElement>;
  children?: React.ReactNode;
}) {
  return (
    <div ref={focusRef} tabIndex={-1} className={`mcpv-banner mcpv-banner--${words.tone}`}>
      <strong>{words.title}</strong>
      <p>
        <Said>{words.text}</Said>
      </p>
      {children}
    </div>
  );
}

export function Notes({ title, notes }: { title?: string; notes: string[] }) {
  if (notes.length === 0) return null;
  return (
    <section>
      {title && <h2>{title}</h2>}
      <ul className="mcpv-notes">
        {notes.map((note) => (
          <li key={note}>
            <Said>{note}</Said>
          </li>
        ))}
      </ul>
    </section>
  );
}

/** Bag ids name the colour. Settled previews have none, so nothing here relies on them. */
export function Items({ items }: { items: OrderItem[] }) {
  return (
    <ul className="mcpv-list">
      {items.map((item, i) => (
        <li key={i} className="mcpv-row">
          <Photo src={item.imageUrl} name={item.name} />
          <div>
            <h3>
              <Said>{item.name}</Said>
            </h3>
            {item.size && (
              <p>
                Size: <Said>{item.size}</Said>
              </p>
            )}
            {item.category && (
              <p>
                Category: <Said>{item.category}</Said>
              </p>
            )}
            <p>
              {item.quantity} × {formatMoney(item.price)}
            </p>
            {item.id && (
              <p>
                Bag id: <Said>{item.id}</Said>
              </p>
            )}
          </div>
        </li>
      ))}
    </ul>
  );
}

export function Timeline({ events }: { events: OrderTimelineEvent[] }) {
  if (events.length === 0) return <p>Nothing yet.</p>;
  return (
    <ol className="mcpv-list">
      {events.map((event) => (
        <li key={event.id}>
          <strong>
            <Said>{event.title}</Said>
          </strong>
          {event.note && (
            <p>
              <Said>{event.note}</Said>
            </p>
          )}
          <p className="mcpv-mute">
            {showTime(event.at)}, {stageLabel(event.status)}, by {event.actor}
          </p>
        </li>
      ))}
    </ol>
  );
}

export function ContactDetails({
  contact: { email, phone, address },
}: {
  contact: { email: string; phone?: string; address: string };
}) {
  const facts: [string, string][] = [
    ['Email', email],
    ['Phone', phone || 'None given'],
    ['Address', address],
  ];
  return (
    <dl className="mcpv-facts">
      {facts.map(([label, value]) => (
        <div key={label}>
          <dt>{label}</dt>
          <dd>
            <Said>{value}</Said>
          </dd>
        </div>
      ))}
    </dl>
  );
}
