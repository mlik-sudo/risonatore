// ============================================================================
// RISONATORE — Moteur « Décharge sans forme » (v2.19)
// - Aucun guide, aucun cercle, aucune symétrie : pure feuille papier coton.
// - Passage CONTINU et progressif du trait lent au trait rapide (un seul
//   pinceau aquarelle unifié à 24 poils persistants — zéro « boudin » collé).
// - Lent : trait fin, fluide et translucide au pigment dense.
// - Rapide : longues traînées continues de poils de pinceau mouillé (sans
//   grain d'éponge) + éclaboussures fines projetées dans le sens du mouvement.
// - Doigt immobile : flaque aquarelle organique qui s'étend tant qu'on appuie.
// - Multi-touch natif : plusieurs doigts peignent simultanément.
// - Mélange optique HSL sur l'arc chromatique le plus court : deux couleurs
//   complémentaires (ex. vert Fluidité × rose Fierté) restent toujours
//   lumineuses et colorées, JAMAIS grises ni noires.
// ============================================================================

import {
  getCottonPaperCanvas,
  hexToRgb,
  liftRgb,
  enrichPigmentRgb,
  mulberry32
} from '../viz/watercolorBrush.js';

const toothLutCache = new Map();

function smoothstep(edge0, edge1, x) {
  const t = Math.max(0, Math.min(1, (x - edge0) / (edge1 - edge0)));
  return t * t * (3 - 2 * t);
}

/**
 * Generates a subtle, fine cold-press cotton fiber LUT (0.82..1.00) so wet brush
 * strokes retain authentic watercolor paper texture WITHOUT any sponge/stipple holes!
 */
function getFineCottonToothLUT(w, h) {
  const key = `${w}x${h}`;
  if (toothLutCache.has(key)) return toothLutCache.get(key);

  const TS = 256;
  const tile = new Float32Array(TS * TS);
  const rng = mulberry32(719231);
  const makeGrid = (gw) => {
    const arr = new Float32Array(gw * gw);
    for (let i = 0; i < arr.length; i++) arr[i] = rng();
    return arr;
  };
  const g1 = makeGrid(24);
  const g2 = makeGrid(64);
  const sample = (grid, gw, u, v) => {
    const gx = u * gw;
    const gy = v * gw;
    const x0 = Math.floor(gx) % gw;
    const y0 = Math.floor(gy) % gw;
    const x1 = (x0 + 1) % gw;
    const y1 = (y0 + 1) % gw;
    const fx = gx - Math.floor(gx);
    const fy = gy - Math.floor(gy);
    const a = grid[y0 * gw + x0] * (1 - fx) + grid[y0 * gw + x1] * fx;
    const b = grid[y1 * gw + x0] * (1 - fx) + grid[y1 * gw + x1] * fx;
    return a * (1 - fy) + b * fy;
  };

  for (let y = 0; y < TS; y++) {
    const v = y / TS;
    for (let x = 0; x < TS; x++) {
      const u = x / TS;
      const n = sample(g1, 24, u, v) * 0.45 + sample(g2, 64, u, v) * 0.40 + rng() * 0.15;
      // Subtle cotton sheen: keeps wet streaks silky and continuous, never blotchy sponge!
      tile[y * TS + x] = 0.84 + n * 0.16;
    }
  }

  const lut = new Float32Array(w * h);
  for (let y = 0; y < h; y++) {
    const ty = (y & 255) * TS;
    const row = y * w;
    for (let x = 0; x < w; x++) {
      lut[row + x] = tile[ty + (x & 255)];
    }
  }
  toothLutCache.set(key, lut);
  return lut;
}

function makeOffscreen(w, h) {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  return c;
}

// Fast inline RGB <-> HSL helpers (normalized [0, 1]) for zero-gray polar watercolor mixing
function rgbToHsl(r255, g255, b255, out) {
  const r = r255 / 255;
  const g = g255 / 255;
  const b = b255 / 255;
  const max = r > g ? (r > b ? r : b) : (g > b ? g : b);
  const min = r < g ? (r < b ? r : b) : (g < b ? g : b);
  const l = (max + min) * 0.5;
  const d = max - min;
  if (d < 0.0001) {
    out[0] = 0;
    out[1] = 0;
    out[2] = l;
    return;
  }
  const s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
  let h;
  if (max === r) h = (g - b) / d + (g < b ? 6 : 0);
  else if (max === g) h = (b - r) / d + 2;
  else h = (r - g) / d + 4;
  out[0] = h / 6;
  out[1] = s;
  out[2] = l;
}

function hue2rgb(p, q, t) {
  if (t < 0) t += 1;
  if (t > 1) t -= 1;
  if (t < 1 / 6) return p + (q - p) * 6 * t;
  if (t < 1 / 2) return q;
  if (t < 2 / 3) return p + (q - p) * (2 / 3 - t) * 6;
  return p;
}

function hslToRgb(h, s, l, out) {
  if (s < 0.0001) {
    const v = Math.round(l * 255);
    out[0] = v;
    out[1] = v;
    out[2] = v;
    return;
  }
  const q = l < 0.5 ? l * (1 + s) : l + s - l * s;
  const p = 2 * l - q;
  out[0] = Math.round(hue2rgb(p, q, h + 1 / 3) * 255);
  out[1] = Math.round(hue2rgb(p, q, h) * 255);
  out[2] = Math.round(hue2rgb(p, q, h - 1 / 3) * 255);
}

function traceOrganicBlob(ctx, cx, cy, rx, ry, rot, rng) {
  const N = 18;
  const p2 = rng() * Math.PI * 2;
  const p3 = rng() * Math.PI * 2;
  const p4 = rng() * Math.PI * 2;
  const a2 = 0.09 + rng() * 0.11;
  const a3 = 0.06 + rng() * 0.09;
  const a4 = 0.03 + rng() * 0.05;
  const cosR = Math.cos(rot);
  const sinR = Math.sin(rot);
  const pts = [];
  for (let i = 0; i < N; i++) {
    const th = (i / N) * Math.PI * 2;
    const mod = 1 + a2 * Math.sin(2 * th + p2) + a3 * Math.cos(3 * th + p3) + a4 * Math.sin(4 * th + p4);
    const lx = Math.cos(th) * rx * mod;
    const ly = Math.sin(th) * ry * mod;
    pts.push({
      x: cx + lx * cosR - ly * sinR,
      y: cy + lx * sinR + ly * cosR
    });
  }
  const last = pts[N - 1];
  const first = pts[0];
  ctx.beginPath();
  ctx.moveTo((last.x + first.x) * 0.5, (last.y + first.y) * 0.5);
  for (let i = 0; i < N; i++) {
    const cur = pts[i];
    const next = pts[(i + 1) % N];
    ctx.quadraticCurveTo(cur.x, cur.y, (cur.x + next.x) * 0.5, (cur.y + next.y) * 0.5);
  }
  ctx.closePath();
}

const BRISTLE_COUNT = 28;

/**
 * Multi-touch, gesture-reactive wet-watercolor engine for « Décharge sans forme ».
 * Single unified persistent-bristle brush + polar HSL shortest-arc pigment mixing.
 */
export class DechargeStudioEngine {
  constructor(displayCanvas, { color = '#3E8FAE', onFirstMark = null, onActivityChange = null } = {}) {
    this.displayCanvas = displayCanvas;
    this.displayCtx = displayCanvas.getContext('2d');
    this.w = displayCanvas.width;
    this.h = displayCanvas.height;
    this.color = color;
    this.onFirstMark = onFirstMark;
    this.onActivityChange = onActivityChange;

    this.paperCanvas = getCottonPaperCanvas(this.w, this.h, 20270101);
    this.toothLUT = getFineCottonToothLUT(this.w, this.h);

    // RAM-backed pigment layer (zero GPU->CPU readback stall for instant polar-HSL overlap mixing!)
    this.pigmentCanvas = makeOffscreen(this.w, this.h);
    this.pigmentCtx = this.pigmentCanvas.getContext('2d', { willReadFrequently: true });

    // Reusable local scratch buffer for O(1) per-segment bristle rasterization
    this.stampSizeMax = 280;
    this.stampCanvas = makeOffscreen(this.stampSizeMax, this.stampSizeMax);
    this.stampCtx = this.stampCanvas.getContext('2d', { willReadFrequently: true });

    // Reusable 3-float scratch arrays (zero GC pressure during painting)
    this._hslDst = new Float32Array(3);
    this._hslSrc = new Float32Array(3);
    this._rgbOut = new Uint8ClampedArray(3);

    this.pointers = new Map(); // pointerId -> PointerState
    this.hasMarked = false;
    this.seedCounter = 1000;
    this.rafId = 0;
    this.destroyed = false;

    this.renderDisplay();
  }

  setColor(hex) {
    this.color = hex;
  }

  getActivePointerCount() {
    return this.pointers.size;
  }

  /**
   * Composites the local scratch buffer `(0, 0, sw, sh)` onto `pigmentCanvas` at `(dx, dy)`
   * using optical polar-HSL shortest-arc watercolor mixing whenever two distinct pigments cross.
   * Guarantees Green (Fluidité) x Pink (Fierté) and every other pair stay vibrantly colored, NEVER gray!
   */
  blendStampPolarHSL(dx, dy, sw, sh, { opacity = 0.72, maxAlpha = 0.86, selfGain = 0.56 } = {}) {
    const x0 = Math.max(0, dx);
    const y0 = Math.max(0, dy);
    const x1 = Math.min(this.w, dx + sw);
    const y1 = Math.min(this.h, dy + sh);
    const cw = x1 - x0;
    const ch = y1 - y0;
    if (cw <= 0 || ch <= 0) return;

    const sx0 = x0 - dx;
    const sy0 = y0 - dy;
    const stampData = this.stampCtx.getImageData(sx0, sy0, cw, ch).data;
    const pigImg = this.pigmentCtx.getImageData(x0, y0, cw, ch);
    const pigData = pigImg.data;
    const toothLUT = this.toothLUT;
    const fullW = this.w;

    const hslDst = this._hslDst;
    const hslSrc = this._hslSrc;
    const rgbOut = this._rgbOut;

    for (let py = 0; py < ch; py++) {
      const worldRow = (y0 + py) * fullW + x0;
      const localRow = py * cw;
      for (let px = 0; px < cw; px++) {
        const i4 = (localRow + px) * 4;
        const saRaw = stampData[i4 + 3];
        if (saRaw < 3) continue;

        const tooth = toothLUT[worldRow + px];
        const srcA = Math.min(maxAlpha, (saRaw / 255) * opacity * tooth);
        if (srcA < 0.004) continue;

        const sr = stampData[i4];
        const sg = stampData[i4 + 1];
        const sb = stampData[i4 + 2];
        const daRaw = pigData[i4 + 3];

        // Case 1: Fresh cotton paper (no underlying pigment -> direct fast copy!)
        if (daRaw < 3) {
          pigData[i4] = sr;
          pigData[i4 + 1] = sg;
          pigData[i4 + 2] = sb;
          pigData[i4 + 3] = Math.round(srcA * 255);
          continue;
        }

        const da = daRaw / 255;
        const dr = pigData[i4];
        const dg = pigData[i4 + 1];
        const db = pigData[i4 + 2];
        const diff = Math.abs(sr - dr) + Math.abs(sg - dg) + Math.abs(sb - db);

        // Case 2A: Same pigment layering on itself -> luminous watercolor glaze without opaque boudin look
        if (diff < 26) {
          const outA = Math.min(maxAlpha, da + srcA * (1 - da) * selfGain);
          const blend = 0.28;
          pigData[i4] = Math.round(dr + (sr - dr) * blend);
          pigData[i4 + 1] = Math.round(dg + (sg - dg) * blend);
          pigData[i4 + 2] = Math.round(db + (sb - db) * blend);
          pigData[i4 + 3] = Math.round(outA * 255);
          continue;
        }

        // Case 2B: Two distinct pigments crossing -> polar HSL shortest-arc mixing (ZERO gray ever!)
        rgbToHsl(dr, dg, db, hslDst);
        rgbToHsl(sr, sg, sb, hslSrc);

        const w = Math.min(0.76, (srcA * 0.94) / (da * 0.72 + srcA * 0.94));
        let deltaH = hslSrc[0] - hslDst[0];
        if (deltaH > 0.5) deltaH -= 1;
        else if (deltaH < -0.5) deltaH += 1;

        const outH = (hslDst[0] + deltaH * w + 1) % 1;
        // Preserve vibrant jewel chroma even across exact complementary pairs (e.g. Green x Pink -> Teal/Iris/Orchid!)
        const avgS = hslDst[1] * (1 - w) + hslSrc[1] * w;
        const outS = Math.min(0.92, Math.max(0.56, avgS * 1.08));
        // Gentle luminous watercolor glaze depth (never darkens to black mud!)
        const avgL = hslDst[2] * (1 - w) + hslSrc[2] * w;
        const outL = Math.max(0.42, Math.min(0.74, avgL - 0.025));

        hslToRgb(outH, outS, outL, rgbOut);
        const outA = Math.min(0.90, da + srcA * (1 - da * 0.52));

        pigData[i4] = rgbOut[0];
        pigData[i4 + 1] = rgbOut[1];
        pigData[i4 + 2] = rgbOut[2];
        pigData[i4 + 3] = Math.round(outA * 255);
      }
    }

    this.pigmentCtx.putImageData(pigImg, x0, y0);
  }

  /**
   * Builds 28 persistent wet watercolor hairs grouped into natural wet tufts.
   * Real wet squirrel-hair brushes clump into organic flowing ribbons with delicate
   * fine edge filaments — NEVER evenly spaced comb/rake lines!
   */
  createPersistentBristles(x, y, rng) {
    // 6 organic wet-hair tuft centers across [-0.94, +0.94]
    const tuftCenters = [-0.84, -0.52, -0.18, 0.14, 0.48, 0.82].map((c) => c + (rng() - 0.5) * 0.12);
    const bristles = [];
    for (let i = 0; i < BRISTLE_COUNT; i++) {
      const tuft = tuftCenters[i % tuftCenters.length];
      const slot = Math.max(-1, Math.min(1, tuft + (rng() - 0.5) * 0.28));
      const absS = Math.abs(slot);
      bristles.push({
        slot,
        absS,
        // Wide inner wet ribbons + fine expressive outer filaments
        widthRatio: (0.78 + rng() * 0.92) * (1 - absS * 0.36),
        // Very long wavelength (~700..1500 px) -> continuous wet streaks, zero sponge dots!
        freq: 0.0042 + rng() * 0.0046,
        phase: rng() * Math.PI * 2,
        // Natural staggered tail length so strokes feather out smoothly when lifting the finger!
        tailFactor: 0.35 + rng() * 0.95,
        shade: rng() < 0.38 ? 1 : (rng() < 0.78 ? 0 : -1),
        splitBias: 0.18 + absS * 0.62 + rng() * 0.16,
        prevX: x,
        prevY: y,
        initialized: false
      });
    }
    return bristles;
  }

  /**
   * Single unified progressive wet-brush stroke renderer.
   * Seamless butt-joined persistent wet hair tufts inside a soft watery gradient ribbon:
   * ZERO segment-joint beads, ZERO comb/rake rigidity, ZERO "boudins"!
   */
  paintUnifiedWetSegment(ptr, x, y, nx, ny, dist, speedPxMs, vx, vy, { isTail = false } = {}) {
    const prevR = ptr.smoothRadius;
    const prevSpeedNorm = smoothstep(0.16, 2.25, ptr.prevEmaSpeed);
    const curSpeedNorm = smoothstep(0.16, 2.25, speedPxMs);

    // Graceful entry taper over first 30px
    const entryTaper = Math.min(1, 0.42 + (ptr.distTravelled / 30) * 0.58);

    // Smooth continuous width curve:
    // slow (v=0): ~4.6px fine wet line -> medium (v=0.45): ~17px -> fast (v=1.0): ~40px lush wet sweep!
    const targetR = isTail ? prevR * 0.72 : (4.6 + Math.pow(curSpeedNorm, 1.16) * 36.5) * entryTaper;
    ptr.smoothRadius = isTail ? targetR : (ptr.smoothRadius * 0.74 + targetR * 0.26);
    const curR = ptr.smoothRadius;
    const avgR = (prevR + curR) * 0.5;
    const v = (prevSpeedNorm + curSpeedNorm) * 0.5;

    const spreadPrev = prevR * (0.58 + prevSpeedNorm * 0.44);
    const spreadCur = curR * (0.58 + curSpeedNorm * 0.44);
    const ux = dist > 0.001 ? (x - ptr.x) / dist : 1;
    const uy = dist > 0.001 ? (y - ptr.y) / dist : 0;

    let minX = Math.min(ptr.x, x) - avgR * 1.45;
    let maxX = Math.max(ptr.x, x) + avgR * 1.45;
    let minY = Math.min(ptr.y, y) - avgR * 1.45;
    let maxY = Math.max(ptr.y, y) + avgR * 1.45;

    const hairTargets = new Array(BRISTLE_COUNT);
    for (let i = 0; i < BRISTLE_COUNT; i++) {
      const b = ptr.bristles[i];
      const sway = Math.sin(ptr.distTravelled * b.freq * 0.65 + b.phase) * curR * 0.10 * v;
      // On lift-off tail, each hair glides forward by its own organic staggered distance!
      const tailExtend = isTail ? dist * b.tailFactor : 0;
      const hx = (isTail ? ptr.x + ux * tailExtend : x) + nx * (b.slot * spreadCur + sway);
      const hy = (isTail ? ptr.y + uy * tailExtend : y) + ny * (b.slot * spreadCur + sway);
      const px0 = b.initialized ? b.prevX : (ptr.x + nx * (b.slot * spreadPrev));
      const py0 = b.initialized ? b.prevY : (ptr.y + ny * (b.slot * spreadPrev));
      hairTargets[i] = { px0, py0, hx, hy };

      if (px0 - 14 < minX) minX = px0 - 14;
      if (px0 + 14 > maxX) maxX = px0 + 14;
      if (py0 - 14 < minY) minY = py0 - 14;
      if (py0 + 14 > maxY) maxY = py0 + 14;
      if (hx - 14 < minX) minX = hx - 14;
      if (hx + 14 > maxX) maxX = hx + 14;
      if (hy - 14 < minY) minY = hy - 14;
      if (hy + 14 > maxY) maxY = hy + 14;
    }

    const pad = Math.ceil(Math.max(8, avgR * 0.35));
    const bx = Math.floor(minX - pad);
    const by = Math.floor(minY - pad);
    const bw = Math.min(this.stampSizeMax, Math.max(16, Math.ceil(maxX - minX + pad * 2)));
    const bh = Math.min(this.stampSizeMax, Math.max(16, Math.ceil(maxY - minY + pad * 2)));

    const sctx = this.stampCtx;
    sctx.clearRect(0, 0, bw, bh);

    const baseRgb = hexToRgb(ptr.color);
    const richRgb = enrichPigmentRgb(baseRgb);
    const airyRgb = liftRgb(baseRgb, 0.24);

    sctx.save();
    sctx.lineJoin = 'round';

    // 1. Miter-joined wet-water ribbon across the brush body (exact previous normal -> current normal: ZERO curve creases!)
    const veilPeak = isTail ? 0.14 : (0.36 - v * 0.14);
    const r0 = prevR * (1.02 - prevSpeedNorm * 0.06);
    const r1 = curR * (1.02 - curSpeedNorm * 0.06);
    const pNx = ptr.hasPrevNormal ? ptr.prevNx : nx;
    const pNy = ptr.hasPrevNormal ? ptr.prevNy : ny;
    const midX = (ptr.x + x) * 0.5 - bx;
    const midY = (ptr.y + y) * 0.5 - by;
    const gradR = Math.max(4, avgR * 1.12);
    const wGrad = sctx.createLinearGradient(
      midX - nx * gradR,
      midY - ny * gradR,
      midX + nx * gradR,
      midY + ny * gradR
    );
    wGrad.addColorStop(0, `rgba(${airyRgb.r},${airyRgb.g},${airyRgb.b},0)`);
    wGrad.addColorStop(0.18, `rgba(${baseRgb.r},${baseRgb.g},${baseRgb.b},${(veilPeak * 0.85).toFixed(3)})`);
    wGrad.addColorStop(0.50, `rgba(${airyRgb.r},${airyRgb.g},${airyRgb.b},${veilPeak.toFixed(3)})`);
    wGrad.addColorStop(0.82, `rgba(${baseRgb.r},${baseRgb.g},${baseRgb.b},${(veilPeak * 0.85).toFixed(3)})`);
    wGrad.addColorStop(1, `rgba(${airyRgb.r},${airyRgb.g},${airyRgb.b},0)`);

    sctx.fillStyle = wGrad;
    sctx.beginPath();
    sctx.moveTo(ptr.x - bx + pNx * r0, ptr.y - by + pNy * r0);
    sctx.lineTo(x - bx + nx * r1, y - by + ny * r1);
    sctx.lineTo(x - bx - nx * r1, y - by - ny * r1);
    sctx.lineTo(ptr.x - bx - pNx * r0, ptr.y - by - pNy * r0);
    sctx.closePath();
    sctx.fill();

    // 2. 28 continuous wet-brush tufted bristles (exact endpoint continuity, zero overlap double-hit!)
    sctx.lineCap = isTail ? 'round' : 'butt';
    for (let i = 0; i < BRISTLE_COUNT; i++) {
      const b = ptr.bristles[i];
      const ht = hairTargets[i];

      const wave = 0.5 + 0.5 * Math.sin(ptr.distTravelled * b.freq + b.phase);
      const dryCut = v * b.splitBias * 0.56;
      const wetness = Math.max(0, Math.min(1, (wave + (1 - v) * 0.88 - dryCut) / 0.55));

      if (wetness > 0.08) {
        const hairW = Math.max(
          1.4,
          avgR * (0.19 + (1 - v) * 0.12) * b.widthRatio * (0.52 + wetness * 0.58) * (isTail ? 0.65 : 1)
        );
        const col = b.shade > 0 ? richRgb : (b.shade === 0 ? baseRgb : airyRgb);
        const hairAlpha = (0.20 + wetness * 0.34) * (1 - b.absS * 0.22) * (isTail ? 0.68 : 1);

        sctx.beginPath();
        sctx.moveTo(ht.px0 - bx, ht.py0 - by);
        sctx.lineTo(ht.hx - bx, ht.hy - by);
        sctx.strokeStyle = `rgba(${col.r},${col.g},${col.b},${hairAlpha.toFixed(3)})`;
        sctx.lineWidth = hairW;
        sctx.stroke();
      }

      b.prevX = ht.hx;
      b.prevY = ht.hy;
      b.initialized = true;
    }

    // 3. Soft watercolor pigment pooling along the outer edges of slow/medium wet strokes
    if (!isTail && v < 0.65) {
      const edgeStr = (1 - v / 0.65) * 0.22;
      const e0 = prevR * 0.80;
      const e1 = curR * 0.80;
      sctx.lineCap = 'butt';
      sctx.strokeStyle = `rgba(${richRgb.r},${richRgb.g},${richRgb.b},${edgeStr.toFixed(3)})`;
      sctx.lineWidth = Math.max(1.2, avgR * 0.20);
      sctx.beginPath();
      sctx.moveTo(ptr.x + pNx * e0 - bx, ptr.y + pNy * e0 - by);
      sctx.lineTo(x + nx * e1 - bx, y + ny * e1 - by);
      sctx.moveTo(ptr.x - pNx * e0 - bx, ptr.y - pNy * e0 - by);
      sctx.lineTo(x - nx * e1 - bx, y - ny * e1 - by);
      sctx.stroke();
    }
    sctx.restore();

    ptr.prevNx = nx;
    ptr.prevNy = ny;
    ptr.hasPrevNormal = true;

    // Composite onto persistent pigment layer using polar-HSL optical watercolor mixing!
    this.blendStampPolarHSL(bx, by, bw, bh, {
      opacity: isTail ? 0.52 : (0.74 - v * 0.08),
      maxAlpha: 0.84,
      selfGain: 0.36 + v * 0.12
    });

    // 4. Delicate directional wet splatters projected forward ONLY on brisk/fast gestures!
    if (!isTail && speedPxMs > 1.72) {
      this.seedCounter += 53;
      const rng = mulberry32(this.seedCounter);
      if (rng() < 0.54) {
        const intensity = Math.min(1, (speedPxMs - 1.68) / 2.2);
        const dropCount = Math.round(1 + intensity * 2.3);
        const angle = Math.atan2(vy, vx);
        this.paintDirectionalSplatters(x, y, curR, angle, intensity, dropCount, ptr.color, rng);
      }
    }
  }

  /**
   * Projects fine directional wet watercolor droplets along the movement vector,
   * composited through polar-HSL mixing so splatters crossing complementary colors stay luminous too!
   */
  paintDirectionalSplatters(originX, originY, radius, angle, intensity, dropCount, colorHex, rng) {
    const baseRgb = hexToRgb(colorHex);
    const richRgb = enrichPigmentRgb(baseRgb);

    for (let d = 0; d < dropCount; d++) {
      const coneAngle = angle + (rng() - 0.5) * 0.58;
      const reach = radius * (0.95 + rng() * (1.85 + intensity * 3.6));
      const tx = originX + Math.cos(coneAngle) * reach + (rng() - 0.5) * radius * 0.28;
      const ty = originY + Math.sin(coneAngle) * reach + (rng() - 0.5) * radius * 0.28;
      if (tx < -8 || tx > this.w + 8 || ty < -8 || ty > this.h + 8) continue;

      const dr = 1.1 + Math.pow(rng(), 2.3) * (3.4 + intensity * 2.4);
      const stretch = 1.0 + intensity * (0.22 + rng() * 0.45);
      const box = Math.min(36, Math.max(12, Math.ceil(dr * stretch * 3.2)));
      const half = box * 0.5;
      const sctx = this.stampCtx;
      sctx.clearRect(0, 0, box, box);

      const col = rng() > 0.35 ? richRgb : baseRgb;
      const alpha = 0.45 + rng() * 0.38;
      sctx.save();
      sctx.translate(half, half);
      sctx.rotate(coneAngle);
      sctx.fillStyle = `rgba(${col.r},${col.g},${col.b},${alpha.toFixed(3)})`;
      sctx.beginPath();
      sctx.ellipse(0, 0, dr * stretch, dr * 0.82, 0, 0, Math.PI * 2);
      sctx.fill();
      sctx.restore();

      this.blendStampPolarHSL(Math.round(tx - half), Math.round(ty - half), box, box, {
        opacity: 0.78,
        maxAlpha: 0.84,
        selfGain: 0.45
      });
    }
  }

  /**
   * Stationary finger dwell: expands a lush, luminous organic watercolor puddle
   * continuously while the finger stays pressed on the paper!
   */
  growDwellPuddle(ptr, dtSec) {
    ptr.holdSec += dtSec;
    const prevR = ptr.puddleRadius;
    const targetR = Math.min(118, 12 + Math.sqrt(ptr.holdSec) * 58);
    if (targetR - prevR < 0.85) return false;
    ptr.puddleRadius = targetR;

    const size = Math.min(this.stampSizeMax, Math.max(60, Math.ceil(targetR * 2.42)));
    const half = size * 0.5;
    const sctx = this.stampCtx;
    sctx.clearRect(0, 0, size, size);

    const baseRgb = hexToRgb(ptr.color);
    const airyRgb = liftRgb(baseRgb, 0.22);
    const richRgb = enrichPigmentRgb(baseRgb);
    const rng = mulberry32(ptr.puddleSeed);

    sctx.save();
    traceOrganicBlob(sctx, half, half, targetR, targetR * ptr.puddleAspect, ptr.puddleRot, rng);
    const g = sctx.createRadialGradient(half, half, targetR * 0.08, half, half, targetR * 1.10);
    g.addColorStop(0, `rgba(${airyRgb.r},${airyRgb.g},${airyRgb.b},0.20)`);
    g.addColorStop(0.68, `rgba(${baseRgb.r},${baseRgb.g},${baseRgb.b},0.26)`);
    g.addColorStop(0.90, `rgba(${richRgb.r},${richRgb.g},${richRgb.b},0.36)`);
    g.addColorStop(1, `rgba(${airyRgb.r},${airyRgb.g},${airyRgb.b},0.0)`);
    sctx.fillStyle = g;
    sctx.fill();
    sctx.restore();

    this.blendStampPolarHSL(Math.round(ptr.x - half), Math.round(ptr.y - half), size, size, {
      opacity: 0.30,
      maxAlpha: 0.72,
      selfGain: 0.24
    });
    return true;
  }

  markFirstTouch() {
    if (this.hasMarked) return;
    this.hasMarked = true;
    this.onFirstMark?.();
  }

  pointerDown(pointerId, x, y) {
    this.markFirstTouch();
    this.seedCounter += 101;
    const rng = mulberry32(this.seedCounter);
    const now = performance.now();
    const wasIdle = this.pointers.size === 0;

    const ptr = {
      id: pointerId,
      x,
      y,
      lastTs: now,
      lastMoveTs: now,
      emaSpeed: 0.12,
      prevEmaSpeed: 0.12,
      smoothRadius: 4.8,
      distTravelled: 0,
      lastUx: 1,
      lastUy: 0,
      prevNx: 0,
      prevNy: 1,
      hasPrevNormal: false,
      color: this.color,
      holdSec: 0,
      puddleRadius: 10,
      puddleSeed: this.seedCounter + 7,
      puddleAspect: 0.88 + rng() * 0.24,
      puddleRot: rng() * Math.PI * 2,
      bristles: this.createPersistentBristles(x, y, rng)
    };
    this.pointers.set(pointerId, ptr);
    if (wasIdle) this.onActivityChange?.(true);

    // Delicate translucent initial water touch (NOT a heavy dot!)
    const size = 28;
    const half = 14;
    const sctx = this.stampCtx;
    sctx.clearRect(0, 0, size, size);
    const baseRgb = hexToRgb(ptr.color);
    const airyRgb = liftRgb(baseRgb, 0.18);
    sctx.save();
    traceOrganicBlob(sctx, half, half, 5.2, 4.8, rng() * Math.PI * 2, rng);
    const g = sctx.createRadialGradient(half, half, 0.6, half, half, 6.2);
    g.addColorStop(0, `rgba(${baseRgb.r},${baseRgb.g},${baseRgb.b},0.55)`);
    g.addColorStop(1, `rgba(${airyRgb.r},${airyRgb.g},${airyRgb.b},0.12)`);
    sctx.fillStyle = g;
    sctx.fill();
    sctx.restore();
    this.blendStampPolarHSL(Math.round(x - half), Math.round(y - half), size, size, {
      opacity: 0.56,
      maxAlpha: 0.78,
      selfGain: 0.35
    });

    this.ensureLoop();
  }

  pointerMove(pointerId, x, y) {
    const ptr = this.pointers.get(pointerId);
    if (!ptr) return;

    const now = performance.now();
    const dx = x - ptr.x;
    const dy = y - ptr.y;
    const dist = Math.hypot(dx, dy);
    if (dist < 2.2) return;

    const dt = Math.max(4, now - ptr.lastTs);
    const instSpeed = Math.min(5.0, dist / dt); // px / ms
    ptr.prevEmaSpeed = ptr.emaSpeed;
    // Smooth speed EMA so transitions slow <-> fast glide organically without jumps!
    ptr.emaSpeed = ptr.emaSpeed * 0.72 + instSpeed * 0.28;

    // Reset dwell puddle when finger actively moves
    if (dist > 4.5) {
      ptr.lastMoveTs = now;
      ptr.holdSec = 0;
      ptr.puddleRadius = 10;
      ptr.puddleSeed += 37;
    }

    const ux = dx / dist;
    const uy = dy / dist;
    const nx = -uy;
    const ny = ux;
    ptr.lastUx = ux;
    ptr.lastUy = uy;

    // Subdivide very long fast jumps into smooth ~44px sub-segments so bristles stay within local stamp bounds
    const maxSeg = 48;
    const steps = Math.max(1, Math.ceil(dist / maxSeg));
    const sx = ptr.x;
    const sy = ptr.y;

    for (let s = 1; s <= steps; s++) {
      const t = s / steps;
      const tx = sx + dx * t;
      const ty = sy + dy * t;
      const segDist = dist / steps;
      ptr.distTravelled += segDist;
      this.paintUnifiedWetSegment(ptr, tx, ty, nx, ny, segDist, ptr.emaSpeed, dx, dy);
      ptr.x = tx;
      ptr.y = ty;
      ptr.prevEmaSpeed = ptr.emaSpeed;
    }

    ptr.lastTs = now;
    this.ensureLoop();
  }

  pointerUp(pointerId) {
    const ptr = this.pointers.get(pointerId);
    if (!ptr) return;
    // Feathered wet-brush lift-off tail so fast sweeps taper organically instead of ending in a blunt ruler cut!
    if (ptr.distTravelled > 16 && ptr.smoothRadius > 7) {
      const tailLen = Math.min(34, ptr.smoothRadius * 0.92);
      const nx = -ptr.lastUy;
      const ny = ptr.lastUx;
      this.paintUnifiedWetSegment(
        ptr,
        ptr.x + ptr.lastUx * tailLen,
        ptr.y + ptr.lastUy * tailLen,
        nx,
        ny,
        tailLen,
        ptr.emaSpeed * 0.85,
        ptr.lastUx,
        ptr.lastUy,
        { isTail: true }
      );
    }
    this.pointers.delete(pointerId);
    if (this.pointers.size === 0) {
      this.onActivityChange?.(false);
    }
    this.renderDisplay();
  }

  ensureLoop() {
    if (this.rafId || this.destroyed) return;
    let lastFrameMs = performance.now();
    const tick = (now) => {
      this.rafId = 0;
      if (this.destroyed) return;
      const dtSec = Math.min(0.06, Math.max(0.004, (now - lastFrameMs) / 1000));
      lastFrameMs = now;

      let anyActive = false;
      for (const ptr of this.pointers.values()) {
        anyActive = true;
        if (now - ptr.lastMoveTs >= 110) {
          this.growDwellPuddle(ptr, dtSec);
        }
      }

      this.renderDisplay();
      if (anyActive) {
        this.rafId = requestAnimationFrame(tick);
      }
    };
    this.rafId = requestAnimationFrame(tick);
  }

  renderDisplay() {
    const ctx = this.displayCtx;
    ctx.clearRect(0, 0, this.w, this.h);
    ctx.drawImage(this.paperCanvas, 0, 0);
    ctx.drawImage(this.pigmentCanvas, 0, 0);
  }

  exportFinishedArtwork() {
    const out = makeOffscreen(this.w, this.h);
    const octx = out.getContext('2d');
    octx.drawImage(this.paperCanvas, 0, 0);
    octx.drawImage(this.pigmentCanvas, 0, 0);
    return {
      dataUrl: out.toDataURL('image/png'),
      paperCanvas: this.paperCanvas,
      pigmentCanvas: this.pigmentCanvas,
      w: this.w,
      h: this.h
    };
  }

  destroy() {
    this.destroyed = true;
    this.pointers.clear();
    if (this.rafId) {
      cancelAnimationFrame(this.rafId);
      this.rafId = 0;
    }
  }
}
