// ============================================================================
// RISONATORE — Moteur Aquarelle & Symétrie Miroir (Mandala de l'instant)
// - Pinceau aquarelle réaliste : bords irréguliers, pigment plus dense sur
//   les bords (capillarité interne), grain du papier coton, zéro halo pâle.
// - Fusion lumineuse des couleurs (source-over + multiply éclairci, jamais noir).
// - Symétrie miroir diédrale en direct (6, 8 ou 12 branches = 12, 16 ou 24 traits).
// - Guides légers (cercles + rayons) affichés au dessin, invisibles à « Terminer ».
// - Couleur strictement confinée dans le cercle ; rendu incrémental 60 FPS fluide.
// ============================================================================

export const MANDALA_SIZE = 1000;
export const MANDALA_CENTER = MANDALA_SIZE * 0.5;
export const MANDALA_RADIUS = Math.round(MANDALA_SIZE * 0.468); // remplit presque toute la largeur

const cachedPaper = { canvas: null };
const cachedTooth = { canvas: null };
const cachedGuides = new Map();
const dabSpriteCache = new Map();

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
  const clean = String(hex || '#5FA0BA').replace('#', '');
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

function enrichRgb(rgb, factor = 0.86) {
  // Deepens saturation slightly for the capillary drying edge without ever turning muddy/gray
  const avg = (rgb.r + rgb.g + rgb.b) / 3;
  const sat = (v) => Math.max(0, Math.min(255, Math.round(avg + (v - avg) * 1.18)));
  return {
    r: Math.round(sat(rgb.r) * factor),
    g: Math.round(sat(rgb.g) * factor),
    b: Math.round(sat(rgb.b) * factor)
  };
}

/**
 * Computes all 2 * branches dihedral mirror-symmetric coordinates around (cx, cy).
 * Each branch has a direct rotated point and a bilaterally mirrored point.
 */
export function computeDihedralPoints(x, y, branches, cx = MANDALA_CENTER, cy = MANDALA_CENTER) {
  const dx = x - cx;
  const dy = y - cy;
  const out = [];
  const step = (Math.PI * 2) / branches;
  for (let k = 0; k < branches; k++) {
    const theta = k * step;
    const cos = Math.cos(theta);
    const sin = Math.sin(theta);
    // Direct rotation
    out.push({
      x: cx + dx * cos - dy * sin,
      y: cy + dx * sin + dy * cos,
      angle: theta
    });
    // Mirror across vertical axis (-dx, dy), then rotate
    out.push({
      x: cx + -dx * cos - dy * sin,
      y: cy + -dx * sin + dy * cos,
      angle: -theta
    });
  }
  return out;
}

/**
 * Cold-press cotton watercolor paper backdrop (warm ivory-white with tactile mineral tooth).
 */
function getMandalaPaperCanvas() {
  if (cachedPaper.canvas) return cachedPaper.canvas;
  const c = document.createElement('canvas');
  c.width = MANDALA_SIZE;
  c.height = MANDALA_SIZE;
  const ctx = c.getContext('2d');

  ctx.fillStyle = '#FCFBF7';
  ctx.fillRect(0, 0, MANDALA_SIZE, MANDALA_SIZE);

  // Gentle paper warmth toward corners
  const vg = ctx.createRadialGradient(
    MANDALA_CENTER,
    MANDALA_CENTER,
    MANDALA_RADIUS * 0.25,
    MANDALA_CENTER,
    MANDALA_CENTER,
    MANDALA_SIZE * 0.72
  );
  vg.addColorStop(0, 'rgba(255, 255, 253, 0.40)');
  vg.addColorStop(1, 'rgba(222, 214, 198, 0.22)');
  ctx.fillStyle = vg;
  ctx.fillRect(0, 0, MANDALA_SIZE, MANDALA_SIZE);

  // Fine cold-press cotton grain
  const rng = mulberry32(20260419);
  for (let i = 0; i < 6200; i++) {
    const x = rng() * MANDALA_SIZE;
    const y = rng() * MANDALA_SIZE;
    const s = 0.8 + rng() * 2.1;
    const warm = rng() > 0.45;
    ctx.fillStyle = warm
      ? `rgba(164, 150, 130, ${(0.020 + rng() * 0.028).toFixed(3)})`
      : `rgba(255, 255, 255, ${(0.20 + rng() * 0.24).toFixed(3)})`;
    ctx.fillRect(x, y, s * 1.2, s * 0.85);
  }

  cachedPaper.canvas = c;
  return c;
}

/**
 * Reusable cold-press cotton paper tooth alpha mask (modulates pigment density so
 * watercolor settles naturally in paper valleys and breathes lightly over paper ridges).
 */
function getPaperToothMask() {
  if (cachedTooth.canvas) return cachedTooth.canvas;
  const tile = document.createElement('canvas');
  const TS = 250;
  tile.width = TS;
  tile.height = TS;
  const tctx = tile.getContext('2d');
  const img = tctx.createImageData(TS, TS);
  const data = img.data;
  const rng = mulberry32(991731);

  // Build smooth multi-octave tileable paper tooth (coarse cotton dimples + fine fiber)
  const coarseW = 25;
  const coarse = new Float32Array(coarseW * coarseW);
  for (let i = 0; i < coarse.length; i++) coarse[i] = rng();

  const medW = 50;
  const med = new Float32Array(medW * medW);
  for (let i = 0; i < med.length; i++) med[i] = rng();

  const sampleBilinear = (grid, gw, u, v) => {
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
      const n1 = sampleBilinear(coarse, coarseW, u, v);
      const n2 = sampleBilinear(med, medW, u, v);
      const n3 = rng();
      const val = n1 * 0.45 + n2 * 0.35 + n3 * 0.20;
      // Alpha range 0.62..1.00 -> visible organic cotton granulation without breaking continuity
      const alpha = Math.round((0.62 + val * 0.38) * 255);
      const idx = (y * TS + x) * 4;
      data[idx] = 255;
      data[idx + 1] = 255;
      data[idx + 2] = 255;
      data[idx + 3] = alpha;
    }
  }
  tctx.putImageData(img, 0, 0);

  const full = document.createElement('canvas');
  full.width = MANDALA_SIZE;
  full.height = MANDALA_SIZE;
  const fctx = full.getContext('2d');
  const pat = fctx.createPattern(tile, 'repeat');
  fctx.fillStyle = pat;
  fctx.fillRect(0, 0, MANDALA_SIZE, MANDALA_SIZE);

  cachedTooth.canvas = full;
  return full;
}

/**
 * Generates and caches very light Mandala guides (concentric circles + radial rays).
 * Shown ONLY while painting; omitted completely when tapping « Terminer ».
 */
function getMandalaGuidesCanvas(branches) {
  if (cachedGuides.has(branches)) return cachedGuides.get(branches);
  const c = document.createElement('canvas');
  c.width = MANDALA_SIZE;
  c.height = MANDALA_SIZE;
  const ctx = c.getContext('2d');

  ctx.save();
  // Outer containment circle (clean, delicate graphite)
  ctx.strokeStyle = 'rgba(72, 94, 102, 0.28)';
  ctx.lineWidth = 1.8;
  ctx.beginPath();
  ctx.arc(MANDALA_CENTER, MANDALA_CENTER, MANDALA_RADIUS, 0, Math.PI * 2);
  ctx.stroke();

  // Two whisper-light concentric inner reference circles
  ctx.strokeStyle = 'rgba(72, 94, 102, 0.13)';
  ctx.lineWidth = 1.2;
  ctx.setLineDash([6, 8]);
  for (const frac of [0.33, 0.66]) {
    ctx.beginPath();
    ctx.arc(MANDALA_CENTER, MANDALA_CENTER, MANDALA_RADIUS * frac, 0, Math.PI * 2);
    ctx.stroke();
  }
  ctx.setLineDash([]);

  // Radial rays matching chosen symmetry (6, 8, or 12 branches)
  ctx.strokeStyle = 'rgba(72, 94, 102, 0.13)';
  ctx.lineWidth = 1.1;
  const step = (Math.PI * 2) / branches;
  for (let k = 0; k < branches; k++) {
    const a = -Math.PI * 0.5 + k * step;
    ctx.beginPath();
    ctx.moveTo(MANDALA_CENTER, MANDALA_CENTER);
    ctx.lineTo(
      MANDALA_CENTER + Math.cos(a) * MANDALA_RADIUS,
      MANDALA_CENTER + Math.sin(a) * MANDALA_RADIUS
    );
    ctx.stroke();
  }

  // Subtle center compass dot
  ctx.fillStyle = 'rgba(72, 94, 102, 0.34)';
  ctx.beginPath();
  ctx.arc(MANDALA_CENTER, MANDALA_CENTER, 3.4, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();

  cachedGuides.set(branches, c);
  return c;
}

/**
 * Pre-renders a small set of irregular organic bristle-dab alpha stamps (hard-ish organic contour,
 * zero soft pale outer halo) so stamping 24 mirrored copies per move stays ultra-fast (< 0.4 ms).
 */
function getOrganicDabSprites() {
  if (dabSpriteCache.size > 0) return dabSpriteCache;
  const S = 96;
  const half = S * 0.5;
  const baseR = S * 0.38;

  for (let variant = 0; variant < 6; variant++) {
    const c = document.createElement('canvas');
    c.width = S;
    c.height = S;
    const ctx = c.getContext('2d');
    const rng = mulberry32(4100 + variant * 7919);

    const N = 20;
    const p2 = rng() * Math.PI * 2;
    const p3 = rng() * Math.PI * 2;
    const p5 = rng() * Math.PI * 2;
    const p7 = rng() * Math.PI * 2;
    const pts = [];
    for (let i = 0; i < N; i++) {
      const th = (i / N) * Math.PI * 2;
      const mod =
        1 +
        0.13 * Math.sin(2 * th + p2) +
        0.10 * Math.cos(3 * th + p3) +
        0.07 * Math.sin(5 * th + p5) +
        0.045 * Math.cos(7 * th + p7);
      pts.push({
        x: half + Math.cos(th) * baseR * mod,
        y: half + Math.sin(th) * baseR * mod
      });
    }

    // Smooth closed spline organic watercolor dab (irregular border, solid core, zero pale halo)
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
    ctx.fillStyle = '#000000';
    ctx.fill();

    // Add 2–3 tiny micro-scallop pigment beads right on the edge for authentic water-on-paper irregularity
    for (let b = 0; b < 3; b++) {
      const th = rng() * Math.PI * 2;
      const dist = baseR * (0.76 + rng() * 0.24);
      const br = baseR * (0.14 + rng() * 0.14);
      ctx.beginPath();
      ctx.arc(half + Math.cos(th) * dist, half + Math.sin(th) * dist, br, 0, Math.PI * 2);
      ctx.fill();
    }

    dabSpriteCache.set(variant, c);
  }
  return dabSpriteCache;
}

function makeOffscreen(w = MANDALA_SIZE, h = MANDALA_SIZE) {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  return c;
}

/**
 * Interactive 60 FPS Mandala Watercolor Symmetry Engine.
 */
export class MandalaStudioEngine {
  constructor(displayCanvas, { branches = 8, color = '#5FA0BA', radius = 18 } = {}) {
    this.displayCanvas = displayCanvas;
    this.displayCtx = displayCanvas.getContext('2d');
    this.branches = branches;
    this.color = color;
    this.radius = radius;

    this.paperCanvas = getMandalaPaperCanvas();
    this.toothCanvas = getPaperToothMask();
    this.dabSprites = getOrganicDabSprites();

    // Persistent committed watercolor pigment layer (strictly clipped to circle)
    this.committedCanvas = makeOffscreen();
    this.committedCtx = this.committedCanvas.getContext('2d');

    // Live active stroke mask (only newly dragged delta is stamped on pointermove -> 60 FPS!)
    this.liveMaskCanvas = makeOffscreen();
    this.liveMaskCtx = this.liveMaskCanvas.getContext('2d');

    // Scratch buffers reused for watercolor capillary edge + paper grain compositing
    this.erodedCanvas = makeOffscreen();
    this.erodedCtx = this.erodedCanvas.getContext('2d');
    this.wetCanvas = makeOffscreen();
    this.wetCtx = this.wetCanvas.getContext('2d');
    this.mixCanvas = makeOffscreen();
    this.mixCtx = this.mixCanvas.getContext('2d');

    this.strokes = [];
    this.activeStroke = null;
    this.stepCounter = 0;
    this.rafPending = false;
    this.destroyed = false;

    this.renderDisplay();
  }

  setColor(hex) {
    this.color = hex;
  }

  setRadius(radius) {
    this.radius = radius;
  }

  setBranches(branches) {
    this.branches = branches;
    this.scheduleDisplay();
  }

  getStrokeCount() {
    return this.strokes.length;
  }

  /**
   * Stamps one irregular organic brush dab across all 2*branches mirrored symmetries
   * into the target mask context (clipped strictly inside the Mandala circle).
   */
  stampSymmetricDab(maskCtx, x, y, radius, branches, seedIdx) {
    const syms = computeDihedralPoints(x, y, branches);
    const rng = mulberry32((seedIdx * 2654435761) >>> 0);
    const sprite = this.dabSprites.get(seedIdx % this.dabSprites.size);
    // Natural brush pressure / organic width irregularity
    const scaleJitter = 0.84 + rng() * 0.34;
    const drawSize = radius * 2.55 * scaleJitter;
    const baseRot = rng() * Math.PI * 2;

    maskCtx.save();
    maskCtx.beginPath();
    maskCtx.arc(MANDALA_CENTER, MANDALA_CENTER, MANDALA_RADIUS, 0, Math.PI * 2);
    maskCtx.clip();

    for (let i = 0; i < syms.length; i++) {
      const p = syms[i];
      // Fast reject dabs far outside the circle
      const d2 = (p.x - MANDALA_CENTER) ** 2 + (p.y - MANDALA_CENTER) ** 2;
      if (d2 > (MANDALA_RADIUS + drawSize) ** 2) continue;

      maskCtx.save();
      maskCtx.translate(p.x, p.y);
      maskCtx.rotate(baseRot + p.angle);
      maskCtx.drawImage(sprite, -drawSize * 0.5, -drawSize * 0.5, drawSize, drawSize);
      maskCtx.restore();
    }

    maskCtx.restore();
  }

  stampSegmentToMask(maskCtx, p0, p1, radius, branches) {
    const dist = Math.hypot(p1.x - p0.x, p1.y - p0.y);
    const spacing = Math.max(2.6, radius * 0.28);
    const steps = Math.max(1, Math.ceil(dist / spacing));
    for (let s = 1; s <= steps; s++) {
      const t = s / steps;
      const sx = p0.x + (p1.x - p0.x) * t;
      const sy = p0.y + (p1.y - p0.y) * t;
      this.stepCounter += 1;
      this.stampSymmetricDab(maskCtx, sx, sy, radius, branches, this.stepCounter);
    }
  }

  /**
   * Turns a binary irregular stroke mask into authentic watercolor pigment:
   * - Lighter translucent interior showing cotton paper grain
   * - Denser capillary pigment pooling strictly INSIDE the irregular edge (ZERO pale outer halo!)
   * - Builds both luminous body (`wetCanvas`) and lifted optical fusion layer (`mixCanvas`)
   */
  renderWatercolorBuffersFromMask(maskCanvas, colorHex, radius, includeCapillaryEdge) {
    const baseRgb = hexToRgb(colorHex);
    const bodyRgb = liftRgb(baseRgb, 0.14);
    const rimRgb = enrichRgb(baseRgb, 0.88);
    const mixRgb = liftRgb(baseRgb, 0.28);

    const wctx = this.wetCtx;
    wctx.clearRect(0, 0, MANDALA_SIZE, MANDALA_SIZE);

    // 1. Translucent watercolor interior body
    wctx.globalCompositeOperation = 'source-over';
    wctx.globalAlpha = 1;
    wctx.drawImage(maskCanvas, 0, 0);
    wctx.globalCompositeOperation = 'source-in';
    wctx.fillStyle = `rgba(${bodyRgb.r},${bodyRgb.g},${bodyRgb.b},0.62)`;
    wctx.fillRect(0, 0, MANDALA_SIZE, MANDALA_SIZE);

    // 2. Capillary pigment pooling strictly INSIDE the irregular border (pigment plus dense sur les bords!)
    if (includeCapillaryEdge) {
      const e = Math.max(1.8, Math.min(4.8, radius * 0.24));
      const ectx = this.erodedCtx;
      ectx.clearRect(0, 0, MANDALA_SIZE, MANDALA_SIZE);
      // Morphological erosion (intersection of 4 shifted copies -> exact inner core, shrunk by e px)
      ectx.globalCompositeOperation = 'source-over';
      ectx.globalAlpha = 1;
      ectx.drawImage(maskCanvas, 0, 0);
      ectx.globalCompositeOperation = 'destination-in';
      ectx.drawImage(maskCanvas, e, 0);
      ectx.drawImage(maskCanvas, -e, 0);
      ectx.drawImage(maskCanvas, 0, e);
      ectx.drawImage(maskCanvas, 0, -e);

      // Build pure inner capillary rim inside mixCanvas temporarily
      const rctx = this.mixCtx;
      rctx.clearRect(0, 0, MANDALA_SIZE, MANDALA_SIZE);
      rctx.globalCompositeOperation = 'source-over';
      rctx.globalAlpha = 1;
      rctx.drawImage(maskCanvas, 0, 0);
      rctx.globalCompositeOperation = 'destination-out';
      rctx.globalAlpha = 0.96;
      rctx.drawImage(this.erodedCanvas, 0, 0);

      // Tint the inner irregular rim with richer pigment (ZERO pixel outside maskCanvas!)
      rctx.globalCompositeOperation = 'source-in';
      rctx.globalAlpha = 1;
      rctx.fillStyle = `rgba(${rimRgb.r},${rimRgb.g},${rimRgb.b},0.46)`;
      rctx.fillRect(0, 0, MANDALA_SIZE, MANDALA_SIZE);

      // Paint denser inner capillary rim strictly atop the wet watercolor body
      wctx.globalCompositeOperation = 'source-over';
      wctx.globalAlpha = 1;
      wctx.drawImage(this.mixCanvas, 0, 0);
    }

    // 3. Modulate with cold-press cotton paper grain (tooth shows right inside the pigment!)
    wctx.globalCompositeOperation = 'destination-in';
    wctx.globalAlpha = 1;
    wctx.drawImage(this.toothCanvas, 0, 0);

    // 4. Prepare luminous lifted pigment buffer for optical multiply fusion (never turns muddy black!)
    const mctx = this.mixCtx;
    mctx.clearRect(0, 0, MANDALA_SIZE, MANDALA_SIZE);
    mctx.globalCompositeOperation = 'source-over';
    mctx.globalAlpha = 1;
    mctx.drawImage(maskCanvas, 0, 0);
    mctx.globalCompositeOperation = 'source-in';
    mctx.fillStyle = `rgba(${mixRgb.r},${mixRgb.g},${mixRgb.b},0.50)`;
    mctx.fillRect(0, 0, MANDALA_SIZE, MANDALA_SIZE);
    mctx.globalCompositeOperation = 'destination-in';
    mctx.drawImage(this.toothCanvas, 0, 0);
  }

  /**
   * Composites wet watercolor buffers onto target context with luminous color fusion.
   */
  compositeWatercolorTo(targetCtx) {
    targetCtx.save();
    targetCtx.beginPath();
    targetCtx.arc(MANDALA_CENTER, MANDALA_CENTER, MANDALA_RADIUS, 0, Math.PI * 2);
    targetCtx.clip();

    // Pass 1: Luminous watercolor body (keeps overlapping layers bright & jewel-like)
    targetCtx.globalCompositeOperation = 'source-over';
    targetCtx.globalAlpha = 0.62;
    targetCtx.drawImage(this.wetCanvas, 0, 0);

    // Pass 2: Optical lifted multiply fusion (blue + yellow -> luminous green, coral + gold -> apricot, NEVER black)
    targetCtx.globalCompositeOperation = 'multiply';
    targetCtx.globalAlpha = 0.56;
    targetCtx.drawImage(this.mixCanvas, 0, 0);

    targetCtx.restore();
  }

  startStroke(x, y) {
    const d = Math.hypot(x - MANDALA_CENTER, y - MANDALA_CENTER);
    if (d > MANDALA_RADIUS + this.radius * 0.6) return false;

    this.liveMaskCtx.clearRect(0, 0, MANDALA_SIZE, MANDALA_SIZE);
    this.activeStroke = {
      color: this.color,
      radius: this.radius,
      branches: this.branches,
      seedStart: this.stepCounter + 1,
      points: [{ x, y }]
    };
    this.stepCounter += 1;
    this.stampSymmetricDab(this.liveMaskCtx, x, y, this.radius, this.branches, this.stepCounter);
    this.scheduleDisplay();
    return true;
  }

  moveStroke(x, y) {
    if (!this.activeStroke) return;
    const pts = this.activeStroke.points;
    const prev = pts[pts.length - 1];
    const dist = Math.hypot(x - prev.x, y - prev.y);
    if (dist < 2.2) return;

    pts.push({ x, y });
    this.stampSegmentToMask(
      this.liveMaskCtx,
      prev,
      { x, y },
      this.activeStroke.radius,
      this.activeStroke.branches
    );
    this.scheduleDisplay();
  }

  endStroke() {
    if (!this.activeStroke) return;
    const finished = this.activeStroke;
    this.activeStroke = null;

    // Bake full capillary-edge + paper-grain watercolor wash onto committedCanvas
    this.renderWatercolorBuffersFromMask(this.liveMaskCanvas, finished.color, finished.radius, true);
    this.compositeWatercolorTo(this.committedCtx);
    this.liveMaskCtx.clearRect(0, 0, MANDALA_SIZE, MANDALA_SIZE);
    this.strokes.push(finished);
    this.renderDisplay();
  }

  undo() {
    if (!this.strokes.length) return false;
    this.strokes.pop();
    this.rebuildCommittedFromHistory();
    this.renderDisplay();
    return true;
  }

  rebuildCommittedFromHistory() {
    this.committedCtx.clearRect(0, 0, MANDALA_SIZE, MANDALA_SIZE);
    const savedCounter = this.stepCounter;
    for (const stroke of this.strokes) {
      this.liveMaskCtx.clearRect(0, 0, MANDALA_SIZE, MANDALA_SIZE);
      this.stepCounter = stroke.seedStart - 1;
      const pts = stroke.points;
      if (!pts.length) continue;
      this.stepCounter += 1;
      this.stampSymmetricDab(this.liveMaskCtx, pts[0].x, pts[0].y, stroke.radius, stroke.branches, this.stepCounter);
      for (let i = 1; i < pts.length; i++) {
        this.stampSegmentToMask(this.liveMaskCtx, pts[i - 1], pts[i], stroke.radius, stroke.branches);
      }
      this.renderWatercolorBuffersFromMask(this.liveMaskCanvas, stroke.color, stroke.radius, true);
      this.compositeWatercolorTo(this.committedCtx);
    }
    this.liveMaskCtx.clearRect(0, 0, MANDALA_SIZE, MANDALA_SIZE);
    this.stepCounter = savedCounter;
  }

  scheduleDisplay() {
    if (this.rafPending || this.destroyed) return;
    this.rafPending = true;
    requestAnimationFrame(() => {
      this.rafPending = false;
      if (!this.destroyed) this.renderDisplay();
    });
  }

  renderDisplay() {
    const ctx = this.displayCtx;
    ctx.clearRect(0, 0, MANDALA_SIZE, MANDALA_SIZE);
    // 1. Warm cotton paper
    ctx.drawImage(this.paperCanvas, 0, 0);
    // 2. All committed watercolor layers
    ctx.drawImage(this.committedCanvas, 0, 0);
    // 3. Live stroke being painted under the finger (fast textured preview -> 60 FPS!)
    if (this.activeStroke) {
      this.renderWatercolorBuffersFromMask(
        this.liveMaskCanvas,
        this.activeStroke.color,
        this.activeStroke.radius,
        false
      );
      this.compositeWatercolorTo(ctx);
    }
    // 4. Very light guides (circles + rays) — visible ONLY while painting
    ctx.drawImage(getMandalaGuidesCanvas(this.branches), 0, 0);
  }

  /**
   * Exports the finished Mandala PNG cleanly WITHOUT any guides (circles & rays vanish on « Terminer »!).
   */
  exportFinishedPng() {
    const out = makeOffscreen();
    const octx = out.getContext('2d');
    octx.drawImage(this.paperCanvas, 0, 0);
    octx.drawImage(this.committedCanvas, 0, 0);
    return out.toDataURL('image/png');
  }

  destroy() {
    this.destroyed = true;
  }
}
