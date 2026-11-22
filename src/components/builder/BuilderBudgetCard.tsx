'use client';

import React, { useEffect, useState } from 'react';
import {
  formatMaisonPrice,
  MAISON_CAT_NAMES,
  MAISON_CAT_ORDER,
  type MaisonCategoryKey,
} from '@/lib/maison-data';

export type BudgetSortOrder = 'featured' | 'asc' | 'desc';

const BUDGET_INPUT_MAX = 1_500_000;

const BUDGET_PRESETS = [
  { value: 75_000, label: '₦75k' },
  { value: 150_000, label: '₦150k' },
  { value: 300_000, label: '₦300k' },
  { value: 525_000, label: '₦525k' },
  { value: 675_000, label: 'Max' },
] as const;

export const SORT_LABELS: Record<BudgetSortOrder, string> = {
  featured: 'Sort: Featured',
  asc: 'Price: Low → High',
  desc: 'Price: High → Low',
};

interface BuilderBudgetCardProps {
  budget: number;
  minBudget?: number;
  maxBudget?: number;
  selectedCats: MaisonCategoryKey[];
  sortOrder: BudgetSortOrder;
  wornSelectedTotal: number;
  canAutoStyle: boolean;
  onBudgetChange: (next: number) => void;
  onToggleAllCats: () => void;
  onToggleCat: (cat: MaisonCategoryKey) => void;
  onCycleSort: () => void;
  onAutoStyleBudget: () => void;
}

export function BuilderBudgetCard({
  budget,
  minBudget = 45_000,
  maxBudget = 675_000,
  selectedCats,
  sortOrder,
  wornSelectedTotal,
  canAutoStyle,
  onBudgetChange,
  onToggleAllCats,
  onToggleCat,
  onCycleSort,
  onAutoStyleBudget,
}: BuilderBudgetCardProps) {
  const [draft, setDraft] = useState(String(budget));

  useEffect(() => {
    setDraft(String(budget));
  }, [budget]);

  const allSelected = selectedCats.length === MAISON_CAT_ORDER.length;
  const scopeLabel = allSelected
    ? 'All pieces'
    : selectedCats.length === 1
      ? `${MAISON_CAT_NAMES[selectedCats[0]]} only`
      : selectedCats.map((c) => MAISON_CAT_NAMES[c]).join(' + ');

  const isOver = wornSelectedTotal > budget + 0.001;
  const pct = budget > 0 ? Math.min(100, Math.round((wornSelectedTotal / budget) * 100)) : 100;

  const commitDraft = (raw: string) => {
    const parsed = Number(raw);
    if (!Number.isFinite(parsed) || raw.trim() === '') {
      setDraft(String(budget));
      return;
    }
    const clamped = Math.max(0, Math.min(BUDGET_INPUT_MAX, Math.round(parsed)));
    onBudgetChange(clamped);
    setDraft(String(clamped));
  };

  return (
    <div className="me-budget" aria-label="Budget calculator and clothing filter">
      <div className="me-budget-head">
        <span className="me-budget-kicker">Budget calculator</span>
        <label className="me-budget-input-wrap">
          <span aria-hidden="true">₦</span>
          <input
            type="number"
            min={0}
            max={BUDGET_INPUT_MAX}
            step={5_000}
            value={draft}
            aria-label="Maximum budget in naira"
            onChange={(e) => {
              const raw = e.target.value;
              setDraft(raw);
              const parsed = Number(raw);
              if (raw.trim() !== '' && Number.isFinite(parsed)) {
                onBudgetChange(Math.max(0, Math.min(BUDGET_INPUT_MAX, Math.round(parsed))));
              }
            }}
            onBlur={(e) => commitDraft(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                commitDraft((e.target as HTMLInputElement).value);
              }
            }}
          />
        </label>
      </div>

      <input
        type="range"
        className="me-budget-slider"
        min={minBudget}
        max={maxBudget}
        step={5}
        value={Math.min(maxBudget, Math.max(minBudget, budget))}
        aria-label="Budget slider"
        onChange={(e) => onBudgetChange(Number(e.target.value))}
      />

      <div className="me-budget-presets" role="group" aria-label="Quick budget presets">
        {BUDGET_PRESETS.map((preset) => {
          const targetVal = preset.label === 'Max' ? maxBudget : preset.value;
          const active = budget === targetVal;
          return (
            <button
              key={preset.value}
              type="button"
              className={`me-budget-preset${active ? ' is-on' : ''}`}
              aria-pressed={active}
              onClick={() => onBudgetChange(targetVal)}
            >
              {preset.label}
            </button>
          );
        })}
      </div>

      <div className="me-budget-filter">
        <div className="me-budget-filter-head">
          <span>Apply budget to</span>
          <span className="me-budget-scope">{scopeLabel}</span>
        </div>
        <div className="me-budget-cats" role="group" aria-label="Clothing categories for budget">
          <button
            type="button"
            className={`me-budget-cat${allSelected ? ' is-on' : ''}`}
            aria-pressed={allSelected}
            onClick={onToggleAllCats}
          >
            All
          </button>
          {MAISON_CAT_ORDER.map((cat) => {
            const active = !allSelected && selectedCats.includes(cat);
            return (
              <button
                key={cat}
                type="button"
                className={`me-budget-cat${active ? ' is-on' : ''}`}
                aria-pressed={active}
                onClick={() => onToggleCat(cat)}
              >
                {MAISON_CAT_NAMES[cat]}
              </button>
            );
          })}
        </div>
      </div>

      <div className="me-budget-summary">
        <div className="me-budget-summary-top">
          <span>{isOver ? 'Over budget' : 'Within budget'}</span>
          <span className={`me-budget-readout${isOver ? ' is-over' : ''}`}>
            Worn {formatMaisonPrice(wornSelectedTotal)} / {formatMaisonPrice(budget)}
          </span>
        </div>
        <div className="me-budget-meter" aria-hidden="true">
          <span
            className={`me-budget-meter-fill${isOver ? ' is-over' : ''}`}
            style={{ width: `${pct}%` }}
          />
        </div>
      </div>

      <div className="me-budget-actions">
        <button type="button" className="me-budget-sort" onClick={onCycleSort}>
          {SORT_LABELS[sortOrder]}
        </button>
        <button
          type="button"
          className="me-budget-autofit"
          disabled={!canAutoStyle}
          onClick={onAutoStyleBudget}
        >
          Auto-style look
        </button>
      </div>
    </div>
  );
}
