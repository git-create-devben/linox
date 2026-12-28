'use client';

import React, { useMemo, useRef, useState } from 'react';
import type { RunwayLook, RunwayPin } from '@/types/catalog';
import type { HomePageConfig } from '@/types/homepage';
import { TextField } from './fields';
import { RowMenu } from './RowMenu';
import { useImageUpload, type Notify } from './use-image-upload';

interface LooksEditorProps {
  draft: HomePageConfig;
  updateDraft: (updater: (prev: HomePageConfig) => HomePageConfig) => void;
  onNotify: Notify;
}

const clampPin = (value: number) => Math.round(Math.max(5, Math.min(95, value)));

/** The model photos at the top of the home page, with the products shoppers can tap on each one. */
export function LooksEditor({ draft, updateDraft, onNotify }: LooksEditorProps) {
  const { uploadImage, uploading } = useImageUpload(onNotify);
  const [selected, setSelected] = useState(0);
  const [activePin, setActivePin] = useState(0);
  const photoRef = useRef<HTMLDivElement | null>(null);
  const fileRef = useRef<HTMLInputElement | null>(null);

  const products = useMemo(
    () => Object.values(draft.runwayProducts).sort((a, b) => a.name.localeCompare(b.name)),
    [draft.runwayProducts]
  );
  const index = Math.min(selected, draft.looks.length - 1);
  const look: RunwayLook | undefined = draft.looks[index];

  const select = (next: number) => {
    setSelected(next);
    setActivePin(0);
  };

  const patchLook = (patch: (look: RunwayLook) => RunwayLook) =>
    updateDraft((prev) => ({
      ...prev,
      looks: prev.looks.map((entry, i) => (i === index ? patch(entry) : entry)),
    }));

  const patchPin = (pinIndex: number, patch: Partial<RunwayPin>) =>
    patchLook((entry) => ({
      ...entry,
      pins: entry.pins.map((pin, i) => (i === pinIndex ? { ...pin, ...patch } : pin)),
    }));

  const addLook = () => {
    const next: RunwayLook = {
      key: `look-${Date.now().toString(36)}`,
      name: `New look ${draft.looks.length + 1}`,
      description: '',
      image640: '/assets/model-1-640.webp',
      image1080: '/assets/model-1-640.webp',
      pins: products[0] ? [{ productId: products[0].id, x: 48, y: 42 }] : [],
    };
    updateDraft((prev) => ({ ...prev, looks: [...prev.looks, next] }));
    select(draft.looks.length);
  };

  const moveLook = (from: number, to: number) => {
    updateDraft((prev) => {
      const looks = [...prev.looks];
      const [entry] = looks.splice(from, 1);
      looks.splice(to, 0, entry);
      return { ...prev, looks };
    });
    select(to);
  };

  const removeLook = (at: number) => {
    if (draft.looks.length <= 1) {
      onNotify('Keep at least one look on the home page.', 'error');
      return;
    }
    if (!window.confirm(`Remove “${draft.looks[at].name}” from the home page?`)) return;
    updateDraft((prev) => ({ ...prev, looks: prev.looks.filter((_, i) => i !== at) }));
    select(Math.max(0, at - 1));
  };

  const dragPin = (pinIndex: number) => (e: React.PointerEvent) => {
    if (e.type === 'pointerdown') {
      e.currentTarget.setPointerCapture(e.pointerId);
      setActivePin(pinIndex);
      return;
    }
    const box = photoRef.current?.getBoundingClientRect();
    if (!box || !e.currentTarget.hasPointerCapture(e.pointerId)) return;
    patchPin(pinIndex, {
      x: clampPin(((e.clientX - box.left) / box.width) * 100),
      y: clampPin(((e.clientY - box.top) / box.height) * 100),
    });
  };

  const nudgePin = (pinIndex: number, pin: RunwayPin) => (e: React.KeyboardEvent) => {
    const step = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[
      e.key
    ];
    if (!step) return;
    e.preventDefault();
    patchPin(pinIndex, { x: clampPin(pin.x + step[0]), y: clampPin(pin.y + step[1]) });
  };

  if (!look) {
    return (
      <div className="adm-empty-state">
        <p>There are no looks on the home page yet.</p>
        <button type="button" className="adm-btn adm-btn--primary" onClick={addLook}>
          Add a look
        </button>
      </div>
    );
  }

  return (
    <div className="adm-looks">
      <ol className="adm-look-strip" aria-label="Looks, in the order shoppers see them">
        {draft.looks.map((entry, i) => (
          <li key={entry.key} className={i === index ? 'is-on' : undefined}>
            <button type="button" aria-pressed={i === index} onClick={() => select(i)}>
              <img src={entry.image640} alt="" loading="lazy" />
              <span>{entry.name}</span>
            </button>
            <RowMenu
              label={entry.name}
              actions={[
                ...(i > 0 ? [{ label: 'Move earlier', onSelect: () => moveLook(i, i - 1) }] : []),
                ...(i < draft.looks.length - 1
                  ? [{ label: 'Move later', onSelect: () => moveLook(i, i + 1) }]
                  : []),
                { label: 'Remove', danger: true, onSelect: () => removeLook(i) },
              ]}
            />
          </li>
        ))}
        <li className="adm-look-add">
          <button type="button" onClick={addLook}>
            <span aria-hidden="true">+</span>
            <span>Add a look</span>
          </button>
        </li>
      </ol>

      <section className="adm-panel adm-look-edit" aria-label={`Edit ${look.name}`}>
        <div className="adm-look-photo-col">
          <div
            ref={photoRef}
            className="adm-look-photo"
            style={{ aspectRatio: `${look.imageWidth ?? 1100} / ${look.imageHeight ?? 1956}` }}
          >
            <img src={look.image1080 || look.image640} alt={look.name} draggable={false} />
            {look.pins.map((pin, i) => (
              <button
                key={i}
                type="button"
                className={`adm-pin${i === activePin ? ' is-on' : ''}`}
                style={{ left: `${pin.x}%`, top: `${pin.y}%` }}
                aria-label={`Dot ${i + 1}, ${draft.runwayProducts[pin.productId]?.name ?? 'no product'}. Use the arrow keys to move it.`}
                onFocus={() => setActivePin(i)}
                onPointerDown={dragPin(i)}
                onPointerMove={dragPin(i)}
                onKeyDown={nudgePin(i, pin)}
              >
                {i + 1}
              </button>
            ))}
          </div>
          <input
            ref={fileRef}
            type="file"
            accept="image/*"
            hidden
            onChange={async (e) => {
              const file = e.target.files?.[0];
              e.target.value = '';
              if (!file) return;
              const key = look.key;
              const url = await uploadImage(file, 'looks');
              if (!url) return;
              updateDraft((prev) => ({
                ...prev,
                looks: prev.looks.map((entry) =>
                  entry.key === key ? { ...entry, image640: url, image1080: url } : entry
                ),
              }));
            }}
          />
          <button
            type="button"
            className="adm-btn"
            disabled={uploading}
            onClick={() => fileRef.current?.click()}
          >
            {uploading ? 'Uploading photo…' : 'Change photo'}
          </button>
        </div>

        <div className="adm-form">
          <TextField
            label="Look name"
            value={look.name}
            onChange={(name) => patchLook((entry) => ({ ...entry, name }))}
          />
          <TextField
            label="Description"
            rows={2}
            value={look.description}
            onChange={(description) => patchLook((entry) => ({ ...entry, description }))}
          />

          <div className="adm-pin-list">
            <h3>Products in this photo</h3>
            <p>Drag each numbered dot on the photo so it sits on the right piece.</p>
            {look.pins.map((pin, i) => (
              <div className={`adm-pin-item${i === activePin ? ' is-on' : ''}`} key={i}>
                <span className="adm-pin-number" aria-hidden="true">
                  {i + 1}
                </span>
                <select
                  className="adm-select"
                  aria-label={`Product for dot ${i + 1}`}
                  value={pin.productId}
                  onFocus={() => setActivePin(i)}
                  onChange={(e) => patchPin(i, { productId: e.target.value })}
                >
                  {!draft.runwayProducts[pin.productId] && (
                    <option value={pin.productId}>Choose a product</option>
                  )}
                  {products.map((product) => (
                    <option key={product.id} value={product.id}>
                      {product.name} ({product.priceStr})
                    </option>
                  ))}
                </select>
                <RowMenu
                  label={`dot ${i + 1}`}
                  actions={[
                    {
                      label: pin.isNew ? 'Remove New tag' : 'Show New tag',
                      onSelect: () => patchPin(i, { isNew: !pin.isNew }),
                    },
                    {
                      label: 'Remove from photo',
                      danger: true,
                      onSelect: () =>
                        patchLook((entry) => ({
                          ...entry,
                          pins: entry.pins.filter((_, j) => j !== i),
                        })),
                    },
                  ]}
                />
              </div>
            ))}
            {products.length > 0 && (
              <button
                type="button"
                className="adm-btn"
                onClick={() => {
                  const used = new Set(look.pins.map((pin) => pin.productId));
                  const product = products.find((entry) => !used.has(entry.id)) ?? products[0];
                  patchLook((entry) => ({
                    ...entry,
                    pins: [...entry.pins, { productId: product.id, x: 50, y: 50 }],
                  }));
                  setActivePin(look.pins.length);
                }}
              >
                Add a product
              </button>
            )}
          </div>
        </div>
      </section>
    </div>
  );
}
