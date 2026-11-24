'use client';

import { useEffect, type RefObject } from 'react';
import { clampOffset, parseStoredOffset, type Offset } from '@/lib/drag-motion';

const DRAG_THRESHOLD = 5;
const MARGIN = 8;
const MAX_TILT = 12;

function readOffset(key: string): Offset | null {
  try {
    return parseStoredOffset(window.localStorage.getItem(key));
  } catch {
    return null;
  }
}

function saveOffset(key: string, offset: Offset) {
  try {
    window.localStorage.setItem(key, JSON.stringify(offset));
  } catch {
    // Storage blocked: the position just won't be remembered.
  }
}

/**
 * Let a fixed-position element be dragged anywhere on screen. The move is applied with the
 * CSS `translate` property (so it stacks on the element's own transforms), kept on screen,
 * and remembered under `storageKey`. Pointer moves are followed on the whole window and drawn
 * once per animation frame, so fast drags never outrun it. A drag swallows the click that
 * follows it, so dropping never also opens the element. While dragging the element gets
 * `is-dragging` and a `--drag-tilt` lean that eases toward the pointer's sideways speed.
 */
export function useDraggableOffset(ref: RefObject<HTMLElement | null>, storageKey: string) {
  useEffect(() => {
    const el = ref.current;
    if (!el) return;

    let offset: Offset = { x: 0, y: 0 };
    let target: Offset = offset;
    let tilt = 0;
    let lastX = 0;
    let lastT = 0;
    let speed = 0;
    let frame = 0;
    let drag: { id: number; startX: number; startY: number; from: Offset; moved: boolean } | null = null;
    let swallowClick = false;

    // The element's resting box (where it sits with no offset). offset* ignores transforms,
    // so the show/hide animation and the drag itself don't skew it.
    const restingBox = () => ({
      left: el.offsetLeft,
      top: el.offsetTop,
      width: el.offsetWidth,
      height: el.offsetHeight,
    });

    const clampToScreen = (o: Offset) =>
      clampOffset(o, restingBox(), { width: window.innerWidth, height: window.innerHeight }, MARGIN);

    const place = (o: Offset) => {
      offset = o;
      el.style.translate = `${o.x}px ${o.y}px`;
    };

    // One write per frame: position follows the pointer exactly; the lean eases toward the
    // current sideways speed and relaxes to upright when the pointer stops.
    const tick = () => {
      frame = 0;
      if (drag?.moved) place(target);
      speed *= 0.82;
      const goal = drag?.moved ? Math.max(-MAX_TILT, Math.min(MAX_TILT, speed * 16)) : 0;
      tilt += (goal - tilt) * 0.25;
      el.style.setProperty('--drag-tilt', `${tilt.toFixed(2)}deg`);
      if (drag?.moved || Math.abs(tilt) > 0.05) frame = requestAnimationFrame(tick);
      else el.style.setProperty('--drag-tilt', '0deg');
    };

    const schedule = () => {
      if (!frame) frame = requestAnimationFrame(tick);
    };

    const saved = readOffset(storageKey);
    if (saved) place(clampToScreen(saved));

    const onMove = (e: PointerEvent) => {
      if (!drag || drag.id !== e.pointerId) return;
      const dx = e.clientX - drag.startX;
      const dy = e.clientY - drag.startY;
      if (!drag.moved) {
        if (Math.hypot(dx, dy) < DRAG_THRESHOLD) return;
        drag.moved = true;
        el.classList.add('is-dragging');
      }
      e.preventDefault();
      const dt = Math.max(1, e.timeStamp - lastT);
      speed = speed * 0.5 + ((e.clientX - lastX) / dt) * 0.5;
      lastX = e.clientX;
      lastT = e.timeStamp;
      target = clampToScreen({ x: drag.from.x + dx, y: drag.from.y + dy });
      schedule();
    };

    const endDrag = (e: PointerEvent) => {
      if (!drag || drag.id !== e.pointerId) return;
      if (drag.moved) {
        // Swallow the click this drop would cause; clear it right after in case none comes.
        swallowClick = true;
        window.setTimeout(() => {
          swallowClick = false;
        }, 0);
        place(target);
        el.classList.remove('is-dragging');
        saveOffset(storageKey, offset);
        schedule(); // let the lean relax back to upright
      }
      drag = null;
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', endDrag);
      window.removeEventListener('pointercancel', endDrag);
    };

    const onDown = (e: PointerEvent) => {
      if (e.button !== 0) return;
      drag = { id: e.pointerId, startX: e.clientX, startY: e.clientY, from: offset, moved: false };
      target = offset;
      lastX = e.clientX;
      lastT = e.timeStamp;
      speed = 0;
      // Follow the pointer on the whole window so a quick flick can't leave the element behind.
      window.addEventListener('pointermove', onMove, { passive: false });
      window.addEventListener('pointerup', endDrag);
      window.addEventListener('pointercancel', endDrag);
    };

    const onClickCapture = (e: MouseEvent) => {
      if (!swallowClick) return;
      swallowClick = false;
      e.preventDefault();
      e.stopPropagation();
    };

    const onResize = () => place(clampToScreen(offset));

    el.addEventListener('pointerdown', onDown);
    el.addEventListener('click', onClickCapture, true);
    window.addEventListener('resize', onResize);
    return () => {
      cancelAnimationFrame(frame);
      el.removeEventListener('pointerdown', onDown);
      el.removeEventListener('click', onClickCapture, true);
      window.removeEventListener('resize', onResize);
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', endDrag);
      window.removeEventListener('pointercancel', endDrag);
    };
  }, [ref, storageKey]);
}
