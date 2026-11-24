import { describe, expect, it } from 'vitest';
import { clampOffset, parseStoredOffset, swingBackFrames, tugAngle } from '@/lib/drag-motion';

const box = { left: 900, top: 700, width: 80, height: 90 };
const viewport = { width: 1000, height: 800 };

describe('clampOffset', () => {
  it('leaves an offset alone when the element stays on screen', () => {
    expect(clampOffset({ x: -300, y: -200 }, box, viewport, 8)).toEqual({ x: -300, y: -200 });
  });

  it('keeps the element inside the screen edges with a margin', () => {
    expect(clampOffset({ x: 500, y: 500 }, box, viewport, 8)).toEqual({ x: 12, y: 2 });
    expect(clampOffset({ x: -5000, y: -5000 }, box, viewport, 8)).toEqual({ x: -892, y: -692 });
  });
});

describe('parseStoredOffset', () => {
  it('reads a saved position', () => {
    expect(parseStoredOffset('{"x":-120,"y":-40}')).toEqual({ x: -120, y: -40 });
  });

  it('ignores missing or broken values', () => {
    expect(parseStoredOffset(null)).toBeNull();
    expect(parseStoredOffset('nope')).toBeNull();
    expect(parseStoredOffset('{"x":"a","y":1}')).toBeNull();
    expect(parseStoredOffset('{"x":1e400,"y":1}')).toBeNull();
  });
});

describe('tugAngle', () => {
  it('turns the card so the grabbed point follows the pointer', () => {
    // Pulling 100px sideways at 200px below the pivot: atan(100/200) = 26.6deg, then softened past 20deg.
    expect(tugAngle(0, 200)).toBe(0);
    expect(tugAngle(30, 200)).toBeCloseTo(8.5, 1);
    expect(tugAngle(-30, 200)).toBeCloseTo(-8.5, 1);
  });

  it('resists past the soft limit and never exceeds the hard cap', () => {
    expect(Math.abs(tugAngle(100, 200))).toBeGreaterThan(20);
    expect(Math.abs(tugAngle(100, 200))).toBeLessThan(26.6);
    expect(tugAngle(5000, 200)).toBeLessThanOrEqual(30);
    expect(tugAngle(-5000, 200)).toBeGreaterThanOrEqual(-30);
  });
});

describe('swingBackFrames', () => {
  const peaks = (frames: number[]) =>
    frames.filter((v, i) => i > 0 && i < frames.length - 1 && Math.abs(v) >= Math.abs(frames[i - 1]) && Math.abs(v) >= Math.abs(frames[i + 1]));

  it('starts where it was let go and ends upright', () => {
    const frames = swingBackFrames(12);
    expect(frames[0]).toBe(12);
    expect(frames.at(-1)).toBe(0);
    expect(frames.length).toBeGreaterThan(30);
  });

  it('overshoots the other way, and each swing is smaller than the last', () => {
    const frames = swingBackFrames(12);
    expect(Math.min(...frames)).toBeLessThan(0);
    const p = peaks(frames).map(Math.abs);
    expect(p.length).toBeGreaterThanOrEqual(2);
    p.slice(1).forEach((v, i) => expect(v).toBeLessThan(p[i]));
  });

  it('just returns upright when barely moved', () => {
    expect(swingBackFrames(0.2)).toEqual([0.2, 0]);
  });
});
