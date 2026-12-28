'use client';

import React, { useEffect, useRef } from 'react';
import { useProductPopup } from '@/components/product/ProductPopup';
import type { LookbookEntry } from '@/types/lookbook';

interface LookbookDialogProps {
  entry: LookbookEntry;
  position: number;
  total: number;
  onStep: (delta: 1 | -1) => void;
  onClose: () => void;
}

export function LookbookDialog({ entry, position, total, onStep, onClose }: LookbookDialogProps) {
  const { openProduct } = useProductPopup();
  const dialogRef = useRef<HTMLDialogElement | null>(null);

  // Always close through the native dialog: it returns focus to the tile, then fires onClose.
  useEffect(() => {
    const dialog = dialogRef.current;
    if (dialog && !dialog.open) dialog.showModal();
  }, []);
  const close = () => dialogRef.current?.close();

  const pieceRefs = entry.pieces.flatMap(({ productRef }) => productRef ?? []);
  const photos = [entry.imageUrl, entry.secondaryImageUrl].filter((src): src is string =>
    Boolean(src)
  );

  return (
    <dialog
      ref={dialogRef}
      className="lb-dialog"
      aria-labelledby="lb-dialog-title"
      onClose={onClose}
      onClick={(e) => {
        if (e.target === e.currentTarget) close();
      }}
      onKeyDown={(e) => {
        if (total < 2) return;
        if (e.key === 'ArrowRight') onStep(1);
        if (e.key === 'ArrowLeft') onStep(-1);
      }}
    >
      <div className="lb-dialog-body">
        <div className="lb-dialog-photos">
          {photos.map((src, i) => (
            <img
              key={src}
              src={src}
              alt={photos.length > 1 ? `${entry.title}, angle ${i + 1}` : entry.title}
            />
          ))}
        </div>

        <div className="lb-dialog-info">
          <div aria-live="polite">
            <h2 id="lb-dialog-title">{entry.title}</h2>
            {entry.modelLabel && <p className="lb-dialog-note">{entry.modelLabel}</p>}
            {entry.caption && <p>{entry.caption}</p>}
          </div>

          {entry.pieces.length > 0 && (
            <div>
              <h3>In this look</h3>
              <ul className="lb-pieces">
                {entry.pieces.map((piece) => (
                  <li key={piece.label}>
                    <span>{piece.label}</span>
                    {piece.productRef && (
                      <button
                        type="button"
                        aria-haspopup="dialog"
                        aria-label={`Shop ${piece.label}`}
                        onClick={() => openProduct(piece.productRef!, pieceRefs)}
                      >
                        Shop
                      </button>
                    )}
                  </li>
                ))}
              </ul>
            </div>
          )}

          {total > 1 && (
            <div className="lb-dialog-steps">
              <button type="button" onClick={() => onStep(-1)}>
                Previous
              </button>
              <span>
                {position} of {total}
              </span>
              <button type="button" onClick={() => onStep(1)}>
                Next
              </button>
            </div>
          )}
        </div>

        <button type="button" className="lb-dialog-close" aria-label="Close" onClick={close}>
          <svg
            width={16}
            height={16}
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth={1.7}
            strokeLinecap="round"
            aria-hidden="true"
          >
            <path d="M5 5l14 14M19 5L5 19" />
          </svg>
        </button>
      </div>
    </dialog>
  );
}
