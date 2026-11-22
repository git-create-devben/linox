'use client';

import React, { useRef } from 'react';
import type { StudioGender } from '@/lib/maison-data';
import { STUDIO_INFLUENCERS } from '@/lib/studio-models';
import type { TryOnQualityMode } from './three/studio-3d-types';

interface BuilderModelPickerProps {
  open: boolean;
  gender: StudioGender;
  influencerId: string;
  customModelDataUrl: string | null;
  qualityMode: TryOnQualityMode;
  autoTryOn: boolean;
  studioReady: boolean;
  studioProvider: 'hf-free' | 'fal';
  providerLabel: string;
  hasHfToken: boolean;
  onSelectGender: (gender: StudioGender) => void;
  onSelectInfluencer: (id: string) => void;
  onUploadCustomPhoto: (dataUrl: string) => void;
  onClearCustomPhoto: () => void;
  onChangeQuality: (mode: TryOnQualityMode) => void;
  onToggleAutoTryOn: (next: boolean) => void;
  onClose: () => void;
}

const QUALITY_OPTIONS: { key: TryOnQualityMode; label: string }[] = [
  { key: 'performance', label: 'Fast' },
  { key: 'balanced', label: 'Balanced' },
  { key: 'quality', label: 'Quality' },
];

async function resizeFileToPngDataUrl(file: File): Promise<string> {
  const objectUrl = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('Invalid image file'));
      el.src = objectUrl;
    });

    const maxSide = 1024;
    const scale = Math.min(1, maxSide / Math.max(img.naturalWidth || 1, img.naturalHeight || 1));
    const w = Math.max(1, Math.round((img.naturalWidth || maxSide) * scale));
    const h = Math.max(1, Math.round((img.naturalHeight || maxSide) * scale));

    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Canvas unavailable');
    ctx.drawImage(img, 0, 0, w, h);
    return canvas.toDataURL('image/png');
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}

export function BuilderModelPicker({
  open,
  gender,
  influencerId,
  customModelDataUrl,
  qualityMode,
  autoTryOn,
  studioReady,
  studioProvider,
  providerLabel,
  hasHfToken,
  onSelectGender,
  onSelectInfluencer,
  onUploadCustomPhoto,
  onClearCustomPhoto,
  onChangeQuality,
  onToggleAutoTryOn,
  onClose,
}: BuilderModelPickerProps) {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  if (!open) return null;

  const influencers = STUDIO_INFLUENCERS.filter((m) => m.gender === gender);

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    try {
      const dataUrl = await resizeFileToPngDataUrl(file);
      onUploadCustomPhoto(dataUrl);
    } catch {
      // Ignore unreadable non-image drops
    }
  };

  return (
    <aside className="me-customizer" role="dialog" aria-label="AI influencer and try-on settings">
      <div className="me-cust-head">
        <span>AI Influencer &amp; Try-On</span>
        <button
          type="button"
          className="me-cust-close"
          aria-label="Close model picker"
          onClick={onClose}
        >
          ×
        </button>
      </div>

      <div className="me-cust-sec">
        <span className="me-cust-label">Gender</span>
        <div className="me-cust-pills">
          {(['female', 'male'] as const).map((g) => (
            <button
              key={g}
              type="button"
              className={`me-cust-pill${gender === g ? ' is-on' : ''}`}
              onClick={() => onSelectGender(g)}
            >
              {g === 'female' ? 'Female' : 'Male'}
            </button>
          ))}
        </div>
      </div>

      <div className="me-cust-sec">
        <span className="me-cust-label">AI Models</span>
        <div className="me-model-grid">
          {influencers.map((m) => {
            const active = !customModelDataUrl && influencerId === m.id;
            return (
              <button
                key={m.id}
                type="button"
                className={`me-model-card${active ? ' is-on' : ''}`}
                aria-pressed={active}
                onClick={() => onSelectInfluencer(m.id)}
              >
                <img src={m.imageUrl} alt={m.name} className="me-model-thumb" />
                <span className="me-model-meta">
                  <strong>{m.name}</strong>
                  <span>{m.subtitle}</span>
                </span>
              </button>
            );
          })}
        </div>
      </div>

      <div className="me-cust-sec">
        <span className="me-cust-label">Your Photo</span>
        <input
          ref={fileInputRef}
          type="file"
          accept="image/*"
          className="me-file-hidden"
          onChange={handleFileChange}
        />
        <div className="me-upload-row">
          <button
            type="button"
            className="me-upload-btn"
            onClick={() => fileInputRef.current?.click()}
          >
            {customModelDataUrl ? 'Replace uploaded photo' : '+ Upload full-body photo'}
          </button>
          {customModelDataUrl && (
            <button type="button" className="me-upload-reset" onClick={onClearCustomPhoto}>
              Reset
            </button>
          )}
        </div>
      </div>

      <div className="me-cust-sec">
        <span className="me-cust-label">Try-On Quality</span>
        <div className="me-cust-pills">
          {QUALITY_OPTIONS.map((q) => (
            <button
              key={q.key}
              type="button"
              className={`me-cust-pill${qualityMode === q.key ? ' is-on' : ''}`}
              onClick={() => onChangeQuality(q.key)}
            >
              {q.label}
            </button>
          ))}
        </div>
      </div>

      <div className="me-cust-sec">
        <button
          type="button"
          className={`me-cust-toggle${autoTryOn ? ' is-on' : ''}`}
          aria-pressed={autoTryOn}
          onClick={() => onToggleAutoTryOn(!autoTryOn)}
        >
          <span>Auto-Try-On on click (Live AI)</span>
          <span className="me-cust-switch">{autoTryOn ? 'ON' : 'OFF'}</span>
        </button>
      </div>

      <div className={`me-ai-status${studioReady ? ' is-ready' : ''}`}>
        <span className="me-ai-dot" aria-hidden="true" />
        <span>
          {studioReady
            ? providerLabel
            : 'Add FAL_KEY in .env.local for live try-on & 3D'}
        </span>
      </div>
      {studioProvider === 'hf-free' && !hasHfToken && (
        <div className="me-ai-subhint">
          Optional: add free <code>HF_TOKEN</code> in <code>.env.local</code> for extra GPU quota
        </div>
      )}
    </aside>
  );
}
