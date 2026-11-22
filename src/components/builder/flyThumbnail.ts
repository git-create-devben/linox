import type { CSSProperties } from 'react';

export function flyThumbnail(
  sourceEl: HTMLElement | null,
  targetEl: HTMLElement | null,
  thumbStyle: CSSProperties
) {
  if (!sourceEl || !targetEl || typeof window === 'undefined') return;
  if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;

  const sRect = sourceEl.getBoundingClientRect();
  const tRect = targetEl.getBoundingClientRect();
  if (sRect.width === 0 || tRect.width === 0) return;

  const clone = document.createElement('div');
  clone.style.position = 'fixed';
  clone.style.left = `${sRect.left}px`;
  clone.style.top = `${sRect.top}px`;
  clone.style.width = `${sRect.width}px`;
  clone.style.height = `${sRect.height}px`;
  clone.style.borderRadius = '8px';
  clone.style.pointerEvents = 'none';
  clone.style.zIndex = '9999';
  clone.style.backgroundColor = '#EAE4DB';
  clone.style.backgroundImage = String(thumbStyle.backgroundImage ?? '');
  clone.style.backgroundSize = String(thumbStyle.backgroundSize ?? '');
  clone.style.backgroundPosition = String(thumbStyle.backgroundPosition ?? '');
  clone.style.backgroundRepeat = 'no-repeat';
  clone.style.boxShadow = '0 10px 26px rgba(0,0,0,0.18)';
  document.body.appendChild(clone);

  const dx = tRect.left + tRect.width / 2 - (sRect.left + sRect.width / 2);
  const dy = tRect.top + tRect.height / 2 - (sRect.top + sRect.height / 2);
  const scale = Math.max(0.28, Math.min(0.95, tRect.width / sRect.width));

  const anim = clone.animate(
    [
      { transform: 'translate(0, 0) scale(1)', opacity: 0.95 },
      { transform: `translate(${dx}px, ${dy}px) scale(${scale})`, opacity: 0.15 },
    ],
    {
      duration: 520,
      easing: 'cubic-bezier(0.22, 1, 0.36, 1)',
      fill: 'forwards',
    }
  );
  anim.onfinish = () => clone.remove();
  anim.oncancel = () => clone.remove();
}
