// ============================================================================
// RISONATORE — Toile aquarelle sur papier coton (Miroir Émotionnel · 9 h – 17 h)
// Utilise le même pinceau aquarelle humide sur humide que le Mandala (`watercolorBrush.js`) :
// - Bords doux et ondulés (zéro dentelure, zéro facette)
// - Trait qui s'affine aux extrémités, couleurs riches (poches concentrées / transparence)
// - Fusion humide quand deux couleurs se touchent (jamais noir)
// - Taches compactes proches de leur heure ; répartition verticale si même moment
// - Ne peint JAMAIS les heures à venir ni les heures sans note (papier blanc)
// - Étalement doux d'une nouvelle trace en 1 seconde (1000 ms), puis fixe
// ============================================================================

import { getEmotionMeta } from './fluxEngine.js';
import {
  WATERCOLOR_PALETTE,
  mulberry32,
  getCottonPaperCanvas,
  buildWatercolorSpine,
  renderWetStrokeWash,
  fuseWetWashOntoPigmentCanvas
} from './watercolorBrush.js';

export { WATERCOLOR_PALETTE };

const SHIFT_START_MIN = 9 * 60; // 9 h 00 (540)
const SHIFT_END_MIN = 17 * 60;  // 17 h 00 (1020)
const SHIFT_SPAN_MIN = SHIFT_END_MIN - SHIFT_START_MIN; // 480

let activeAnimRaf = 0;

function hashString(str) {
  let h = 2166136261 >>> 0;
  const s = String(str || '');
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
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
 * Draws the subtle 9 h – 17 h paper axis & faint vertical guides.
 * Guarantees "10 h 59" is always rendered cleanly on 1 single line without clipping.
 */
function drawTimelineGuides(ctx, w, h, nowMin) {
  const m = getLayoutMetrics(w, h);
  const ticks = [9, 11, 13, 15, 17];

  ctx.save();
  ctx.strokeStyle = 'rgba(92, 110, 118, 0.085)';
  ctx.lineWidth = Math.max(1, w / 980);
  for (const hr of ticks) {
    const x = Math.round(xForMinute(hr * 60, m)) + 0.5;
    ctx.beginPath();
    ctx.moveTo(x, m.padT * 0.65);
    ctx.lineTo(x, m.axisY);
    ctx.stroke();
  }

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
 * Distributes stains vertically whenever multiple notes fall at or near the same moment (±22 min),
 * so simultaneous emotions spread harmoniously in height instead of piling onto one spot.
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
 * Generates a natural short hand-painted watercolor brush gesture centered tightly on the note's hour,
 * fed directly into the shared wet-on-wet watercolor brush (`watercolorBrush.js`).
 */
function buildDropBrushGesture(drop, idx, w, h, assignedYFrac) {
  const m = getLayoutMetrics(w, h);
  const pal = WATERCOLOR_PALETTE[drop.emotionId] || {
    color: getEmotionMeta(drop.emotionId).color,
    yBand: 0.48
  };
  const intensity = Math.max(1, Math.min(3, Number(drop.intensity || 1)));
  const seed = (hashString(drop.id) ^ ((drop.minuteOfDay * 2654435761) >>> 0) ^ ((idx + 1) * 977)) >>> 0;
  const rng = mulberry32(seed);

  const rawX = xForMinute(drop.minuteOfDay, m);
  const cx = Math.max(m.padL + w * 0.04, Math.min(w - m.padR - w * 0.04, rawX + (rng() - 0.5) * w * 0.010));
  const yFrac = Math.max(0.16, Math.min(0.81, assignedYFrac + (rng() - 0.5) * 0.04));
  const cy = m.padT + m.innerH * yFrac;

  const baseUnit = Math.min(w, h);
  // Natural flowing brushstroke proportion (no boxy/diamond shape: graceful wet sweep centered on its hour!)
  const halfLen = baseUnit * (intensity === 1 ? 0.072 : intensity === 2 ? 0.102 : 0.132);
  const baseRadius = baseUnit * (intensity === 1 ? 0.028 : intensity === 2 ? 0.036 : 0.044);
  const angle = (rng() - 0.5) * 0.44;
  const bend = (rng() - 0.5) * baseRadius * 1.45;
  const sWave = (rng() - 0.5) * baseRadius * 0.75;

  const cos = Math.cos(angle);
  const sin = Math.sin(angle);
  const pts = [];
  const N = 9;
  for (let i = 0; i < N; i++) {
    const u = (i / (N - 1)) * 2 - 1; // -1 .. +1
    const lx = u * halfLen;
    const ly = (1 - u * u) * bend + Math.sin(u * Math.PI) * sWave;
    // Slight natural speed modulation (slower in the middle so pigment pools richly, tapered airy tips!)
    const dt = i === 0 ? 0 : Math.round(24 + (1 - Math.abs(u)) * 38);
    const prevT = pts.length ? pts[pts.length - 1].t : 0;
    pts.push({
      x: cx + lx * cos - ly * sin,
      y: cy + lx * sin + ly * cos,
      t: prevT + dt
    });
  }

  return {
    colorHex: pal.color,
    baseRadius,
    seed,
    spine: buildWatercolorSpine(pts, baseRadius)
  };
}

function makeCanvas(w, h) {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  return c;
}

/**
 * Paints a list of drops onto a persistent pigment layer with true wet-on-wet color fusion,
 * clipped cleanly above the 9 h – 17 h baseline.
 */
function paintDropsToPigmentLayer(pigmentCtx, items, yPosMap, w, h, washCanvas, scratchCanvas, bloomMap = null) {
  const m = getLayoutMetrics(w, h);
  pigmentCtx.save();
  pigmentCtx.beginPath();
  pigmentCtx.rect(m.padL * 0.35, m.padT * 0.2, w - m.padL * 0.7, m.axisY - m.padT * 0.2 - 3);
  pigmentCtx.clip();

  items.forEach((drop, idx) => {
    const yFrac = yPosMap.get(drop.id) ?? 0.48;
    const bloom = bloomMap?.has(drop.id) ? bloomMap.get(drop.id) : 1;
    const g = buildDropBrushGesture(drop, idx, w, h, yFrac);
    renderWetStrokeWash(washCanvas, g.spine, {
      colorHex: g.colorHex,
      baseRadius: g.baseRadius,
      seed: g.seed,
      bloomProgress: bloom,
      transforms: null,
      clipCircle: null,
      fastPreview: false
    });
    fuseWetWashOntoPigmentCanvas(pigmentCtx, washCanvas, scratchCanvas, g.colorHex, {
      clipCircle: null,
      bleedStrength: 0.35 + 0.65 * bloom,
      baseRadius: g.baseRadius
    });
  });

  pigmentCtx.restore();
}

export function stopMirrorSpreadAnimation() {
  if (activeAnimRaf) {
    cancelAnimationFrame(activeAnimRaf);
    activeAnimRaf = 0;
  }
}

/**
 * Renders the 9 h – 17 h watercolor paper artwork onto any Canvas using the shared wet-on-wet brush.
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
  const paper = getCottonPaperCanvas(w, h, 20261230);
  const washCanvas = makeCanvas(w, h);
  const scratchCanvas = makeCanvas(w, h);

  const reducedMotion =
    typeof window !== 'undefined' &&
    window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

  const animIndex =
    animateDropId && !reducedMotion
      ? list.findIndex((d) => d.id === animateDropId)
      : -1;

  if (animIndex === -1) {
    const pigment = makeCanvas(w, h);
    paintDropsToPigmentLayer(pigment.getContext('2d'), list, yPosMap, w, h, washCanvas, scratchCanvas);
    ctx.clearRect(0, 0, w, h);
    ctx.drawImage(paper, 0, 0);
    drawTimelineGuides(ctx, w, h, nowMin);
    ctx.drawImage(pigment, 0, 0);
    return;
  }

  // Bake all previous drops once onto `basePigment` for silky 60fps 1-second wet-paper bloom
  const baseDrops = list.filter((_, i) => i !== animIndex);
  const animDrop = list[animIndex];
  const basePigment = makeCanvas(w, h);
  paintDropsToPigmentLayer(basePigment.getContext('2d'), baseDrops, yPosMap, w, h, washCanvas, scratchCanvas);

  const framePigment = makeCanvas(w, h);
  const framePigmentCtx = framePigment.getContext('2d');
  const animGesture = buildDropBrushGesture(animDrop, animIndex, w, h, yPosMap.get(animDrop.id) ?? 0.48);
  const m = getLayoutMetrics(w, h);

  const DURATION_MS = 1000;
  const startMs = performance.now();

  const tick = (now) => {
    const t = Math.min(1, (now - startMs) / DURATION_MS);

    framePigmentCtx.clearRect(0, 0, w, h);
    framePigmentCtx.drawImage(basePigment, 0, 0);
    framePigmentCtx.save();
    framePigmentCtx.beginPath();
    framePigmentCtx.rect(m.padL * 0.35, m.padT * 0.2, w - m.padL * 0.7, m.axisY - m.padT * 0.2 - 3);
    framePigmentCtx.clip();

    renderWetStrokeWash(washCanvas, animGesture.spine, {
      colorHex: animGesture.colorHex,
      baseRadius: animGesture.baseRadius,
      seed: animGesture.seed,
      bloomProgress: t,
      transforms: null,
      clipCircle: null,
      fastPreview: false
    });
    fuseWetWashOntoPigmentCanvas(framePigmentCtx, washCanvas, scratchCanvas, animGesture.colorHex, {
      clipCircle: null,
      bleedStrength: 0.35 + 0.65 * t,
      baseRadius: animGesture.baseRadius
    });
    framePigmentCtx.restore();

    ctx.clearRect(0, 0, w, h);
    ctx.drawImage(paper, 0, 0);
    drawTimelineGuides(ctx, w, h, nowMin);
    ctx.drawImage(framePigment, 0, 0);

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
