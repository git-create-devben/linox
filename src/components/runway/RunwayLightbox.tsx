'use client';

import React from 'react';

export function RunwayLightbox() {
  return (
    <div
      className="rw__lb"
      data-rw-lb
      data-word="Look"
      role="region"
      aria-label="View look"
      aria-hidden="true"
    >
      <div className="rw__lb-stage" data-rw-lb-stage />
      <div className="rw__lb-top">
        <p className="rw__lb-cap">
          <span className="rw__lb-kicker" data-rw-lb-kicker />
          <span className="rw__lb-name" data-rw-lb-name />
        </p>
        <button
          className="rw__lb-close"
          type="button"
          data-rw-zoom-close
          aria-label="Close"
        >
          <svg
            width={16}
            height={16}
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth={1.5}
            strokeLinecap="round"
            aria-hidden="true"
          >
            <path d="M5 5l14 14M19 5L5 19" />
          </svg>
        </button>
      </div>
      <p className="rw__lb-hint">Tap a dot to shop the piece</p>
    </div>
  );
}
