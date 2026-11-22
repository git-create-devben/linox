'use client';

import { useEffect, useRef, useState } from 'react';

export function useAnimatedNumber(target: number, duration = 600): number {
  const [val, setVal] = useState(target);
  const currentRef = useRef(target);

  useEffect(() => {
    const startVal = currentRef.current;
    if (Math.abs(target - startVal) < 0.001) {
      currentRef.current = target;
      setVal(target);
      return;
    }
    let rafId = 0;
    const t0 = performance.now();
    const tick = (now: number) => {
      const p = Math.min(1, (now - t0) / duration);
      const ease = 1 - Math.pow(1 - p, 3);
      const next = startVal + (target - startVal) * ease;
      currentRef.current = next;
      setVal(next);
      if (p < 1) {
        rafId = requestAnimationFrame(tick);
      } else {
        currentRef.current = target;
        setVal(target);
      }
    };
    rafId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafId);
  }, [target, duration]);

  return val;
}
