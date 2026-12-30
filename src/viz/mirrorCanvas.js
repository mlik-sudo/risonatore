// ============================================================================
// RISONATORE — Toile aquarelle sur papier coton (Miroir Émotionnel · 9 h – 17 h)
// - Papier aquarelle blanc/ivoire grainé à froid, axe horaire 9 h – 17 h
// - Vraies taches d'aquarelle : contours organiques irréguliers, bords humides
//   (auréole de pigment), transparence & mélange optique (multiply) au croisement
// - Ne peint JAMAIS les heures à venir ni les heures sans note (papier blanc)
// - Étalement doux d'une nouvelle trace en 1 seconde (1000 ms), puis 100 % fixe
// ============================================================================

import { getEmotionMeta } from './fluxEngine.js';

const SHIFT_START_MIN = 9 * 60; // 9 h 00 (540)
const SHIFT_END_MIN = 17 * 60;  // 17 h 00 (1020)
const SHIFT_SPAN_MIN = SHIFT_END_MIN - SHIFT_START_MIN; // 480

export const WATERCOLOR_PALETTE = Object.freeze({
  serenite: { color: '#5A96AE', label: 'Sérénité', yBand: 0.36 },
  fluidite: { color: '#6DA17D', label: 'Fluidité', yBand: 0.28 },
  chaleur: { color: '#DF9C3B', label: 'Chaleur', yBand: 0.62 },
  fierte: { color: '#DD6D62', label: 'Fierté', yBand: 0.42 },
  fatigue: { color: '#4A5778', label: 'Fatigue', yBand: 0.68 },
  stress: { color: '#C46824', label: 'Stress', yBand: 0.48 },
  frustration: { color: '#6F3151', label: 'Frustration', yBand: 0.60 },
  colere: { color: '#CE3B27', label: 'Colère', yBand: 0.38 }
});

const paperCache = new Map();
let activeAnimRaf = 0;

function mulberry32(seed) {
  let a = seed >>> 0;
  return function () {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function hashString(str) {
  let h = 2166136261 >>> 0;
  const s = String(str || '');
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

function hexToRgb(hex) {
  const clean = hex.replace('#', '');
  return {
    r: parseInt(clean.slice(0, 2), 16),
    g: parseInt(clean.slice(2, 4), 16),
    b: parseInt(clean.slice(4, 6), 16)
  };
}

function fmtHourMin(min) {
  const h = Math.floor(min / 60);
  const m = min % 60;
  return `${h} h ${String(m).padStart(2, '0')}`;
}

function getLayoutMetrics(w, h) {
  const padL = Math.round(w * 0.055);
  const padR = Math.round(w * 0.055);
  const padT = Math.round(h * 0.075);
  const padB = Math.round(h * 0.145);
  const innerW = w - padL - padR;
  const innerH = h - padT - padB;
  return { padL, padR, padT, padB, innerW, innerH, axisY: h - padB };
}

function xForMinute(min, m) {
  const clamped = Math.max(SHIFT_START_MIN, Math.min(SHIFT_END_MIN, Number(min || SHIFT_START_MIN)));
  const norm = (clamped - SHIFT_START_MIN) / SHIFT_SPAN_MIN;
  return m.padL + norm * m.innerW;
}

/**
 * Generates and caches authentic cold-press cotton watercolor paper texture.
 */
function getPaperSurface(w, h) {
  const key = `${w}x${h}`;
  if (paperCache.has(key)) return paperCache.get(key);

  const off = document.createElement('canvas');
  off.width = w;
  off.height = h;
  const ctx = off.getContext('2d');

  // Crisp bright warm-white cold-press paper base
  ctx.fillStyle = '#FCFBF7';
  ctx.fillRect(0, 0, w, h);

  // Subtle organic paper warmth toward outer border
  const vg = ctx.createRadialGradient(
    w * 0.5,
    h * 0.44,
    Math.min(w, h) * 0.18,
    w * 0.5,
    h * 0.5,
    Math.max(w, h) * 0.72
  );
  vg.addColorStop(0, 'rgba(255, 255, 252, 0.35)');
  vg.addColorStop(1, 'rgba(222, 214, 198, 0.20)');
  ctx.fillStyle = vg;
  ctx.fillRect(0, 0, w, h);

  // Fine cold-press cotton grain tooth (multi-scale soft fibers)
  const rng = mulberry32(20261230);
  const grainCount = Math.min(4800, Math.round((w * h) / 170));
  for (let i = 0; i < grainCount; i++) {
    const x = rng() * w;
    const y = rng() * h;
    const s = 0.7 + rng() * 1.9;
    const warm = rng() > 0.45;
    ctx.fillStyle = warm
      ? `rgba(168, 156, 136, ${(0.022 + rng() * 0.028).toFixed(3)})`
      : `rgba(255, 255, 255, ${(0.20 + rng() * 0.22).toFixed(3)})`;
    ctx.fillRect(x, y, s * 1.2, s * 0.85);
  }

  // Very subtle horizontal cotton weave streaks
  ctx.strokeStyle = 'rgba(176, 166, 148, 0.035)';
  ctx.lineWidth = 1;
  for (let i = 0; i < 42; i++) {
    const y = rng() * h;
    const x0 = rng() * w * 0.5;
    const len = w * (0.15 + rng() * 0.45);
    ctx.beginPath();
    ctx.moveTo(x0, y);
    ctx.lineTo(x0 + len, y + (rng() - 0.5) * 3);
    ctx.stroke();
  }

  paperCache.set(key, off);
  return off;
}

/**
 * Draws the subtle 9 h – 17 h paper axis & faint vertical guides.
 */
function drawTimelineGuides(ctx, w, h, nowMin) {
  const m = getLayoutMetrics(w, h);
  const ticks = [9, 11, 13, 15, 17];

  ctx.save();
  // Faint vertical hour guides on the paper
  ctx.strokeStyle = 'rgba(92, 110, 118, 0.09)';
  ctx.lineWidth = Math.max(1, w / 960);
  for (const hr of ticks) {
    const x = Math.round(xForMinute(hr * 60, m)) + 0.5;
    ctx.beginPath();
    ctx.moveTo(x, m.padT * 0.7);
    ctx.lineTo(x, m.axisY);
    ctx.stroke();
  }

  // Crisp delicate bottom baseline
  ctx.strokeStyle = 'rgba(84, 102, 110, 0.26)';
  ctx.lineWidth = Math.max(1, w / 860);
  ctx.beginPath();
  ctx.moveTo(m.padL, m.axisY + 0.5);
  ctx.lineTo(w - m.padR, m.axisY + 0.5);
  ctx.stroke();

  // Hour tick labels (9 h, 11 h, 13 h, 15 h, 17 h)
  const fontSize = Math.round(Math.max(11, h * 0.036));
  ctx.font = `500 ${fontSize}px -apple-system, BlinkMacSystemFont, "SF Pro Text", sans-serif`;
  ctx.fillStyle = '#4B636B';
  ctx.textBaseline = 'top';

  for (const hr of ticks) {
    const x = xForMinute(hr * 60, m);
    ctx.beginPath();
    ctx.moveTo(x, m.axisY);
    ctx.lineTo(x, m.axisY + Math.round(h * 0.015));
    ctx.stroke();

    ctx.textAlign = hr === 9 ? 'left' : hr === 17 ? 'right' : 'center';
    ctx.fillText(`${hr} h`, x, m.axisY + Math.round(h * 0.026));
  }

  // Discreet current time tick when inside 9 h – 17 h
  if (Number.isFinite(nowMin) && nowMin >= SHIFT_START_MIN && nowMin <= SHIFT_END_MIN) {
    const nx = xForMinute(nowMin, m);
    ctx.strokeStyle = '#33535E';
    ctx.lineWidth = Math.max(1.4, w / 680);
    ctx.beginPath();
    ctx.moveTo(nx, m.axisY - Math.round(h * 0.016));
    ctx.lineTo(nx, m.axisY + Math.round(h * 0.012));
    ctx.stroke();

    ctx.font = `600 ${Math.round(fontSize * 0.92)}px -apple-system, BlinkMacSystemFont, "SF Pro Text", sans-serif`;
    ctx.fillStyle = '#2F4D57';
    ctx.textAlign = nx < m.padL + 50 ? 'left' : nx > w - m.padR - 50 ? 'right' : 'center';
    ctx.textBaseline = 'bottom';
    ctx.fillText(fmtHourMin(nowMin), nx, m.axisY - Math.round(h * 0.022));
  }
  ctx.restore();
}

/**
 * Generates an irregular organic watercolor blob polygon via multi-harmonic + recursive edge displacement.
 */
function buildOrganicWatercolorPath(cx, cy, rx, ry, angle, rng) {
  const basePts = 14;
  let pts = [];
  const p1 = rng() * Math.PI * 2;
  const p2 = rng() * Math.PI * 2;
  const p3 = rng() * Math.PI * 2;

  for (let i = 0; i < basePts; i++) {
    const a = (i / basePts) * Math.PI * 2;
    const harmonic =
      1 +
      Math.sin(a * 2 + p1) * 0.16 +
      Math.cos(a * 3 + p2) * 0.12 +
      Math.sin(a * 5 + p3) * 0.07 +
      (rng() - 0.5) * 0.22;
    pts.push({
      x: Math.cos(a) * rx * harmonic,
      y: Math.sin(a) * ry * harmonic
    });
  }

  // 2 passes of recursive midpoint displacement for authentic hand-painted ragged watercolor edges
  for (let pass = 0; pass < 2; pass++) {
    const next = [];
    const jitterScale = pass === 0 ? 0.20 : 0.11;
    for (let i = 0; i < pts.length; i++) {
      const a = pts[i];
      const b = pts[(i + 1) % pts.length];
      next.push(a);
      const mx = (a.x + b.x) * 0.5;
      const my = (a.y + b.y) * 0.5;
      const dx = b.x - a.x;
      const dy = b.y - a.y;
      const len = Math.hypot(dx, dy) || 1;
      const nx = -dy / len;
      const ny = dx / len;
      const offset = (rng() - 0.48) * len * jitterScale;
      next.push({ x: mx + nx * offset, y: my + ny * offset });
    }
    pts = next;
  }

  const cosA = Math.cos(angle);
  const sinA = Math.sin(angle);
  return pts.map((p) => ({
    x: cx + p.x * cosA - p.y * sinA,
    y: cy + p.x * sinA + p.y * cosA
  }));
}

function traceSmoothClosedPath(ctx, pts) {
  if (!pts.length) return;
  const n = pts.length;
  const firstMidX = (pts[n - 1].x + pts[0].x) * 0.5;
  const firstMidY = (pts[n - 1].y + pts[0].y) * 0.5;
  ctx.beginPath();
  ctx.moveTo(firstMidX, firstMidY);
  for (let i = 0; i < n; i++) {
    const curr = pts[i];
    const next = pts[(i + 1) % n];
    const mx = (curr.x + next.x) * 0.5;
    const my = (curr.y + next.y) * 0.5;
    ctx.quadraticCurveTo(curr.x, curr.y, mx, my);
  }
  ctx.closePath();
}

/**
 * Draws a single realistic translucent watercolor stain at the drop's timestamp.
 * Uses multiply compositing so overlapping stains genuinely mix colors.
 * `progress` (0..1) drives the gentle 1-second spreading animation for newly added drops.
 */
function drawWatercolorStain(ctx, drop, idx, w, h, progress = 1) {
  const m = getLayoutMetrics(w, h);
  const pal = WATERCOLOR_PALETTE[drop.emotionId] || {
    color: getEmotionMeta(drop.emotionId).color,
    yBand: 0.48
  };
  const { r, g, b } = hexToRgb(pal.color);
  const intensity = Math.max(1, Math.min(3, Number(drop.intensity || 1)));
  const isIntense = intensity >= 2;

  const seed = (hashString(drop.id) ^ ((drop.minuteOfDay * 2654435761) >>> 0) ^ ((idx + 1) * 977)) >>> 0;
  const rng = mulberry32(seed);

  // Horizontal anchor strictly at drop.minuteOfDay (never bleeds into unnoted hours)
  const rawX = xForMinute(drop.minuteOfDay, m);
  const cx = Math.max(m.padL + w * 0.04, Math.min(w - m.padR - w * 0.04, rawX + (rng() - 0.5) * w * 0.016));
  const cy = m.padT + m.innerH * Math.max(0.16, Math.min(0.84, pal.yBand + (rng() - 0.5) * 0.28));

  // Ease-out expansion over 1 second (from concentrated wet drop -> settled translucent wash)
  const p = Math.max(0.05, Math.min(1, progress));
  const eased = 1 - Math.pow(1 - p, 3);
  const spreadScale = 0.22 + 0.78 * eased;

  // Light tap = delicate, compact; Intense hold = wider, deeper multi-glaze bloom
  const baseUnit = Math.min(w, h);
  const baseRx = baseUnit * (intensity === 1 ? 0.125 : intensity === 2 ? 0.175 : 0.215) * spreadScale;
  const baseRy = baseUnit * (intensity === 1 ? 0.078 : intensity === 2 ? 0.112 : 0.138) * spreadScale;
  const baseAngle = (rng() - 0.5) * 0.42;

  ctx.save();
  // Clip softly inside the paper bounds above the timeline axis
  ctx.beginPath();
  ctx.rect(m.padL * 0.55, m.padT * 0.4, w - m.padL * 1.1, m.axisY - m.padT * 0.4 - 2);
  ctx.clip();

  // Authentic optical pigment mixing where stains cross
  ctx.globalCompositeOperation = 'multiply';

  const glazeCount = intensity === 1 ? 5 : intensity === 2 ? 7 : 9;
  const baseAlpha = (intensity === 1 ? 0.088 : intensity === 2 ? 0.118 : 0.145) * (1.18 - 0.18 * eased);

  for (let l = 0; l < glazeCount; l++) {
    const ox = (rng() - 0.5) * baseRx * 0.52;
    const oy = (rng() - 0.5) * baseRy * 0.52;
    const rx = baseRx * (0.64 + rng() * 0.56);
    const ry = baseRy * (0.58 + rng() * 0.58);
    const ang = baseAngle + (rng() - 0.5) * 0.48;
    const pts = buildOrganicWatercolorPath(cx + ox, cy + oy, rx, ry, ang, rng);

    const maxR = Math.max(rx, ry) * 1.24;
    const grad = ctx.createRadialGradient(cx + ox, cy + oy, maxR * 0.08, cx + ox, cy + oy, maxR);
    const layerA = baseAlpha * (0.76 + rng() * 0.42);
    // Classic watercolor capillary edge: slightly luminous interior, pigment pooling at wet rim
    grad.addColorStop(0, `rgba(${r},${g},${b},${(layerA * 0.72).toFixed(3)})`);
    grad.addColorStop(0.64, `rgba(${r},${g},${b},${(layerA * 0.92).toFixed(3)})`);
    grad.addColorStop(0.88, `rgba(${r},${g},${b},${(layerA * 1.42).toFixed(3)})`);
    grad.addColorStop(1, `rgba(${r},${g},${b},${(layerA * 0.25).toFixed(3)})`);

    traceSmoothClosedPath(ctx, pts);
    ctx.fillStyle = grad;
    ctx.fill();

    // Subtle capillary pigment rim line on key glazes (hand-painted watercolor cauliflower edge)
    if (l === 1 || l === glazeCount - 1) {
      ctx.strokeStyle = `rgba(${r},${g},${b},${(layerA * 0.92).toFixed(3)})`;
      ctx.lineWidth = Math.max(0.9, baseUnit * 0.0022);
      ctx.stroke();
    }
  }

  // Delicate horizontal wet-brush fiber wisps for tactile painterly character
  const wispCount = isIntense ? 6 : 3;
  ctx.lineCap = 'round';
  for (let s = 0; s < wispCount; s++) {
    const wy = cy + (rng() - 0.5) * baseRy * 1.15;
    const wLen = baseRx * (0.75 + rng() * 0.85);
    const sx = cx - wLen * 0.5 + (rng() - 0.5) * baseRx * 0.35;
    const ex = sx + wLen;
    const ctrlY = wy + (rng() - 0.5) * baseRy * 0.45;
    ctx.strokeStyle = `rgba(${r},${g},${b},${(baseAlpha * (0.65 + rng() * 0.55)).toFixed(3)})`;
    ctx.lineWidth = Math.max(1.1, baseUnit * (0.003 + rng() * 0.007));
    ctx.beginPath();
    ctx.moveTo(sx, wy);
    ctx.quadraticCurveTo((sx + ex) * 0.5, ctrlY, ex, wy + (rng() - 0.5) * baseRy * 0.25);
    ctx.stroke();
  }

  // Tiny soft pigment granulation droplets near the wet perimeter
  const speckCount = isIntense ? 9 : 4;
  for (let k = 0; k < speckCount; k++) {
    const a = rng() * Math.PI * 2;
    const d = 0.55 + rng() * 0.62;
    const px = cx + Math.cos(a) * baseRx * d;
    const py = cy + Math.sin(a) * baseRy * d;
    const pr = Math.max(0.8, baseUnit * (0.002 + rng() * 0.0045));
    ctx.fillStyle = `rgba(${r},${g},${b},${(baseAlpha * (0.85 + rng() * 0.65)).toFixed(3)})`;
    ctx.beginPath();
    ctx.arc(px, py, pr, 0, Math.PI * 2);
    ctx.fill();
  }

  ctx.restore();
}

export function stopMirrorSpreadAnimation() {
  if (activeAnimRaf) {
    cancelAnimationFrame(activeAnimRaf);
    activeAnimRaf = 0;
  }
}

/**
 * Renders the 9 h – 17 h watercolor paper artwork onto any Canvas.
 * If `animateDropId` is provided, spreads ONLY that newly added stain smoothly over 1000 ms, then stops.
 * Unnoted hours and future hours remain 100% blank white watercolor paper.
 */
export function renderWatercolorArtwork(
  canvas,
  drops,
  { nowMin = null, animateDropId = null } = {}
) {
  if (!canvas) return;
  stopMirrorSpreadAnimation();

  const ctx = canvas.getContext('2d');
  const w = canvas.width;
  const h = canvas.height;
  if (!w || !h) return;

  const list = Array.isArray(drops)
    ? [...drops].sort((a, b) => (a.tsMs || 0) - (b.tsMs || 0))
    : [];

  const paper = getPaperSurface(w, h);
  const drawStaticScene = (targetCtx, items) => {
    targetCtx.clearRect(0, 0, w, h);
    targetCtx.drawImage(paper, 0, 0);
    drawTimelineGuides(targetCtx, w, h, nowMin);
    items.forEach((drop, idx) => {
      drawWatercolorStain(targetCtx, drop, idx, w, h, 1);
    });
  };

  const reducedMotion =
    typeof window !== 'undefined' &&
    window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

  const animIndex =
    animateDropId && !reducedMotion
      ? list.findIndex((d) => d.id === animateDropId)
      : -1;

  if (animIndex === -1) {
    drawStaticScene(ctx, list);
    return;
  }

  // Cache static backdrop (paper + guides + all previous drops) once for silky 60fps 1-second bloom
  const baseDrops = list.filter((_, i) => i !== animIndex);
  const animDrop = list[animIndex];
  const off = document.createElement('canvas');
  off.width = w;
  off.height = h;
  drawStaticScene(off.getContext('2d'), baseDrops);

  const DURATION_MS = 1000;
  const startMs = performance.now();

  const tick = (now) => {
    const t = Math.min(1, (now - startMs) / DURATION_MS);
    ctx.clearRect(0, 0, w, h);
    ctx.drawImage(off, 0, 0);
    drawWatercolorStain(ctx, animDrop, animIndex, w, h, t);
    if (t < 1) {
      activeAnimRaf = requestAnimationFrame(tick);
    } else {
      activeAnimRaf = 0;
    }
  };

  activeAnimRaf = requestAnimationFrame(tick);
}

/**
 * Exports a high-resolution 1600×1000 PNG data URL of the current watercolor canvas.
 */
export function exportArtworkPngDataUrl(drops, { nowMin = null } = {}) {
  const off = document.createElement('canvas');
  off.width = 1600;
  off.height = 1000;
  renderWatercolorArtwork(off, drops, { nowMin, animateDropId: null });
  return off.toDataURL('image/png');
}
