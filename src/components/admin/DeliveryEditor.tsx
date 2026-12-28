'use client';

import React from 'react';
import { formatDeliveryWindowText } from '@/lib/store-policies';
import type { HomePageConfig } from '@/types/homepage';
import { NumberField, SwitchBlock, TextField } from './fields';

interface DeliveryEditorProps {
  draft: HomePageConfig;
  updateDraft: (updater: (prev: HomePageConfig) => HomePageConfig) => void;
}

/** Delivery, returns and pickup details shown under Add to bag on every product. */
export function DeliveryEditor({ draft, updateDraft }: DeliveryEditorProps) {
  const p = draft.policies;
  const set = (patch: Partial<typeof p>) =>
    updateDraft((prev) => ({ ...prev, policies: { ...prev.policies, ...patch } }));

  const lines = [
    p.deliveryEnabled && formatDeliveryWindowText(p, new Date()),
    p.returnsEnabled && p.returnsText.trim(),
    p.shippingEnabled && p.shippingText.trim(),
    p.pickupEnabled && [p.pickupTitle.trim(), p.pickupSubtitle.trim()].filter(Boolean).join('. '),
  ].filter((line): line is string => Boolean(line));

  return (
    <div className="adm-delivery">
      <section className="adm-panel">
        <TextField
          label="Note under the price"
          maxLength={160}
          placeholder="Shipping calculated at checkout."
          value={p.shippingNote}
          onChange={(shippingNote) => set({ shippingNote })}
        />

        <SwitchBlock
          label="Delivery time"
          checked={p.deliveryEnabled}
          onChange={(deliveryEnabled) => set({ deliveryEnabled })}
        >
          <div className="adm-seg" role="group" aria-label="How to show delivery time">
            {(
              [
                { key: 'auto', label: 'Work out the dates' },
                { key: 'custom', label: 'Write my own' },
              ] as const
            ).map((mode) => (
              <button
                key={mode.key}
                type="button"
                className={`adm-seg-btn${p.deliveryMode === mode.key ? ' is-on' : ''}`}
                aria-pressed={p.deliveryMode === mode.key}
                onClick={() => set({ deliveryMode: mode.key })}
              >
                {mode.label}
              </button>
            ))}
          </div>
          {p.deliveryMode === 'custom' ? (
            <TextField
              label="Delivery text"
              maxLength={160}
              placeholder="Order now for delivery within 3–7 business days."
              value={p.deliveryCustomText}
              onChange={(deliveryCustomText) => set({ deliveryCustomText })}
            />
          ) : (
            <>
              <TextField
                label="Words before the dates"
                maxLength={120}
                value={p.deliveryPrefix}
                onChange={(deliveryPrefix) => set({ deliveryPrefix })}
              />
              <div className="adm-field-row">
                <NumberField
                  label="Fastest, in days"
                  min={1}
                  max={60}
                  value={p.deliveryMinDays}
                  onChange={(days) =>
                    set({
                      deliveryMinDays: days,
                      deliveryMaxDays: Math.max(days, p.deliveryMaxDays),
                    })
                  }
                />
                <NumberField
                  label="Slowest, in days"
                  min={p.deliveryMinDays}
                  max={90}
                  value={p.deliveryMaxDays}
                  onChange={(deliveryMaxDays) => set({ deliveryMaxDays })}
                />
              </div>
            </>
          )}
        </SwitchBlock>

        <SwitchBlock
          label="Returns"
          checked={p.returnsEnabled}
          onChange={(returnsEnabled) => set({ returnsEnabled })}
        >
          <TextField
            label="Returns text"
            maxLength={160}
            placeholder="14-day returns"
            value={p.returnsText}
            onChange={(returnsText) => set({ returnsText })}
          />
        </SwitchBlock>

        <SwitchBlock
          label="Where you ship"
          checked={p.shippingEnabled}
          onChange={(shippingEnabled) => set({ shippingEnabled })}
        >
          <TextField
            label="Shipping text"
            maxLength={160}
            placeholder="Worldwide shipping"
            value={p.shippingText}
            onChange={(shippingText) => set({ shippingText })}
          />
        </SwitchBlock>

        <SwitchBlock
          label="Pickup"
          checked={p.pickupEnabled}
          onChange={(pickupEnabled) => set({ pickupEnabled })}
        >
          <TextField
            label="Where to pick up"
            maxLength={160}
            placeholder="Pickup available at LINØX Studio, Lagos"
            value={p.pickupTitle}
            onChange={(pickupTitle) => set({ pickupTitle })}
          />
          <TextField
            label="When it is ready"
            maxLength={160}
            placeholder="Usually ready in 24 hours"
            value={p.pickupSubtitle}
            onChange={(pickupSubtitle) => set({ pickupSubtitle })}
          />
        </SwitchBlock>

        <SwitchBlock
          label="Full shipping and returns details"
          checked={p.accordionEnabled}
          onChange={(accordionEnabled) => set({ accordionEnabled })}
        >
          <TextField
            label="Heading"
            maxLength={80}
            value={p.accordionTitle}
            onChange={(accordionTitle) => set({ accordionTitle })}
          />
          <TextField
            label="Details"
            rows={6}
            maxLength={2000}
            value={p.accordionBody}
            onChange={(accordionBody) => set({ accordionBody })}
          />
        </SwitchBlock>
      </section>

      <aside className="adm-delivery-preview" aria-label="Preview">
        <h2>What shoppers see</h2>
        {p.shippingNote.trim() && <p>{p.shippingNote.trim()}</p>}
        <ul>
          {lines.map((line) => (
            <li key={line}>{line}</li>
          ))}
        </ul>
        {p.accordionEnabled && p.accordionTitle.trim() && (
          <details>
            <summary>{p.accordionTitle.trim()}</summary>
            <p>{p.accordionBody.trim()}</p>
          </details>
        )}
      </aside>
    </div>
  );
}
