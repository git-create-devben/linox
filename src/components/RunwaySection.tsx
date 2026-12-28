'use client';

import React, { useEffect, useRef } from 'react';
import { useStylingBag } from '@/context/StylingBagContext';
import type { RunwayLook, RunwayProduct, RunwayVariant } from '@/types/catalog';
import { DEFAULT_HOME_HERO, type HomeHeroConfig } from '@/types/homepage';
import { RUNWAY_INLINE_TOKENS, RUNWAY_SECTION_ID } from './runway/runway-constants';
import { RunwayLightbox } from './runway/RunwayLightbox';
import { RunwayLookPanel } from './runway/RunwayLookPanel';

interface Props {
  looks: RunwayLook[];
  products: Record<string, RunwayProduct>;
  heroConfig?: HomeHeroConfig;
}

interface BodyState {
  el: HTMLElement;
  a: number;
  w: number;
  x: number;
  g: number;
  v: number;
  goal: number;
  trip: boolean;
  from: number;
}

interface PickerElement extends HTMLElement {
  _card?: HTMLElement | null;
  _parent?: HTMLElement | null;
  _variants?: RunwayVariant[];
}

export function RunwaySection({ looks, products, heroConfig }: Props) {
  const hero = heroConfig ?? DEFAULT_HOME_HERO;
  const sectionRef = useRef<HTMLElement | null>(null);
  const { addItems } = useStylingBag();
  const addItemsRef = useRef(addItems);
  addItemsRef.current = addItems;

  useEffect(() => {
    const root = sectionRef.current;
    if (!root) return;

    const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));
    const wrapN = (v: number, mod: number) => ((v % mod) + mod) % mod;

    const stage = root.querySelector('[data-rw-stage]') as HTMLElement | null;
    const actors = root.querySelector('[data-rw-actors]') as HTMLElement | null;
    const heroes = Array.from(root.querySelectorAll('[data-rw-hero]')) as HTMLElement[];
    const ticks = Array.from(root.querySelectorAll('[data-rw-tick]')) as HTMLElement[];
    const panels = Array.from(root.querySelectorAll('[data-rw-panel]')) as HTMLElement[];
    const autoBtn = root.querySelector('[data-rw-auto]') as HTMLElement | null;
    const piecesEl = root.querySelector('[data-rw-pieces]') as HTMLElement | null;
    const liveEl = root.querySelector('[data-rw-live]') as HTMLElement | null;
    const lb = root.querySelector('[data-rw-lb]') as HTMLElement | null;
    const lbStage = root.querySelector('[data-rw-lb-stage]') as HTMLElement | null;
    const lbKicker = root.querySelector('[data-rw-lb-kicker]') as HTMLElement | null;
    const lbName = root.querySelector('[data-rw-lb-name]') as HTMLElement | null;
    const lbClose = root.querySelector('[data-rw-zoom-close]') as HTMLElement | null;
    const panelEl = root.querySelector('.rw__panel') as HTMLElement | null;
    let cursorEl = root.querySelector('[data-rw-cursor]') as HTMLElement | null;

    if (!stage || !actors || !lb || !lbStage) return;

    const n = heroes.length;
    const N = n * Math.ceil(8 / n);
    const K = 95;
    const C = 2 * Math.sqrt(K);
    const speed = Number(root.dataset.speed) || 5000;
    const msgChoose = root.dataset.msgChoose || 'Pick a size for: [items]';
    const msgError = root.dataset.msgError || 'Couldn’t add to bag. Please try again.';
    const msgSoldout = root.dataset.msgSoldout || 'Sold out';

    const reducedQuery = window.matchMedia('(prefers-reduced-motion: reduce)');
    const finePointer = window.matchMedia('(hover: hover) and (pointer: fine)');
    let reducedMotion = reducedQuery.matches;

    const origBodies = Array.from(actors.querySelectorAll('[data-rw-model]')) as HTMLElement[];
    const bodies: HTMLElement[] = [...origBodies];
    for (let i = n; i < N; i++) {
      const clone = origBodies[i % n].cloneNode(true) as HTMLElement;
      clone.setAttribute('data-rw-clone', '');
      clone.dataset.index = String(i % n);
      const img = clone.querySelector('img');
      if (img) img.setAttribute('loading', 'lazy');
      actors.appendChild(clone);
      bodies.push(clone);
    }

    const revealImage = (img: HTMLImageElement | null) => {
      if (!img || img.classList.contains('is-decoded')) return;
      const doDecode = () => {
        if (typeof img.decode === 'function') {
          img
            .decode()
            .then(() => img.classList.add('is-decoded'))
            .catch(() => {
              if (img.naturalWidth) img.classList.add('is-decoded');
            });
        } else if (img.naturalWidth) {
          img.classList.add('is-decoded');
        }
      };
      if (img.complete) doDecode();
      else img.addEventListener('load', doDecode, { once: true });
    };
    root.querySelectorAll('img[data-model-image]').forEach((img) => revealImage(img as HTMLImageElement));

    // Feet detection via 48px-wide offscreen canvas
    heroes.forEach((hero, lookIdx) => {
      const url = hero.dataset.probe;
      if (!url) return;
      const probeImg = new Image();
      probeImg.crossOrigin = 'anonymous';
      probeImg.onload = () => {
        try {
          const cw = 48;
          const ch = Math.max(1, Math.round((probeImg.naturalHeight / probeImg.naturalWidth) * cw));
          const canvas = document.createElement('canvas');
          canvas.width = cw;
          canvas.height = ch;
          const ctx = canvas.getContext('2d', { willReadFrequently: true });
          if (!ctx) return;
          ctx.drawImage(probeImg, 0, 0, cw, ch);
          const data = ctx.getImageData(0, 0, cw, ch).data;
          let lastRow = ch - 1;
          let found = false;
          for (let y = ch - 1; y >= 0; y--) {
            const rowOffset = y * cw * 4;
            for (let x = 0; x < cw; x++) {
              if (data[rowOffset + x * 4 + 3] > 40) {
                lastRow = y;
                found = true;
                break;
              }
            }
            if (found) break;
          }
          const foot = found ? clamp((ch - 1 - lastRow) / ch, 0, 0.4) : 0;
          const footStr = foot.toFixed(4);
          hero.style.setProperty('--rw-foot', footStr);
          bodies.forEach((b, bi) => {
            if (bi % n === lookIdx) b.style.setProperty('--rw-foot', footStr);
          });
        } catch {
          // ignore canvas taint errors
        }
      };
      probeImg.src = url;
    });

    if (!finePointer.matches && cursorEl) {
      cursorEl.style.display = 'none';
      cursorEl = null;
    } else if (cursorEl) {
      root.classList.add('rw--cursor');
    }

    const startOffset = reducedMotion ? 0 : 1.15;
    let index = 0;
    let target = 0;
    let cur = -startOffset;
    let vel = 0;
    let still = false;
    let isMobile = window.innerWidth <= 749;
    let mode = isMobile ? root.dataset.mstyle || 'classic' : root.dataset.style || 'ring';
    let W = 0;
    let H = 0;
    let unit = 200;
    let fs = mode === 'ring' ? 1.08 : 1;
    let latchedW = window.innerWidth;
    let latchedVH = window.innerHeight;

    const bodyState: BodyState[] = bodies.map((el, a) => ({
      el,
      a,
      w: 240,
      x: a + startOffset,
      g: a + startOffset,
      v: 0,
      goal: a,
      trip: false,
      from: a + startOffset,
    }));

    let visible = true;
    let revealed = false;
    let playing = false;
    let engaged = false;
    let panelHover = false;
    let zoomed = false;
    let dragging = false;
    let suppressedClickUntil = 0;
    let rafId = 0;
    let roRaf = 0;
    let lastFrameTime = 0;
    let autoTimer: ReturnType<typeof setTimeout> | undefined;
    let zoomCloseTimer: ReturnType<typeof setTimeout> | undefined;
    let resizeTimer: ReturnType<typeof setTimeout> | undefined;
    let wheelLockUntil = 0;
    let wheelAcc = 0;

    let cxPos = 0;
    let cyPos = 0;
    let txPos = 0;
    let tyPos = 0;
    let cursorOn = false;
    let cursorRaf = 0;

    let sheetHost: HTMLDivElement | null = null;
    let activeSheetPicker: PickerElement | null = null;

    const allPickers = Array.from(root.querySelectorAll('[data-rw-picker]')) as PickerElement[];
    allPickers.forEach((picker) => {
      const card = picker.closest('[data-rw-card]') as HTMLElement | null;
      picker._card = card;
      picker._parent = card;
      try {
        picker._variants = JSON.parse(picker.dataset.rwVariants || '[]');
      } catch {
        picker._variants = [];
      }
      syncPicker(picker, true);
    });

    function syncPicker(picker: PickerElement, isInitial: boolean) {
      const card = picker._card;
      if (!card) return;
      const variants = picker._variants || [];
      const checked = Array.from(
        picker.querySelectorAll('input[type="radio"]:checked')
      ) as HTMLInputElement[];
      const selectedOpts = checked.map((inp) => inp.value);

      const match = variants.find(
        (v) =>
          v.o.length === selectedOpts.length &&
          v.o.every((val, idx) => val === selectedOpts[idx])
      );

      const pills = Array.from(picker.querySelectorAll('.rw__pill'));
      pills.forEach((pill) => {
        const inp = pill.querySelector('input[type="radio"]') as HTMLInputElement | null;
        if (!inp) return;
        const optIdx = Number(inp.dataset.rwOption || 0);
        const avail = variants.some(
          (v) =>
            v.a &&
            v.o[optIdx] === inp.value &&
            selectedOpts.every((sv, si) => si === optIdx || v.o[si] === sv)
        );
        pill.classList.toggle('is-unavailable', !avail);
      });

      const confirmBtn = picker.querySelector('[data-rw-confirm]') as HTMLButtonElement | null;
      const confirmLbl = picker.querySelector('[data-rw-confirm-label]') as HTMLElement | null;
      if (match && match.a) {
        card.dataset.selected = String(match.id);
        if (confirmBtn) confirmBtn.disabled = false;
        if (confirmLbl) confirmLbl.textContent = confirmLbl.dataset.add || 'Add to bag';
      } else {
        delete card.dataset.selected;
        if (confirmBtn) confirmBtn.disabled = true;
        if (confirmLbl) confirmLbl.textContent = msgSoldout;
      }

      if (!isInitial) {
        card.dataset.touched = '1';
      }
    }

    const dockAllSheets = () => {
      if (activeSheetPicker) {
        closePicker(activeSheetPicker, false);
      }
      if (sheetHost) {
        sheetHost.remove();
        sheetHost = null;
      }
      root.classList.remove('rw--picking');
    };

    const ensureSheetHost = () => {
      if (sheetHost) return sheetHost;
      sheetHost = document.createElement('div');
      sheetHost.className = 'rw-sheet-host';
      const cs = getComputedStyle(root);
      const tokens = [
        '--rw-panel',
        '--rw-text',
        '--rw-muted',
        '--rw-line',
        '--rw-accent',
        '--rw-on-accent',
        '--rw-btn-bg',
        '--rw-btn-fg',
        '--rw-btn-radius',
        '--rw-pill-radius',
        '--rw-bar-r',
        '--rw-thumb-radius',
        '--rw-pt-size',
        '--rw-price',
        '--rw-opt',
        '--rw-ease',
        '--rw-ease-sheet',
        '--rw-ease-spring',
      ];
      for (const t of tokens) {
        const val = cs.getPropertyValue(t).trim();
        if (val) sheetHost.style.setProperty(t, val);
      }
      sheetHost.style.fontFamily = cs.fontFamily;
      sheetHost.style.color = cs.color;

      const scrim = document.createElement('button');
      scrim.type = 'button';
      scrim.className = 'rw__pick-scrim';
      scrim.setAttribute('data-rw-pick-close', '');
      scrim.tabIndex = -1;
      scrim.setAttribute('aria-hidden', 'true');
      sheetHost.appendChild(scrim);

      sheetHost.addEventListener('click', handleSectionClick);
      sheetHost.addEventListener('change', (e) => {
        const inp = (e.target as HTMLElement).closest('input[type="radio"]');
        if (!inp) return;
        engage();
        const picker = inp.closest('[data-rw-picker]') as PickerElement | null;
        if (picker) syncPicker(picker, false);
      });
      sheetHost.addEventListener('keydown', handleKeydown);

      document.body.appendChild(sheetHost);
      return sheetHost;
    };

    const openPicker = (card: HTMLElement, focusFirst: boolean) => {
      const picker = allPickers.find((p) => p._card === card);
      if (!picker) return;
      const addBtn = card.querySelector('[data-rw-add]') as HTMLElement | null;

      if (isMobile) {
        if (activeSheetPicker && activeSheetPicker !== picker) {
          closePicker(activeSheetPicker, false);
        }
        const host = ensureSheetHost();
        if (picker.parentElement !== host) {
          host.appendChild(picker);
        }
        picker.hidden = false;
        card.classList.add('is-picking');
        if (addBtn) addBtn.setAttribute('aria-expanded', 'true');
        activeSheetPicker = picker;
        root.classList.add('rw--picking');
        void host.offsetWidth;
        host.classList.add('is-open');
      } else {
        picker.hidden = false;
        card.classList.add('is-picking');
        if (addBtn) addBtn.setAttribute('aria-expanded', 'true');
      }

      if (focusFirst) {
        const checked = (picker.querySelector('input[type="radio"]:checked') ||
          picker.querySelector('input[type="radio"]')) as HTMLElement | null;
        checked?.focus({ preventScroll: true });
      }
    };

    const closePicker = (picker: PickerElement | null, returnFocus: boolean) => {
      if (!picker || picker.hidden) return;
      const card = picker._card;
      const addBtn = card?.querySelector('[data-rw-add]') as HTMLElement | null;
      picker.hidden = true;
      card?.classList.remove('is-picking');
      if (addBtn && !card?.classList.contains('is-added')) {
        addBtn.setAttribute('aria-expanded', 'false');
      }
      if (picker._parent && picker.parentElement !== picker._parent) {
        picker._parent.appendChild(picker);
      }
      if (activeSheetPicker === picker) {
        activeSheetPicker = null;
        sheetHost?.classList.remove('is-open');
        root.classList.remove('rw--picking');
      }
      if (returnFocus && addBtn) {
        addBtn.focus({ preventScroll: true });
      }
    };

    const measure = () => {
      const prevMobile = isMobile;
      isMobile = window.innerWidth <= 749;
      mode = isMobile ? root.dataset.mstyle || 'classic' : root.dataset.style || 'ring';

      if (prevMobile && !isMobile) {
        dockAllSheets();
      }

      let frameH: number;
      if (!isMobile) {
        let headerH = 0;
        document
          .querySelectorAll(
            '.shopify-section-group-header-group, #shopify-section-header, #shopify-section-announcement-bar'
          )
          .forEach((el) => {
            if (!el.contains(root) && (el as HTMLElement).offsetParent !== null) {
              headerH += el.getBoundingClientRect().height;
            }
          });
        frameH = Math.max(380, window.innerHeight - headerH);
      } else {
        const wChanged = window.innerWidth !== latchedW;
        const hDiff = Math.abs(window.innerHeight - latchedVH);
        if (wChanged || hDiff >= 160) {
          latchedW = window.innerWidth;
          latchedVH = window.innerHeight;
        }
        const pct = clamp(Number(root.dataset.mheightVh) || 109, 50, 120);
        frameH = latchedVH * (pct / 100);
      }
      root.style.setProperty('--rw-frame-h', `${Math.round(frameH)}px`);

      const rect = stage.getBoundingClientRect();
      W = rect.width;
      H = rect.height;

      fs = mode === 'ring' ? 1.08 : 1;
      root.style.setProperty('--rw-fs', String(fs));

      let modelH: number;
      if (mode === 'ring') {
        modelH = Math.max(200, Math.round((H - 34 - 18) / 1.08));
      } else {
        const padBottom = isMobile ? 24 : 36;
        modelH = Math.max(200, Math.round(H - padBottom - 18));
      }
      stage.style.setProperty('--rw-model-h', `${modelH}px`);

      const hx = mode === 'ring' ? 0.5 * W : isMobile ? 0.3 * W : 0.4 * W;
      const hy = mode === 'ring' ? 34 : isMobile ? 22 : 36;
      stage.style.setProperty('--rw-hx', `${hx}px`);
      stage.style.setProperty('--rw-hy', `${hy}px`);
      if (W > 0) {
        root.style.setProperty('--rw-ax', `${((hx / W) * 100).toFixed(2)}%`);
      }

      if (mode === 'ring') {
        unit = Math.max(isMobile ? 90 : 120, 0.3 * W);
      } else {
        unit = Math.max(90, W * 0.32 * 1.6);
      }

      bodyState.forEach((s) => {
        s.w = s.el.offsetWidth || Math.round(modelH * 0.5625);
      });

      if (zoomed) {
        const lbModel = lbStage.querySelector('.rw__lb-model') as HTMLElement | null;
        if (lbModel) {
          const sr = lbStage.getBoundingClientRect();
          const lh = Math.max(160, Math.min(sr.height, sr.width / 0.5625));
          lbModel.style.setProperty('--rw-model-h', `${lh}px`);
          const cimg = lbModel.querySelector('img');
          if (cimg) cimg.sizes = `${Math.round(lh * 0.5625)}px`;
        }
      }

      renderAll();
    };

    const setStill = (val: boolean) => {
      if (still === val) return;
      still = val;
      root.classList.toggle('rw--still', val);
    };

    const put = (
      s: BodyState,
      x: number,
      bottom: number,
      scale: number,
      opacity: number,
      z: number
    ) => {
      const halfW = (s.w * scale) / 2;
      let op = opacity;
      if (x + halfW < -4 || x - halfW > W + 4) {
        op = 0;
      }
      const el = s.el;
      el.style.transform = `translate3d(${x.toFixed(2)}px, ${(-bottom).toFixed(2)}px, 0) translateX(-50%) scale(${scale.toFixed(4)})`;
      el.style.opacity = op.toFixed(3);
      el.style.zIndex = String(z);
      el.style.visibility = op < 0.01 ? 'hidden' : 'visible';
      el.style.pointerEvents = op < 0.5 ? 'none' : 'auto';
    };

    const renderRing = () => {
      const cx = 0.5 * W;
      const R = (isMobile ? 0.72 : 0.62) * W;
      const P = (isMobile ? 1.9 : 1.65) * W;
      const floor = H - 34;
      const horizon = 0.36 * H;
      const step = (2 * Math.PI) / N;

      for (let a = 0; a < N; a++) {
        const s = bodyState[a];
        let phi = ((a - cur) * step) % (2 * Math.PI);
        if (phi <= -Math.PI) phi += 2 * Math.PI;
        if (phi > Math.PI) phi -= 2 * Math.PI;
        while (phi <= -Math.PI) phi += 2 * Math.PI;

        const z = R * (1 - Math.cos(phi));
        const persp = P / (P + z);
        const sl = Math.abs(phi) / step;
        const scale = persp * (1 + (fs - 1) * clamp(1 - sl, 0, 1));
        const x = cx + R * Math.sin(phi) * persp;
        const feet = horizon + (floor - horizon) * persp;
        const bottom = H - feet;
        let op = clamp((Math.cos(phi) + 0.55) / 0.3, 0, 1);
        if (still && sl < 0.02) op = 0;
        const zIdx = Math.round(scale * 1000);
        put(s, x, bottom, scale, op, zIdx);
      }
    };

    const renderClassic = () => {
      const ax = isMobile ? 0.3 : 0.4;
      const ay = isMobile ? 22 : 36;
      const sx = isMobile ? 0.32 : 0.125;
      const sy = isMobile ? 22 : 58;
      const sr = 0.76;
      const ex = isMobile ? 0.55 : 0.38;
      const d = isMobile ? 4 : 5;

      for (let a = 0; a < N; a++) {
        const s = bodyState[a];
        let k = s.x;
        let e = -1;

        if (s.trip) {
          const denom = Math.abs(s.goal - s.from);
          const u = denom > 0.0001 ? clamp(Math.abs(s.x - s.from) / denom, 0, 1) : 1;
          if (s.goal > s.from) {
            if (u < 0.5) e = 2 * u * 1.4;
            else k = s.goal + 2 * (1 - u);
          } else {
            if (u < 0.5) k = s.from + 2 * u;
            else e = 2 * (1 - u) * 1.4;
          }
        } else if (k < 0) {
          e = Math.min(-k, 1.4);
        }

        if (e >= 0) {
          const x = W * (ax - ex * e);
          const bottom = ay - 22 * e;
          const scale = 1 + 0.14 * e;
          const op = Math.max(0, 1 - 1.05 * e);
          put(s, x, bottom, scale, op, 1100);
        } else {
          const x = W * (ax + sx * k);
          const bottom = ay + sy * k;
          const scale = Math.pow(sr, k);
          let op = k <= d - 1 ? 1 - 0.13 * k : Math.max(0, 0.61 * (d - k));
          if (still && Math.abs(k) < 0.02) op = 0;
          const zIdx = 1000 - Math.round(10 * k);
          put(s, x, bottom, scale, op, zIdx);
        }
      }
    };

    const renderAll = () => {
      if (!W || !H) return;
      if (mode === 'ring') renderRing();
      else renderClassic();
    };

    const stepPhysics = (dt: number) => {
      if (mode === 'ring') {
        if (dragging) {
          cur = target;
          vel = 0;
          setStill(false);
          return true;
        }
        if (reducedMotion) {
          cur = target;
          vel = 0;
          setStill(true);
          return false;
        }
        const h = dt / 3;
        for (let i = 0; i < 3; i++) {
          const acc = -K * (cur - target) - C * vel;
          vel += acc * h;
          cur += vel * h;
        }
        if (Math.abs(cur - target) <= 0.0005 && Math.abs(vel) <= 0.0005) {
          cur = target;
          vel = 0;
          setStill(true);
          return false;
        }
        setStill(false);
        return true;
      } else {
        let moving = dragging;
        for (let a = 0; a < N; a++) {
          const s = bodyState[a];
          const goal = wrapN(a - target, N);
          if (Math.abs(goal - s.goal) > N / 2) {
            s.trip = true;
            s.from = s.x;
          }
          s.goal = goal;

          if (reducedMotion && !dragging) {
            s.x = goal;
            s.g = goal;
            s.v = 0;
            s.trip = false;
            continue;
          }

          const tau = dragging ? 0.016 : s.trip ? 0.1 : 0.03 + 0.04 * Math.min(goal, 4);
          s.g += (goal - s.g) * (1 - Math.exp(-dt / tau));
          const h = dt / 3;
          for (let i = 0; i < 3; i++) {
            const acc = -K * (s.x - s.g) - C * s.v;
            s.v += acc * h;
            s.x += s.v * h;
          }
          if (s.trip && Math.abs(s.x - goal) < 0.02) {
            s.trip = false;
          }
          if (
            s.trip ||
            Math.abs(s.x - goal) > 0.0006 ||
            Math.abs(s.g - goal) > 0.0006 ||
            Math.abs(s.v) > 0.0006
          ) {
            moving = true;
          } else {
            s.x = goal;
            s.g = goal;
            s.v = 0;
          }
        }
        setStill(!moving);
        return moving;
      }
    };

    const tickLoop = (now: number) => {
      rafId = 0;
      if (!visible || document.hidden) return;
      const dt = lastFrameTime ? Math.min(0.034, (now - lastFrameTime) / 1000) : 1 / 60;
      lastFrameTime = now;
      const needsMore = stepPhysics(dt);
      renderAll();
      if (needsMore || dragging) {
        rafId = requestAnimationFrame(tickLoop);
      } else {
        lastFrameTime = 0;
      }
    };

    const kick = () => {
      if (!visible || document.hidden) return;
      if (!rafId) {
        lastFrameTime = 0;
        rafId = requestAnimationFrame(tickLoop);
      }
    };

    const clearHot = () => {
      root.querySelectorAll('.is-hot').forEach((el) => el.classList.remove('is-hot'));
    };

    const hot = (pinNum: number, scroll: boolean) => {
      clearHot();
      const pinContainer = zoomed ? lbStage : heroes[index];
      const pin = pinContainer?.querySelector(`[data-rw-pin="${pinNum}"]`);
      const activePanel = panels[index];
      const card = activePanel?.querySelector(`[data-rw-card="${pinNum}"]`) as HTMLElement | null;
      pin?.classList.add('is-hot');
      card?.classList.add('is-hot');

      if (scroll && card && activePanel) {
        const list = activePanel.querySelector('.rw__items') as HTMLElement | null;
        const behavior: ScrollBehavior = reducedMotion ? 'auto' : 'smooth';
        if (list && list.scrollWidth > list.clientWidth + 2) {
          const cr = card.getBoundingClientRect();
          const lr = list.getBoundingClientRect();
          list.scrollBy({ left: cr.left - lr.left - 20, behavior });
        } else if (list && list.scrollHeight > list.clientHeight + 2) {
          list.scrollTo({ top: card.offsetTop - list.offsetTop - 12, behavior });
        } else {
          const cr = card.getBoundingClientRect();
          if (cr.top < 0 || cr.bottom > window.innerHeight - 140) {
            window.scrollBy({ top: cr.top - 0.3 * window.innerHeight, behavior });
          }
        }
      }
    };

    const getBodyRank = (a: number) => {
      const base = wrapN(Math.round(target), N);
      if (mode === 'ring') {
        let k = wrapN(a - base, N);
        if (k > N / 2) k -= N;
        return k;
      }
      return wrapN(a - base, N);
    };

    const updateBodyA11y = () => {
      const maxRank = mode === 'ring' ? 2 : 3;
      bodyState.forEach((s) => {
        const k = getBodyRank(s.a);
        const hit = s.el.querySelector('.rw__hit') as HTMLElement | null;
        const accessible = k !== 0 && Math.abs(k) <= maxRank;
        if (accessible) {
          s.el.removeAttribute('aria-hidden');
          if (hit) hit.tabIndex = 0;
        } else {
          s.el.setAttribute('aria-hidden', 'true');
          if (hit) hit.tabIndex = -1;
        }
      });
    };

    const restartAuto = () => {
      clearTimeout(autoTimer);
      ticks.forEach((t) => t.classList.remove('is-run'));
      if (!playing) return;
      const activeTick = ticks[index];
      if (activeTick) {
        void activeTick.offsetWidth;
        activeTick.classList.add('is-run');
      }
      autoTimer = setTimeout(() => {
        if (
          playing &&
          visible &&
          !dragging &&
          !document.hidden &&
          !panelHover &&
          !zoomed &&
          !engaged
        ) {
          next();
        } else {
          restartAuto();
        }
      }, speed);
    };

    const play = (val: boolean) => {
      playing = !!val;
      autoBtn?.classList.toggle('is-playing', playing);
      autoBtn?.setAttribute('aria-pressed', playing ? 'true' : 'false');
      restartAuto();
    };

    const engage = () => {
      if (engaged) return;
      engaged = true;
      play(false);
    };

    const triggerSweep = () => {
      if (reducedMotion) return;
      stage.classList.remove('is-sweep');
      void stage.offsetWidth;
      stage.classList.add('is-sweep');
    };

    const setIndex = (nextIdx: number, silent: boolean) => {
      const prevIdx = index;
      index = wrapN(nextIdx, n);
      kick();
      updateBodyA11y();

      if (silent) {
        root.style.setProperty('--rw-progress', ((index + 1) / n).toFixed(3));
        restartAuto();
        return;
      }

      if (zoomed) closeZoom();
      if (isMobile && activeSheetPicker) closePicker(activeSheetPicker, false);

      root.style.setProperty('--rw-progress', ((index + 1) / n).toFixed(3));

      heroes.forEach((h, hi) => {
        h.classList.toggle('is-on', hi === index);
        h.classList.toggle('was', hi === prevIdx && hi !== index);
        h.setAttribute('aria-hidden', hi === index ? 'false' : 'true');
        const zBtn = h.querySelector('[data-rw-zoom]') as HTMLElement | null;
        if (zBtn) zBtn.tabIndex = hi === index ? 0 : -1;
        h.querySelectorAll<HTMLElement>('[data-rw-pin]').forEach((pin) => {
          pin.tabIndex = hi === index ? 0 : -1;
        });
      });

      triggerSweep();

      const lookName = heroes[index]?.dataset.name || '';
      if (liveEl) liveEl.textContent = `Look ${index + 1}: ${lookName}`;

      ticks.forEach((t, ti) => {
        t.setAttribute('aria-current', ti === index ? 'true' : 'false');
        t.classList.toggle('is-past', ti < index);
      });

      panels.forEach((p, pi) => {
        p.hidden = pi !== index;
        p.classList.remove('is-in');
      });
      const activePanel = panels[index];
      if (activePanel) {
        void activePanel.offsetWidth;
        activePanel.classList.add('is-in');
        const tmpl = activePanel.querySelector('[data-rw-pieces-text]');
        if (piecesEl && tmpl) {
          piecesEl.textContent = tmpl.textContent;
          piecesEl.classList.remove('is-swap');
          void piecesEl.offsetWidth;
          piecesEl.classList.add('is-swap');
        }
        const mhead = activePanel.querySelector('.rw__mhead');
        if (mhead) {
          mhead.classList.remove('is-swap');
          void (mhead as HTMLElement).offsetWidth;
          mhead.classList.add('is-swap');
        }
      }

      clearHot();
      restartAuto();
    };

    const moveTo = (T: number) => {
      target = T;
      setStill(false);
      const nextI = wrapN(Math.round(T), n);
      setIndex(nextI, false);
    };

    const next = () => moveTo(Math.round(target) + 1);
    const prev = () => moveTo(Math.round(target) - 1);
    const go = (i: number) => {
      let d = wrapN(i - index, n);
      if (d > n / 2) d -= n;
      moveTo(Math.round(target) + d);
    };

    const openZoom = () => {
      if (zoomed) return;
      engage();
      clearHot();
      clearTimeout(zoomCloseTimer);

      const hero = heroes[index];
      if (!hero) return;
      const heroMorph = hero.querySelector('.rw__morph');
      const heroShadow = heroMorph?.querySelector('.rw__shadow');
      const heroFigure = heroMorph?.querySelector('.rw__figure') as HTMLElement | null;
      if (!heroFigure) return;

      lbStage.innerHTML = '';
      const lbModel = document.createElement('div');
      lbModel.className = 'rw__lb-model';
      if (heroShadow) lbModel.appendChild(heroShadow.cloneNode(true));
      const figClone = heroFigure.cloneNode(true) as HTMLElement;
      figClone.querySelector('.rw__zoom')?.remove();

      const footVal = hero.style.getPropertyValue('--rw-foot');
      if (footVal) lbModel.style.setProperty('--rw-foot', footVal);

      figClone.querySelectorAll('.rw__pin').forEach((pin) => {
        (pin as HTMLElement).tabIndex = 0;
      });
      const cloneImg = figClone.querySelector('img');
      if (cloneImg) {
        cloneImg.setAttribute('loading', 'eager');
        revealImage(cloneImg);
      }
      lbModel.appendChild(figClone);

      if (lbKicker) {
        const word = lb.dataset.word || 'Look';
        lbKicker.textContent = `${word} ${String(index + 1).padStart(2, '0')}`;
      }
      if (lbName) {
        lbName.textContent = hero.dataset.name || '';
      }

      const sr = lbStage.getBoundingClientRect();
      const lh = Math.max(160, Math.min(sr.height || 500, (sr.width || 400) / 0.5625));
      lbModel.style.setProperty('--rw-model-h', `${lh}px`);
      if (cloneImg) cloneImg.sizes = `${Math.round(lh * 0.5625)}px`;

      lbStage.appendChild(lbModel);

      if (!reducedMotion) {
        const a = heroFigure.getBoundingClientRect();
        const b = figClone.getBoundingClientRect();
        if (a.height > 0 && b.height > 0) {
          lbModel.style.transition = 'none';
          lbModel.style.transformOrigin = '0 100%';
          lbModel.style.transform = `translate3d(${a.left - b.left}px, ${a.bottom - b.bottom}px, 0) scale(${a.height / b.height})`;
          void lbModel.offsetWidth;
        }
      }

      root.classList.add('rw--zoom');
      lb.setAttribute('aria-hidden', 'false');
      zoomed = true;

      if (!reducedMotion) {
        lbModel.style.transition = '';
        lbModel.style.transform = '';
      }

      lbClose?.focus({ preventScroll: true });
    };

    const closeZoom = () => {
      if (!zoomed) return;
      zoomed = false;
      const focusInside = lb.contains(document.activeElement);

      const lbModel = lbStage.querySelector('.rw__lb-model') as HTMLElement | null;
      const figClone = lbModel?.querySelector('.rw__figure') as HTMLElement | null;
      const heroFigure = heroes[index]?.querySelector('.rw__figure') as HTMLElement | null;

      if (!reducedMotion && lbModel && figClone && heroFigure) {
        const prevTrans = lbModel.style.transform;
        lbModel.style.transition = 'none';
        lbModel.style.transform = '';
        const b = figClone.getBoundingClientRect();
        const a = heroFigure.getBoundingClientRect();
        lbModel.style.transform = prevTrans;
        void lbModel.offsetWidth;
        lbModel.style.transition = '';
        if (a.height > 0 && b.height > 0) {
          lbModel.style.transformOrigin = '0 100%';
          lbModel.style.transform = `translate3d(${a.left - b.left}px, ${a.bottom - b.bottom}px, 0) scale(${a.height / b.height})`;
        }
      }

      root.classList.remove('rw--zoom');
      lb.setAttribute('aria-hidden', 'true');

      if (focusInside) stage.focus({ preventScroll: true });

      clearTimeout(zoomCloseTimer);
      zoomCloseTimer = setTimeout(() => {
        if (!zoomed) lbStage.innerHTML = '';
      }, reducedMotion ? 0 : 950);
    };

    const checkPanelComplete = (panel: HTMLElement) => {
      // Sold-out pieces can never be added, so the look is complete without them.
      const cards = Array.from(panel.querySelectorAll('[data-rw-card]:not([data-rw-soldout])'));
      if (cards.length >= 2 && cards.every((c) => c.classList.contains('is-added'))) {
        panel.classList.add('is-complete');
        const msgEl = panel.querySelector('[data-rw-msg]') as HTMLElement | null;
        if (msgEl) {
          msgEl.textContent = '';
          msgEl.hidden = true;
        }
      }
    };

    const markCardAdded = (card: HTMLElement) => {
      card.classList.remove('is-loading');
      card.classList.add('is-added');
      const addBtn = card.querySelector('[data-rw-add]') as HTMLElement | null;
      if (addBtn) {
        addBtn.setAttribute('aria-label', addBtn.dataset.addedLabel || 'Added to bag');
        addBtn.removeAttribute('aria-expanded');
      }
      const picker = allPickers.find((p) => p._card === card) || null;
      if (picker) closePicker(picker, false);
      if (isMobile && !reducedMotion && typeof navigator.vibrate === 'function') {
        try {
          navigator.vibrate(12);
        } catch {
          // ignore
        }
      }
    };

    const addSingleCard = (card: HTMLElement) => {
      if (!card || card.classList.contains('is-added') || card.classList.contains('is-loading')) return;
      const variantId = Number(card.dataset.selected);
      if (!Number.isSafeInteger(variantId)) return;
      card.dataset.touched = '1';
      const panel = card.closest('[data-rw-panel]') as HTMLElement | null;
      const msgEl = panel?.querySelector('[data-rw-msg]') as HTMLElement | null;
      if (msgEl) {
        msgEl.textContent = '';
        msgEl.hidden = true;
      }
      card.classList.add('is-loading');
      addItemsRef
        .current([{ id: variantId, quantity: 1 }])
        .then(() => {
          markCardAdded(card);
          if (panel) checkPanelComplete(panel);
        })
        .catch(() => {
          card.classList.remove('is-loading');
          if (msgEl) {
            msgEl.textContent = msgError;
            msgEl.hidden = false;
          }
        });
    };

    const addFullLook = (panel: HTMLElement | null) => {
      if (!panel || panel.classList.contains('is-complete')) return;
      const cta = panel.querySelector('[data-rw-all]') as HTMLElement | null;
      if (!cta || cta.classList.contains('is-loading')) return;

      const msgEl = panel.querySelector('[data-rw-msg]') as HTMLElement | null;
      if (msgEl) {
        msgEl.textContent = '';
        msgEl.hidden = true;
      }

      const cards = Array.from(panel.querySelectorAll('[data-rw-card]:not([data-rw-soldout])')).filter(
        (c) => !c.classList.contains('is-added')
      ) as HTMLElement[];

      const ready: { card: HTMLElement; id: number }[] = [];
      const pending: HTMLElement[] = [];
      for (const card of cards) {
        const picker = allPickers.find((p) => p._card === card);
        const confirmBtn = picker?.querySelector('[data-rw-confirm]') as HTMLButtonElement | null;
        const isSoldOut = confirmBtn?.disabled && !card.dataset.selected;
        if (isSoldOut) continue;

        if (card.dataset.touched === '1' && card.dataset.selected) {
          ready.push({ card, id: Number(card.dataset.selected) });
        } else {
          pending.push(card);
        }
      }

      const showPending = () => {
        if (pending.length === 0) return;
        if (isMobile) {
          openPicker(pending[0], false);
        } else {
          pending.forEach((c) => openPicker(c, false));
        }
        const first = pending[0];
        const list = panel.querySelector('.rw__items') as HTMLElement | null;
        const behavior: ScrollBehavior = reducedMotion ? 'auto' : 'smooth';
        if (list && list.scrollWidth > list.clientWidth + 2) {
          const cr = first.getBoundingClientRect();
          const lr = list.getBoundingClientRect();
          list.scrollBy({ left: cr.left - lr.left - 20, behavior });
        } else if (list && list.scrollHeight > list.clientHeight + 2) {
          list.scrollTo({ top: first.offsetTop - list.offsetTop - 12, behavior });
        }
        if (msgEl) {
          const names = pending
            .map((c) => c.dataset.title || '')
            .filter(Boolean)
            .join(', ');
          msgEl.textContent = msgChoose.replace('[items]', names);
          msgEl.hidden = false;
        }
      };

      if (ready.length > 0) {
        cta.classList.add('is-loading');
        ready.forEach((r) => r.card.classList.add('is-loading'));
        addItemsRef
          .current(ready.map((r) => ({ id: r.id, quantity: 1 })))
          .then(() => {
            cta.classList.remove('is-loading');
            ready.forEach((r) => markCardAdded(r.card));
            checkPanelComplete(panel);
            showPending();
          })
          .catch(() => {
            cta.classList.remove('is-loading');
            ready.forEach((r) => r.card.classList.remove('is-loading'));
            if (msgEl) {
              msgEl.textContent = msgError;
              msgEl.hidden = false;
            }
          });
      } else {
        showPending();
      }
    };

    function handleSectionClick(e: Event) {
      const t = e.target as HTMLElement;
      if (performance.now() < suppressedClickUntil && t.closest('[data-rw-stage]')) {
        e.preventDefault();
        e.stopPropagation();
        return;
      }

      const pickClose = t.closest('[data-rw-pick-close]');
      if (pickClose) {
        const picker = (pickClose.closest('[data-rw-picker]') as PickerElement | null) || activeSheetPicker;
        closePicker(picker, true);
        return;
      }

      if (t.closest('[data-rw-zoom-close]')) {
        closeZoom();
        return;
      }

      if (zoomed && (t === lb || t === lbStage)) {
        closeZoom();
        return;
      }

      if (t.closest('[data-rw-zoom]')) {
        openZoom();
        return;
      }

      if (t.closest('[data-rw-next]')) {
        next();
        return;
      }

      if (t.closest('[data-rw-prev]')) {
        prev();
        return;
      }

      const tickBtn = t.closest('[data-rw-tick]') as HTMLElement | null;
      if (tickBtn) {
        go(Number(tickBtn.dataset.rwTick));
        return;
      }

      if (t.closest('[data-rw-auto]')) {
        if (!playing) {
          engaged = false;
          play(true);
        } else {
          play(false);
        }
        return;
      }

      const pinBtn = t.closest('[data-rw-pin]') as HTMLElement | null;
      if (pinBtn) {
        engage();
        hot(Number(pinBtn.dataset.rwPin), true);
        return;
      }

      const goBtn = t.closest('[data-rw-go]');
      if (goBtn) {
        const bodyEl = goBtn.closest('[data-rw-model]') as HTMLElement | null;
        const bodyIdx = bodyEl ? bodies.indexOf(bodyEl) : -1;
        if (bodyIdx !== -1) {
          const k = getBodyRank(bodyIdx);
          if (k !== 0 && Math.abs(k) < 6) moveTo(Math.round(target) + k);
          else if (k === 0) openZoom();
        }
        return;
      }

      const confirmBtn = t.closest('[data-rw-confirm]');
      if (confirmBtn) {
        const picker = confirmBtn.closest('[data-rw-picker]') as PickerElement | null;
        if (picker?._card) addSingleCard(picker._card);
        return;
      }

      const addBtn = t.closest('[data-rw-add]');
      if (addBtn) {
        const card = addBtn.closest('[data-rw-card]') as HTMLElement | null;
        if (
          !card ||
          card.hasAttribute('data-rw-soldout') ||
          card.classList.contains('is-added') ||
          card.classList.contains('is-loading')
        )
          return;
        const picker = allPickers.find((p) => p._card === card);
        if (picker) {
          if (picker.hidden) openPicker(card, true);
          else closePicker(picker, true);
        }
        return;
      }

      const allBtn = t.closest('[data-rw-all]');
      if (allBtn) {
        const panel = allBtn.closest('[data-rw-panel]') as HTMLElement | null;
        addFullLook(panel);
      }
    }

    const onStageCaptureClick = (e: Event) => {
      if (performance.now() < suppressedClickUntil) {
        e.preventDefault();
        e.stopPropagation();
      }
    };

    const onPanelClick = (e: Event) => {
      if ((e.target as HTMLElement).closest('button, a, input, select, label')) {
        engage();
      }
    };

    const onPanelChange = (e: Event) => {
      engage();
      const inp = (e.target as HTMLElement).closest('input[type="radio"]');
      if (!inp) return;
      const picker = inp.closest('[data-rw-picker]') as PickerElement | null;
      if (picker) syncPicker(picker, false);
    };

    const onPanelEnter = (e: PointerEvent) => {
      if (e.pointerType === 'mouse') panelHover = true;
    };

    const onPanelLeave = (e: PointerEvent) => {
      if (e.pointerType === 'mouse') {
        panelHover = false;
        if (playing) restartAuto();
      }
    };

    const onPanelOver = (e: PointerEvent) => {
      if (e.pointerType !== 'mouse') return;
      const card = (e.target as HTMLElement).closest('[data-rw-card]') as HTMLElement | null;
      if (card) hot(Number(card.dataset.rwCard), false);
    };

    const onPanelOut = (e: PointerEvent) => {
      if (e.pointerType !== 'mouse') return;
      const card = (e.target as HTMLElement).closest('[data-rw-card]');
      if (card && (!e.relatedTarget || !card.contains(e.relatedTarget as Node))) {
        clearHot();
      }
    };

    let activePid: number | null = null;
    let startX = 0;
    let startY = 0;
    let dragStartT = 0;
    let abandoned = false;
    let samples: { x: number; time: number }[] = [];

    const onPointerDown = (e: PointerEvent) => {
      if (e.pointerType === 'mouse' && e.button !== 0) return;
      if (zoomed) return;
      activePid = e.pointerId;
      startX = e.clientX;
      startY = e.clientY;
      dragStartT = target;
      abandoned = false;
      dragging = false;
      samples = [{ x: e.clientX, time: performance.now() }];
    };

    const finishDrag = (e: PointerEvent) => {
      if (activePid === null || e.pointerId !== activePid) return;
      const wasDragging = dragging;
      activePid = null;
      dragging = false;
      root.classList.remove('is-dragging');
      if (!wasDragging) return;

      suppressedClickUntil = performance.now() + 60;
      const dx = e.clientX - startX;
      let vx = 0;
      if (samples.length >= 2) {
        const first = samples[0];
        const last = samples[samples.length - 1];
        const dtMs = last.time - first.time;
        if (dtMs > 0) vx = (last.x - first.x) / dtMs;
      }
      const sign = -1;
      const from = Math.round(dragStartT);

      if (isMobile) {
        if (Math.abs(dx) > 30 || Math.abs(vx) > 0.3) {
          moveTo(from + sign * (dx > 0 ? 1 : -1));
        } else {
          moveTo(from);
        }
      } else {
        let i = Math.round(target + (sign * vx * 160) / unit);
        if (i === from && Math.abs(vx) > 0.3) {
          i = from + sign * (vx > 0 ? 1 : -1);
        }
        i = clamp(i, from - 2, from + 2);
        moveTo(i);
      }
    };

    const onPointerMove = (e: PointerEvent) => {
      if (activePid === null || e.pointerId !== activePid) return;
      if (e.pointerType === 'mouse' && (e.buttons & 1) === 0) {
        finishDrag(e);
        return;
      }
      if (abandoned) return;
      const dx = e.clientX - startX;
      const dy = e.clientY - startY;

      if (!dragging) {
        if (Math.abs(dy) > 10 && Math.abs(dy) >= Math.abs(dx)) {
          abandoned = true;
          activePid = null;
          return;
        }
        if (Math.abs(dx) > 8 && Math.abs(dx) > 1.2 * Math.abs(dy)) {
          dragging = true;
          root.classList.add('is-dragging');
          try {
            stage.setPointerCapture(activePid);
          } catch {
            // ignore
          }
        } else {
          return;
        }
      }

      const now = performance.now();
      samples.push({ x: e.clientX, time: now });
      if (samples.length > 6) samples.shift();

      target = dragStartT - dx / unit;
      kick();
    };

    const onWheel = (e: WheelEvent) => {
      if (zoomed) return;
      if (Math.abs(e.deltaX) > Math.abs(e.deltaY)) {
        e.preventDefault();
        const now = performance.now();
        if (now < wheelLockUntil) return;
        wheelAcc += e.deltaX;
        if (Math.abs(wheelAcc) > 45) {
          if (wheelAcc > 0) next();
          else prev();
          wheelAcc = 0;
          wheelLockUntil = now + 520;
        }
      }
    };

    const stepCursor = () => {
      cursorRaf = 0;
      if (!cursorEl || !cursorOn) return;
      const factor = reducedMotion ? 1 : 0.18;
      cxPos += (txPos - cxPos) * factor;
      cyPos += (tyPos - cyPos) * factor;
      cursorEl.style.transform = `translate3d(${cxPos.toFixed(2)}px, ${cyPos.toFixed(2)}px, 0)`;
      if (Math.abs(txPos - cxPos) >= 0.2 || Math.abs(tyPos - cyPos) >= 0.2) {
        cursorRaf = requestAnimationFrame(stepCursor);
      } else {
        cxPos = txPos;
        cyPos = tyPos;
        cursorEl.style.transform = `translate3d(${cxPos.toFixed(2)}px, ${cyPos.toFixed(2)}px, 0)`;
      }
    };

    const onCursorMove = (e: PointerEvent) => {
      if (!cursorEl || e.pointerType !== 'mouse') return;
      const sr = stage.getBoundingClientRect();
      txPos = e.clientX - sr.left;
      tyPos = e.clientY - sr.top;
      if (!cursorOn) {
        cursorOn = true;
        cxPos = txPos;
        cyPos = tyPos;
        cursorEl.style.transform = `translate3d(${cxPos.toFixed(2)}px, ${cyPos.toFixed(2)}px, 0)`;
        cursorEl.classList.add('is-on');
      } else if (!cursorRaf) {
        cursorRaf = requestAnimationFrame(stepCursor);
      }
      const t = e.target as HTMLElement;
      const overLink = !dragging && !!t.closest('.rw__pin, .rw__hit');
      const overView = !dragging && !!t.closest('.rw__hero.is-on .rw__zoom');
      cursorEl.classList.toggle('is-link', overLink);
      cursorEl.classList.toggle('is-view', overView);
    };

    const onCursorLeave = () => {
      if (!cursorEl) return;
      cursorOn = false;
      if (cursorRaf) {
        cancelAnimationFrame(cursorRaf);
        cursorRaf = 0;
      }
      cursorEl.classList.remove('is-on', 'is-link', 'is-view');
    };

    function handleKeydown(e: KeyboardEvent) {
      if (e.key === 'Escape') {
        if (activeSheetPicker) {
          e.preventDefault();
          closePicker(activeSheetPicker, true);
          return;
        }
        if (zoomed) {
          e.preventDefault();
          closeZoom();
          return;
        }
      }
      if (document.activeElement === stage) {
        if (e.key === 'ArrowRight') {
          e.preventDefault();
          next();
        } else if (e.key === 'ArrowLeft') {
          e.preventDefault();
          prev();
        }
      }
    }

    root.addEventListener('click', handleSectionClick);
    stage.addEventListener('click', onStageCaptureClick, true);
    panelEl?.addEventListener('click', onPanelClick);
    panelEl?.addEventListener('change', onPanelChange);
    panelEl?.addEventListener('pointerenter', onPanelEnter);
    panelEl?.addEventListener('pointerleave', onPanelLeave);
    panelEl?.addEventListener('pointerover', onPanelOver);
    panelEl?.addEventListener('pointerout', onPanelOut);
    stage.addEventListener('pointerdown', onPointerDown);
    stage.addEventListener('pointermove', onPointerMove);
    stage.addEventListener('pointerup', finishDrag);
    stage.addEventListener('pointercancel', finishDrag);
    stage.addEventListener('wheel', onWheel, { passive: false });
    if (cursorEl) {
      stage.addEventListener('pointermove', onCursorMove);
      stage.addEventListener('pointerleave', onCursorLeave);
    }
    root.addEventListener('keydown', handleKeydown);

    const visObs = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          visible = entry.isIntersecting;
          if (visible) kick();
          else if (rafId) {
            cancelAnimationFrame(rafId);
            rafId = 0;
          }
        }
      },
      { threshold: 0 }
    );
    visObs.observe(root);

    root.classList.add('rw--js');
    let revObs: IntersectionObserver | null = null;
    if (reducedMotion) {
      revealed = true;
      root.classList.add('is-revealed');
    } else {
      revObs = new IntersectionObserver(
        (entries) => {
          for (const entry of entries) {
            if (entry.isIntersecting && !revealed) {
              revealed = true;
              revObs?.disconnect();
              requestAnimationFrame(() => {
                requestAnimationFrame(() => {
                  root.classList.add('is-revealed');
                });
              });
            }
          }
        },
        { threshold: 0, rootMargin: '0px 0px -22% 0px' }
      );
      revObs.observe(root);
    }

    const resizeObs = new ResizeObserver(() => {
      cancelAnimationFrame(roRaf);
      roRaf = requestAnimationFrame(measure);
    });
    resizeObs.observe(stage);

    const onResize = () => {
      clearTimeout(resizeTimer);
      resizeTimer = setTimeout(measure, 120);
    };
    window.addEventListener('resize', onResize);

    const onVisChange = () => {
      if (document.hidden) {
        if (rafId) {
          cancelAnimationFrame(rafId);
          rafId = 0;
        }
      } else {
        kick();
        if (playing) restartAuto();
      }
    };
    document.addEventListener('visibilitychange', onVisChange);

    const onReducedChange = () => {
      reducedMotion = reducedQuery.matches;
    };
    reducedQuery.addEventListener?.('change', onReducedChange);

    measure();
    setIndex(0, true);
    kick();
    if (root.dataset.autoplay === 'true' && !reducedMotion) {
      play(true);
    }

    return () => {
      cancelAnimationFrame(rafId);
      cancelAnimationFrame(roRaf);
      cancelAnimationFrame(cursorRaf);
      clearTimeout(autoTimer);
      clearTimeout(zoomCloseTimer);
      clearTimeout(resizeTimer);
      visObs.disconnect();
      revObs?.disconnect();
      resizeObs.disconnect();
      window.removeEventListener('resize', onResize);
      document.removeEventListener('visibilitychange', onVisChange);
      reducedQuery.removeEventListener?.('change', onReducedChange);
      root.removeEventListener('click', handleSectionClick);
      stage.removeEventListener('click', onStageCaptureClick, true);
      panelEl?.removeEventListener('click', onPanelClick);
      panelEl?.removeEventListener('change', onPanelChange);
      panelEl?.removeEventListener('pointerenter', onPanelEnter);
      panelEl?.removeEventListener('pointerleave', onPanelLeave);
      panelEl?.removeEventListener('pointerover', onPanelOver);
      panelEl?.removeEventListener('pointerout', onPanelOut);
      stage.removeEventListener('pointerdown', onPointerDown);
      stage.removeEventListener('pointermove', onPointerMove);
      stage.removeEventListener('pointerup', finishDrag);
      stage.removeEventListener('pointercancel', finishDrag);
      stage.removeEventListener('wheel', onWheel);
      if (cursorEl) {
        stage.removeEventListener('pointermove', onCursorMove);
        stage.removeEventListener('pointerleave', onCursorLeave);
      }
      root.removeEventListener('keydown', handleKeydown);
      dockAllSheets();
      actors.querySelectorAll('[data-rw-clone]').forEach((el) => el.remove());
      lbStage.innerHTML = '';
      root.classList.remove('rw--js', 'is-revealed', 'rw--zoom', 'rw--still', 'rw--cursor', 'is-dragging');
    };
  }, [looks, hero.autoplay, hero.autoplaySpeedMs]);

  return (
    <runway-section
      ref={sectionRef}
      id={RUNWAY_SECTION_ID}
      className="rw rw--add-icon rw--popup rw--list"
      data-feel="balanced"
      data-style="ring"
      data-mstyle="classic"
      data-fit="true"
      data-height-mode="original"
      data-height-vh="100"
      data-mheight-mode="custom"
      data-mheight-vh="109"
      data-reflect="false"
      data-autoplay={String(hero.autoplay)}
      data-speed={String(hero.autoplaySpeedMs)}
      data-after-add="stay"
      data-bundle-code=""
      data-msg-choose="Pick a size for: [items]"
      data-msg-error="Couldn’t add to bag. Please try again."
      data-msg-soldout="Sold out"
      style={RUNWAY_INLINE_TOKENS}
    >
      <div className="rw__sticky">
        <div className="rw__grid">
          <div className="rw__left">
            <div className="rw__head">
              <div className="rw__intro">
                <h2 className="rw__title">{hero.title}</h2>
                <p className="rw__sub">{hero.subtitle}</p>
              </div>
              <span className="rw__sr" aria-live="polite" aria-atomic="true" data-rw-live />
            </div>

            <div
              className="rw__stage"
              data-rw-stage
              tabIndex={0}
              role="region"
              aria-roledescription="carousel"
              aria-label="Try the Look. — use arrow keys or swipe to change look"
            >
              <div className="rw__actors" data-rw-actors>
                {looks.map((look, i) => (
                  <div
                    key={look.key}
                    className="rw__model"
                    data-rw-model
                    data-framing={look.framing}
                    data-index={i}
                    aria-hidden="true"
                  >
                    <span className="rw__shadow" />
                    <div
                      className="rw__figure"
                      style={{
                        '--rw-ar': String((look.imageWidth ?? 1100) / (look.imageHeight ?? 1956)),
                        '--rw-height-scale': look.pose === 'crouching' ? 0.7 : 1,
                      } as React.CSSProperties}
                    >
                      <div className="rw__art">
                        <img
                          src={look.image1080 || look.image640}
                          sizes="(min-width: 1800px) 540px, (min-width: 750px) 420px, 320px"
                          loading="eager"
                          decoding="async"
                          width={look.imageWidth ?? 1100}
                          height={look.imageHeight ?? 1956}
                          draggable={false}
                          data-model-image=""
                          alt={look.name}
                        />
                        <button
                          className="rw__hit"
                          type="button"
                          data-rw-go={i}
                          aria-label={`Look ${i + 1}: ${look.name}`}
                          tabIndex={-1}
                        />
                      </div>
                    </div>
                  </div>
                ))}
              </div>

              <div className="rw__heroes" data-rw-heroes>
                {looks.map((look, i) => (
                  <div
                    key={look.key}
                    className={`rw__hero${i === 0 ? ' is-on' : ''}`}
                    data-rw-hero
                    data-pose={look.pose}
                    data-framing={look.framing}
                    data-index={i}
                    data-name={look.name}
                    data-label={`Look ${i + 1}: ${look.name}`}
                    data-probe={look.image1080 || look.image640}
                    aria-hidden={i === 0 ? 'false' : 'true'}
                  >
                    <div className="rw__morph">
                      <span className="rw__shadow" />
                      <div
                        className="rw__figure"
                        style={{
                        '--rw-ar': String((look.imageWidth ?? 1100) / (look.imageHeight ?? 1956)),
                        '--rw-height-scale': look.pose === 'crouching' ? 0.7 : 1,
                      } as React.CSSProperties}
                      >
                        <div className="rw__art">
                          <img
                            src={look.image1080 || look.image640}
                            sizes="(min-width: 1800px) 540px, (min-width: 750px) 420px, 320px"
                            loading="eager"
                            decoding="async"
                            width={look.imageWidth ?? 1100}
                            height={look.imageHeight ?? 1956}
                            draggable={false}
                            data-model-image=""
                            alt={look.name}
                          />
                          <button
                            className="rw__zoom"
                            type="button"
                            data-rw-zoom
                            aria-label={`View look: ${look.name}`}
                            tabIndex={i === 0 ? 0 : -1}
                          />
                          <div className="rw__pins">
                            {look.pins
                              .filter((pin) => {
                                const prod = products[pin.productId];
                                return Boolean(prod && !prod.archived);
                              })
                              .map((pin, pIdx) => {
                                const n = pIdx + 1;
                                const prod = products[pin.productId];
                                if (!prod) return null;
                                return (
                                  <button
                                    key={`${look.key}-pin-${n}`}
                                    className="rw__pin"
                                    type="button"
                                    data-rw-pin={n}
                                    data-tip={prod.name}
                                    style={
                                      {
                                        left: `${pin.x}%`,
                                        top: `${pin.y}%`,
                                        '--pi': n,
                                      } as React.CSSProperties
                                    }
                                    aria-label={`${n}: ${prod.name}`}
                                    tabIndex={i === 0 ? 0 : -1}
                                  >
                                    <span className="rw__pin-dot">{n}</span>
                                  </button>
                                );
                              })}
                          </div>
                        </div>
                      </div>
                    </div>
                  </div>
                ))}
              </div>

              <span className="rw__sweep" />
              <span className="rw__cursor" data-rw-cursor>
                <span className="rw__cursor-in">
                  <span className="rw__cursor-label rw__cursor-drag">Drag</span>
                  <span className="rw__cursor-label rw__cursor-view">View</span>
                </span>
              </span>
              <span className="rw__walk">
                <span className="rw__walk-line" />
              </span>
            </div>

            <div className="rw__controls">
              <button className="rw__icon" type="button" data-rw-prev aria-label="Previous look">
                <svg
                  width={26}
                  height={14}
                  viewBox="0 0 26 14"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth={1.3}
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  aria-hidden="true"
                >
                  <path d="M25 7H1M7 1L1 7l6 6" />
                </svg>
              </button>
              <div className="rw__ticks">
                {looks.map((look, i) => (
                  <button
                    key={look.key}
                    className="rw__tick"
                    type="button"
                    data-rw-tick={i}
                    aria-current={i === 0 ? 'true' : 'false'}
                    aria-label={`Look ${i + 1}: ${look.name}`}
                  >
                    <span className="rw__tick-bar" />
                    <span className="rw__tick-label">
                      {String(i + 1).padStart(2, '0')}
                      <span className="rw__tick-name">&nbsp;&nbsp;{look.name}</span>
                    </span>
                  </button>
                ))}
              </div>
              <button
                className="rw__icon rw__auto"
                type="button"
                data-rw-auto
                aria-pressed="false"
                aria-label="Autoplay"
              >
                <svg
                  className="rw__auto-play"
                  width={14}
                  height={14}
                  viewBox="0 0 24 24"
                  fill="currentColor"
                  aria-hidden="true"
                >
                  <path d="M7 4.5v15l12.5-7.5z" />
                </svg>
                <svg
                  className="rw__auto-pause"
                  width={14}
                  height={14}
                  viewBox="0 0 24 24"
                  fill="currentColor"
                  aria-hidden="true"
                >
                  <path d="M6.5 4.5h3.5v15H6.5zM14 4.5h3.5v15H14z" />
                </svg>
              </button>
              <button className="rw__icon" type="button" data-rw-next aria-label="Next look">
                <svg
                  width={26}
                  height={14}
                  viewBox="0 0 26 14"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth={1.3}
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  aria-hidden="true"
                >
                  <path d="M1 7h24M19 1l6 6-6 6" />
                </svg>
              </button>
            </div>

            <RunwayLightbox />
          </div>

          <RunwayLookPanel
            looks={looks}
            products={products}
            panelTitle={hero.panelTitle}
            bundleTitle={hero.bundleTitle}
            bundleDiscountPct={hero.bundleDiscountPct}
          />
        </div>
      </div>
    </runway-section>
  );
}
