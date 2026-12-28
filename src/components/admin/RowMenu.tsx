'use client';

import React, { useEffect, useRef, useState } from 'react';

export interface RowMenuAction {
  label: string;
  danger?: boolean;
  onSelect: () => void;
}

/** "More" button that keeps rarely used row actions out of the way. */
export function RowMenu({ label, actions }: { label: string; actions: RowMenuAction[] }) {
  const [open, setOpen] = useState(false);
  const wrapRef = useRef<HTMLDivElement | null>(null);
  const triggerRef = useRef<HTMLButtonElement | null>(null);

  useEffect(() => {
    if (!open) return;
    const onPointer = (e: PointerEvent) => {
      if (!wrapRef.current?.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      setOpen(false);
      triggerRef.current?.focus();
    };
    document.addEventListener('pointerdown', onPointer);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('pointerdown', onPointer);
      document.removeEventListener('keydown', onKey);
    };
  }, [open]);

  return (
    <div className="adm-menu" ref={wrapRef}>
      <button
        ref={triggerRef}
        type="button"
        className="adm-menu-trigger"
        aria-label={`More actions for ${label}`}
        aria-expanded={open}
        onClick={() => setOpen((v) => !v)}
      >
        <svg width={18} height={18} viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
          <circle cx="5" cy="12" r="1.8" />
          <circle cx="12" cy="12" r="1.8" />
          <circle cx="19" cy="12" r="1.8" />
        </svg>
      </button>
      {open && (
        <div className="adm-menu-list">
          {actions.map((action) => (
            <button
              key={action.label}
              type="button"
              className={action.danger ? 'is-danger' : undefined}
              onClick={() => {
                setOpen(false);
                action.onSelect();
              }}
            >
              {action.label}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
