'use client';

import React from 'react';
import { LOOKBOOK_PHOTO_ACCEPT } from '@/lib/lookbook-photo';
import { MAX_PIECES_PER_ENTRY } from '@/lib/lookbook-normalize';
import { resolvePieceRef } from '@/lib/lookbook-products';
import {
  getStoreProduct,
  type StoreProductOption,
  type StoreProductSource,
} from '@/lib/store-products';
import type { LookbookEntry, LookbookGarmentTag } from '@/types/lookbook';
import type { UploadedLookPhoto } from './LookbookManager';

interface LookbookEntryEditorProps {
  entry: LookbookEntry;
  store: StoreProductSource;
  productOptions: readonly StoreProductOption[];
  isFirst: boolean;
  isLast: boolean;
  isOpen: boolean;
  onToggle: () => void;
  onChange: (patch: Partial<LookbookEntry>) => void;
  onMove: (delta: 1 | -1) => void;
  onRemove: () => void;
  onUpload: (file: File) => Promise<UploadedLookPhoto | null>;
}

function PhotoButton({ label, onPick }: { label: string; onPick: (file: File) => void }) {
  return (
    <label className="adm-btn adm-btn--sm adm-lb-photo-btn">
      {label}
      <input
        type="file"
        accept={LOOKBOOK_PHOTO_ACCEPT}
        onChange={(e) => {
          const file = e.target.files?.[0];
          e.target.value = '';
          if (file) onPick(file);
        }}
      />
    </label>
  );
}

/** One look in the admin list: summary row, expanding to its full details. */
export function LookbookEntryEditor({
  entry,
  store,
  productOptions,
  isFirst,
  isLast,
  isOpen,
  onToggle,
  onChange,
  onMove,
  onRemove,
  onUpload,
}: LookbookEntryEditorProps) {
  const optionGroups = [...new Set(productOptions.map((o) => o.group))];
  const detailsId = `adm-lb-${entry.id}`;

  const replaceMain = async (file: File) => {
    const photo = await onUpload(file);
    if (!photo) return;
    onChange({
      imageUrl: photo.url,
      width: photo.width,
      height: photo.height,
      fit: photo.suggestedFit,
      isPlaceholder: false,
    });
  };

  const setSecond = async (file: File) => {
    const photo = await onUpload(file);
    if (photo) onChange({ secondaryImageUrl: photo.url });
  };

  const patchPiece = (index: number, patch: Partial<LookbookGarmentTag>) =>
    onChange({ pieces: entry.pieces.map((p, i) => (i === index ? { ...p, ...patch } : p)) });

  return (
    <li className="adm-lb-item">
      <div className="adm-lb-row">
        <img src={entry.imageUrl} alt="" loading="lazy" className={`is-${entry.fit}`} />
        <div className="adm-lb-summary">
          <strong>{entry.title || 'Untitled look'}</strong>
          <span>{entry.collection}</span>
          {(entry.isPlaceholder || !entry.published) && (
            <span className="adm-badge-row">
              {entry.isPlaceholder && <span className="adm-badge">Sample</span>}
              {!entry.published && <span className="adm-badge adm-badge--archived">Hidden</span>}
            </span>
          )}
        </div>
        <div className="adm-lb-actions">
          <button
            type="button"
            className="adm-btn adm-btn--sm"
            aria-label={`Move ${entry.title} earlier`}
            disabled={isFirst}
            onClick={() => onMove(-1)}
          >
            ↑
          </button>
          <button
            type="button"
            className="adm-btn adm-btn--sm"
            aria-label={`Move ${entry.title} later`}
            disabled={isLast}
            onClick={() => onMove(1)}
          >
            ↓
          </button>
          <button
            type="button"
            className="adm-btn adm-btn--sm"
            onClick={() => onChange({ published: !entry.published })}
          >
            {entry.published ? 'Hide' : 'Show'}
          </button>
          <button
            type="button"
            className="adm-btn adm-btn--sm"
            aria-expanded={isOpen}
            aria-controls={detailsId}
            onClick={onToggle}
          >
            {isOpen ? 'Done' : 'Edit'}
          </button>
        </div>
      </div>

      {isOpen && (
        <div id={detailsId} className="adm-form adm-lb-details">
          <div className="adm-lb-photos">
            <PhotoButton label="Replace photo" onPick={(file) => void replaceMain(file)} />
            <PhotoButton
              label={entry.secondaryImageUrl ? 'Replace second angle' : 'Add second angle'}
              onPick={(file) => void setSecond(file)}
            />
            {entry.secondaryImageUrl && (
              <button
                type="button"
                className="adm-btn adm-btn--sm"
                onClick={() => onChange({ secondaryImageUrl: undefined })}
              >
                Remove second angle
              </button>
            )}
          </div>

          <div className="adm-field-row">
            <label className="adm-field">
              <span className="adm-field-label">Title</span>
              <input
                className="adm-input"
                maxLength={80}
                value={entry.title}
                onChange={(e) => onChange({ title: e.target.value })}
              />
            </label>
            <label className="adm-field">
              <span className="adm-field-label">Collection</span>
              <input
                className="adm-input"
                list="adm-lb-collections"
                maxLength={48}
                value={entry.collection}
                onChange={(e) => onChange({ collection: e.target.value })}
              />
            </label>
          </div>
          <label className="adm-field">
            <span className="adm-field-label">Fit or model note (optional)</span>
            <input
              className="adm-input"
              maxLength={80}
              placeholder="Model is 6'1&quot; and wears a size L"
              value={entry.modelLabel ?? ''}
              onChange={(e) => onChange({ modelLabel: e.target.value })}
            />
          </label>
          <label className="adm-field">
            <span className="adm-field-label">Description (optional)</span>
            <textarea
              className="adm-textarea"
              rows={2}
              maxLength={260}
              value={entry.caption}
              onChange={(e) => onChange({ caption: e.target.value })}
            />
          </label>

          <div className="adm-field">
            <span className="adm-field-label">Pieces the model is wearing</span>
            {entry.pieces.map((piece, i) => {
              const ref = resolvePieceRef(store, piece) ?? '';
              return (
                <div key={i} className="adm-lb-piece">
                  <select
                    className="adm-select"
                    aria-label={`Piece ${i + 1} product`}
                    value={ref}
                    onChange={(e) => {
                      const product = getStoreProduct(store, e.target.value);
                      patchPiece(i, {
                        productRef: e.target.value,
                        ...(product ? { label: product.item.name } : {}),
                      });
                    }}
                  >
                    <option value="">Not in the store</option>
                    {ref && !productOptions.some((o) => o.ref === ref) && (
                      <option value={ref}>{getStoreProduct(store, ref)?.item.name}</option>
                    )}
                    {optionGroups.map((group) => (
                      <optgroup key={group} label={group}>
                        {productOptions
                          .filter((o) => o.group === group)
                          .map((o) => (
                            <option key={o.ref} value={o.ref}>
                              {o.label}
                            </option>
                          ))}
                      </optgroup>
                    ))}
                  </select>
                  <input
                    className="adm-input"
                    aria-label={`Piece ${i + 1} name on the page`}
                    placeholder="Name on the page"
                    maxLength={120}
                    value={piece.label}
                    onChange={(e) =>
                      // Keep the current link while renaming; only the product menu changes it.
                      patchPiece(i, { label: e.target.value, productRef: ref })
                    }
                  />
                  <button
                    type="button"
                    className="adm-btn adm-btn--sm"
                    aria-label={`Remove piece ${i + 1}`}
                    onClick={() => onChange({ pieces: entry.pieces.filter((_, n) => n !== i) })}
                  >
                    Remove
                  </button>
                </div>
              );
            })}
            {entry.pieces.length < MAX_PIECES_PER_ENTRY && (
              <button
                type="button"
                className="adm-btn adm-btn--sm adm-lb-add-piece"
                onClick={() =>
                  onChange({ pieces: [...entry.pieces, { label: '', productRef: '' }] })
                }
              >
                Add piece
              </button>
            )}
          </div>

          <button
            type="button"
            className="adm-btn adm-btn--sm adm-btn--danger adm-lb-delete"
            onClick={onRemove}
          >
            Delete look
          </button>
        </div>
      )}
    </li>
  );
}
