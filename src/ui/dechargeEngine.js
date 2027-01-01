// ============================================================================
// RISONATORE — Moteur « Décharge sans forme » (Multi-touch, réactif au geste)
// - Aucun guide, aucun cercle, aucune symétrie : pure feuille papier coton.
// - Lent : trait fin et dense.
// - Rapide : trait large, pigment plus sec (grain apparent), éclaboussures
//   projetées dans la direction du mouvement.
// - Doigt immobile : une flaque aquarelle s'étend tant qu'on appuie.
// - Multi-touch natif : plusieurs doigts peignent simultanément.
// - Couleurs superposées toujours lumineuses, jamais grises ni noires (O(1) 60 FPS).
// - Supporte la dilution dans l'eau sur 3 s jusqu'au papier blanc (Laisser partir).
// ============================================================================

import {
  getCottonPaperCanvas,
  getCottonToothMask,
  hexToRgb,
  liftRgb,
  enrichPigmentRgb,
  mulberry32
} from '../viz/watercolorBrush.js';

const dryToothCache = new Map();

function smoothstep(edge0, edge1, x) {
  const t = Math.max(0, Math.min(1, (x - edge0) / (edge1 - edge0)));
  return t * t * (3 - 2 * t);
}

/**
 * Generates a high-contrast cold-press dry-brush tooth mask where paper valleys
 * catch pigment and raised cotton ridges stay cleanly unpainted during fast sweeps.
 */
function getDryBrushToothMask(w, h) {
  const key = `${w}x${h}`;
  if (dryToothCache.has(key)) return dryToothCache.get(key);

  const TS = 360;
  const tile = document.createElement('canvas');
  tile.width = TS;
  tile.height = TS;
  const tctx = tile.getContext('2d');
  const img = tctx.createImageData(TS, TS);
  const data = img.data;
  const rng = mulberry32(441907);

  const makeGrid = (gw) => {
    const arr = new Float32Array(gw * gw);
    for (let i = 0; i < arr.length; i++) arr[i] = rng();
    return arr;
  };
  const g1 = makeGrid(24);
  const g2 = makeGrid(60);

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
      const n = sample(g1, 24, u, v) * 0.42 + sample(g2, 60, u, v) * 0.38 + rng() * 0.20;
      // Organic cold-press dry-brush tooth: cotton ridges stay white, valleys catch pigment
      const shaped = n < 0.38 ? 0 : Math.min(1, (n - 0.38) / 0.44);
      const idx = (y * TS + x) * 4;
      data[idx] = 255;
      data[idx + 1] = 255;
      data[idx + 2] = 255;
      data[idx + 3] = Math.round(shaped * 255);
    }
  }
  tctx.putImageData(img, 0, 0);

  const full = document.createElement('canvas');
  full.width = w;
  full.height = h;
  const fctx = full.getContext('2d');
  fctx.fillStyle = fctx.createPattern(tile, 'repeat');
  fctx.fillRect(0, 0, w, h);

  dryToothCache.set(key, full);
  return full;
}

function makeOffscreen(w, h) {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  return c;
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

/**
 * Multi-touch, gesture-reactive watercolor engine for « Décharge sans forme ».
 * O(1) incremental rendering onto a persistent pigment canvas so even 100+ strokes stay 60 FPS!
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
    this.toothCanvas = getCottonToothMask(this.w, this.h);
    this.dryToothCanvas = getDryBrushToothMask(this.w, this.h);

    // Persistent pigment layer (strictly separated from paper so 3s water dilution dissolves cleanly to pure white paper!)
    this.pigmentCanvas = makeOffscreen(this.w, this.h);
    this.pigmentCtx = this.pigmentCanvas.getContext('2d');

    // Tiny reusable scratch buffers for O(1) local dab compositing (never scans full 900x1600 unnecessarily!)
    this.stampCanvas = makeOffscreen(260, 260);
    this.stampCtx = this.stampCanvas.getContext('2d');
    this.chromaCanvas = makeOffscreen(260, 260);
    this.chromaCtx = this.chromaCanvas.getContext('2d');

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
   * Composites a small local textured stamp (centered at cx, cy in canvas space)
   * onto `pigmentCanvas` while keeping heavy overlaps vivid, luminous, and NEVER gray or black!
   */
  compositeLocalStamp(cx, cy, stampSize, colorHex, { sourceAlpha = 0.52, multiplyAlpha = 0.16, satAlpha = 0.34 } = {}) {
    const half = Math.ceil(stampSize * 0.5);
    const dx = Math.round(cx - half);
    const dy = Math.round(cy - half);
    const sw = Math.min(this.stampCanvas.width, stampSize);
    const sh = Math.min(this.stampCanvas.height, stampSize);
    const pctx = this.pigmentCtx;

    // 1. Apply cold-press paper tooth aligned to canvas coordinates (so grain stays anchored to paper!)
    const sctx = this.stampCtx;
    sctx.save();
    sctx.globalCompositeOperation = 'destination-in';
    sctx.globalAlpha = 1;
    sctx.drawImage(this.toothCanvas, Math.max(0, dx), Math.max(0, dy), sw, sh, Math.max(0, -dx), Math.max(0, -dy), sw, sh);
    sctx.restore();

    // 2. Wet-on-wet subtle bleed into existing touching paint (source-atop, zero halo on white paper!)
    pctx.save();
    pctx.globalCompositeOperation = 'source-atop';
    pctx.globalAlpha = Math.min(0.18, sourceAlpha * 0.28);
    pctx.drawImage(this.stampCanvas, 0, 0, sw, sh, dx + 3, dy, sw, sh);
    pctx.drawImage(this.stampCanvas, 0, 0, sw, sh, dx - 3, dy, sw, sh);
    pctx.drawImage(this.stampCanvas, 0, 0, sw, sh, dx, dy + 3, sw, sh);
    pctx.drawImage(this.stampCanvas, 0, 0, sw, sh, dx, dy - 3, sw, sh);

    // 3. Luminous watercolor body (replaces channel energy so 50 overlapping strokes stay bright & colorful!)
    pctx.globalCompositeOperation = 'source-over';
    pctx.globalAlpha = sourceAlpha;
    pctx.drawImage(this.stampCanvas, 0, 0, sw, sh, dx, dy, sw, sh);

    // 4. Very gentle lifted multiply (adds subtle jewel depth without EVER browning complementary overlaps!)
    if (multiplyAlpha > 0.01) {
      const baseRgb = hexToRgb(colorHex);
      const vividMix = liftRgb(enrichPigmentRgb(baseRgb), 0.42);
      const cctx = this.chromaCtx;
      cctx.clearRect(0, 0, sw, sh);
      cctx.globalCompositeOperation = 'source-over';
      cctx.globalAlpha = 1;
      cctx.drawImage(this.stampCanvas, 0, 0, sw, sh, 0, 0, sw, sh);
      cctx.globalCompositeOperation = 'source-in';
      cctx.fillStyle = `rgb(${vividMix.r},${vividMix.g},${vividMix.b})`;
      cctx.fillRect(0, 0, sw, sh);

      pctx.globalCompositeOperation = 'multiply';
      pctx.globalAlpha = multiplyAlpha;
      pctx.drawImage(this.chromaCanvas, 0, 0, sw, sh, dx, dy, sw, sh);
    }

    // 5. Chroma-preserving saturation restore so overlapping complementary colors NEVER turn muddy gray or brown!
    if (satAlpha > 0.01) {
      const pureRgb = enrichPigmentRgb(hexToRgb(colorHex));
      const cctx = this.chromaCtx;
      cctx.clearRect(0, 0, sw, sh);
      cctx.globalCompositeOperation = 'source-over';
      cctx.globalAlpha = 1;
      cctx.drawImage(this.stampCanvas, 0, 0, sw, sh, 0, 0, sw, sh);
      cctx.globalCompositeOperation = 'source-in';
      cctx.fillStyle = `rgb(${pureRgb.r},${pureRgb.g},${pureRgb.b})`;
      cctx.fillRect(0, 0, sw, sh);

      pctx.globalCompositeOperation = 'saturation';
      pctx.globalAlpha = satAlpha;
      pctx.drawImage(this.chromaCanvas, 0, 0, sw, sh, dx, dy, sw, sh);
    }
    pctx.restore();
  }

  /**
   * Slow gesture: fine, dense, richly pigmented watercolor mark.
   */
  paintSlowDenseDab(x, y, radius, angle, colorHex) {
    this.seedCounter += 29;
    const rng = mulberry32(this.seedCounter);
    const size = Math.min(240, Math.max(36, Math.ceil(radius * 3.4)));
    const half = size * 0.5;
    const sctx = this.stampCtx;
    sctx.clearRect(0, 0, size, size);

    const baseRgb = hexToRgb(colorHex);
    const richRgb = enrichPigmentRgb(baseRgb);
    const softRgb = liftRgb(baseRgb, 0.14);

    sctx.save();
    traceOrganicBlob(sctx, half, half, radius * 1.12, radius * 0.92, angle + (rng() - 0.5) * 0.4, rng);
    const g = sctx.createRadialGradient(half, half, radius * 0.12, half, half, radius * 1.25);
    g.addColorStop(0, `rgba(${richRgb.r},${richRgb.g},${richRgb.b},0.90)`);
    g.addColorStop(0.75, `rgba(${baseRgb.r},${baseRgb.g},${baseRgb.b},0.84)`);
    g.addColorStop(1, `rgba(${softRgb.r},${softRgb.g},${softRgb.b},0.42)`);
    sctx.fillStyle = g;
    sctx.fill();
    sctx.restore();

    this.compositeLocalStamp(x, y, size, colorHex, {
      sourceAlpha: 0.66,
      multiplyAlpha: 0.07,
      satAlpha: 0.48
    });
  }

  /**
   * Medium-to-fast gesture: expressive tapered bristle sweep that smoothly blends from
   * moist brushwork into wide, dry-textured watercolor streaks + directional splatters.
   */
  paintFastDrySweep(p0, p1, radius, speedPxMs, fastMix, vx, vy, colorHex) {
    this.seedCounter += 53;
    const rng = mulberry32(this.seedCounter);
    const angle = Math.atan2(vy, vx);
    const segLen = Math.hypot(p1.x - p0.x, p1.y - p0.y);
    const midX = (p0.x + p1.x) * 0.5;
    const midY = (p0.y + p1.y) * 0.5;

    // 1. Expressive multi-bristle watercolor sweep along segment (NO uniform sausage tube!)
    const size = Math.min(256, Math.max(88, Math.ceil(Math.max(segLen * 1.35, radius * 2.5) + radius * 1.6)));
    const half = size * 0.5;
    const sctx = this.stampCtx;
    sctx.clearRect(0, 0, size, size);

    const baseRgb = hexToRgb(colorHex);
    const richRgb = enrichPigmentRgb(baseRgb);
    const airyRgb = liftRgb(baseRgb, 0.22);

    const dryness = fastMix * Math.max(0.24, Math.min(0.95, (speedPxMs - 1.05) / 2.2));
    const bristleCount = Math.round(14 + radius * 0.44);
    const ux = Math.cos(angle);
    const uy = Math.sin(angle);
    const nx = -uy;
    const ny = ux;
    const sx0 = half + (p0.x - midX);
    const sy0 = half + (p0.y - midY);
    const sx1 = half + (p1.x - midX);
    const sy1 = half + (p1.y - midY);

    sctx.save();
    sctx.lineCap = 'round';
    sctx.lineJoin = 'round';

    // Subtle moist core when transitioning from slow->medium, fading cleanly into pure bristle grain at high speed
    const veilAlpha = Math.max(0.10, (1 - fastMix) * 0.42 + (1 - dryness) * 0.16);
    sctx.beginPath();
    sctx.moveTo(sx0, sy0);
    sctx.lineTo(sx1, sy1);
    sctx.strokeStyle = `rgba(${airyRgb.r},${airyRgb.g},${airyRgb.b},${veilAlpha.toFixed(3)})`;
    sctx.lineWidth = radius * (1.28 - dryness * 0.18);
    sctx.stroke();

    // Individual directional watercolor brush bristles with staggered tips & organic edge breakup
    for (let b = 0; b < bristleCount; b++) {
      const frac = (b / Math.max(1, bristleCount - 1)) * 2 - 1;
      const absF = Math.abs(frac);
      // Outer bristles skip more frequently at high speed for authentic ragged dry-brush edges!
      const skipProb = dryness * (0.14 + absF * 0.34);
      if (rng() < skipProb) continue;

      const jitter = (rng() - 0.5) * 0.26;
      const off = (frac + jitter) * radius * (0.94 + absF * 0.14);
      // Stagger bristle start/end along stroke direction so edges feather dynamically instead of blunt caps!
      const lead = (rng() - 0.5) * radius * 0.48;
      const trail = (rng() - 0.5) * radius * 0.48;
      const bw = Math.max(1.5, radius * (0.075 + rng() * 0.155) * (1 - absF * 0.42));
      const col = rng() > 0.38 ? richRgb : (rng() > 0.4 ? baseRgb : airyRgb);
      const a = (0.42 + rng() * 0.36) * (1 - absF * 0.22) * (1 - dryness * 0.14);

      sctx.beginPath();
      sctx.moveTo(sx0 + nx * off - ux * trail, sy0 + ny * off - uy * trail);
      sctx.lineTo(sx1 + nx * off + ux * lead, sy1 + ny * off + uy * lead);
      sctx.strokeStyle = `rgba(${col.r},${col.g},${col.b},${a.toFixed(3)})`;
      sctx.lineWidth = bw;
      sctx.stroke();
    }

    // Apply organic cold-press dry-brush tooth progressively with speed (smooth transition!)
    if (dryness > 0.08) {
      const dx = Math.round(midX - half);
      const dy = Math.round(midY - half);
      sctx.globalCompositeOperation = 'destination-in';
      sctx.globalAlpha = Math.min(0.92, 0.28 + dryness * 0.66);
      sctx.drawImage(this.dryToothCanvas, Math.max(0, dx), Math.max(0, dy), size, size, Math.max(0, -dx), Math.max(0, -dy), size, size);
    }
    sctx.restore();

    this.compositeLocalStamp(midX, midY, size, colorHex, {
      sourceAlpha: 0.62 - dryness * 0.12,
      multiplyAlpha: 0.055,
      satAlpha: 0.48
    });

    // 2. Delicate, organic directional splatters projected forward ONLY on brisk/fast gestures!
    if (speedPxMs > 1.75 && rng() < 0.62) {
      const splatterIntensity = Math.min(1, (speedPxMs - 1.70) / 2.1);
      const dropCount = Math.round(1 + splatterIntensity * 2.6);
      const pctx = this.pigmentCtx;
      pctx.save();
      for (let d = 0; d < dropCount; d++) {
        // Project fine organic droplets forward along velocity vector (narrow realistic spray cone)
        const coneAngle = angle + (rng() - 0.5) * 0.62;
        const reach = radius * (0.90 + rng() * (1.85 + splatterIntensity * 3.8));
        const tx = p1.x + Math.cos(coneAngle) * reach + (rng() - 0.5) * radius * 0.30;
        const ty = p1.y + Math.sin(coneAngle) * reach + (rng() - 0.5) * radius * 0.30;
        if (tx < -10 || tx > this.w + 10 || ty < -10 || ty > this.h + 10) continue;

        // Mostly delicate fine mist specks (1.1..3.4 px), occasionally a soft 4..6 px watercolor droplet
        const dr = 1.0 + Math.pow(rng(), 2.3) * (3.6 + splatterIntensity * 2.6);
        const stretch = 1.0 + splatterIntensity * (0.20 + rng() * 0.46);
        const col = rng() > 0.35 ? richRgb : baseRgb;
        const alpha = 0.30 + rng() * 0.36;

        pctx.globalCompositeOperation = 'source-over';
        pctx.fillStyle = `rgba(${col.r},${col.g},${col.b},${alpha.toFixed(3)})`;
        pctx.save();
        pctx.translate(tx, ty);
        pctx.rotate(coneAngle);
        pctx.beginPath();
        pctx.ellipse(0, 0, dr * stretch, dr * 0.84, 0, 0, Math.PI * 2);
        pctx.fill();
        pctx.restore();
      }
      pctx.restore();
    }
  }

  /**
   * Stationary finger dwell: expands a lush, luminous organic watercolor puddle
   * continuously while the finger stays pressed on the paper!
   */
  growDwellPuddle(ptr, dtSec) {
    ptr.holdSec += dtSec;
    const prevR = ptr.puddleRadius;
    // Capillary square-root diffusion: grows noticeably and organically as long as finger stays held
    const targetR = Math.min(126, 14 + Math.sqrt(ptr.holdSec) * 62);
    if (targetR - prevR < 0.75) return false;
    ptr.puddleRadius = targetR;

    const size = Math.min(256, Math.max(64, Math.ceil(targetR * 2.45)));
    const half = size * 0.5;
    const sctx = this.stampCtx;
    sctx.clearRect(0, 0, size, size);

    const baseRgb = hexToRgb(ptr.color);
    const airyRgb = liftRgb(baseRgb, 0.20);
    const richRgb = enrichPigmentRgb(baseRgb);
    const rng = mulberry32(ptr.puddleSeed);

    sctx.save();
    traceOrganicBlob(sctx, half, half, targetR, targetR * ptr.puddleAspect, ptr.puddleRot, rng);
    const g = sctx.createRadialGradient(half, half, targetR * 0.12, half, half, targetR * 1.12);
    // Airy water center -> richer watercolor pigment gathering along the spreading edge!
    g.addColorStop(0, `rgba(${airyRgb.r},${airyRgb.g},${airyRgb.b},0.22)`);
    g.addColorStop(0.68, `rgba(${baseRgb.r},${baseRgb.g},${baseRgb.b},0.30)`);
    g.addColorStop(0.92, `rgba(${richRgb.r},${richRgb.g},${richRgb.b},0.46)`);
    g.addColorStop(1, `rgba(${airyRgb.r},${airyRgb.g},${airyRgb.b},0.08)`);
    sctx.fillStyle = g;
    sctx.fill();
    sctx.restore();

    this.compositeLocalStamp(ptr.x, ptr.y, size, ptr.color, {
      sourceAlpha: 0.30,
      multiplyAlpha: 0.04,
      satAlpha: 0.38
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
      lastX: x,
      lastY: y,
      lastTs: now,
      lastMoveTs: now,
      emaSpeed: 0.18,
      color: this.color,
      holdSec: 0,
      puddleRadius: 11,
      puddleSeed: this.seedCounter + 7,
      puddleAspect: 0.88 + rng() * 0.24,
      puddleRot: rng() * Math.PI * 2
    };
    this.pointers.set(pointerId, ptr);
    if (wasIdle) this.onActivityChange?.(true);

    // Initial gentle touch drop under the finger
    this.paintSlowDenseDab(x, y, 10, rng() * Math.PI * 2, ptr.color);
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
    const instSpeed = dist / dt; // px / ms
    ptr.emaSpeed = ptr.emaSpeed * 0.62 + instSpeed * 0.38;
    const speed = ptr.emaSpeed;
    const angle = Math.atan2(dy, dx);

    // Reset dwell puddle when finger actively moves
    if (dist > 4.5) {
      ptr.lastMoveTs = now;
      ptr.holdSec = 0;
      ptr.puddleRadius = 11;
      ptr.puddleSeed += 37;
    }

    const fastMix = smoothstep(0.95, 1.85, speed);

    if (fastMix < 0.14) {
      // SLOW GESTURE: pure fine, dense, rich pigment stroke (6..11 px, continuous, zero splatters!)
      const radius = 6.2 + (Math.min(speed, 1.1) / 1.1) * 4.8;
      const step = Math.max(2.2, radius * 0.32);
      const count = Math.max(1, Math.ceil(dist / step));
      for (let i = 1; i <= count; i++) {
        const t = i / count;
        this.paintSlowDenseDab(ptr.x + dx * t, ptr.y + dy * t, radius, angle, ptr.color);
      }
    } else {
      // MEDIUM -> FAST GESTURE: continuous transition into wide dry-brush bristle sweeps + directional splatters!
      const extraFast = Math.max(0, Math.min(1, (speed - 1.85) / 2.2));
      const radius = 11.5 + fastMix * 17 + extraFast * 28; // smoothly widens up to ~56px on fast flings!
      const subStep = Math.max(14, radius * 0.56);
      const count = Math.max(1, Math.ceil(dist / subStep));
      let prevPt = { x: ptr.x, y: ptr.y };
      for (let i = 1; i <= count; i++) {
        const t = i / count;
        const curPt = { x: ptr.x + dx * t, y: ptr.y + dy * t };
        this.paintFastDrySweep(prevPt, curPt, radius, speed, fastMix, dx, dy, ptr.color);
        prevPt = curPt;
      }
    }

    ptr.lastX = ptr.x;
    ptr.lastY = ptr.y;
    ptr.x = x;
    ptr.y = y;
    ptr.lastTs = now;
    this.ensureLoop();
  }

  pointerUp(pointerId) {
    if (!this.pointers.has(pointerId)) return;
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
        // Stationary finger held >= 105 ms -> expand watercolor puddle continuously!
        if (now - ptr.lastMoveTs >= 105) {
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

  /**
   * Exports both the finished composite PNG (for Galerie) and the separated pigment layer
   * (so « Laisser partir » can dilute the paint in water over 3 seconds back to pure white paper!).
   */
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
