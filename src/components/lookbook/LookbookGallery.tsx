'use client';

import React, { useState } from 'react';
import Link from 'next/link';
import { isWideLook, listLookbookCollections } from '@/lib/lookbook-normalize';
import type { LookbookEntry } from '@/types/lookbook';
import { LookbookDialog } from './LookbookDialog';
import '@/styles/lookbook.css';

interface LookbookGalleryProps {
  title: string;
  subtitle: string;
  entries: LookbookEntry[];
}

/** Photos in the first row load right away; the rest wait until they are near the viewport. */
const EAGER_TILES = 3;

export function LookbookGallery({ title, subtitle, entries }: LookbookGalleryProps) {
  const [collection, setCollection] = useState<string | null>(null);
  const [openId, setOpenId] = useState<string | null>(null);

  const collections = listLookbookCollections(entries);
  const visible = collection ? entries.filter((e) => e.collection === collection) : entries;
  const openIndex = visible.findIndex((e) => e.id === openId);

  return (
    <section className="lb" aria-labelledby="lb-title">
      <header className="lb-head">
        <h1 id="lb-title">{title}</h1>
        <p>{subtitle}</p>
      </header>

      {collections.length > 1 && (
        <div className="lb-filters" role="group" aria-label="Filter looks by collection">
          {[null, ...collections].map((name) => (
            <button
              key={name ?? 'all-looks'}
              type="button"
              aria-pressed={collection === name}
              onClick={() => setCollection(name)}
            >
              {name ?? 'All looks'}
            </button>
          ))}
        </div>
      )}

      {visible.length > 0 ? (
        <ul className="lb-wall">
          {visible.map((entry, index) => (
            <li key={entry.id} className={isWideLook(entry) ? 'is-wide' : undefined}>
              <button type="button" className="lb-tile" onClick={() => setOpenId(entry.id)}>
                <span className={`lb-paper is-${entry.fit}`}>
                  {[entry.imageUrl, entry.secondaryImageUrl].map(
                    (src) =>
                      src && (
                        <img
                          key={src}
                          src={src}
                          alt=""
                          loading={index < EAGER_TILES ? 'eager' : 'lazy'}
                          decoding="async"
                        />
                      )
                  )}
                </span>
                <span className="lb-tile-title">{entry.title}</span>
                {entry.modelLabel && <span className="lb-tile-note">{entry.modelLabel}</span>}
              </button>
            </li>
          ))}
        </ul>
      ) : (
        <div className="lb-empty">
          <h2>New looks are on the way</h2>
          <p>We&apos;re between shoots. The pieces themselves are in the store now.</p>
          <Link href="/#store-clothing" className="lb-cta">
            Shop clothing
          </Link>
        </div>
      )}

      {openIndex >= 0 && (
        <LookbookDialog
          entry={visible[openIndex]}
          position={openIndex + 1}
          total={visible.length}
          onStep={(delta) =>
            setOpenId(visible[(openIndex + delta + visible.length) % visible.length].id)
          }
          onClose={() => setOpenId(null)}
        />
      )}
    </section>
  );
}
