'use client';

import React from 'react';
import type { StudioGender } from '@/lib/maison-data';
import { STUDIO_INFLUENCERS } from '@/lib/studio-models';

interface BuilderModelPickerProps {
  open: boolean;
  gender: StudioGender;
  influencerId: string;
  onSelectGender: (gender: StudioGender) => void;
  onSelectInfluencer: (id: string) => void;
  onClose: () => void;
}

export function BuilderModelPicker({
  open,
  gender,
  influencerId,
  onSelectGender,
  onSelectInfluencer,
  onClose,
}: BuilderModelPickerProps) {
  if (!open) return null;

  const influencers = STUDIO_INFLUENCERS.filter((m) => m.gender === gender);

  return (
    <aside className="me-customizer" role="dialog" aria-label="Model settings">
      <div className="me-cust-head">
        <span>Choose your model</span>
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
        <span className="me-cust-label">Models</span>
        <div className="me-model-grid">
          {influencers.map((m) => {
            const active = influencerId === m.id;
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
    </aside>
  );
}
