'use client';

import React from 'react';
import type { HomePageConfig } from '@/types/homepage';
import { NumberField, SwitchBlock, TextField } from './fields';

interface StoreTextEditorProps {
  draft: HomePageConfig;
  updateDraft: (updater: (prev: HomePageConfig) => HomePageConfig) => void;
  busy: boolean;
  onReset: () => void;
}

/** Announcement, headline and small print shown around the home page. */
export function StoreTextEditor({ draft, updateDraft, busy, onReset }: StoreTextEditorProps) {
  const { announcement, hero, storefront } = draft;
  const setAnnouncement = (patch: Partial<typeof announcement>) =>
    updateDraft((prev) => ({ ...prev, announcement: { ...prev.announcement, ...patch } }));
  const setHero = (patch: Partial<typeof hero>) =>
    updateDraft((prev) => ({ ...prev, hero: { ...prev.hero, ...patch } }));
  const setStorefront = (patch: Partial<typeof storefront>) =>
    updateDraft((prev) => ({ ...prev, storefront: { ...prev.storefront, ...patch } }));

  const confirmReset = () => {
    const typed = window.prompt(
      'This puts every price, look, banner and text back to how the store started. It goes live straight away and cannot be undone.\n\nType RESET to continue.'
    );
    if (typed?.trim().toUpperCase() === 'RESET') onReset();
  };

  return (
    <div className="adm-section-stack">
      <section className="adm-panel">
        <h2>Announcement</h2>
        <p className="adm-panel-sub">
          Hangs under the logo. Shoppers who closed it see it again when you change the message.
        </p>
        <SwitchBlock
          label="Show the announcement"
          checked={announcement.enabled}
          onChange={(enabled) => setAnnouncement({ enabled })}
        >
          <div className="adm-announce-pill" aria-label="Preview">
            {announcement.eyebrow && (
              <span className="adm-announce-eyebrow">{announcement.eyebrow}</span>
            )}
            <span className="adm-announce-msg">
              {announcement.message.trim() || 'Write a message to show the announcement.'}
            </span>
            {announcement.linkLabel && (
              <span className="adm-announce-cta">{announcement.linkLabel}</span>
            )}
          </div>
          <TextField
            label="Message"
            rows={2}
            maxLength={160}
            value={announcement.message}
            onChange={(message) => setAnnouncement({ message })}
          />
          <TextField
            label="Small label (optional)"
            placeholder="December gift"
            maxLength={40}
            value={announcement.eyebrow}
            onChange={(eyebrow) => setAnnouncement({ eyebrow })}
          />
          <div className="adm-field-row">
            <TextField
              label="Button text (optional)"
              placeholder="Shop now"
              maxLength={40}
              value={announcement.linkLabel}
              onChange={(linkLabel) => setAnnouncement({ linkLabel })}
            />
            <TextField
              label="Button link (optional)"
              placeholder="#store-clothing"
              hint="Use #store-clothing, #store-caps, #new-arrivals or a web address."
              maxLength={300}
              value={announcement.linkUrl}
              onChange={(linkUrl) => setAnnouncement({ linkUrl })}
            />
          </div>
        </SwitchBlock>
      </section>

      <section className="adm-panel">
        <h2>Top of the home page</h2>
        <div className="adm-form">
          <TextField
            label="Headline"
            value={hero.title}
            onChange={(title) => setHero({ title })}
          />
          <TextField
            label="Text under the headline"
            rows={2}
            value={hero.subtitle}
            onChange={(subtitle) => setHero({ subtitle })}
          />
          <SwitchBlock
            label="Change looks automatically"
            checked={hero.autoplay}
            onChange={(autoplay) => setHero({ autoplay })}
          >
            <NumberField
              label="Seconds on each look, 2 to 15"
              min={2}
              max={15}
              value={hero.autoplaySpeedMs / 1000}
              onChange={(seconds) => setHero({ autoplaySpeedMs: Math.round(seconds * 1000) })}
            />
          </SwitchBlock>
        </div>
      </section>

      <section className="adm-panel">
        <h2>Buy the full look</h2>
        <p className="adm-panel-sub">Shown when a shopper opens a look.</p>
        <div className="adm-form">
          <div className="adm-field-row">
            <TextField
              label="Heading above the pieces"
              value={hero.panelTitle}
              onChange={(panelTitle) => setHero({ panelTitle })}
            />
            <TextField
              label="Offer heading"
              value={hero.bundleTitle}
              onChange={(bundleTitle) => setHero({ bundleTitle })}
            />
          </div>
          <NumberField
            label="Percent off when they buy every piece, 0 to 80"
            min={0}
            max={80}
            value={hero.bundleDiscountPct}
            onChange={(bundleDiscountPct) => setHero({ bundleDiscountPct })}
          />
        </div>
      </section>

      <section className="adm-panel">
        <h2>Store section</h2>
        <div className="adm-form">
          <TextField
            label="Line under the logo"
            value={storefront.subline}
            onChange={(subline) => setStorefront({ subline })}
          />
          <TextField
            label="Help box title"
            hint="Opens from the “i” button beside Clothing and Caps."
            value={storefront.guideTitle}
            onChange={(guideTitle) => setStorefront({ guideTitle })}
          />
          <TextField
            label="Help box text"
            rows={3}
            value={storefront.guideBody}
            onChange={(guideBody) => setStorefront({ guideBody })}
          />
          <TextField
            label="Outfit Studio button text"
            value={storefront.studioCtaLabel}
            onChange={(studioCtaLabel) => setStorefront({ studioCtaLabel })}
          />
        </div>
      </section>

      <details className="adm-more">
        <summary>Start over</summary>
        <p>
          Puts every price, look, banner and text back to how the store started. This goes live
          straight away and cannot be undone.
        </p>
        <button
          type="button"
          className="adm-btn adm-btn--danger"
          disabled={busy}
          onClick={confirmReset}
        >
          Reset the whole store
        </button>
      </details>
    </div>
  );
}
