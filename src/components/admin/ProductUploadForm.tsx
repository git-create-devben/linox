'use client';

import React, { useRef, useState } from 'react';
import { formatMoney, STUDIO_BUDGET_CAP_NGN } from '@/lib/money';
import { AVAILABLE_PIECES_PRESETS, DISCOUNT_PRESETS } from '@/lib/product-availability';
import { useAuth } from '@/context/AuthContext';
import { adminFetch } from '@/lib/admin-client';
import {
  MAISON_CAT_NAMES,
  MAISON_CAT_ORDER,
  MAISON_STORES,
  type MaisonCategoryKey,
  type MaisonStoreKey,
  type StudioGender,
} from '@/lib/maison-data';
import type { StudioJob, StudioProduct } from '@/lib/studio-types';

interface ProductUploadFormProps {
  onCreated: (product: StudioProduct, job: StudioJob) => void;
  onNotify: (msg: string, tone?: 'success' | 'error') => void;
}

export function ProductUploadForm({ onCreated, onNotify }: ProductUploadFormProps) {
  const { getIdToken } = useAuth();
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const angleInputRef = useRef<HTMLInputElement | null>(null);
  const glbInputRef = useRef<HTMLInputElement | null>(null);

  const [imageFile, setImageFile] = useState<File | null>(null);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [angleFiles, setAngleFiles] = useState<File[]>([]);
  const [glbFile, setGlbFile] = useState<File | null>(null);
  const [dragOver, setDragOver] = useState(false);

  const [name, setName] = useState('');
  const [store, setStore] = useState<MaisonStoreKey>('linox');
  const [storeLabel, setStoreLabel] = useState('LINØX STUDIO');
  const [gender, setGender] = useState<StudioGender>('female');
  const [cat, setCat] = useState<MaisonCategoryKey>('t');
  const [price, setPrice] = useState('145');
  const [discountPct, setDiscountPct] = useState('0');
  const [availablePieces, setAvailablePieces] = useState('');
  const [budgetOverride, setBudgetOverride] = useState<boolean | null>(null);
  const [tags, setTags] = useState('minimal, sharp');
  const [generateSpinFrames, setGenerateSpinFrames] = useState(true);
  const [aiMultiView, setAiMultiView] = useState(false);
  const [generateGlb, setGenerateGlb] = useState(false);
  const [submitting, setSubmitting] = useState(false);

  const numericPrice = Number(price);
  const autoBudgetEligible = Number.isFinite(numericPrice) ? numericPrice <= STUDIO_BUDGET_CAP_NGN : true;
  const budgetEligible = budgetOverride ?? autoBudgetEligible;

  const selectPrimaryFile = (file: File | null) => {
    if (previewUrl) URL.revokeObjectURL(previewUrl);
    if (!file) {
      setImageFile(null);
      setPreviewUrl(null);
      return;
    }
    setImageFile(file);
    setPreviewUrl(URL.createObjectURL(file));
    if (!name.trim()) {
      const baseName = file.name
        .replace(/\.[^.]+$/, '')
        .replace(/[-_]+/g, ' ')
        .replace(/\b\w/g, (ch) => ch.toUpperCase());
      setName(baseName);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!imageFile) {
      onNotify('Add a photo first.', 'error');
      return;
    }
    if (!name.trim()) {
      onNotify('Enter a name.', 'error');
      return;
    }

    setSubmitting(true);
    try {
      const fd = new FormData();
      fd.append('image', imageFile);
      fd.append('name', name.trim());
      fd.append('store', store);
      fd.append('storeLabel', storeLabel.trim());
      fd.append('gender', gender);
      fd.append('cat', cat);
      fd.append('price', price);
      if (Number(discountPct) > 0) fd.append('discountPct', discountPct);
      if (availablePieces !== '') fd.append('availablePieces', availablePieces);
      fd.append('budgetEligible', String(budgetEligible));
      fd.append('maxBudgetTier', String(STUDIO_BUDGET_CAP_NGN));
      fd.append('tags', tags);
      fd.append('generateSpinFrames', String(generateSpinFrames));
      fd.append('aiMultiView', String(aiMultiView));
      fd.append('generateGlb', String(generateGlb));
      for (const f of angleFiles) {
        fd.append('angleImages', f);
      }
      if (glbFile) {
        fd.append('glbFile', glbFile);
      }

      const res = await adminFetch(getIdToken, '/api/admin/products', {
        method: 'POST',
        body: fd,
      });
      const data = (await res.json()) as {
        product?: StudioProduct;
        job?: StudioJob;
        message?: string;
      };
      if (!res.ok || !data.product || !data.job) {
        throw new Error(data.message ?? 'Upload failed');
      }

      onCreated(data.product, data.job);
      onNotify(
        `“${data.product.name}” is in the studio. Its photo is being cleaned up now.`
      );
      window.dispatchEvent(new Event('linox:studio-catalog-refresh'));

      // Reset form cleanly
      selectPrimaryFile(null);
      setName('');
      setPrice('145');
      setDiscountPct('0');
      setAvailablePieces('');
      setBudgetOverride(null);
      setAngleFiles([]);
      setGlbFile(null);
      if (fileInputRef.current) fileInputRef.current.value = '';
      if (angleInputRef.current) angleInputRef.current.value = '';
      if (glbInputRef.current) glbInputRef.current.value = '';
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'The piece was not added.', 'error');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <section className="adm-panel" aria-label="Upload new catalog product">
      <div className="adm-panel-head">
        <div>
          <h2>Add a studio piece</h2>
          <span className="adm-panel-sub">
            It shows in the 360° Studio straight away. The photo is cleaned up in the background.
          </span>
        </div>
      </div>

      <form className="adm-form" onSubmit={handleSubmit}>
        <label
          className={`adm-dropzone${dragOver ? ' is-drag' : ''}`}
          onDragOver={(e) => {
            e.preventDefault();
            setDragOver(true);
          }}
          onDragLeave={() => setDragOver(false)}
          onDrop={(e) => {
            e.preventDefault();
            setDragOver(false);
            const dropped = e.dataTransfer.files?.[0];
            if (dropped) selectPrimaryFile(dropped);
          }}
        >
          <input
            ref={fileInputRef}
            type="file"
            accept="image/*"
            onChange={(e) => selectPrimaryFile(e.target.files?.[0] ?? null)}
          />
          {previewUrl ? (
            <>
              <img src={previewUrl} alt="Upload preview" />
              <span className="adm-meta-line">
                Choose this photo again to replace it.
              </span>
            </>
          ) : (
            <>
              <strong>Add a photo</strong>
              <span className="adm-meta-line">
                The clothing on its own works best. PNG, WebP or JPG.
              </span>
            </>
          )}
        </label>

        <label className="adm-field">
          <span className="adm-field-label">Name</span>
          <input
            className="adm-input"
            type="text"
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="e.g. Sculpted Leather Bag"
            required
          />
        </label>

        <div className="adm-field">
          <span className="adm-field-label">Category</span>
          <div className="adm-pills" role="group" aria-label="Category">
            {MAISON_CAT_ORDER.map((c) => (
              <button
                key={c}
                type="button"
                className={`adm-pill-btn${cat === c ? ' is-on' : ''}`}
                aria-pressed={cat === c}
                onClick={() => setCat(c)}
              >
                {MAISON_CAT_NAMES[c]}
              </button>
            ))}
          </div>
        </div>

        <div className="adm-field-row">
          <div className="adm-field">
            <span className="adm-field-label">Model</span>
            <div className="adm-pills" role="group" aria-label="Model">
              {(['female', 'male'] as const).map((g) => (
                <button
                  key={g}
                  type="button"
                  className={`adm-pill-btn${gender === g ? ' is-on' : ''}`}
                  aria-pressed={gender === g}
                  onClick={() => setGender(g)}
                >
                  {g === 'female' ? 'Female' : 'Male'}
                </button>
              ))}
            </div>
          </div>

          <label className="adm-field">
            <span className="adm-field-label">Price in naira</span>
            <input
              className="adm-input"
              type="number"
              min="0"
              step="0.01"
              value={price}
              onChange={(e) => setPrice(e.target.value)}
              required
            />
          </label>
        </div>

        <div className="adm-field-row">
          <label className="adm-field">
            <span className="adm-field-label">Collection</span>
            <select
              className="adm-select"
              value={store}
              onChange={(e) => {
                const next = e.target.value as MaisonStoreKey;
                setStore(next);
                const spec = MAISON_STORES.find((s) => s.key === next);
                if (spec) setStoreLabel(spec.label);
              }}
            >
              {MAISON_STORES.map((s) => (
                <option key={s.key} value={s.key}>
                  {s.label}
                </option>
              ))}
            </select>
          </label>

          <label className="adm-field">
            <span className="adm-field-label">Brand</span>
            <input
              className="adm-input"
              type="text"
              value={storeLabel}
              onChange={(e) => setStoreLabel(e.target.value)}
            />
          </label>
        </div>

        <div className="adm-field-row">
          <label className="adm-field">
            <span className="adm-field-label">Discount</span>
            <select
              className="adm-select"
              value={discountPct}
              onChange={(e) => setDiscountPct(e.target.value)}
            >
              {DISCOUNT_PRESETS.map((pct) => (
                <option key={pct} value={String(pct)}>
                  {pct === 0 ? 'No discount' : `${pct}% off`}
                </option>
              ))}
            </select>
          </label>

          <label className="adm-field">
            <span className="adm-field-label">Pieces left</span>
            <select
              className="adm-select"
              value={availablePieces}
              onChange={(e) => setAvailablePieces(e.target.value)}
            >
              <option value="">No limit</option>
              {AVAILABLE_PIECES_PRESETS.map((n) => (
                <option key={n} value={String(n)}>
                  {n === 1 ? '1 piece' : `${n} pieces`}
                </option>
              ))}
              <option value="0">Sold out</option>
            </select>
          </label>
        </div>

        <label className="adm-field">
          <span className="adm-field-label">Style words, separated by commas</span>
          <input
            className="adm-input"
            type="text"
            value={tags}
            onChange={(e) => setTags(e.target.value)}
            placeholder="minimal, sharp, street"
          />
        </label>

        <label className="adm-check">
          <input
            type="checkbox"
            checked={budgetEligible}
            onChange={(e) => setBudgetOverride(e.target.checked)}
          />
          <span>Suggest it in outfits under {formatMoney(STUDIO_BUDGET_CAP_NGN)}</span>
        </label>

        <details className="adm-advanced">
          <summary>3D settings</summary>

          <label className="adm-check">
            <input
              type="checkbox"
              checked={generateSpinFrames}
              onChange={(e) => setGenerateSpinFrames(e.target.checked)}
            />
            <span>Make a 360° view from the photo (free)</span>
          </label>

          <label className="adm-check">
            <input
              type="checkbox"
              checked={aiMultiView}
              onChange={(e) => setAiMultiView(e.target.checked)}
            />
            <span>Improve the angles with AI when it is available</span>
          </label>

          <label className="adm-check">
            <input
              type="checkbox"
              checked={generateGlb}
              onChange={(e) => setGenerateGlb(e.target.checked)}
            />
            <span>Make a 3D model file</span>
          </label>

          <label className="adm-field">
            <span className="adm-field-label">
              Photos from other angles ({angleFiles.length} chosen)
            </span>
            <input
              ref={angleInputRef}
              className="adm-input"
              type="file"
              accept="image/*"
              multiple
              onChange={(e) => setAngleFiles(Array.from(e.target.files ?? []))}
            />
          </label>

          <label className="adm-field">
            <span className="adm-field-label">
              Your own 3D model file {glbFile ? `(${glbFile.name})` : ''}
            </span>
            <input
              ref={glbInputRef}
              className="adm-input"
              type="file"
              accept=".glb,.gltf"
              onChange={(e) => setGlbFile(e.target.files?.[0] ?? null)}
            />
          </label>
        </details>

        <button
          type="submit"
          className="adm-btn adm-btn--primary"
          disabled={submitting}
        >
          {submitting ? 'Adding…' : 'Add to the studio'}
        </button>
      </form>
    </section>
  );
}
