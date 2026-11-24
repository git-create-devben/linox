/** Small, pure helpers behind the draggable floating bag and the tuggable announcement. */

export interface Offset {
  x: number;
  y: number;
}

interface Box {
  left: number;
  top: number;
  width: number;
  height: number;
}

interface Viewport {
  width: number;
  height: number;
}

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

/**
 * Keep a dragged element on screen. `box` is where the element sits with no offset
 * (its resting corner); the result is the nearest offset that keeps it `margin` px inside.
 */
export function clampOffset(offset: Offset, box: Box, viewport: Viewport, margin: number): Offset {
  return {
    x: clamp(offset.x, margin - box.left, viewport.width - box.width - margin - box.left),
    y: clamp(offset.y, margin - box.top, viewport.height - box.height - margin - box.top),
  };
}

/** Read a position saved in browser storage; anything malformed is ignored. */
export function parseStoredOffset(raw: string | null): Offset | null {
  if (!raw) return null;
  try {
    const v = JSON.parse(raw) as Partial<Offset>;
    if (typeof v.x === 'number' && typeof v.y === 'number' && Number.isFinite(v.x) && Number.isFinite(v.y)) {
      return { x: v.x, y: v.y };
    }
  } catch {
    // fall through
  }
  return null;
}

/**
 * Angle (degrees) for a card hanging from a pivot `radius` px above the grabbed point, pulled
 * `dx` px sideways: the grabbed point follows the pointer up to 20deg, then resists and tops
 * out at 30deg, like a string going taut.
 */
export function tugAngle(dx: number, radius: number): number {
  const raw = (Math.atan2(dx, Math.max(1, radius)) * 180) / Math.PI;
  const mag = Math.abs(raw);
  const soft = mag <= 20 ? mag : 20 + 10 * (1 - Math.exp(-(mag - 20) / 10));
  return Math.round(Math.sign(raw) * soft * 10) / 10;
}

/** Number of samples in a swing-back; WAAPI blends linearly between them. */
export const SWING_FRAMES = 48;
/** Swing-back length in ms. */
export const SWING_MS = 1400;

/**
 * Keyframe angles for a released card, sampled from a damped spring: it swings past upright,
 * each swing smaller than the last, and comes to rest at 0.
 */
export function swingBackFrames(angle: number): number[] {
  if (Math.abs(angle) < 0.5) return [angle, 0];
  const omega = 2 * Math.PI * 1.5; // about 1.5 swings per second
  const decay = 2.8; // leaves ~2% of the swing at the end
  const frames: number[] = [];
  for (let i = 0; i < SWING_FRAMES; i++) {
    const t = (i / SWING_FRAMES) * (SWING_MS / 1000);
    frames.push(Math.round(angle * Math.exp(-decay * t) * Math.cos(omega * t) * 100) / 100);
  }
  return frames.concat(0);
}
