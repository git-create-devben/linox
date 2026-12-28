'use client';

import React, { useState } from 'react';
import { useAuth } from '@/context/AuthContext';
import { adminFetch } from '@/lib/admin-client';
import { MAISON_CAT_NAMES } from '@/lib/maison-data';
import type { StudioProduct } from '@/lib/studio-types';

interface AssetOverrideModalProps {
  product: StudioProduct | null;
  onClose: () => void;
  onUpdated: (product: StudioProduct) => void;
  onReprocess: (key: string, opts: { clearOverrides?: boolean; generateGlb?: boolean }) => Promise<void>;
  onNotify: (msg: string, tone?: 'success' | 'error') => void;
}

export function AssetOverrideModal({
  product,
  onClose,
  onUpdated,
  onReprocess,
  onNotify,
}: AssetOverrideModalProps) {
  const { getIdToken } = useAuth();
  const [cutoutFile, setCutoutFile] = useState<File | null>(null);
  const [angleFiles, setAngleFiles] = useState<File[]>([]);
  const [glbFile, setGlbFile] = useState<File | null>(null);
  const [saving, setSaving] = useState(false);

  if (!product) return null;

  const handleSaveOverrides = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!cutoutFile && angleFiles.length === 0 && !glbFile) {
      onNotify('Choose at least one file first.', 'error');
      return;
    }

    setSaving(true);
    try {
      const fd = new FormData();
      if (cutoutFile) fd.append('cutoutFile', cutoutFile);
      for (const f of angleFiles) fd.append('angleFiles', f);
      if (glbFile) fd.append('glbFile', glbFile);

      const res = await adminFetch(
        getIdToken,
        `/api/admin/products/${encodeURIComponent(product.key)}`,
        {
          method: 'PATCH',
          body: fd,
        }
      );
      const data = (await res.json()) as { product?: StudioProduct; message?: string };
      if (!res.ok || !data.product) {
        throw new Error(data.message ?? 'Override failed');
      }
      onUpdated(data.product);
      onNotify(`Saved new photos for “${product.name}”.`);
      window.dispatchEvent(new Event('linox:studio-catalog-refresh'));
      onClose();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'The photos were not saved.', 'error');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div
      className="adm-modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-label={`Replace photos for ${product.name}`}
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="adm-modal">
        <div className="adm-panel-head">
          <div>
            <h2>Replace photos</h2>
            <span className="adm-panel-sub">
              {product.name}, {MAISON_CAT_NAMES[product.cat]}
            </span>
          </div>
          <button type="button" className="adm-btn adm-btn--sm" onClick={onClose}>
            Close
          </button>
        </div>

        {product.assets.spinFrames.length > 0 && (
          <div>
            <div className="adm-field-label">
              360° photos in use
            </div>
            <div className="adm-frame-strip">
              {product.assets.spinFrames.map((f) => (
                <div className="adm-frame-cell" key={`${f.angleDeg}-${f.url}`}>
                  <img src={f.url} alt={`${product.name} ${f.angleDeg} degrees`} />
                  <span>{f.angleDeg}°</span>
                </div>
              ))}
            </div>
          </div>
        )}

        <form className="adm-form" onSubmit={handleSaveOverrides}>
          <label className="adm-field">
            <span className="adm-field-label">
              Main photo with the background removed
            </span>
            <input
              className="adm-input"
              type="file"
              accept="image/png,image/webp,image/*"
              onChange={(e) => setCutoutFile(e.target.files?.[0] ?? null)}
            />
          </label>

          <label className="adm-field">
            <span className="adm-field-label">
              360° photos, chosen in turning order
            </span>
            <input
              className="adm-input"
              type="file"
              accept="image/*"
              multiple
              onChange={(e) => setAngleFiles(Array.from(e.target.files ?? []))}
            />
          </label>

          <label className="adm-field">
            <span className="adm-field-label">3D model file (.glb)</span>
            <input
              className="adm-input"
              type="file"
              accept=".glb,.gltf"
              onChange={(e) => setGlbFile(e.target.files?.[0] ?? null)}
            />
          </label>

          <div className="adm-quick">
            <button
              type="button"
              className="adm-btn"
              disabled={saving}
              onClick={async () => {
                await onReprocess(product.key, { clearOverrides: true });
                onClose();
              }}
            >
              Use the automatic photos
            </button>
            <button type="submit" className="adm-btn adm-btn--primary" disabled={saving}>
              {saving ? 'Saving…' : 'Save photos'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
