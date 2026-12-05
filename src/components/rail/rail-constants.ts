import type { RailCategoryKey } from '@/types/catalog';

export const RAIL_SW = 2048;
export const RAIL_SH = 1360;
export const RAIL_CW = 409.6;
export const RAIL_CH = 530;
export const RAIL_ROWY = [80, 700] as const;
export const RAIL_PAD = 50;
export const RAIL_BW = RAIL_CW + 2 * RAIL_PAD; // 509.6
export const RAIL_SLOT = 108;
export const RAIL_OPEN_GAP = 86;
export const RAIL_CX = 750;
export const RAIL_N = 10;
export const RAIL_EASE = 'cubic-bezier(.2,.8,.2,1)';

export const RAIL_TAB_KEYS: RailCategoryKey[] = [
  'shirts',
  'trousers',
  'jorts',
  'hoodies',
  'tracksuits',
  'outerwear',
  'archive',
];

export const RAIL_SIZES = ['S', 'M', 'L', 'XL'] as const;
export type RailSize = (typeof RAIL_SIZES)[number];

export interface RailColorway {
  key: string;
  label: string;
  swatch?: string;
}

export const RAIL_COLORWAYS: RailColorway[] = [
  { key: 'black', label: 'BLACK' },
  { key: 'ecru', label: 'ECRU' },
];

export const RAIL_STORIES: Record<RailCategoryKey, string> = {
  shirts:
    'Heavyweight washed jersey and studio tees cut with dropped shoulders for clean everyday layering.',
  trousers:
    'Wide-leg cargos, relaxed denim, and structured wool trousers engineered for crisp movement.',
  jorts:
    'Below-the-knee carpenter jorts, camo zip cargos, and heavyweight drawstring sweat shorts.',
  hoodies:
    'Brushed loopback fleece and heavyweight zip silhouettes finished with tonal LINØX embroidery.',
  tracksuits:
    'Water-resistant shell sets and curved contrast-panel tracksuits with starburst LX crest and arched varsity back typography.',
  outerwear:
    'Insulated wool varsities, leather moto shells, and cropped bombers tailored for colder nights.',
  archive:
    'Small-batch runway pieces and numbered limited editions from our previous seasonal capsules.',
};

export function parseRailPrice(priceStr: string): number {
  const num = Number(priceStr.replace(/[^0-9.]/g, ''));
  return Number.isFinite(num) ? num : 0;
}

export function paintRailSprite(
  el: HTMLElement,
  spriteIdx: number,
  sheetUrl: string,
  railPoly: readonly string[],
  customImageUrl?: string
) {
  if (customImageUrl) {
    el.style.backgroundImage = `url("${customImageUrl}")`;
    el.style.backgroundSize = 'contain';
    el.style.backgroundPosition = 'center top';
    el.style.clipPath = 'none';
    return;
  }
  const ew = el.offsetWidth;
  const eh = el.offsetHeight;
  if (!ew || !eh) return;
  const safeIdx = ((spriteIdx % 10) + 10) % 10;
  const sx = ew / RAIL_BW;
  const sy = eh / RAIL_CH;
  const xBox = (safeIdx % 5) * RAIL_CW - RAIL_PAD;
  const yBox = RAIL_ROWY[Math.floor(safeIdx / 5)];
  el.style.backgroundImage = `url("${sheetUrl}")`;
  el.style.backgroundSize = `${(RAIL_SW * sx).toFixed(2)}px ${(RAIL_SH * sy).toFixed(2)}px`;
  el.style.backgroundPosition = `${(-xBox * sx).toFixed(2)}px ${(-yBox * sy).toFixed(2)}px`;
  el.style.clipPath = railPoly[safeIdx];
}

export function flyRailToBag(
  sourceEl: HTMLElement | null,
  targetEl: HTMLElement | null,
  sheetUrl: string,
  spriteIdx: number,
  customImageUrl?: string
) {
  if (!sourceEl || !targetEl || typeof window === 'undefined') return;
  if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;

  const sRect = sourceEl.getBoundingClientRect();
  const tRect = targetEl.getBoundingClientRect();
  if (sRect.width === 0 || tRect.width === 0) return;

  const safeIdx = ((spriteIdx % 10) + 10) % 10;
  const col = ((safeIdx % 5) + 5) % 5;
  const row = Math.floor(safeIdx / 5) === 1 ? 1 : 0;
  const w = Math.min(110, Math.max(64, sRect.width * 0.45));
  const h = w * 1.15;

  const clone = document.createElement('div');
  clone.style.position = 'fixed';
  clone.style.left = `${sRect.left + sRect.width / 2 - w / 2}px`;
  clone.style.top = `${sRect.top + sRect.height * 0.35 - h / 2}px`;
  clone.style.width = `${w}px`;
  clone.style.height = `${h}px`;
  clone.style.borderRadius = '16px';
  clone.style.pointerEvents = 'none';
  clone.style.zIndex = '9999';
  clone.style.backgroundColor = 'rgba(255,255,255,0.72)';
  clone.style.border = '1px solid rgba(255,255,255,0.8)';
  clone.style.backdropFilter = 'blur(12px)';
  if (customImageUrl) {
    clone.style.backgroundImage = `url("${customImageUrl}")`;
    clone.style.backgroundSize = 'contain';
    clone.style.backgroundPosition = 'center';
  } else {
    clone.style.backgroundImage = `url("${sheetUrl}")`;
    clone.style.backgroundSize = '500% 256.6%';
    clone.style.backgroundPosition = `${col * 25}% ${row === 0 ? 9.64 : 84.34}%`;
  }
  clone.style.backgroundRepeat = 'no-repeat';
  clone.style.boxShadow = '0 14px 32px rgba(22, 26, 28, 0.22)';
  document.body.appendChild(clone);

  const dx = tRect.left + tRect.width / 2 - (sRect.left + sRect.width / 2);
  const dy = tRect.top + tRect.height / 2 - (sRect.top + sRect.height * 0.35);

  const anim = clone.animate(
    [
      { transform: 'translate(0, 0) scale(1)', opacity: 0.96 },
      { transform: `translate(${dx * 0.45}px, ${dy * 0.25 - 42}px) scale(0.74)`, opacity: 0.9, offset: 0.45 },
      { transform: `translate(${dx}px, ${dy}px) scale(0.24)`, opacity: 0.1 },
    ],
    {
      duration: 620,
      easing: 'cubic-bezier(0.22, 1, 0.36, 1)',
      fill: 'forwards',
    }
  );
  anim.onfinish = () => clone.remove();
  anim.oncancel = () => clone.remove();
}
