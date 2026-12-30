/** Small pieces shared by the views. */
import React, { createContext, useContext, useEffect, useRef, useState } from 'react';
import { holdsHiddenCharacters, showTime, stageLabel } from '@/components/mcp/view-words';
import type { Change, Tone, Words } from '@/components/mcp/view-words';
import type { ShownItem } from '@/lib/admin-actions/orders';
import { formatMoney } from '@/lib/money';
import { cropStyle } from '@/lib/photo-crop';
import type { PhotoCrop } from '@/lib/photo-crop';
import type { OrderTimelineEvent } from '@/types/orders';

export const Tag = ({ tone = 'plain', children }: { tone?: Tone; children: React.ReactNode }) => (
  <span className={`mcpv-tag mcpv-tag--${tone}`}>{children}</span>
);

/**
 * Text the server did not write. It stays plain text and cannot reorder the words around it. What
 * cannot be seen in it is said beside it.
 */
export const Said = ({ children }: { children: string }) => (
  <>
    <bdi>{children}</bdi>
    {holdsHiddenCharacters(children) && (
      <>
        {' '}
        <Tag tone="warn">Holds invisible characters</Tag>
      </>
    )}
  </>
);

/** Old orders may lack a value, or hold null where the types promise text. */
const orUnknown = (value: string | null) => value || 'Not known';

/** A name can be typed to read like a sentence of the page, so it never stands inside one. */
export const Customer = ({ name }: { name: string }) => (
  <p>
    <span className="mcpv-mute">Customer:</span> <Said>{orUnknown(name)}</Said>
  </p>
);

/** Store data goes out of date, and a card in an old chat still shows it. */
export const AsOf = ({ time }: { time?: string }) =>
  time ? <p className="mcpv-mute">As of {showTime(time)}, Lagos time.</p> : null;

/** Where a photo loads from. Nothing means that it may not load. */
export type PhotoAddress = (address: string) => string | undefined;
export const PhotoAddressContext = createContext<PhotoAddress>((address) => address);

/** A photo in a fixed tile. The tile stays, with words, when there is no photo or it is broken. */
export function Photo({
  imageUrl,
  crop,
  name,
}: {
  imageUrl?: string;
  /** Used when there is no image. */
  crop?: PhotoCrop;
  name: string;
}) {
  const address = imageUrl || crop?.sheet;
  const resolve = useContext(PhotoAddressContext);
  const src = address && resolve(address);
  const image = useRef<HTMLImageElement | null>(null);
  const [broken, setBroken] = useState<string | null>(null);
  useEffect(() => {
    // It may have failed before React was listening.
    const { current } = image;
    if (src && current?.complete && current.naturalWidth === 0) setBroken(src);
  }, [src]);
  if (!src || broken === src) return <span className="mcpv-photo">No photo</span>;
  const photo = (
    <img
      ref={image}
      src={src}
      alt={`Photo of ${name}`}
      width={72}
      height={90}
      style={!imageUrl && crop ? cropStyle(crop.index) : undefined}
      referrerPolicy="no-referrer"
      onError={() => setBroken(src)}
    />
  );
  return (
    <span className="mcpv-photo">
      {imageUrl ? photo : <span className="mcpv-crop">{photo}</span>}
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
export function Items({ items }: { items: ShownItem[] }) {
  return (
    <ul className="mcpv-list">
      {items.map((item, i) => (
        <li key={i} className="mcpv-row">
          <Photo imageUrl={item.imageUrl} crop={item.crop} name={item.name} />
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
            {showTime(event.at)}, {stageLabel(event.status)}
            {event.actor && `, by ${event.actor}`}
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
    ['Email', orUnknown(email)],
    ['Phone', phone || 'None given'],
    ['Address', orUnknown(address)],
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
