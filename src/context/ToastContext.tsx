'use client';

import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';

export type LinoxToastTone = 'info' | 'success' | 'error';

export interface LinoxToastInput {
  tone?: LinoxToastTone;
  eyebrow?: string;
  title?: string;
  message: string;
  durationMs?: number;
}

interface ToastItem {
  id: string;
  tone: LinoxToastTone;
  eyebrow: string;
  title: string;
  message: string;
  durationMs: number;
  leaving: boolean;
  createdAt: number;
}

export interface ToastApi {
  show: (input: LinoxToastInput | string) => string;
  success: (input: Omit<LinoxToastInput, 'tone'> | string) => string;
  error: (input: Omit<LinoxToastInput, 'tone'> | string) => string;
  info: (input: Omit<LinoxToastInput, 'tone'> | string) => string;
  dismiss: (id: string) => void;
  clear: () => void;
}

const ToastContext = createContext<ToastApi | null>(null);

const MAX_TOASTS = 3;
const DEFAULT_DURATION: Record<LinoxToastTone, number> = {
  info: 3600,
  success: 3800,
  error: 5200,
};

const DEFAULT_EYEBROW: Record<LinoxToastTone, string> = {
  info: 'LINØX ATELIER',
  success: 'CONFIRMED',
  error: 'ATTENTION',
};

const DEFAULT_TITLE: Record<LinoxToastTone, string> = {
  info: 'Notice',
  success: 'Saved',
  error: 'Unable to continue',
};

function ToastGlyph({ tone }: { tone: LinoxToastTone }) {
  if (tone === 'error') {
    return (
      <svg
        width={14}
        height={14}
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth={1.7}
        strokeLinecap="round"
        aria-hidden="true"
      >
        <path d="M6 6l12 12M18 6 6 18" />
      </svg>
    );
  }
  if (tone === 'success') {
    return (
      <svg
        width={14}
        height={14}
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth={1.8}
        strokeLinecap="round"
        strokeLinejoin="round"
        aria-hidden="true"
      >
        <path d="M20 6 9 17l-5-5" />
      </svg>
    );
  }
  return (
    <img
      src="/assets/linox-x.svg"
      alt=""
      width={14}
      height={14}
      aria-hidden="true"
      style={{ display: 'block', objectFit: 'contain' }}
    />
  );
}

/** Access the global LINØX high-fashion editorial toast API. */
export function useToast(): ToastApi {
  const ctx = useContext(ToastContext);
  if (!ctx) {
    throw new Error('useToast must be used inside ToastProvider');
  }
  return ctx;
}

/**
 * Global top-layer toast provider using HTML Popover API (`popover="manual"`)
 * so notifications always float cleanly above native `<dialog>` modals (Auth, Bag).
 */
export function ToastProvider({ children }: { children: React.ReactNode }) {
  const [toasts, setToasts] = useState<ToastItem[]>([]);
  const viewportRef = useRef<HTMLDivElement | null>(null);
  const timersRef = useRef<Map<string, ReturnType<typeof setTimeout>>>(new Map());
  const remainingRef = useRef<Map<string, number>>(new Map());
  const startedAtRef = useRef<Map<string, number>>(new Map());
  const removeTimersRef = useRef<Map<string, ReturnType<typeof setTimeout>>>(new Map());
  const seqRef = useRef(0);

  const promoteTopLayer = useCallback(() => {
    const el = viewportRef.current as
      | (HTMLDivElement & { showPopover?: () => void; hidePopover?: () => void })
      | null;
    if (!el || typeof el.showPopover !== 'function') return;
    try {
      if (el.matches(':popover-open')) {
        el.hidePopover?.();
      }
      el.showPopover();
    } catch {
      // Ignore environments without Popover API support; CSS fallback handles visibility
    }
  }, []);

  const hideTopLayer = useCallback(() => {
    const el = viewportRef.current as
      | (HTMLDivElement & { hidePopover?: () => void })
      | null;
    if (!el || typeof el.hidePopover !== 'function') return;
    try {
      if (el.matches(':popover-open')) {
        el.hidePopover();
      }
    } catch {
      // Ignore
    }
  }, []);

  const removeNow = useCallback((id: string) => {
    const t = timersRef.current.get(id);
    if (t) clearTimeout(t);
    timersRef.current.delete(id);

    const rt = removeTimersRef.current.get(id);
    if (rt) clearTimeout(rt);
    removeTimersRef.current.delete(id);

    remainingRef.current.delete(id);
    startedAtRef.current.delete(id);

    setToasts((prev) => prev.filter((item) => item.id !== id));
  }, []);

  const dismiss = useCallback(
    (id: string) => {
      const t = timersRef.current.get(id);
      if (t) {
        clearTimeout(t);
        timersRef.current.delete(id);
      }
      setToasts((prev) =>
        prev.map((item) => (item.id === id ? { ...item, leaving: true } : item))
      );
      if (!removeTimersRef.current.has(id)) {
        const rt = setTimeout(() => removeNow(id), 310);
        removeTimersRef.current.set(id, rt);
      }
    },
    [removeNow]
  );

  const scheduleAutoDismiss = useCallback(
    (id: string, delayMs: number) => {
      const existing = timersRef.current.get(id);
      if (existing) clearTimeout(existing);
      remainingRef.current.set(id, delayMs);
      startedAtRef.current.set(id, Date.now());
      const timer = setTimeout(() => dismiss(id), delayMs);
      timersRef.current.set(id, timer);
    },
    [dismiss]
  );

  const pauseToast = useCallback((id: string) => {
    const timer = timersRef.current.get(id);
    if (!timer) return;
    clearTimeout(timer);
    timersRef.current.delete(id);
    const started = startedAtRef.current.get(id) ?? Date.now();
    const prevRemaining = remainingRef.current.get(id) ?? 3000;
    const elapsed = Date.now() - started;
    remainingRef.current.set(id, Math.max(400, prevRemaining - elapsed));
  }, []);

  const resumeToast = useCallback(
    (id: string) => {
      if (removeTimersRef.current.has(id)) return;
      const rem = remainingRef.current.get(id);
      if (rem !== undefined) {
        scheduleAutoDismiss(id, rem);
      }
    },
    [scheduleAutoDismiss]
  );

  const show = useCallback(
    (raw: LinoxToastInput | string): string => {
      const normalized: LinoxToastInput =
        typeof raw === 'string' ? { message: raw } : raw;
      const tone: LinoxToastTone = normalized.tone ?? 'info';
      const message = normalized.message.trim();
      if (!message) return '';

      const id = `lx-toast-${Date.now()}-${++seqRef.current}`;
      const durationMs = normalized.durationMs ?? DEFAULT_DURATION[tone];
      const nextItem: ToastItem = {
        id,
        tone,
        eyebrow: normalized.eyebrow?.trim() || DEFAULT_EYEBROW[tone],
        title: normalized.title?.trim() || DEFAULT_TITLE[tone],
        message,
        durationMs,
        leaving: false,
        createdAt: Date.now(),
      };

      setToasts((prev) => {
        // Deduplicate identical active message to keep stack calm & luxury
        const deduped = prev.filter(
          (item) => !(item.message === message && item.tone === tone && !item.leaving)
        );
        const trimmed = deduped.slice(-(MAX_TOASTS - 1));
        return [...trimmed, nextItem];
      });

      scheduleAutoDismiss(id, durationMs);
      // Promote to very top of browser Top Layer so it renders above any open <dialog>
      requestAnimationFrame(() => promoteTopLayer());
      return id;
    },
    [promoteTopLayer, scheduleAutoDismiss]
  );

  const clear = useCallback(() => {
    timersRef.current.forEach((t) => clearTimeout(t));
    timersRef.current.clear();
    removeTimersRef.current.forEach((t) => clearTimeout(t));
    removeTimersRef.current.clear();
    remainingRef.current.clear();
    startedAtRef.current.clear();
    setToasts([]);
    hideTopLayer();
  }, [hideTopLayer]);

  useEffect(() => {
    if (toasts.length === 0) {
      hideTopLayer();
    } else {
      promoteTopLayer();
    }
  }, [toasts.length, hideTopLayer, promoteTopLayer]);

  useEffect(() => {
    const timers = timersRef.current;
    const removeTimers = removeTimersRef.current;
    return () => {
      timers.forEach((t) => clearTimeout(t));
      removeTimers.forEach((t) => clearTimeout(t));
    };
  }, []);

  const api = useMemo<ToastApi>(
    () => ({
      show,
      success: (input) =>
        show(typeof input === 'string' ? { tone: 'success', message: input } : { ...input, tone: 'success' }),
      error: (input) =>
        show(typeof input === 'string' ? { tone: 'error', message: input } : { ...input, tone: 'error' }),
      info: (input) =>
        show(typeof input === 'string' ? { tone: 'info', message: input } : { ...input, tone: 'info' }),
      dismiss,
      clear,
    }),
    [show, dismiss, clear]
  );

  return (
    <ToastContext.Provider value={api}>
      {children}
      <div
        ref={viewportRef}
        popover="manual"
        className={`lx-toast-viewport${toasts.length > 0 ? ' is-fallback-open' : ''}`}
        aria-label="LINØX notifications"
      >
        {toasts.map((item) => (
          <div
            key={item.id}
            role={item.tone === 'error' ? 'alert' : 'status'}
            aria-live={item.tone === 'error' ? 'assertive' : 'polite'}
            className={`lx-toast lx-toast--${item.tone}${item.leaving ? ' is-leaving' : ''}`}
            style={{ '--lx-duration': `${item.durationMs}ms` } as React.CSSProperties}
            onMouseEnter={() => pauseToast(item.id)}
            onMouseLeave={() => resumeToast(item.id)}
          >
            <span className="lx-toast-emblem">
              <ToastGlyph tone={item.tone} />
            </span>

            <div className="lx-toast-body">
              <p className="lx-toast-title">{item.title}</p>
              <p className="lx-toast-msg">{item.message}</p>
            </div>

            <button
              type="button"
              className="lx-toast-close"
              aria-label="Dismiss notification"
              onClick={() => dismiss(item.id)}
            >
              <svg
                width={13}
                height={13}
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth={1.8}
                strokeLinecap="round"
                aria-hidden="true"
              >
                <path d="M6 6l12 12M18 6 6 18" />
              </svg>
            </button>

            <span className="lx-toast-progress" aria-hidden="true">
              <span className="lx-toast-progress-bar" />
            </span>
          </div>
        ))}
      </div>
    </ToastContext.Provider>
  );
}
