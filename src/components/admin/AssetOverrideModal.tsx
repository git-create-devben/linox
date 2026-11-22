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
  onNotify: (msg: string) => void;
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
      onNotify('Choose at least one replacement cutout, angle frame set, or .glb file.');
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
      onNotify(`Saved custom asset override for "${product.name}".`);
      window.dispatchEvent(new Event('linox:studio-catalog-refresh'));
      onClose();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Unable to save overrides');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div
      className="adm-modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-label={`Override assets for ${product.name}`}
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="adm-modal">
        <div className="adm-panel-head" style={{ marginBottom: 4 }}>
          <div>
            <h2>Override &amp; Inspect Assets</h2>
            <span className="adm-panel-sub">
              {product.name} · {MAISON_CAT_NAMES[product.cat]} · {product.gender}
            </span>
          </div>
          <button type="button" className="adm-btn adm-btn--sm" onClick={onClose}>
            Close
          </button>
        </div>

        <div className="adm-badge-row">
          <span className="adm-badge">
            Cutout: {product.assets.overrides.cutout ? 'Manual override' : product.assets.cutoutUrl ? 'Auto' : 'None'}
          </span>
          <span className="adm-badge">
            360° Frames: {product.assets.spinFrames.length}
            {product.assets.overrides.spinFrames ? ' (Manual)' : ''}
          </span>
          <span className="adm-badge">
            .GLB: {product.assets.glbUrl ? (product.assets.overrides.glb ? 'Manual override' : 'Generated') : '2D Fallback'}
          </span>
        </div>

        {product.assets.spinFrames.length > 0 && (
          <div>
            <div className="adm-field-label" style={{ marginBottom: 6 }}>
              Cached Stepped 360° Frames ({product.assets.spinFrames.length})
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
              Replace Clean Cutout PNG (useful for white garments / structured bags)
            </span>
            <input
              className="adm-input"
              style={{ paddingTop: 7 }}
              type="file"
              accept="image/png,image/webp,image/*"
              onChange={(e) => setCutoutFile(e.target.files?.[0] ?? null)}
            />
          </label>

          <label className="adm-field">
            <span className="adm-field-label">
              Replace 360° Spin Frames (select multiple ordered images)
            </span>
            <input
              className="adm-input"
              style={{ paddingTop: 7 }}
              type="file"
              accept="image/*"
              multiple
              onChange={(e) => setAngleFiles(Array.from(e.target.files ?? []))}
            />
          </label>

          <label className="adm-field">
            <span className="adm-field-label">Upload Custom .GLB Mesh Override</span>
            <input
              className="adm-input"
              style={{ paddingTop: 7 }}
              type="file"
              accept=".glb,.gltf"
              onChange={(e) => setGlbFile(e.target.files?.[0] ?? null)}
            />
          </label>

          <div className="adm-banner-actions" style={{ justifyContent: 'space-between', marginTop: 4 }}>
            <button
              type="button"
              className="adm-btn adm-btn--sm"
              disabled={saving}
              onClick={async () => {
                await onReprocess(product.key, { clearOverrides: true });
                onClose();
              }}
            >
              Clear Overrides &amp; Re-run
            </button>
            <button type="submit" className="adm-btn adm-btn--primary" disabled={saving}>
              {saving ? 'Saving Overrides…' : 'Save Asset Overrides'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
