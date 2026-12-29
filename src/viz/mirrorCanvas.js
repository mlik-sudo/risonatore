// ============================================================================
// RISONATORE — Toile aquarelle générative (Miroir Émotionnel)
// - Papier minéral grainé, rendu déterministe haute résolution (export PNG 1600x1040)
// - Lavis aquarelle à bords humides (*bloom* organique, 0 polygone dur) pour le pôle ouvert
// - Nappes indigo denses au bas pour la fatigue
// - Coups de brosse secs nerveux pour stress / frustration / colère
// - Deux modes : Frise du quart (9h-17h) ou Composition libre
// ============================================================================

import { getEmotionMeta } from './fluxEngine.js';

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

function hexToRgb(hex) {
  const clean = hex.replace('#', '');
  return {
    r: parseInt(clean.slice(0, 2), 16),
    g: parseInt(clean.slice(2, 4), 16),
    b: parseInt(clean.slice(4, 6), 16)
  };
}

function drawPaperTexture(ctx, w, h) {
  ctx.fillStyle = '#F7F3EA';
  ctx.fillRect(0, 0, w, h);

  // Warm radial paper vignette
  const vg = ctx.createRadialGradient(w * 0.5, h * 0.45, Math.min(w, h) * 0.15, w * 0.5, h * 0.5, Math.max(w, h) * 0.72);
  vg.addColorStop(0, 'rgba(255, 253, 248, 0.35)');
  vg.addColorStop(1, 'rgba(218, 209, 193, 0.28)');
  ctx.fillStyle = vg;
  ctx.fillRect(0, 0, w, h);

  // Subtle mineral paper fiber flecks
  const rng = mulberry32(20261227);
  ctx.fillStyle = 'rgba(130, 118, 98, 0.045)';
  const dots = Math.min(1800, Math.round((w * h) / 420));
  for (let i = 0; i < dots; i++) {
    const x = rng() * w;
    const y = rng() * h;
    const s = 0.8 + rng() * 1.8;
    ctx.fillRect(x, y, s, s * 0.7);
  }
}

/**
 * Draws an organic watercolor wash with soft wet-edge bloom (no hard polygon edges!).
 */
function drawWatercolorWash(ctx, cx, cy, radius, hex, intensity, rng) {
  const { r, g, b } = hexToRgb(hex);
  const layers = 4 + intensity;

  ctx.save();
  ctx.globalCompositeOperation = 'multiply';

  for (let l = 0; l < layers; l++) {
    const ox = (rng() - 0.5) * radius * 0.48;
    const oy = (rng() - 0.5) * radius * 0.44;
    const rad = radius * (0.68 + rng() * 0.52);

    // Radial gradient with pigment pooling slightly denser toward outer wet edge (classic watercolor bloom)
    const grad = ctx.createRadialGradient(cx + ox, cy + oy, rad * 0.08, cx + ox, cy + oy, rad);
    const baseAlpha = 0.075 + intensity * 0.028;
    grad.addColorStop(0, `rgba(${r},${g},${b},${(baseAlpha * 0.85).toFixed(3)})`);
    grad.addColorStop(0.68, `rgba(${r},${g},${b},${(baseAlpha * 1.05).toFixed(3)})`);
    grad.addColorStop(0.88, `rgba(${r},${g},${b},${(baseAlpha * 1.35).toFixed(3)})`);
    grad.addColorStop(1, `rgba(${r},${g},${b},0)`);

    ctx.fillStyle = grad;
    ctx.beginPath();
    const steps = 28;
    for (let s = 0; s <= steps; s++) {
      const ang = (s / steps) * Math.PI * 2;
      const wobble = 1 + Math.sin(ang * 3 + l * 1.7) * 0.09 + Math.cos(ang * 5 - l) * 0.05;
      const px = cx + ox + Math.cos(ang) * rad * wobble;
      const py = cy + oy + Math.sin(ang) * rad * wobble * 0.92;
      if (s === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    }
    ctx.closePath();
    ctx.fill();
  }

  ctx.restore();
}

/**
 * Draws a heavy indigo sediment pool near the bottom for Fatigue / Lassitude.
 */
function drawIndigoPool(ctx, cx, cy, radius, hex, intensity, rng) {
  const { r, g, b } = hexToRgb(hex);
  ctx.save();
  ctx.globalCompositeOperation = 'multiply';

  for (let l = 0; l < 4 + intensity; l++) {
    const ox = (rng() - 0.5) * radius * 0.65;
    const oy = (rng() - 0.5) * radius * 0.25;
    const rx = radius * (0.95 + rng() * 0.55);
    const ry = radius * (0.36 + rng() * 0.22);
    const grad = ctx.createRadialGradient(cx + ox, cy + oy, rx * 0.1, cx + ox, cy + oy, rx);
    const a = 0.11 + intensity * 0.035;
    grad.addColorStop(0, `rgba(${r},${g},${b},${a.toFixed(3)})`);
    grad.addColorStop(0.75, `rgba(${r},${g},${b},${(a * 0.9).toFixed(3)})`);
    grad.addColorStop(1, `rgba(${r},${g},${b},0)`);

    ctx.save();
    ctx.translate(cx + ox, cy + oy);
    ctx.scale(1, ry / rx);
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.arc(0, 0, rx, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  ctx.restore();
}

/**
 * Draws dry-brush textured strokes for Stress / Frustration / Colère.
 */
function drawDryBrush(ctx, cx, cy, radius, hex, intensity, rng) {
  const { r, g, b } = hexToRgb(hex);
  ctx.save();
  ctx.globalCompositeOperation = 'multiply';
  ctx.lineCap = 'round';

  const strokeCount = 10 + intensity * 7;
  for (let i = 0; i < strokeCount; i++) {
    const ang = (rng() - 0.5) * 0.55 - 0.12;
    const len = radius * (0.7 + rng() * 0.95);
    const sx = cx + (rng() - 0.5) * radius * 0.7 - Math.cos(ang) * len * 0.5;
    const sy = cy + (rng() - 0.5) * radius * 0.7 - Math.sin(ang) * len * 0.5;
    const ex = sx + Math.cos(ang) * len;
    const ey = sy + Math.sin(ang) * len;
    const midX = (sx + ex) * 0.5 + (rng() - 0.5) * radius * 0.22;
    const midY = (sy + ey) * 0.5 + (rng() - 0.5) * radius * 0.22;

    const alpha = 0.16 + rng() * 0.22;
    ctx.strokeStyle = `rgba(${r},${g},${b},${alpha.toFixed(3)})`;
    ctx.lineWidth = Math.max(1, (1.2 + rng() * 2.8) * (radius / 55));

    ctx.beginPath();
    ctx.moveTo(sx, sy);
    ctx.quadraticCurveTo(midX, midY, ex, ey);
    ctx.stroke();
  }

  // Tiny pigment splatters
  ctx.fillStyle = `rgba(${r},${g},${b},0.28)`;
  for (let s = 0; s < 5 + intensity * 3; s++) {
    const px = cx + (rng() - 0.5) * radius * 1.4;
    const py = cy + (rng() - 0.5) * radius * 1.2;
    const pr = 0.8 + rng() * 2.1;
    ctx.beginPath();
    ctx.arc(px, py, pr, 0, Math.PI * 2);
    ctx.fill();
  }

  ctx.restore();
}

/**
 * Renders the complete deterministic artwork onto any target Canvas (screen OR 1600x1040 export).
 */
export function renderWatercolorArtwork(canvas, drops, { layout = 'frise' } = {}) {
  if (!canvas) return;
  const ctx = canvas.getContext('2d');
  const w = canvas.width;
  const h = canvas.height;
  if (!w || !h) return;

  drawPaperTexture(ctx, w, h);

  const sorted = [...(Array.isArray(drops) ? drops : [])].sort((a, b) => a.minuteOfDay - b.minuteOfDay);
  if (sorted.length === 0) {
    ctx.save();
    ctx.fillStyle = 'rgba(82, 90, 85, 0.45)';
    ctx.font = `italic ${Math.round(Math.min(w, h) * 0.055)}px Georgia, serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('Papier vierge — dépose une touche ci-dessous', w / 2, h / 2);
    ctx.restore();
    return;
  }

  const baseUnit = Math.min(w, h);

  sorted.forEach((drop, idx) => {
    const meta = getEmotionMeta(drop.emotionId);
    const intensity = Math.max(1, Math.min(3, Number(drop.intensity || 1)));
    const seed = (drop.minuteOfDay * 131 + idx * 977 + meta.id.charCodeAt(0) * 37) >>> 0;
    const rng = mulberry32(seed);

    let cx, cy;
    if (layout === 'frise') {
      // Horizontal timeline 09:00 (540) -> 17:00 (1020)
      const normX = Math.max(0, Math.min(1, (drop.minuteOfDay - 540) / 480));
      cx = w * (0.1 + normX * 0.8) + (rng() - 0.5) * w * 0.03;
      if (meta.style === 'wash') {
        cy = h * (0.24 + rng() * 0.24);
      } else if (meta.style === 'pool') {
        cy = h * (0.68 + rng() * 0.16);
      } else {
        cy = h * (0.48 + rng() * 0.22);
      }
    } else {
      // Free organic composition around the golden center
      const ang = idx * 2.39996 + rng() * 0.4;
      const dist = (0.1 + Math.sqrt((idx + 0.5) / sorted.length) * 0.34);
      cx = w * (0.5 + Math.cos(ang) * dist * 1.15);
      cy = h * (0.5 + Math.sin(ang) * dist * 0.85);
    }

    const radius = baseUnit * (0.11 + intensity * 0.045);

    if (meta.style === 'wash') {
      drawWatercolorWash(ctx, cx, cy, radius, meta.color, intensity, rng);
    } else if (meta.style === 'pool') {
      drawIndigoPool(ctx, cx, cy, radius, meta.color, intensity, rng);
    } else {
      drawDryBrush(ctx, cx, cy, radius * 0.85, meta.color, intensity, rng);
    }
  });
}

/**
 * Exports a Retina 1600×1040 PNG data URL of the current artwork.
 */
export function exportArtworkPngDataUrl(drops, { layout = 'frise' } = {}) {
  const off = document.createElement('canvas');
  off.width = 1600;
  off.height = 1040;
  renderWatercolorArtwork(off, drops, { layout });
  return off.toDataURL('image/png');
}
