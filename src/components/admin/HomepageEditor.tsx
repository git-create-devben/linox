'use client';

import React, { useMemo, useState } from 'react';
import { formatMoney } from '@/lib/money';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { STORE_DEPARTMENTS, type ShelfProduct } from '@/components/rail/rail-store-data';
import { useAuth } from '@/context/AuthContext';
import { adminFetch } from '@/lib/admin-client';
import type { RailCategoryKey, RunwayLook, RunwayProduct } from '@/types/catalog';
import type { HomePageConfig } from '@/types/homepage';

interface HomepageEditorProps {
  initialConfig: HomePageConfig;
  onUpdated: (next: HomePageConfig) => void;
  onNotify: (msg: string) => void;
}

type HomeSubTab = 'copy' | 'looks' | 'runway-products' | 'store';
type ShelfDept = 'caps' | 'bags' | 'shoes';

const RAIL_TAB_ORDER: readonly { key: RailCategoryKey; label: string }[] = [
  { key: 'shirts', label: 'Shirts' },
  { key: 'trousers', label: 'Trousers' },
  { key: 'jorts', label: 'Jorts' },
  { key: 'hoodies', label: 'Hoodies' },
  { key: 'tracksuits', label: 'Tracksuits' },
  { key: 'outerwear', label: 'Outerwear' },
  { key: 'archive', label: 'Archive' },
];


function buildRunwaySizes(preset: 'apparel' | 'shoes'): {
  legend: string;
  sizes: string[];
} {
  if (preset === 'shoes') {
    return { legend: 'Shoe size', sizes: ['40', '41', '42', '43', '44', '45', '46'] };
  }
  return { legend: 'Size', sizes: ['S', 'M', 'L', 'XL'] };
}

function makeUniqueRunwayId(name: string, existing: Record<string, RunwayProduct>): string {
  const base =
    name
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-|-$/g, '')
      .slice(0, 28) || 'runway-piece';
  let candidate = base;
  let counter = 2;
  while (existing[candidate]) {
    candidate = `${base}-${counter}`;
    counter += 1;
  }
  return candidate;
}

function makeVariantsForSizes(sizes: string[]) {
  const baseId = Date.now() * 100;
  return sizes.map((sz, idx) => ({
    id: baseId + idx,
    a: true,
    o: [sz],
  }));
}

/**
 * Home Page CMS editor allowing authorized admins to edit copy, Runway looks/pins,
 * Runway products, Virtual Store shelf items (Caps/Bags/Shoes), and 3D Clothing Rail pieces.
 */
export function HomepageEditor({
  initialConfig,
  onUpdated,
  onNotify,
}: HomepageEditorProps) {
  const { getIdToken } = useAuth();
  const router = useRouter();

  const [draft, setDraft] = useState<HomePageConfig>(initialConfig);
  const [dirty, setDirty] = useState(false);
  const [saving, setSaving] = useState(false);
  const [resetting, setResetting] = useState(false);
  const [uploadingKey, setUploadingKey] = useState<string | null>(null);
  const [subTab, setSubTab] = useState<HomeSubTab>('copy');
  const [selectedLookIdx, setSelectedLookIdx] = useState(0);

  // Add Runway product form state
  const [newProdName, setNewProdName] = useState('');
  const [newProdVendor, setNewProdVendor] = useState('LINØX | DROP 02');
  const [newProdPrice, setNewProdPrice] = useState('165');
  const [newProdPreset, setNewProdPreset] = useState<'apparel' | 'shoes'>('apparel');
  const [newProdImageUrl, setNewProdImageUrl] = useState('');
  const [newProdUrl, setNewProdUrl] = useState('#rail-shirts');

  // Store editor state
  const [shelfDept, setShelfDept] = useState<ShelfDept>('caps');
  const [railCat, setRailCat] = useState<RailCategoryKey>('shirts');
  const [newShelfName, setNewShelfName] = useState('');
  const [newShelfPrice, setNewShelfPrice] = useState('75');
  const [newShelfSubCat, setNewShelfSubCat] = useState('archive');
  const [newShelfStory, setNewShelfStory] = useState('');
  const [newShelfImageUrl, setNewShelfImageUrl] = useState('');

  const updateDraft = (updater: (prev: HomePageConfig) => HomePageConfig) => {
    setDraft((prev) => updater(prev));
    setDirty(true);
  };

  const uploadImage = async (
    file: File,
    bucket: 'looks' | 'products' | 'shelf',
    busyId: string
  ): Promise<string | null> => {
    setUploadingKey(busyId);
    try {
      const fd = new FormData();
      fd.append('file', file);
      fd.append('bucket', bucket);
      const res = await adminFetch(getIdToken, '/api/admin/homepage/upload', {
        method: 'POST',
        body: fd,
      });
      const data = (await res.json()) as { url?: string; message?: string };
      if (!res.ok || !data.url) {
        throw new Error(data.message ?? 'Upload failed');
      }
      onNotify('Image uploaded and optimized.');
      return data.url;
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Unable to upload image.');
      return null;
    } finally {
      setUploadingKey(null);
    }
  };

  const handleSave = async () => {
    setSaving(true);
    try {
      const res = await adminFetch(getIdToken, '/api/admin/homepage', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(draft),
      });
      const data = (await res.json()) as { config?: HomePageConfig; message?: string };
      if (!res.ok || !data.config) {
        throw new Error(data.message ?? 'Unable to save Home Page changes.');
      }
      setDraft(data.config);
      setDirty(false);
      onUpdated(data.config);
      router.refresh();
      onNotify('Home Page changes published live.');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Save failed.');
    } finally {
      setSaving(false);
    }
  };

  const handleReset = async () => {
    setResetting(true);
    try {
      const res = await adminFetch(getIdToken, '/api/admin/homepage', {
        method: 'POST',
      });
      const data = (await res.json()) as { config?: HomePageConfig; message?: string };
      if (!res.ok || !data.config) {
        throw new Error(data.message ?? 'Unable to reset Home Page.');
      }
      setDraft(data.config);
      setDirty(false);
      setSelectedLookIdx(0);
      onUpdated(data.config);
      router.refresh();
      onNotify('Home Page restored to seeded defaults.');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Reset failed.');
    } finally {
      setResetting(false);
    }
  };

  const runwayProductList = useMemo(
    () => Object.values(draft.runwayProducts),
    [draft.runwayProducts]
  );

  const pinnedProductIds = useMemo(() => {
    const ids = new Set<string>();
    for (const look of draft.looks) {
      for (const pin of look.pins) {
        ids.add(pin.productId);
      }
    }
    return ids;
  }, [draft.looks]);

  const safeLookIdx = Math.min(selectedLookIdx, Math.max(0, draft.looks.length - 1));
  const activeLook: RunwayLook | undefined = draft.looks[safeLookIdx];

  const activeShelfDeptMeta = useMemo(
    () => STORE_DEPARTMENTS.find((d) => d.key === shelfDept),
    [shelfDept]
  );

  const shelfSubCatOptions = useMemo(
    () => (activeShelfDeptMeta?.subTabs ?? []).filter((t) => t.key !== 'all'),
    [activeShelfDeptMeta]
  );

  const handleAddLook = () => {
    const firstProd = runwayProductList[0]?.id ?? 'tshirt';
    const nextLook: RunwayLook = {
      key: `look-${Date.now().toString(36)}`,
      name: `New Look 0${draft.looks.length + 1}`,
      description: 'Curated editorial silhouette.',
      image640: '/assets/model-1-640.webp',
      image1080: '/assets/model-1-640.webp',
      pins: [{ productId: firstProd, x: 48, y: 42, isNew: true }],
    };
    const nextIdx = draft.looks.length;
    updateDraft((prev) => ({
      ...prev,
      looks: [...prev.looks, nextLook],
    }));
    setSelectedLookIdx(nextIdx);
  };

  const handleMoveLook = (idx: number, dir: -1 | 1) => {
    const target = idx + dir;
    if (target < 0 || target >= draft.looks.length) return;
    updateDraft((prev) => {
      const next = [...prev.looks];
      const [item] = next.splice(idx, 1);
      next.splice(target, 0, item);
      return { ...prev, looks: next };
    });
    setSelectedLookIdx(target);
  };

  const handleDeleteLook = (idx: number) => {
    if (draft.looks.length <= 1) {
      onNotify('Keep at least one Runway look on the Home Page.');
      return;
    }
    updateDraft((prev) => ({
      ...prev,
      looks: prev.looks.filter((_, i) => i !== idx),
    }));
    setSelectedLookIdx(Math.max(0, idx - 1));
  };

  const handleAddRunwayProduct = (e: React.FormEvent) => {
    e.preventDefault();
    const cleanName = newProdName.trim();
    const numPrice = Number(newProdPrice);
    if (!cleanName) {
      onNotify('Enter a Runway product name.');
      return;
    }
    if (!Number.isFinite(numPrice) || numPrice < 0) {
      onNotify('Enter a valid product price.');
      return;
    }
    if (!newProdImageUrl) {
      onNotify('Upload a Runway product image first.');
      return;
    }

    const id = makeUniqueRunwayId(cleanName, draft.runwayProducts);
    const { legend, sizes } = buildRunwaySizes(newProdPreset);
    const price = Number(numPrice.toFixed(2));

    const created: RunwayProduct = {
      id,
      name: cleanName,
      vendor: newProdVendor.trim() || 'LINØX',
      type: 'Admin curated piece',
      price,
      priceStr: formatMoney(price),
      image: newProdImageUrl,
      w: 400,
      h: 480,
      sw: 160,
      sh: 192,
      legend,
      sizes,
      variants: makeVariantsForSizes(sizes),
      url: newProdUrl.trim() || '#rail-shirts',
    };

    updateDraft((prev) => ({
      ...prev,
      runwayProducts: {
        [id]: created,
        ...prev.runwayProducts,
      },
    }));
    setNewProdName('');
    setNewProdImageUrl('');
    onNotify(`Added "${created.name}" to Runway products. Click Save Home Page Changes to publish.`);
  };

  const handleAddShelfItem = (e: React.FormEvent) => {
    e.preventDefault();
    const cleanName = newShelfName.trim();
    const numPrice = Number(newShelfPrice);
    if (!cleanName) {
      onNotify('Enter an item name.');
      return;
    }
    if (!Number.isFinite(numPrice) || numPrice < 0) {
      onNotify('Enter a valid price.');
      return;
    }
    if (!newShelfImageUrl) {
      onNotify('Upload an item image first.');
      return;
    }

    const price = Number(numPrice.toFixed(2));
    const item: ShelfProduct = {
      id: `${shelfDept}-adm-${Date.now().toString(36)}`,
      dept: shelfDept,
      subCat: newShelfSubCat || shelfSubCatOptions[0]?.key || 'archive',
      name: cleanName,
      price,
      priceStr: formatMoney(Math.round(price)),
      imageUrl: newShelfImageUrl,
      story: newShelfStory.trim() || 'Uploaded via LINØX Admin.',
    };

    updateDraft((prev) => ({
      ...prev,
      shelfProducts: {
        ...prev.shelfProducts,
        [shelfDept]: [item, ...prev.shelfProducts[shelfDept]],
      },
    }));
    setNewShelfName('');
    setNewShelfStory('');
    setNewShelfImageUrl('');
    onNotify(`Added "${item.name}" to ${shelfDept}. Click Save Home Page Changes to publish.`);
  };

  return (
    <div className="adm-home-wrap">
      <div className="adm-panel adm-home-bar">
        <div className="adm-home-bar-meta">
          <span className={`adm-badge ${dirty ? 'adm-badge--processing' : 'adm-badge--ready'}`}>
            {dirty ? 'Unsaved draft' : 'Published live'}
          </span>
          <span className="adm-meta-line">
            {draft.updatedBy ? `Last saved by ${draft.updatedBy}` : 'Using live Home Page config'}
          </span>
        </div>

        <div className="adm-banner-actions">
          <Link href="/" className="adm-btn">
            Preview Home ↗
          </Link>
          <button
            type="button"
            className="adm-btn"
            disabled={resetting || saving}
            onClick={() => void handleReset()}
          >
            {resetting ? 'Resetting…' : 'Reset Defaults'}
          </button>
          <button
            type="button"
            className="adm-btn adm-btn--primary"
            disabled={saving || resetting || !dirty}
            onClick={() => void handleSave()}
          >
            {saving ? 'Publishing…' : 'Save Home Page Changes'}
          </button>
        </div>
      </div>

      <div className="adm-subtabs" role="tablist" aria-label="Home Page editor sections">
        {(
          [
            { key: 'copy', label: 'Copy & Layout' },
            { key: 'looks', label: `Runway Looks (${draft.looks.length})` },
            { key: 'runway-products', label: `Runway Products (${runwayProductList.length})` },
            { key: 'store', label: 'Virtual Store (Shelves & Rail)' },
          ] as const
        ).map((tab) => (
          <button
            key={tab.key}
            type="button"
            role="tab"
            aria-selected={subTab === tab.key}
            className={`adm-pill-btn${subTab === tab.key ? ' is-on' : ''}`}
            onClick={() => setSubTab(tab.key)}
          >
            {tab.label}
          </button>
        ))}
      </div>

      {subTab === 'copy' && (
        <div className="adm-home-grid">
          <section className="adm-panel">
            <div className="adm-panel-head">
              <div>
                <h2>Hero &amp; Runway Carousel</h2>
                <span className="adm-panel-sub">Top showcase headline, bundle offer, and playback</span>
              </div>
            </div>

            <div className="adm-form">
              <label className="adm-field">
                <span className="adm-field-label">Hero Title</span>
                <input
                  className="adm-input"
                  type="text"
                  value={draft.hero.title}
                  onChange={(e) =>
                    updateDraft((p) => ({ ...p, hero: { ...p.hero, title: e.target.value } }))
                  }
                />
              </label>

              <label className="adm-field">
                <span className="adm-field-label">Hero Subtitle</span>
                <textarea
                  className="adm-textarea"
                  rows={2}
                  value={draft.hero.subtitle}
                  onChange={(e) =>
                    updateDraft((p) => ({
                      ...p,
                      hero: { ...p.hero, subtitle: e.target.value },
                    }))
                  }
                />
              </label>

              <div className="adm-field-row">
                <label className="adm-field">
                  <span className="adm-field-label">Look Panel Heading</span>
                  <input
                    className="adm-input"
                    type="text"
                    value={draft.hero.panelTitle}
                    onChange={(e) =>
                      updateDraft((p) => ({
                        ...p,
                        hero: { ...p.hero, panelTitle: e.target.value },
                      }))
                    }
                  />
                </label>

                <label className="adm-field">
                  <span className="adm-field-label">Bundle Title</span>
                  <input
                    className="adm-input"
                    type="text"
                    value={draft.hero.bundleTitle}
                    onChange={(e) =>
                      updateDraft((p) => ({
                        ...p,
                        hero: { ...p.hero, bundleTitle: e.target.value },
                      }))
                    }
                  />
                </label>
              </div>

              <div className="adm-field-row">
                <label className="adm-field">
                  <span className="adm-field-label">Bundle Discount (%)</span>
                  <input
                    className="adm-input"
                    type="number"
                    min={0}
                    max={80}
                    value={draft.hero.bundleDiscountPct}
                    onChange={(e) =>
                      updateDraft((p) => ({
                        ...p,
                        hero: {
                          ...p.hero,
                          bundleDiscountPct: Number(e.target.value) || 0,
                        },
                      }))
                    }
                  />
                </label>

                <label className="adm-field">
                  <span className="adm-field-label">Autoplay Speed (ms)</span>
                  <input
                    className="adm-input"
                    type="number"
                    min={2000}
                    max={15000}
                    step={250}
                    value={draft.hero.autoplaySpeedMs}
                    onChange={(e) =>
                      updateDraft((p) => ({
                        ...p,
                        hero: {
                          ...p.hero,
                          autoplaySpeedMs: Number(e.target.value) || 5000,
                        },
                      }))
                    }
                  />
                </label>
              </div>

              <label className="adm-check">
                <input
                  type="checkbox"
                  checked={draft.hero.autoplay}
                  onChange={(e) =>
                    updateDraft((p) => ({
                      ...p,
                      hero: { ...p.hero, autoplay: e.target.checked },
                    }))
                  }
                />
                <span>Enable automatic look rotation on page load</span>
              </label>
            </div>
          </section>

          <section className="adm-panel">
            <div className="adm-panel-head">
              <div>
                <h2>Announcement Tag</h2>
                <span className="adm-panel-sub">
                  Hangs under the logo on the home page. Visitors can close it; changing the
                  text shows it to them again.
                </span>
              </div>
            </div>

            <div className="adm-form">
              <label className="adm-check">
                <input
                  type="checkbox"
                  checked={draft.announcement.enabled}
                  onChange={(e) =>
                    updateDraft((p) => ({
                      ...p,
                      announcement: { ...p.announcement, enabled: e.target.checked },
                    }))
                  }
                />
                <span>Show the announcement (needs a message)</span>
              </label>
              <label className="adm-field">
                <span className="adm-field-label">Small Label</span>
                <input
                  className="adm-input"
                  type="text"
                  maxLength={40}
                  placeholder="New drop"
                  value={draft.announcement.eyebrow}
                  onChange={(e) =>
                    updateDraft((p) => ({
                      ...p,
                      announcement: { ...p.announcement, eyebrow: e.target.value },
                    }))
                  }
                />
              </label>

              <label className="adm-field">
                <span className="adm-field-label">Message</span>
                <textarea
                  className="adm-textarea"
                  rows={2}
                  maxLength={160}
                  placeholder="Drop 02 lands this Friday"
                  value={draft.announcement.message}
                  onChange={(e) =>
                    updateDraft((p) => ({
                      ...p,
                      announcement: { ...p.announcement, message: e.target.value },
                    }))
                  }
                />
              </label>

              <div className="adm-field-row">
                <label className="adm-field">
                  <span className="adm-field-label">Button Label (optional)</span>
                  <input
                    className="adm-input"
                    type="text"
                    maxLength={40}
                    placeholder="Shop now"
                    value={draft.announcement.linkLabel}
                    onChange={(e) =>
                      updateDraft((p) => ({
                        ...p,
                        announcement: { ...p.announcement, linkLabel: e.target.value },
                      }))
                    }
                  />
                </label>
                <label className="adm-field">
                  <span className="adm-field-label">Button Link (optional)</span>
                  <input
                    className="adm-input"
                    type="text"
                    maxLength={300}
                    placeholder="/builder or https://…"
                    value={draft.announcement.linkUrl}
                    onChange={(e) =>
                      updateDraft((p) => ({
                        ...p,
                        announcement: { ...p.announcement, linkUrl: e.target.value },
                      }))
                    }
                  />
                </label>
              </div>
            </div>
          </section>

          <section className="adm-panel">
            <div className="adm-panel-head">
              <div>
                <h2>Virtual Store Section</h2>
                <span className="adm-panel-sub">Header subline and floating info popover copy</span>
              </div>
            </div>

            <div className="adm-form">
              <label className="adm-field">
                <span className="adm-field-label">Showroom Subline</span>
                <input
                  className="adm-input"
                  type="text"
                  value={draft.storefront.subline}
                  onChange={(e) =>
                    updateDraft((p) => ({
                      ...p,
                      storefront: { ...p.storefront, subline: e.target.value },
                    }))
                  }
                />
              </label>

              <label className="adm-field">
                <span className="adm-field-label">Info Popover Title</span>
                <input
                  className="adm-input"
                  type="text"
                  value={draft.storefront.guideTitle}
                  onChange={(e) =>
                    updateDraft((p) => ({
                      ...p,
                      storefront: { ...p.storefront, guideTitle: e.target.value },
                    }))
                  }
                />
              </label>

              <label className="adm-field">
                <span className="adm-field-label">Info Popover Copy</span>
                <textarea
                  className="adm-textarea"
                  rows={3}
                  value={draft.storefront.guideBody}
                  onChange={(e) =>
                    updateDraft((p) => ({
                      ...p,
                      storefront: { ...p.storefront, guideBody: e.target.value },
                    }))
                  }
                />
              </label>

              <label className="adm-field">
                <span className="adm-field-label">Outfit Studio CTA Label</span>
                <input
                  className="adm-input"
                  type="text"
                  value={draft.storefront.studioCtaLabel}
                  onChange={(e) =>
                    updateDraft((p) => ({
                      ...p,
                      storefront: { ...p.storefront, studioCtaLabel: e.target.value },
                    }))
                  }
                />
              </label>
            </div>
          </section>
        </div>
      )}

      {subTab === 'looks' && (
        <div className="adm-home-grid adm-home-grid--looks">
          <section className="adm-panel">
            <div className="adm-panel-head">
              <div>
                <h2>Runway Looks</h2>
                <span className="adm-panel-sub">Select, reorder, or add new hero looks</span>
              </div>
              <button
                type="button"
                className="adm-btn adm-btn--sm adm-btn--primary"
                onClick={handleAddLook}
              >
                + Add Look
              </button>
            </div>

            <div className="adm-list">
              {draft.looks.map((look, idx) => (
                <div
                  key={look.key}
                  className={`adm-look-row${idx === safeLookIdx ? ' is-selected' : ''}`}
                >
                  <button
                    type="button"
                    className="adm-look-select"
                    onClick={() => setSelectedLookIdx(idx)}
                  >
                    <img src={look.image640} alt="" className="adm-look-thumb" />
                    <div className="adm-look-meta">
                      <strong>
                        {String(idx + 1).padStart(2, '0')} · {look.name}
                      </strong>
                      <span>{look.pins.length} pinned pieces</span>
                    </div>
                  </button>
                  <div className="adm-look-btns">
                    <button
                      type="button"
                      className="adm-btn adm-btn--sm"
                      disabled={idx === 0}
                      aria-label={`Move ${look.name} up`}
                      onClick={() => handleMoveLook(idx, -1)}
                    >
                      ↑
                    </button>
                    <button
                      type="button"
                      className="adm-btn adm-btn--sm"
                      disabled={idx === draft.looks.length - 1}
                      aria-label={`Move ${look.name} down`}
                      onClick={() => handleMoveLook(idx, 1)}
                    >
                      ↓
                    </button>
                    <button
                      type="button"
                      className="adm-btn adm-btn--sm adm-btn--danger"
                      disabled={draft.looks.length <= 1}
                      onClick={() => handleDeleteLook(idx)}
                    >
                      Remove
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </section>

          {activeLook && (
            <section className="adm-panel">
              <div className="adm-panel-head">
                <div>
                  <h2>
                    Edit Look {String(safeLookIdx + 1).padStart(2, '0')} — {activeLook.name}
                  </h2>
                  <span className="adm-panel-sub">Model photo, title, and interactive pins</span>
                </div>
              </div>

              <div className="adm-form">
                <div className="adm-look-preview-bar">
                  <img
                    src={activeLook.image640}
                    alt={activeLook.name}
                    className="adm-look-preview-img"
                  />
                  <div className="adm-field" style={{ flex: 1 }}>
                    <span className="adm-field-label">Upload Model Photo</span>
                    <input
                      className="adm-input"
                      style={{ paddingTop: 7 }}
                      type="file"
                      accept="image/*"
                      disabled={uploadingKey === `look-${safeLookIdx}`}
                      onChange={async (e) => {
                        const file = e.target.files?.[0];
                        e.target.value = '';
                        if (!file) return;
                        const url = await uploadImage(file, 'looks', `look-${safeLookIdx}`);
                        if (!url) return;
                        updateDraft((p) => ({
                          ...p,
                          looks: p.looks.map((lk, i) =>
                            i === safeLookIdx ? { ...lk, image640: url, image1080: url } : lk
                          ),
                        }));
                      }}
                    />
                    <span className="adm-meta-line">
                      {uploadingKey === `look-${safeLookIdx}`
                        ? 'Optimizing & uploading photo…'
                        : activeLook.image640}
                    </span>
                  </div>
                </div>

                <div className="adm-field-row">
                  <label className="adm-field">
                    <span className="adm-field-label">Look Name</span>
                    <input
                      className="adm-input"
                      type="text"
                      value={activeLook.name}
                      onChange={(e) =>
                        updateDraft((p) => ({
                          ...p,
                          looks: p.looks.map((lk, i) =>
                            i === safeLookIdx ? { ...lk, name: e.target.value } : lk
                          ),
                        }))
                      }
                    />
                  </label>

                  <label className="adm-field">
                    <span className="adm-field-label">Description</span>
                    <input
                      className="adm-input"
                      type="text"
                      value={activeLook.description}
                      onChange={(e) =>
                        updateDraft((p) => ({
                          ...p,
                          looks: p.looks.map((lk, i) =>
                            i === safeLookIdx ? { ...lk, description: e.target.value } : lk
                          ),
                        }))
                      }
                    />
                  </label>
                </div>

                <div className="adm-pins-head">
                  <span className="adm-field-label">Pinned Pieces ({activeLook.pins.length})</span>
                  <button
                    type="button"
                    className="adm-btn adm-btn--sm"
                    onClick={() => {
                      const fallbackId = runwayProductList[0]?.id ?? 'tshirt';
                      updateDraft((p) => ({
                        ...p,
                        looks: p.looks.map((lk, i) =>
                          i === safeLookIdx
                            ? {
                                ...lk,
                                pins: [...lk.pins, { productId: fallbackId, x: 50, y: 50 }],
                              }
                            : lk
                        ),
                      }));
                    }}
                  >
                    + Add Pin
                  </button>
                </div>

                <div className="adm-list">
                  {activeLook.pins.map((pin, pIdx) => (
                    <div className="adm-pin-row" key={`${activeLook.key}-pin-${pIdx}`}>
                      <select
                        className="adm-select"
                        aria-label={`Pin ${pIdx + 1} product`}
                        value={pin.productId}
                        onChange={(e) =>
                          updateDraft((p) => ({
                            ...p,
                            looks: p.looks.map((lk, i) =>
                              i === safeLookIdx
                                ? {
                                    ...lk,
                                    pins: lk.pins.map((pn, j) =>
                                      j === pIdx ? { ...pn, productId: e.target.value } : pn
                                    ),
                                  }
                                : lk
                            ),
                          }))
                        }
                      >
                        {runwayProductList.map((prod) => (
                          <option key={prod.id} value={prod.id}>
                            {prod.name} ({prod.priceStr})
                          </option>
                        ))}
                      </select>

                      <label className="adm-pin-coord">
                        <span>X%</span>
                        <input
                          className="adm-input"
                          type="number"
                          min={5}
                          max={95}
                          value={pin.x}
                          onChange={(e) =>
                            updateDraft((p) => ({
                              ...p,
                              looks: p.looks.map((lk, i) =>
                                i === safeLookIdx
                                  ? {
                                      ...lk,
                                      pins: lk.pins.map((pn, j) =>
                                        j === pIdx ? { ...pn, x: Number(e.target.value) || 50 } : pn
                                      ),
                                    }
                                  : lk
                              ),
                            }))
                          }
                        />
                      </label>

                      <label className="adm-pin-coord">
                        <span>Y%</span>
                        <input
                          className="adm-input"
                          type="number"
                          min={5}
                          max={95}
                          value={pin.y}
                          onChange={(e) =>
                            updateDraft((p) => ({
                              ...p,
                              looks: p.looks.map((lk, i) =>
                                i === safeLookIdx
                                  ? {
                                      ...lk,
                                      pins: lk.pins.map((pn, j) =>
                                        j === pIdx ? { ...pn, y: Number(e.target.value) || 50 } : pn
                                      ),
                                    }
                                  : lk
                              ),
                            }))
                          }
                        />
                      </label>

                      <label className="adm-check" style={{ whiteSpace: 'nowrap' }}>
                        <input
                          type="checkbox"
                          checked={Boolean(pin.isNew)}
                          onChange={(e) =>
                            updateDraft((p) => ({
                              ...p,
                              looks: p.looks.map((lk, i) =>
                                i === safeLookIdx
                                  ? {
                                      ...lk,
                                      pins: lk.pins.map((pn, j) =>
                                        j === pIdx ? { ...pn, isNew: e.target.checked } : pn
                                      ),
                                    }
                                  : lk
                              ),
                            }))
                          }
                        />
                        <span>New</span>
                      </label>

                      <button
                        type="button"
                        className="adm-btn adm-btn--sm adm-btn--danger"
                        disabled={activeLook.pins.length <= 1}
                        onClick={() =>
                          updateDraft((p) => ({
                            ...p,
                            looks: p.looks.map((lk, i) =>
                              i === safeLookIdx
                                ? { ...lk, pins: lk.pins.filter((_, j) => j !== pIdx) }
                                : lk
                            ),
                          }))
                        }
                      >
                        ×
                      </button>
                    </div>
                  ))}
                </div>
              </div>
            </section>
          )}
        </div>
      )}

      {subTab === 'runway-products' && (
        <div className="adm-home-grid">
          <section className="adm-panel">
            <div className="adm-panel-head">
              <div>
                <h2>Add Runway Piece</h2>
                <span className="adm-panel-sub">Upload a new garment or sneaker for Runway looks</span>
              </div>
            </div>

            <form className="adm-form" onSubmit={handleAddRunwayProduct}>
              <label className="adm-field">
                <span className="adm-field-label">Product Image</span>
                <input
                  className="adm-input"
                  style={{ paddingTop: 7 }}
                  type="file"
                  accept="image/*"
                  disabled={uploadingKey === 'new-runway-prod'}
                  onChange={async (e) => {
                    const file = e.target.files?.[0];
                    e.target.value = '';
                    if (!file) return;
                    const url = await uploadImage(file, 'products', 'new-runway-prod');
                    if (url) setNewProdImageUrl(url);
                  }}
                />
                {newProdImageUrl && (
                  <img
                    src={newProdImageUrl}
                    alt="New runway product preview"
                    className="adm-mini-preview"
                  />
                )}
              </label>

              <label className="adm-field">
                <span className="adm-field-label">Product Name</span>
                <input
                  className="adm-input"
                  type="text"
                  value={newProdName}
                  onChange={(e) => setNewProdName(e.target.value)}
                  placeholder="e.g. LINØX Atelier Bomber"
                  required
                />
              </label>

              <div className="adm-field-row">
                <label className="adm-field">
                  <span className="adm-field-label">Vendor / Drop Tag</span>
                  <input
                    className="adm-input"
                    type="text"
                    value={newProdVendor}
                    onChange={(e) => setNewProdVendor(e.target.value)}
                  />
                </label>

                <label className="adm-field">
                  <span className="adm-field-label">Price (NGN)</span>
                  <input
                    className="adm-input"
                    type="number"
                    min={0}
                    step="0.01"
                    value={newProdPrice}
                    onChange={(e) => setNewProdPrice(e.target.value)}
                    required
                  />
                </label>
              </div>

              <div className="adm-field-row">
                <label className="adm-field">
                  <span className="adm-field-label">Size Scale</span>
                  <select
                    className="adm-select"
                    value={newProdPreset}
                    onChange={(e) =>
                      setNewProdPreset(e.target.value === 'shoes' ? 'shoes' : 'apparel')
                    }
                  >
                    <option value="apparel">Apparel (S, M, L, XL)</option>
                    <option value="shoes">Shoes (40 – 46)</option>
                  </select>
                </label>

                <label className="adm-field">
                  <span className="adm-field-label">Destination Link</span>
                  <input
                    className="adm-input"
                    type="text"
                    value={newProdUrl}
                    onChange={(e) => setNewProdUrl(e.target.value)}
                  />
                </label>
              </div>

              <button
                type="submit"
                className="adm-btn adm-btn--primary"
                disabled={uploadingKey === 'new-runway-prod'}
              >
                Add to Runway Products
              </button>
            </form>
          </section>

          <section className="adm-panel">
            <div className="adm-panel-head">
              <div>
                <h2>Runway Catalog ({runwayProductList.length})</h2>
                <span className="adm-panel-sub">Edit names, prices, vendors, or swap images</span>
              </div>
            </div>

            <div className="adm-list">
              {runwayProductList.map((prod) => {
                const isPinned = pinnedProductIds.has(prod.id);
                return (
                  <div className="adm-item adm-item--compact" key={prod.id}>
                    <div className="adm-thumb-box">
                      <img src={prod.image} alt={prod.name} className="adm-thumb-fit" />
                    </div>
                    <div className="adm-item-main">
                      <div className="adm-field-row">
                        <input
                          className="adm-input"
                          type="text"
                          aria-label={`Product name for ${prod.id}`}
                          value={prod.name}
                          onChange={(e) =>
                            updateDraft((p) => ({
                              ...p,
                              runwayProducts: {
                                ...p.runwayProducts,
                                [prod.id]: { ...prod, name: e.target.value },
                              },
                            }))
                          }
                        />
                        <input
                          className="adm-input"
                          type="number"
                          min={0}
                          step="0.01"
                          aria-label={`Price for ${prod.name}`}
                          value={prod.price}
                          onChange={(e) => {
                            const nextPrice = Number(e.target.value) || 0;
                            updateDraft((p) => ({
                              ...p,
                              runwayProducts: {
                                ...p.runwayProducts,
                                [prod.id]: {
                                  ...prod,
                                  price: nextPrice,
                                  priceStr: formatMoney(nextPrice),
                                },
                              },
                            }));
                          }}
                        />
                      </div>
                      <div className="adm-field-row">
                        <input
                          className="adm-input"
                          type="text"
                          aria-label={`Vendor for ${prod.name}`}
                          value={prod.vendor}
                          onChange={(e) =>
                            updateDraft((p) => ({
                              ...p,
                              runwayProducts: {
                                ...p.runwayProducts,
                                [prod.id]: { ...prod, vendor: e.target.value },
                              },
                            }))
                          }
                        />
                        <label className="adm-btn adm-btn--sm" style={{ justifyContent: 'center' }}>
                          {uploadingKey === `rp-${prod.id}` ? 'Uploading…' : 'Replace Photo'}
                          <input
                            type="file"
                            accept="image/*"
                            style={{ display: 'none' }}
                            onChange={async (e) => {
                              const file = e.target.files?.[0];
                              e.target.value = '';
                              if (!file) return;
                              const url = await uploadImage(file, 'products', `rp-${prod.id}`);
                              if (!url) return;
                              updateDraft((p) => ({
                                ...p,
                                runwayProducts: {
                                  ...p.runwayProducts,
                                  [prod.id]: { ...prod, image: url },
                                },
                              }));
                            }}
                          />
                        </label>
                      </div>
                      <label className="adm-check">
                        <input
                          type="checkbox"
                          checked={Boolean(prod.soldOut)}
                          onChange={(e) =>
                            updateDraft((p) => ({
                              ...p,
                              runwayProducts: {
                                ...p.runwayProducts,
                                [prod.id]: { ...prod, soldOut: e.target.checked },
                              },
                            }))
                          }
                        />
                        <span>Sold out (shoppers can’t add it to their bag)</span>
                      </label>
                    </div>
                    <button
                      type="button"
                      className="adm-btn adm-btn--sm adm-btn--danger"
                      disabled={isPinned || runwayProductList.length <= 1}
                      title={
                        isPinned
                          ? 'Unpin this piece from Runway Looks before deleting'
                          : 'Delete product'
                      }
                      onClick={() =>
                        updateDraft((p) => {
                          const next = { ...p.runwayProducts };
                          delete next[prod.id];
                          return { ...p, runwayProducts: next };
                        })
                      }
                    >
                      Delete
                    </button>
                  </div>
                );
              })}
            </div>
          </section>
        </div>
      )}

      {subTab === 'store' && (
        <div className="adm-home-grid">
          <section className="adm-panel">
            <div className="adm-panel-head">
              <div>
                <h2>Virtual Store Shelves (Caps, Bags &amp; Shoes)</h2>
                <span className="adm-panel-sub">Add new shelf items or update existing pieces</span>
              </div>
            </div>

            <div className="adm-filter-bar" style={{ marginBottom: 14 }}>
              {(['caps', 'bags', 'shoes'] as const).map((d) => (
                <button
                  key={d}
                  type="button"
                  className={`adm-pill-btn${shelfDept === d ? ' is-on' : ''}`}
                  onClick={() => {
                    setShelfDept(d);
                    setNewShelfSubCat('archive');
                  }}
                >
                  {d.charAt(0).toUpperCase() + d.slice(1)} ({draft.shelfProducts[d].length})
                </button>
              ))}
            </div>

            <form className="adm-form adm-subcard" onSubmit={handleAddShelfItem}>
              <span className="adm-field-label">Add New {shelfDept.slice(0, -1).toUpperCase()} Item</span>
              <div className="adm-field-row">
                <input
                  className="adm-input"
                  type="text"
                  placeholder="Item name"
                  value={newShelfName}
                  onChange={(e) => setNewShelfName(e.target.value)}
                  required
                />
                <input
                  className="adm-input"
                  type="number"
                  min={0}
                  step="1"
                  placeholder="Price (NGN)"
                  value={newShelfPrice}
                  onChange={(e) => setNewShelfPrice(e.target.value)}
                  required
                />
              </div>
              <div className="adm-field-row">
                <select
                  className="adm-select"
                  value={newShelfSubCat}
                  onChange={(e) => setNewShelfSubCat(e.target.value)}
                >
                  {shelfSubCatOptions.map((opt) => (
                    <option key={opt.key} value={opt.key}>
                      {opt.label}
                    </option>
                  ))}
                </select>
                <input
                  className="adm-input"
                  style={{ paddingTop: 7 }}
                  type="file"
                  accept="image/*"
                  disabled={uploadingKey === 'new-shelf-item'}
                  onChange={async (e) => {
                    const file = e.target.files?.[0];
                    e.target.value = '';
                    if (!file) return;
                    const url = await uploadImage(file, 'shelf', 'new-shelf-item');
                    if (url) setNewShelfImageUrl(url);
                  }}
                />
              </div>
              {newShelfImageUrl && (
                <img
                  src={newShelfImageUrl}
                  alt="New shelf item preview"
                  className="adm-mini-preview"
                />
              )}
              <input
                className="adm-input"
                type="text"
                placeholder="Short story / material note"
                value={newShelfStory}
                onChange={(e) => setNewShelfStory(e.target.value)}
              />
              <button
                type="submit"
                className="adm-btn adm-btn--primary"
                disabled={uploadingKey === 'new-shelf-item'}
              >
                + Add Shelf Item
              </button>
            </form>

            <div className="adm-list" style={{ marginTop: 12 }}>
              {draft.shelfProducts[shelfDept].map((item, idx) => (
                <div className="adm-item adm-item--compact" key={item.id}>
                  <div className="adm-thumb-box">
                    <img src={item.imageUrl} alt={item.name} className="adm-thumb-fit" />
                  </div>
                  <div className="adm-item-main">
                    <div className="adm-field-row">
                      <input
                        className="adm-input"
                        type="text"
                        aria-label={`Shelf item name ${item.name}`}
                        value={item.name}
                        onChange={(e) =>
                          updateDraft((p) => ({
                            ...p,
                            shelfProducts: {
                              ...p.shelfProducts,
                              [shelfDept]: p.shelfProducts[shelfDept].map((it, i) =>
                                i === idx ? { ...it, name: e.target.value } : it
                              ),
                            },
                          }))
                        }
                      />
                      <input
                        className="adm-input"
                        type="number"
                        min={0}
                        step="1"
                        aria-label={`Price for ${item.name}`}
                        value={item.price}
                        onChange={(e) => {
                          const nextVal = Number(e.target.value) || 0;
                          updateDraft((p) => ({
                            ...p,
                            shelfProducts: {
                              ...p.shelfProducts,
                              [shelfDept]: p.shelfProducts[shelfDept].map((it, i) =>
                                i === idx
                                  ? { ...it, price: nextVal, priceStr: formatMoney(Math.round(nextVal)) }
                                  : it
                              ),
                            },
                          }));
                        }}
                      />
                    </div>
                    <input
                      className="adm-input"
                      type="text"
                      aria-label={`Story for ${item.name}`}
                      value={item.story}
                      onChange={(e) =>
                        updateDraft((p) => ({
                          ...p,
                          shelfProducts: {
                            ...p.shelfProducts,
                            [shelfDept]: p.shelfProducts[shelfDept].map((it, i) =>
                              i === idx ? { ...it, story: e.target.value } : it
                            ),
                          },
                        }))
                      }
                    />
                    <label className="adm-check">
                      <input
                        type="checkbox"
                        checked={Boolean(item.soldOut)}
                        onChange={(e) =>
                          updateDraft((p) => ({
                            ...p,
                            shelfProducts: {
                              ...p.shelfProducts,
                              [shelfDept]: p.shelfProducts[shelfDept].map((it, i) =>
                                i === idx ? { ...it, soldOut: e.target.checked } : it
                              ),
                            },
                          }))
                        }
                      />
                      <span>Sold out</span>
                    </label>
                  </div>
                  <button
                    type="button"
                    className="adm-btn adm-btn--sm adm-btn--danger"
                    disabled={draft.shelfProducts[shelfDept].length <= 1}
                    onClick={() =>
                      updateDraft((p) => ({
                        ...p,
                        shelfProducts: {
                          ...p.shelfProducts,
                          [shelfDept]: p.shelfProducts[shelfDept].filter((_, i) => i !== idx),
                        },
                      }))
                    }
                  >
                    Remove
                  </button>
                </div>
              ))}
            </div>
          </section>

          <section className="adm-panel">
            <div className="adm-panel-head">
              <div>
                <h2>3D Clothing Rail Labels &amp; Prices</h2>
                <span className="adm-panel-sub">Update hanger captions and pricing per category</span>
              </div>
            </div>

            <div className="adm-filter-bar" style={{ marginBottom: 14 }}>
              {RAIL_TAB_ORDER.map((tab) => (
                <button
                  key={tab.key}
                  type="button"
                  className={`adm-pill-btn${railCat === tab.key ? ' is-on' : ''}`}
                  onClick={() => setRailCat(tab.key)}
                >
                  {tab.label}
                </button>
              ))}
            </div>

            <div className="adm-list">
              {(draft.railCategories[railCat]?.items ?? []).map((item, idx) => (
                <div className="adm-rail-row" key={`${railCat}-${idx}`}>
                  {item.imageUrl ? (
                    <img
                      src={item.imageUrl}
                      alt={item.name}
                      style={{
                        width: 40,
                        height: 44,
                        objectFit: 'contain',
                        borderRadius: 8,
                        background: '#f1f4f6',
                        padding: 2,
                        flexShrink: 0,
                      }}
                    />
                  ) : (
                    <span className="adm-badge">#{String(idx + 1).padStart(2, '0')}</span>
                  )}
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 3, minWidth: 0, flex: 1 }}>
                    <input
                      className="adm-input"
                      type="text"
                      aria-label={`${railCat} item ${idx + 1} name`}
                      value={item.name}
                      onChange={(e) =>
                        updateDraft((p) => ({
                          ...p,
                          railCategories: {
                            ...p.railCategories,
                            [railCat]: {
                              ...p.railCategories[railCat],
                              items: p.railCategories[railCat].items.map((it, i) =>
                                i === idx ? { ...it, name: e.target.value } : it
                              ),
                            },
                          },
                        }))
                      }
                    />
                    {item.colorways && item.colorways.length > 0 && (
                      <span className="adm-meta-line" style={{ fontSize: 11 }}>
                        {item.colorways.length} colorways: {item.colorways.map((c) => c.label).join(' · ')}
                      </span>
                    )}
                  </div>
                  <input
                    className="adm-input"
                    type="text"
                    aria-label={`${railCat} item ${idx + 1} price`}
                    value={item.price}
                    onChange={(e) =>
                      updateDraft((p) => ({
                        ...p,
                        railCategories: {
                          ...p.railCategories,
                          [railCat]: {
                            ...p.railCategories[railCat],
                            items: p.railCategories[railCat].items.map((it, i) =>
                              i === idx ? { ...it, price: e.target.value } : it
                            ),
                          },
                        },
                      }))
                    }
                  />
                  <label className="adm-check">
                    <input
                      type="checkbox"
                      aria-label={`${railCat} item ${idx + 1} sold out`}
                      checked={Boolean(item.soldOut)}
                      onChange={(e) =>
                        updateDraft((p) => ({
                          ...p,
                          railCategories: {
                            ...p.railCategories,
                            [railCat]: {
                              ...p.railCategories[railCat],
                              items: p.railCategories[railCat].items.map((it, i) =>
                                i === idx ? { ...it, soldOut: e.target.checked } : it
                              ),
                            },
                          },
                        }))
                      }
                    />
                    <span>Sold out</span>
                  </label>
                </div>
              ))}
            </div>
          </section>
        </div>
      )}
    </div>
  );
}
