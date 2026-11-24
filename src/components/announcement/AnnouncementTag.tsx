'use client';

import { useEffect, useRef, useState } from 'react';
import type React from 'react';
import { announcementKey } from '@/lib/announcement-key';
import { SWING_MS, swingBackFrames, tugAngle } from '@/lib/drag-motion';
import type { HomeAnnouncementConfig } from '@/types/homepage';

const STORAGE_KEY = 'linox:announcement-closed';

function readClosedKey(): string | null {
  try {
    return window.localStorage.getItem(STORAGE_KEY);
  } catch {
    return null;
  }
}

function writeClosedKey(key: string) {
  try {
    window.localStorage.setItem(STORAGE_KEY, key);
  } catch {
    // Private mode or blocked storage: the tag simply comes back next visit.
  }
}

/** Only same-site paths, in-page anchors and http(s) links; anything else (javascript:, data:) is dropped. */
export function safeHref(raw: string): string | null {
  const u = raw.trim();
  if (u.startsWith('#') || (u.startsWith('/') && !u.startsWith('//'))) return u;
  try {
    const parsed = new URL(u);
    return parsed.protocol === 'http:' || parsed.protocol === 'https:' ? parsed.href : null;
  } catch {
    return null;
  }
}

interface Tug {
  id: number;
  startX: number;
  startY: number;
  /** Distance from the strings' pivot down to where the card was grabbed. */
  radius: number;
  angle: number;
  pull: number;
  frame: number;
}

/**
 * A wide card hung on two strings under the logo that carries the admin's announcement.
 * Visitors can grab and pull it; it follows the pointer and swings back when let go.
 * Closing it hides this announcement for the visitor until the wording changes.
 */
export function AnnouncementTag({ announcement }: { announcement: HomeAnnouncementConfig }) {
  const key = announcementKey(announcement);
  // Hidden until mounted so a visitor who already closed it never sees it flash.
  const [visible, setVisible] = useState(false);
  const [leaving, setLeaving] = useState(false);
  const tugRef = useRef<HTMLDivElement | null>(null);
  const tug = useRef<Tug | null>(null);

  useEffect(() => {
    if (announcement.enabled && readClosedKey() !== key) setVisible(true);
  }, [announcement.enabled, key]);

  useEffect(() => () => cancelAnimationFrame(tug.current?.frame ?? 0), []);

  if (!announcement.enabled || !visible) return null;

  const href = safeHref(announcement.linkUrl);
  const hasLink = Boolean(announcement.linkLabel && href);
  const isExternal = /^https?:/i.test(href ?? '');

  const reducedMotion = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  // Draw at most once per frame, however fast pointer events arrive.
  const paint = () => {
    const t = tug.current;
    const el = tugRef.current;
    if (!t || !el) return;
    t.frame = 0;
    el.style.transform = `translateY(${t.pull}px) rotate(${t.angle}deg)`;
  };

  const onTugStart = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0 || (e.target as HTMLElement).closest('button, a')) return;
    const el = tugRef.current;
    if (!el) return;
    el.getAnimations().forEach((a) => a.cancel());
    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {
      // Pointer already gone; the drag still works without capture.
    }
    // The pivot is the tug layer's transform origin (above the card, where the strings meet).
    const originY = parseFloat(getComputedStyle(el).transformOrigin.split(' ')[1] ?? '0');
    const pivotY = el.getBoundingClientRect().top + originY;
    tug.current = {
      id: e.pointerId,
      startX: e.clientX,
      startY: e.clientY,
      radius: Math.max(60, e.clientY - pivotY),
      angle: 0,
      pull: 0,
      frame: 0,
    };
    el.classList.add('is-tugging');
  };

  const onTugMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const t = tug.current;
    if (!t || t.id !== e.pointerId) return;
    // The pivot is above the card, so turning it anticlockwise (negative) moves it right.
    t.angle = -tugAngle(e.clientX - t.startX, t.radius);
    // Pulling down stretches the strings a little, with growing resistance.
    const down = Math.max(0, e.clientY - t.startY);
    t.pull = Math.round(18 * (1 - Math.exp(-down / 60)) * 10) / 10;
    if (!t.frame) t.frame = requestAnimationFrame(paint);
  };

  const onTugEnd = (e: React.PointerEvent<HTMLDivElement>) => {
    const t = tug.current;
    const el = tugRef.current;
    if (!t || !el || t.id !== e.pointerId) return;
    cancelAnimationFrame(t.frame);
    tug.current = null;
    const settle = () => {
      el.style.transform = '';
      el.classList.remove('is-tugging');
    };
    if (reducedMotion()) {
      settle();
      return;
    }
    const frames = swingBackFrames(t.angle).map((deg, i, all) => ({
      // The lift from pulling down eases out over the first part of the swing.
      transform: `translateY(${(t.pull * Math.max(0, 1 - (i / all.length) * 4)).toFixed(2)}px) rotate(${deg}deg)`,
    }));
    el.style.transform = '';
    const anim = el.animate(frames, { duration: SWING_MS, easing: 'linear' });
    anim.onfinish = settle;
    anim.oncancel = settle;
  };

  const close = () => {
    writeClosedKey(key);
    setLeaving(true);
    window.setTimeout(() => setVisible(false), reducedMotion() ? 0 : 420);
  };

  return (
    <aside
      className={`ann-tag${leaving ? ' is-leaving' : ''}`}
      aria-label={announcement.eyebrow || 'Announcement'}
    >
      <div className="ann-tag-swing">
        <div className="ann-tag-tug" ref={tugRef}>
          <div
            className="ann-tag-card"
            onPointerDown={onTugStart}
            onPointerMove={onTugMove}
            onPointerUp={onTugEnd}
            onPointerCancel={onTugEnd}
          >
            <span className="ann-tag-string ann-tag-string--left" aria-hidden="true" />
            <span className="ann-tag-string ann-tag-string--right" aria-hidden="true" />
            <button
              type="button"
              className="ann-tag-close"
              aria-label="Close announcement"
              onClick={close}
            >
              <svg
                width={12}
                height={12}
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth={2}
                strokeLinecap="round"
                aria-hidden="true"
              >
                <path d="M6 6l12 12M18 6L6 18" />
              </svg>
            </button>
            <img
              className="ann-tag-mark"
              src="/assets/linox-x.svg"
              width={22}
              height={22}
              alt=""
              aria-hidden="true"
            />
            {announcement.eyebrow && <span className="ann-tag-eyebrow">{announcement.eyebrow}</span>}
            <p className="ann-tag-message">{announcement.message}</p>
            {hasLink && (
              <a
                className="ann-tag-link"
                href={href ?? undefined}
                target={isExternal ? '_blank' : undefined}
                rel={isExternal ? 'noopener noreferrer' : undefined}
              >
                {announcement.linkLabel}
              </a>
            )}
          </div>
        </div>
      </div>
    </aside>
  );
}
