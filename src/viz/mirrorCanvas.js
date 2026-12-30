// ============================================================================
// RISONATORE — Toile aquarelle sur papier coton (Miroir Émotionnel · 9 h – 17 h)
// - Bords 100 % doux et organiques (nuages aquarelle diffus, zéro facette / trait)
// - Couleurs superposées toujours lumineuses (mélange optique doux, jamais noir)
// - Taches compactes proches de leur heure ; répartition verticale si même moment
// - Ne peint JAMAIS les heures à venir ni les heures sans note (papier blanc)
// - Étalement doux d'une nouvelle trace en 1 seconde (1000 ms), puis fixe
// ============================================================================

import { getEmotionMeta } from './fluxEngine.js';

const SHIFT_START_MIN = 9 * 60; // 9 h 00 (540)
const SHIFT_END_MIN = 17 * 60;  // 17 h 00 (1020)
const SHIFT_SPAN_MIN = SHIFT_END_MIN - SHIFT_START_MIN; // 480

export const WATERCOLOR_PALETTE = Object.freeze({
  serenite: { color: '#5FA0BA', label: 'Sérénité', yBand: 0.34 },
  fluidite: { color: '#6FAD84', label: 'Fluidité', yBand: 0.26 },
  chaleur: { color: '#E8A63C', label: 'Chaleur', yBand: 0.58 },
  fierte: { color: '#E5786C', label: 'Fierté', yBand: 0.42 },
  fatigue: { color: '#6276A1', label: 'Fatigue', yBand: 0.68 },
  stress: { color: '#D4792B', label: 'Stress', yBand: 0.50 },
  frustration: { color: '#974B76', label: 'Frustration', yBand: 0.64 },
  colere: { color: '#DF4E38', label: 'Colère', yBand: 0.38 }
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

function liftRgb(rgb, amount) {
  return {
    r: Math.round(rgb.r + (255 - rgb.r) * amount),
    g: Math.round(rgb.g + (255 - rgb.g) * amount),
    b: Math.round(rgb.b + (255 - rgb.b) * amount)
  };
}

function fmtHourMin(min) {
  const h = Math.floor(min / 60);
  const m = min % 60;
  return `${h}\u00A0h\u00A0${String(m).padStart(2, '0')}`;
}

function getLayoutMetrics(w, h) {
  const padL = Math.round(w * 0.058);
  const padR = Math.round(w * 0.058);
  const padT = Math.round(h * 0.07);
  const padB = Math.round(h * 0.16);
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

  // Bright warm-white cold-press cotton paper
  ctx.fillStyle = '#FCFBF8';
  ctx.fillRect(0, 0, w, h);

  // Subtle soft vignette toward outer edges
  const vg = ctx.createRadialGradient(
    w * 0.5,
    h * 0.44,
    Math.min(w, h) * 0.22,
    w * 0.5,
    h * 0.5,
    Math.max(w, h) * 0.74
  );
  vg.addColorStop(0, 'rgba(255, 255, 253, 0.35)');
  vg.addColorStop(1, 'rgba(226, 219, 206, 0.18)');
  ctx.fillStyle = vg;
  ctx.fillRect(0, 0, w, h);

  // Delicate cold-press paper tooth (multi-scale soft mineral grain)
  const rng = mulberry32(20261230);
  const grainCount = Math.min(4600, Math.round((w * h) / 175));
  for (let i = 0; i < grainCount; i++) {
    const x = rng() * w;
    const y = rng() * h;
    const s = 0.7 + rng() * 1.8;
    const warm = rng() > 0.46;
    ctx.fillStyle = warm
      ? `rgba(170, 158, 140, ${(0.018 + rng() * 0.024).toFixed(3)})`
      : `rgba(255, 255, 255, ${(0.18 + rng() * 0.22).toFixed(3)})`;
    ctx.fillRect(x, y, s * 1.15, s * 0.85);
  }

  paperCache.set(key, off);
  return off;
}

/**
 * Draws the subtle 9 h – 17 h paper axis & faint vertical guides.
 * Guarantees "10 h 59" is always rendered cleanly on 1 single line without clipping.
 */
function drawTimelineGuides(ctx, w, h, nowMin) {
  const m = getLayoutMetrics(w, h);
  const ticks = [9, 11, 13, 15, 17];

  ctx.save();
  // Faint vertical hour guides
  ctx.strokeStyle = 'rgba(92, 110, 118, 0.085)';
  ctx.lineWidth = Math.max(1, w / 980);
  for (const hr of ticks) {
    const x = Math.round(xForMinute(hr * 60, m)) + 0.5;
    ctx.beginPath();
    ctx.moveTo(x, m.padT * 0.65);
    ctx.lineTo(x, m.axisY);
    ctx.stroke();
  }

  // Crisp delicate baseline
  ctx.strokeStyle = 'rgba(84, 102, 110, 0.24)';
  ctx.lineWidth = Math.max(1, w / 880);
  ctx.beginPath();
  ctx.moveTo(m.padL, m.axisY + 0.5);
  ctx.lineTo(w - m.padR, m.axisY + 0.5);
  ctx.stroke();

  const fontSize = Math.round(Math.max(12, h * 0.04));
  ctx.font = `500 ${fontSize}px -apple-system, BlinkMacSystemFont, "SF Pro Text", sans-serif`;
  ctx.fillStyle = '#4A626A';
  ctx.textBaseline = 'top';

  for (const hr of ticks) {
    const x = xForMinute(hr * 60, m);
    ctx.beginPath();
    ctx.moveTo(x, m.axisY);
    ctx.lineTo(x, m.axisY + Math.round(h * 0.015));
    ctx.stroke();

    ctx.textAlign = hr === 9 ? 'left' : hr === 17 ? 'right' : 'center';
    ctx.fillText(`${hr}\u00A0h`, x, m.axisY + Math.round(h * 0.028));
  }

  // Current time marker ("10 h 59") cleanly on 1 line above the baseline
  if (Number.isFinite(nowMin) && nowMin >= SHIFT_START_MIN && nowMin <= SHIFT_END_MIN) {
    const nx = xForMinute(nowMin, m);
    const label = fmtHourMin(nowMin);
    ctx.strokeStyle = '#33535E';
    ctx.lineWidth = Math.max(1.4, w / 680);
    ctx.beginPath();
    ctx.moveTo(nx, m.axisY - Math.round(h * 0.016));
    ctx.lineTo(nx, m.axisY + Math.round(h * 0.012));
    ctx.stroke();

    ctx.font = `600 ${Math.round(fontSize * 0.94)}px -apple-system, BlinkMacSystemFont, "SF Pro Text", sans-serif`;
    const tw = ctx.measureText(label).width;
    const minX = m.padL + tw * 0.5;
    const maxX = w - m.padR - tw * 0.5;
    const safeX = Math.max(minX, Math.min(maxX, nx));

    ctx.fillStyle = '#2B4A54';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'bottom';
    ctx.fillText(label, safeX, m.axisY - Math.round(h * 0.024));
  }
  ctx.restore();
}

/**
 * Distributes stains vertically whenever multiple notes fall at or near the same moment (±20 min),
 * so simultaneous emotions spread harmoniously in height instead of piling into a single dark blob.
 */
function assignVerticalPositions(drops) {
  const map = new Map();
  if (!drops.length) return map;

  const byTime = [...drops].sort((a, b) => a.minuteOfDay - b.minuteOfDay || (a.tsMs || 0) - (b.tsMs || 0));
  const clusters = [];
  let cur = [byTime[0]];

  for (let i = 1; i < byTime.length; i++) {
    const prev = cur[cur.length - 1];
    if (Math.abs(byTime[i].minuteOfDay - prev.minuteOfDay) <= 22) {
      cur.push(byTime[i]);
    } else {
      clusters.push(cur);
      cur = [byTime[i]];
    }
  }
  clusters.push(cur);

  for (const cluster of clusters) {
    const k = cluster.length;
    if (k === 1) {
      const d = cluster[0];
      const pal = WATERCOLOR_PALETTE[d.emotionId];
      map.set(d.id, pal ? pal.yBand : 0.48);
    } else {
      // Spread evenly from upper paper (0.19) to lower paper (0.79)
      const top = k === 2 ? 0.30 : 0.19;
      const bot = k === 2 ? 0.68 : 0.79;
      cluster.forEach((d, i) => {
        const frac = i / (k - 1);
        map.set(d.id, top + frac * (bot - top));
      });
    }
  }

  return map;
}

/**
 * Generates a smooth, continuously undulating organic watercolor contour (32 polar samples
 * synthesized from low-frequency harmonics — zero corners, zero facets, zero straight lines).
 */
function buildOrganicContour(rx, ry, rng) {
  const N = 32;
  const p2 = rng() * Math.PI * 2;
  const p3 = rng() * Math.PI * 2;
  const p4 = rng() * Math.PI * 2;
  const p5 = rng() * Math.PI * 2;
  const a2 = 0.10 + rng() * 0.10;
  const a3 = 0.07 + rng() * 0.08;
  const a4 = 0.04 + rng() * 0.05;
  const a5 = 0.02 + rng() * 0.03;

  const pts = [];
  for (let i = 0; i < N; i++) {
    const theta = (i / N) * Math.PI * 2;
    const mod =
      1 +
      a2 * Math.sin(2 * theta + p2) +
      a3 * Math.cos(3 * theta + p3) +
      a4 * Math.sin(4 * theta + p4) +
      a5 * Math.cos(5 * theta + p5);
    pts.push({
      x: Math.cos(theta) * rx * mod,
      y: Math.sin(theta) * ry * mod
    });
  }
  return pts;
}

/**
 * Traces a C1-continuous closed midpoint quadratic Bezier spline through the organic contour.
 * Mathematically eliminates straight segments and polygon facets at every zoom level.
 */
function traceSmoothClosedPath(ctx, pts, cx, cy, scale, rot) {
  const cos = Math.cos(rot);
  const sin = Math.sin(rot);
  const n = pts.length;
  const tx = (p) => cx + (p.x * cos - p.y * sin) * scale;
  const ty = (p) => cy + (p.x * sin + p.y * cos) * scale;

  const last = pts[n - 1];
  const first = pts[0];
  const startX = (tx(last) + tx(first)) * 0.5;
  const startY = (ty(last) + ty(first)) * 0.5;

  ctx.beginPath();
  ctx.moveTo(startX, startY);
  for (let i = 0; i < n; i++) {
    const cur = pts[i];
    const next = pts[(i + 1) % n];
    const cpx = tx(cur);
    const cpy = ty(cur);
    const midX = (cpx + tx(next)) * 0.5;
    const midY = (cpy + ty(next)) * 0.5;
    ctx.quadraticCurveTo(cpx, cpy, midX, midY);
  }
  ctx.closePath();
}

/**
 * Fills one organic watercolor wash layer with concentric feathered water-on-paper edge shells
 * and a soft capillary radial gradient (airy luminous center, delicate pigment rim, zero hard edge).
 */
function fillWatercolorWashLayer(ctx, pts, cx, cy, rx, ry, rot, rgb, innerRgb, alpha) {
  // Concentric feathered outer bleed shells (soft water diffusion into cotton fibers on 100% of browsers)
  const featherShells = [
    { scale: 1.24, a: 0.08 },
    { scale: 1.17, a: 0.12 },
    { scale: 1.11, a: 0.16 },
    { scale: 1.06, a: 0.21 },
    { scale: 1.02, a: 0.26 }
  ];
  for (const sh of featherShells) {
    traceSmoothClosedPath(ctx, pts, cx, cy, sh.scale, rot);
    ctx.fillStyle = `rgba(${rgb.r},${rgb.g},${rgb.b},${(alpha * sh.a).toFixed(4)})`;
    ctx.fill();
  }

  // Main continuous translucent watercolor pool (gentle capillary edge bloom, zero circular puffs)
  traceSmoothClosedPath(ctx, pts, cx, cy, 1.0, rot);
  const rMax = Math.max(rx, ry) * 1.18;
  const grad = ctx.createRadialGradient(
    cx - rx * 0.12,
    cy - ry * 0.10,
    rMax * 0.06,
    cx,
    cy,
    rMax
  );
  grad.addColorStop(0, `rgba(${innerRgb.r},${innerRgb.g},${innerRgb.b},${(alpha * 0.56).toFixed(4)})`);
  grad.addColorStop(0.55, `rgba(${rgb.r},${rgb.g},${rgb.b},${(alpha * 0.72).toFixed(4)})`);
  grad.addColorStop(0.84, `rgba(${rgb.r},${rgb.g},${rgb.b},${(alpha * 0.92).toFixed(4)})`);
  grad.addColorStop(1, `rgba(${rgb.r},${rgb.g},${rgb.b},${(alpha * 0.38).toFixed(4)})`);
  ctx.fillStyle = grad;
  ctx.fill();
}

/**
 * Draws a single luminous, compact watercolor stain with soft organic water-on-paper edges.
 * - Continuous C1 spline washes with feathered bleed (zero polygon facets, zero straight lines, zero cotton puffs).
 * - Two-pass luminous blending: translucent source-over + lifted soft multiply so overlaps NEVER turn black.
 */
function drawWatercolorStain(ctx, drop, idx, w, h, assignedYFrac, progress = 1) {
  const m = getLayoutMetrics(w, h);
  const pal = WATERCOLOR_PALETTE[drop.emotionId] || {
    color: getEmotionMeta(drop.emotionId).color,
    yBand: 0.48
  };
  const baseRgb = hexToRgb(pal.color);
  // Lifted luminous pigment for translucent watercolor glow
  const softRgb = liftRgb(baseRgb, 0.12);
  const airyRgb = liftRgb(baseRgb, 0.28);
  // Extra-lifted jewel pigment for multiply glaze so even 6 stacked layers stay luminous and NEVER black
  const mixRgb = liftRgb(baseRgb, 0.36);

  const intensity = Math.max(1, Math.min(3, Number(drop.intensity || 1)));
  const seed = (hashString(drop.id) ^ ((drop.minuteOfDay * 2654435761) >>> 0) ^ ((idx + 1) * 977)) >>> 0;
  const rng = mulberry32(seed);

  // Tight horizontal anchor right at the note's exact hour
  const rawX = xForMinute(drop.minuteOfDay, m);
  const cx = Math.max(m.padL + w * 0.032, Math.min(w - m.padR - w * 0.032, rawX + (rng() - 0.5) * w * 0.010));
  const yFrac = Math.max(0.16, Math.min(0.82, assignedYFrac + (rng() - 0.5) * 0.045));
  const cy = m.padT + m.innerH * yFrac;

  // Gentle 1-second organic spread (easeOutCubic)
  const p = Math.max(0.06, Math.min(1, progress));
  const eased = 1 - Math.pow(1 - p, 3);
  const spread = 0.24 + 0.76 * eased;

  // Compact horizontal watercolor wash closely hugging its timestamp
  const baseUnit = Math.min(w, h);
  const baseRx = baseUnit * (intensity === 1 ? 0.068 : intensity === 2 ? 0.090 : 0.110) * spread;
  const baseRy = baseUnit * (intensity === 1 ? 0.048 : intensity === 2 ? 0.064 : 0.078) * spread;
  const baseAngle = (rng() - 0.5) * 0.42;

  // Build 3 independent smooth organic contours (primary pool, wet bleed veil, capillary glaze)
  const contourA = buildOrganicContour(baseRx, baseRy, rng);
  const contourB = buildOrganicContour(baseRx * 0.92, baseRy * 0.86, rng);
  const contourC = buildOrganicContour(baseRx * 0.84, baseRy * 0.78, rng);

  const offBx = (rng() - 0.5) * baseRx * 0.34;
  const offBy = (rng() - 0.5) * baseRy * 0.30;
  const rotB = baseAngle + (rng() - 0.5) * 0.38;

  const offCx = (rng() - 0.5) * baseRx * 0.28;
  const offCy = (rng() - 0.5) * baseRy * 0.26;
  const rotC = baseAngle + (rng() - 0.5) * 0.46;

  ctx.save();
  // Clip cleanly above the 9 h – 17 h baseline
  ctx.beginPath();
  ctx.rect(m.padL * 0.4, m.padT * 0.25, w - m.padL * 0.8, m.axisY - m.padT * 0.25 - 3);
  ctx.clip();

  // Pass 1: Primary translucent watercolor wash (source-over keeps stacked overlaps glowing & vibrant)
  ctx.globalCompositeOperation = 'source-over';
  const alphaA = (intensity === 1 ? 0.24 : intensity === 2 ? 0.32 : 0.40) * (1.14 - 0.14 * eased);
  fillWatercolorWashLayer(ctx, contourA, cx, cy, baseRx, baseRy, baseAngle, softRgb, airyRgb, alphaA);

  // Pass 2: Secondary slightly shifted wet-on-wet organic veil (natural hand-painted irregularity)
  const alphaB = (intensity === 1 ? 0.16 : intensity === 2 ? 0.22 : 0.28) * (1.12 - 0.12 * eased);
  fillWatercolorWashLayer(ctx, contourB, cx + offBx, cy + offBy, baseRx * 0.92, baseRy * 0.86, rotB, softRgb, airyRgb, alphaB);

  // Pass 3: Gentle lifted optical pigment glaze where stains cross (transparent color mixing, NEVER black)
  ctx.globalCompositeOperation = 'multiply';
  const alphaC = (intensity === 1 ? 0.15 : intensity === 2 ? 0.21 : 0.27) * (1.12 - 0.12 * eased);
  fillWatercolorWashLayer(ctx, contourC, cx + offCx, cy + offCy, baseRx * 0.84, baseRy * 0.78, rotC, mixRgb, liftRgb(baseRgb, 0.46), alphaC);

  // Pass 4: Whisper-soft central cotton paper glow so overlapping centers stay airy and luminous
  ctx.globalCompositeOperation = 'screen';
  const glowR = Math.max(baseRx, baseRy) * 0.72;
  const glowGrad = ctx.createRadialGradient(cx, cy, glowR * 0.05, cx, cy, glowR);
  glowGrad.addColorStop(0, 'rgba(255, 253, 248, 0.13)');
  glowGrad.addColorStop(1, 'rgba(255, 253, 248, 0)');
  ctx.fillStyle = glowGrad;
  ctx.beginPath();
  ctx.arc(cx, cy, glowR, 0, Math.PI * 2);
  ctx.fill();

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

  const yPosMap = assignVerticalPositions(list);
  const paper = getPaperSurface(w, h);

  const drawStaticScene = (targetCtx, items) => {
    targetCtx.clearRect(0, 0, w, h);
    targetCtx.drawImage(paper, 0, 0);
    drawTimelineGuides(targetCtx, w, h, nowMin);
    items.forEach((drop, idx) => {
      const yFrac = yPosMap.get(drop.id) ?? 0.48;
      drawWatercolorStain(targetCtx, drop, idx, w, h, yFrac, 1);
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

  // Cache static backdrop (paper + guides + all previous drops) once for silky 60fps 1-second spread
  const baseDrops = list.filter((_, i) => i !== animIndex);
  const animDrop = list[animIndex];
  const animYFrac = yPosMap.get(animDrop.id) ?? 0.48;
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
    drawWatercolorStain(ctx, animDrop, animIndex, w, h, animYFrac, t);
    if (t < 1) {
      activeAnimRaf = requestAnimationFrame(tick);
    } else {
      activeAnimRaf = 0;
    }
  };

  activeAnimRaf = requestAnimationFrame(tick);
}

/**
 * Exports a high-resolution 1600×920 PNG data URL of the current watercolor canvas.
 */
export function exportArtworkPngDataUrl(drops, { nowMin = null } = {}) {
  const off = document.createElement('canvas');
  off.width = 1600;
  off.height = 920;
  renderWatercolorArtwork(off, drops, { nowMin, animateDropId: null });
  return off.toDataURL('image/png');
}
