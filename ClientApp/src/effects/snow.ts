// Optional falling snow (the snowflake button next to evening mode).
//
//  • Flakes are drawn on one fixed, click-through <canvas> over the page. On the light theme the page
//    background turns to dusk tones while it snows (html[data-snow] in site.css) so the snow shows up.
//  • Some flakes are "landers": when one reaches the top edge of a card it settles there, rests for a
//    while and melts away. The rest fall straight past, and each card only holds a limited amount,
//    so a small drift builds on the cards without ever burying them.
//  • Settled snow belongs to its card, so it stays put on the card while the page scrolls.
//  • Hovering a card (or lighting its candle) warms it: its snow slowly melts and nothing new settles
//    there until the pointer leaves.
//  • prefers-reduced-motion: nothing falls. Cards just get a still dusting of snow.
//  • Off by default, remembered in localStorage, paused while the tab is hidden.
import { prefersReducedMotion, random, storage } from '../lib/util';

const KEY = 'co.snow';
/** What snow can land on. */
const SURFACES = '.product-card:not(.pd-slide), .guide-tile, .cart-summary, .loyalty-card';
const LAND_CHANCE = 0.7; // share of flakes that may settle; the others fall through
const REST_MS: [number, number] = [14000, 30000];
const MAX_DEPTH = 8; // px: how high snow can build up on a full card
const MELT_MS = 1600;
const WARM_MELT_MS: [number, number] = [2200, 5200]; // how long snow on a hovered card takes to melt

interface Flake {
  x: number;
  y: number;
  r: number;
  vy: number;
  phase: number;
  sway: number;
  lands: boolean;
}

interface Settled {
  /** Position along the card's top edge, 0–1. */
  at: number;
  /** How far above the edge it rests (px), so later flakes build a small drift. */
  lift: number;
  r: number;
  /** Time it melts completely (performance.now()); Infinity for the still, reduced-motion dusting. */
  until: number;
  /** How long the fade-out before `until` lasts. */
  fade: number;
  /** Already melting because the card was hovered. */
  warm?: boolean;
}

interface Surface {
  el: HTMLElement;
  rect: DOMRect;
  /** Hovered, focused or lit: snow melts and doesn't settle. */
  warm: boolean;
}

export function initSnow(): void {
  const toggle = document.querySelector<HTMLButtonElement>('[data-snow-toggle]');
  if (!toggle) return;
  toggle.hidden = false;

  let canvas: HTMLCanvasElement | null = null;
  let ctx: CanvasRenderingContext2D | null = null;
  let width = 0;
  let height = 0;
  let flakes: Flake[] = [];
  let surfaces: HTMLElement[] = [];
  let piles = new WeakMap<HTMLElement, Settled[]>();
  let frame = 0;
  let last = 0;
  let surfacesAt = 0;
  let on = false;

  const newFlake = (anywhere: boolean): Flake => {
    const r = random(1.1, 3.2);
    return {
      x: random(0, width),
      y: anywhere ? random(-height, height) : random(-40, -4),
      r,
      vy: random(26, 44) + r * 12, // bigger flakes look closer, so they fall faster
      phase: random(0, Math.PI * 2),
      sway: random(8, 26),
      lands: Math.random() < LAND_CHANCE,
    };
  };

  const resize = () => {
    if (!canvas || !ctx) return;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    width = window.innerWidth;
    height = window.innerHeight;
    canvas.width = Math.round(width * dpr);
    canvas.height = Math.round(height * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    // Fewer flakes on small screens: light for phones, never a blizzard.
    const wanted = prefersReducedMotion() ? 0 : Math.round(Math.min(150, Math.max(35, (width * height) / 11000)));
    while (flakes.length < wanted) flakes.push(newFlake(true));
    flakes.length = wanted;
    if (prefersReducedMotion()) drawStill();
  };

  const findSurfaces = (now: number) => {
    surfacesAt = now;
    surfaces = Array.from(document.querySelectorAll<HTMLElement>(SURFACES));
  };

  const capacity = (cardWidth: number) => Math.max(14, Math.round(cardWidth / 2.6));

  /** One flake: a faint cool shadow first, so white snow also shows on the cream page. */
  const dot = (x: number, y: number, r: number, alpha: number) => {
    if (!ctx) return;
    ctx.globalAlpha = alpha * 0.45;
    ctx.fillStyle = '#7f93ad';
    ctx.beginPath();
    ctx.arc(x, y + 0.6, r + 0.9, 0, Math.PI * 2);
    ctx.fill();
    ctx.globalAlpha = alpha;
    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fill();
  };

  /** Draws the snow resting on each visible card and returns those cards' boxes for landing checks. */
  const drawSettled = (now: number, still = false): Surface[] => {
    const visible: Surface[] = [];
    for (const el of surfaces) {
      const rect = el.getBoundingClientRect();
      if (rect.width === 0 || rect.bottom < 0 || rect.top > height) continue;
      const warm = el.matches(':hover, :focus-within') || el.classList.contains('is-lit');
      visible.push({ el, rect, warm });
      const pile = piles.get(el);
      if (!pile?.length) continue;
      if (warm && still) {
        pile.length = 0; // reduced motion: the snow is simply gone, no melting animation
        continue;
      }
      let kept = 0;
      for (const s of pile) {
        if (warm && !s.warm) {
          // Start a slow melt from now; each flake goes at its own pace.
          s.warm = true;
          s.fade = random(WARM_MELT_MS[0], WARM_MELT_MS[1]);
          s.until = Math.min(s.until, now + s.fade);
        }
        const left = s.until - now;
        if (left <= 0) continue;
        pile[kept++] = s;
        const strength = Math.min(1, left / s.fade);
        dot(rect.left + s.at * rect.width, rect.top - s.r * 0.35 - s.lift * strength, s.r * (0.55 + 0.45 * strength), strength * 0.95);
      }
      pile.length = kept;
    }
    return visible;
  };

  const tick = (now: number) => {
    if (!ctx || !on) return;
    const dt = Math.min(0.05, (now - last) / 1000 || 0.016);
    last = now;
    if (now - surfacesAt > 1500) findSurfaces(now);

    ctx.clearRect(0, 0, width, height);
    const visible = drawSettled(now);

    for (let i = 0; i < flakes.length; i++) {
      const f = flakes[i];
      const before = f.y;
      f.y += f.vy * dt;
      f.phase += dt * 0.9;
      f.x += Math.sin(f.phase) * f.sway * dt;

      if (f.lands) {
        for (const { el, rect, warm } of visible) {
          // Crossed this card's top edge during this frame, away from its rounded corners?
          if (before <= rect.top && f.y >= rect.top && f.x > rect.left + 12 && f.x < rect.right - 12) {
            let pile = piles.get(el);
            if (!pile) piles.set(el, (pile = []));
            if (!warm && pile.length < capacity(rect.width)) {
              // The fuller the card, the higher a new flake can come to rest.
              const lift = random(0, MAX_DEPTH * (pile.length / capacity(rect.width)));
              pile.push({ at: (f.x - rect.left) / rect.width, lift, r: f.r, until: now + random(REST_MS[0], REST_MS[1]), fade: MELT_MS });
              flakes[i] = newFlake(false);
            } else {
              f.lands = false; // the card is full or warm: this one falls through
            }
            break;
          }
        }
      }

      const g = flakes[i];
      if (g.y > height + 6) flakes[i] = newFlake(false);
      else if (g.x < -10) g.x = width + 8;
      else if (g.x > width + 10) g.x = -8;
      dot(flakes[i].x, flakes[i].y, flakes[i].r, 0.9);
    }
    ctx.globalAlpha = 1;
    frame = requestAnimationFrame(tick);
  };

  // Reduced motion: a still dusting on the cards, redrawn only when the page moves.
  let stillQueued = false;
  const drawStill = () => {
    if (!ctx || !on || stillQueued) return;
    stillQueued = true;
    requestAnimationFrame(() => {
      stillQueued = false;
      if (!ctx || !on) return;
      findSurfaces(0);
      for (const el of surfaces) {
        if (piles.has(el)) continue;
        const count = Math.round(capacity(el.getBoundingClientRect().width) * 0.6);
        piles.set(el, Array.from({ length: count }, () => ({ at: random(0.06, 0.94), lift: random(0, MAX_DEPTH * 0.6), r: random(1.2, 3), until: Infinity, fade: MELT_MS })));
      }
      ctx.clearRect(0, 0, width, height);
      drawSettled(0, true);
      ctx.globalAlpha = 1;
    });
  };

  const run = () => {
    cancelAnimationFrame(frame);
    if (!on || document.hidden) return;
    if (prefersReducedMotion()) drawStill();
    else {
      last = performance.now();
      frame = requestAnimationFrame(tick);
    }
  };
  /** Reduced motion only: the still dusting needs a redraw when the page scrolls or the pointer/focus moves. */
  const onScroll = () => prefersReducedMotion() && drawStill();

  const set = (value: boolean) => {
    on = value;
    document.documentElement.toggleAttribute('data-snow', on);
    toggle.setAttribute('aria-pressed', String(on));
    toggle.setAttribute('aria-label', on ? 'Turn off falling snow' : 'Turn on falling snow');
    toggle.title = on ? 'Snow: on' : 'Let it snow';
    storage.set(KEY, on ? '1' : '0');

    if (on) {
      if (!canvas) {
        canvas = document.createElement('canvas');
        canvas.className = 'snow-canvas';
        canvas.setAttribute('aria-hidden', 'true');
        document.body.append(canvas);
        ctx = canvas.getContext('2d');
      }
      flakes = [];
      piles = new WeakMap();
      findSurfaces(performance.now());
      resize();
      window.addEventListener('resize', resize);
      window.addEventListener('scroll', onScroll, { passive: true });
      document.addEventListener('pointerover', onScroll, { passive: true });
      document.addEventListener('focusin', onScroll);
      document.addEventListener('visibilitychange', run);
      run();
    } else {
      cancelAnimationFrame(frame);
      window.removeEventListener('resize', resize);
      window.removeEventListener('scroll', onScroll);
      document.removeEventListener('pointerover', onScroll);
      document.removeEventListener('focusin', onScroll);
      document.removeEventListener('visibilitychange', run);
      canvas?.remove();
      canvas = null;
      ctx = null;
      flakes = [];
    }
  };

  toggle.addEventListener('click', () => set(!on));
  set(storage.get(KEY) === '1');
}

/** The visitor changed their reduced-motion setting while the page is open: restart the snow in the right style. */
export function refreshSnow(): void {
  const toggle = document.querySelector<HTMLButtonElement>('[data-snow-toggle]');
  if (toggle?.getAttribute('aria-pressed') === 'true') {
    toggle.click();
    toggle.click();
  }
}
