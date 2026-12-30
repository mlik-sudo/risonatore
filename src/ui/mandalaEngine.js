// ============================================================================
// RISONATORE — Moteur Mandala (Symétrie Miroir + Pinceau Aquarelle Partagé)
// - Symétrie miroir diédrale en direct : 6, 8 ou 12 branches (12, 16 ou 24 traits)
// - Pinceau partagé (`watercolorBrush.js`) : bords doux ondulés, effilage début/fin,
//   variation selon vitesse du doigt, poches concentrées / zones transparentes,
//   fusion humide sur humide quand deux couleurs se touchent, étalement 1 s après trait.
// - Guides très légers (cercles + rayons) invisibles à « Terminer ».
// - Couleur strictement confinée dans le cercle ; fluide sous le doigt (60 FPS).
// ============================================================================

import {
  getCottonPaperCanvas,
  buildWatercolorSpine,
  renderWetStrokeWash,
  fuseWetWashOntoPigmentCanvas
} from '../viz/watercolorBrush.js';

export const MANDALA_SIZE = 1000;
export const MANDALA_CENTER = MANDALA_SIZE * 0.5;
export const MANDALA_RADIUS = Math.round(MANDALA_SIZE * 0.468);

const BLOOM_DURATION_MS = 1000;
const cachedGuides = new Map();
const cachedSoftCircle = { canvas: null };

/**
 * Soft radial alpha mask so pigment near the Mandala circle edge fades gently
 * into the cotton paper instead of being sliced with a hard scissor cut.
 */
function getSoftCircleFadeMask() {
  if (cachedSoftCircle.canvas) return cachedSoftCircle.canvas;
  const c = document.createElement('canvas');
  c.width = MANDALA_SIZE;
  c.height = MANDALA_SIZE;
  const ctx = c.getContext('2d');
  const g = ctx.createRadialGradient(
    MANDALA_CENTER,
    MANDALA_CENTER,
    MANDALA_RADIUS * 0.85,
    MANDALA_CENTER,
    MANDALA_CENTER,
    MANDALA_RADIUS
  );
  g.addColorStop(0, 'rgba(255,255,255,1)');
  g.addColorStop(0.50, 'rgba(255,255,255,0.68)');
  g.addColorStop(0.82, 'rgba(255,255,255,0.22)');
  g.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = g;
  ctx.beginPath();
  ctx.arc(MANDALA_CENTER, MANDALA_CENTER, MANDALA_RADIUS, 0, Math.PI * 2);
  ctx.fill();
  cachedSoftCircle.canvas = c;
  return c;
}

function applySoftCircleEdge(targetCtx) {
  targetCtx.save();
  targetCtx.globalCompositeOperation = 'destination-in';
  targetCtx.globalAlpha = 1;
  targetCtx.drawImage(getSoftCircleFadeMask(), 0, 0);
  targetCtx.restore();
}

/**
 * Computes all 2 * branches dihedral mirror-symmetric coordinates around (cx, cy).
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
    out.push({
      x: cx + dx * cos - dy * sin,
      y: cy + dx * sin + dy * cos,
      angle: theta
    });
    out.push({
      x: cx + -dx * cos - dy * sin,
      y: cy + -dx * sin + dy * cos,
      angle: -theta
    });
  }
  return out;
}

function buildDihedralTransforms(branches) {
  const out = [];
  const step = (Math.PI * 2) / branches;
  for (let k = 0; k < branches; k++) {
    const angle = k * step;
    out.push({ cx: MANDALA_CENTER, cy: MANDALA_CENTER, angle, mirror: false });
    out.push({ cx: MANDALA_CENTER, cy: MANDALA_CENTER, angle, mirror: true });
  }
  return out;
}

/**
 * Very light Mandala guides (concentric circles + radial rays).
 * Shown ONLY while painting; omitted completely when tapping « Terminer ».
 */
function getMandalaGuidesCanvas(branches) {
  if (cachedGuides.has(branches)) return cachedGuides.get(branches);
  const c = document.createElement('canvas');
  c.width = MANDALA_SIZE;
  c.height = MANDALA_SIZE;
  const ctx = c.getContext('2d');

  ctx.save();
  ctx.strokeStyle = 'rgba(72, 94, 102, 0.28)';
  ctx.lineWidth = 1.8;
  ctx.beginPath();
  ctx.arc(MANDALA_CENTER, MANDALA_CENTER, MANDALA_RADIUS, 0, Math.PI * 2);
  ctx.stroke();

  ctx.strokeStyle = 'rgba(72, 94, 102, 0.13)';
  ctx.lineWidth = 1.2;
  ctx.setLineDash([6, 8]);
  for (const frac of [0.33, 0.66]) {
    ctx.beginPath();
    ctx.arc(MANDALA_CENTER, MANDALA_CENTER, MANDALA_RADIUS * frac, 0, Math.PI * 2);
    ctx.stroke();
  }
  ctx.setLineDash([]);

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

  ctx.fillStyle = 'rgba(72, 94, 102, 0.34)';
  ctx.beginPath();
  ctx.arc(MANDALA_CENTER, MANDALA_CENTER, 3.4, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();

  cachedGuides.set(branches, c);
  return c;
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
  constructor(displayCanvas, { branches = 8, color = '#3E8FAE', radius = 17 } = {}) {
    this.displayCanvas = displayCanvas;
    this.displayCtx = displayCanvas.getContext('2d');
    this.branches = branches;
    this.color = color;
    this.radius = radius;

    this.clipCircle = { cx: MANDALA_CENTER, cy: MANDALA_CENTER, r: MANDALA_RADIUS };
    this.paperCanvas = getCottonPaperCanvas(MANDALA_SIZE, MANDALA_SIZE, 20260419);

    // Persistent committed pigment canvas (all settled strokes fused wet-on-wet)
    this.committedCanvas = makeOffscreen();
    this.committedCtx = this.committedCanvas.getContext('2d');

    // Reusable offscreen wash & fusion scratch buffers
    this.washCanvas = makeOffscreen();
    this.scratchCanvas = makeOffscreen();
    this.previewCanvas = makeOffscreen();
    this.previewCtx = this.previewCanvas.getContext('2d');

    this.strokes = [];
    this.activeStroke = null;
    this.blooming = null; // { stroke, spine, startMs }
    this.strokeSeed = 100;
    this.rafId = 0;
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
    this.scheduleFrame();
  }

  getStrokeCount() {
    return this.strokes.length + (this.blooming ? 1 : 0);
  }

  /**
   * Immediately settles any currently blooming stroke into `committedCanvas`
   * (called if user begins a new stroke, taps Undo, or taps Terminer mid-bloom).
   */
  settleBloomingNow() {
    if (!this.blooming) return;
    const { stroke, spine } = this.blooming;
    this.blooming = null;
    this.bakeStrokeToCommitted(stroke, spine, 1);
    this.strokes.push(stroke);
  }

  bakeStrokeToCommitted(stroke, spine, bloomProgress = 1) {
    const transforms = buildDihedralTransforms(stroke.branches);
    renderWetStrokeWash(this.washCanvas, spine, {
      colorHex: stroke.color,
      baseRadius: stroke.radius,
      seed: stroke.seed,
      bloomProgress,
      transforms,
      clipCircle: this.clipCircle,
      fastPreview: false
    });
    fuseWetWashOntoPigmentCanvas(this.committedCtx, this.washCanvas, this.scratchCanvas, stroke.color, {
      clipCircle: this.clipCircle,
      bleedStrength: 1,
      baseRadius: stroke.radius
    });
    applySoftCircleEdge(this.committedCtx);
  }

  startStroke(x, y) {
    const d = Math.hypot(x - MANDALA_CENTER, y - MANDALA_CENTER);
    if (d > MANDALA_RADIUS + this.radius * 0.6) return false;

    // Settle any previous 1s wet bloom cleanly before starting the new stroke
    this.settleBloomingNow();

    this.strokeSeed += 137;
    this.activeStroke = {
      color: this.color,
      radius: this.radius,
      branches: this.branches,
      seed: this.strokeSeed,
      points: [{ x, y, t: performance.now() }]
    };
    this.scheduleFrame();
    return true;
  }

  moveStroke(x, y) {
    if (!this.activeStroke) return;
    const pts = this.activeStroke.points;
    const prev = pts[pts.length - 1];
    const dist = Math.hypot(x - prev.x, y - prev.y);
    if (dist < 2.6) return;

    pts.push({ x, y, t: performance.now() });
    this.scheduleFrame();
  }

  endStroke() {
    if (!this.activeStroke) return;
    const finished = this.activeStroke;
    this.activeStroke = null;
    const spine = buildWatercolorSpine(finished.points, finished.radius);

    const reducedMotion =
      typeof window !== 'undefined' &&
      window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

    if (reducedMotion) {
      this.bakeStrokeToCommitted(finished, spine, 1);
      this.strokes.push(finished);
      this.renderDisplay();
      return;
    }

    // Wet-paper 1-second organic spread after lifting finger
    this.blooming = {
      stroke: finished,
      spine,
      startMs: performance.now()
    };
    this.scheduleFrame();
  }

  undo() {
    if (this.blooming) {
      this.blooming = null;
      this.renderDisplay();
      return true;
    }
    if (!this.strokes.length) return false;
    this.strokes.pop();
    this.rebuildCommittedFromHistory();
    this.renderDisplay();
    return true;
  }

  rebuildCommittedFromHistory() {
    this.committedCtx.clearRect(0, 0, MANDALA_SIZE, MANDALA_SIZE);
    for (const stroke of this.strokes) {
      const spine = buildWatercolorSpine(stroke.points, stroke.radius);
      this.bakeStrokeToCommitted(stroke, spine, 1);
    }
  }

  scheduleFrame() {
    if (this.rafId || this.destroyed) return;
    this.rafId = requestAnimationFrame((now) => {
      this.rafId = 0;
      if (this.destroyed) return;

      if (this.blooming) {
        const elapsed = now - this.blooming.startMs;
        if (elapsed >= BLOOM_DURATION_MS) {
          this.settleBloomingNow();
          this.renderDisplay();
          return;
        }
        this.renderDisplay(elapsed / BLOOM_DURATION_MS);
        this.scheduleFrame();
        return;
      }

      this.renderDisplay();
    });
  }

  renderDisplay(bloomFrac = 0) {
    const ctx = this.displayCtx;
    ctx.clearRect(0, 0, MANDALA_SIZE, MANDALA_SIZE);

    // 1. Warm cold-press cotton paper
    ctx.drawImage(this.paperCanvas, 0, 0);

    // 2. Active drag or 1-second wet-paper bloom preview with real wet-on-wet fusion
    if (this.activeStroke) {
      ctx.drawImage(this.committedCanvas, 0, 0);
      const spine = buildWatercolorSpine(this.activeStroke.points, this.activeStroke.radius);
      const transforms = buildDihedralTransforms(this.activeStroke.branches);
      renderWetStrokeWash(this.washCanvas, spine, {
        colorHex: this.activeStroke.color,
        baseRadius: this.activeStroke.radius,
        seed: this.activeStroke.seed,
        bloomProgress: 0,
        transforms,
        clipCircle: this.clipCircle,
        fastPreview: true
      });
      applySoftCircleEdge(this.washCanvas.getContext('2d'));
      // Fast luminous preview directly onto display (rock-solid 60 FPS under finger!)
      ctx.save();
      ctx.globalCompositeOperation = 'source-over';
      ctx.globalAlpha = 0.56;
      ctx.drawImage(this.washCanvas, 0, 0);
      ctx.globalCompositeOperation = 'multiply';
      ctx.globalAlpha = 0.28;
      ctx.drawImage(this.washCanvas, 0, 0);
      ctx.restore();
    } else if (this.blooming) {
      const { stroke, spine } = this.blooming;
      const transforms = buildDihedralTransforms(stroke.branches);
      this.previewCtx.clearRect(0, 0, MANDALA_SIZE, MANDALA_SIZE);
      this.previewCtx.drawImage(this.committedCanvas, 0, 0);
      renderWetStrokeWash(this.washCanvas, spine, {
        colorHex: stroke.color,
        baseRadius: stroke.radius,
        seed: stroke.seed,
        bloomProgress: bloomFrac,
        transforms,
        clipCircle: this.clipCircle,
        fastPreview: false
      });
      fuseWetWashOntoPigmentCanvas(this.previewCtx, this.washCanvas, this.scratchCanvas, stroke.color, {
        clipCircle: this.clipCircle,
        bleedStrength: 0.35 + 0.65 * bloomFrac,
        baseRadius: stroke.radius
      });
      applySoftCircleEdge(this.previewCtx);
      ctx.drawImage(this.previewCanvas, 0, 0);
    } else {
      ctx.drawImage(this.committedCanvas, 0, 0);
    }

    // 3. Very light guides (circles + rays) — visible ONLY while painting
    ctx.drawImage(getMandalaGuidesCanvas(this.branches), 0, 0);
  }

  /**
   * Exports the finished Mandala PNG cleanly WITHOUT any guides (circles & rays vanish on « Terminer »!).
   */
  exportFinishedPng() {
    this.settleBloomingNow();
    const out = makeOffscreen();
    const octx = out.getContext('2d');
    octx.drawImage(this.paperCanvas, 0, 0);
    octx.drawImage(this.committedCanvas, 0, 0);
    return out.toDataURL('image/png');
  }

  destroy() {
    this.destroyed = true;
    if (this.rafId) {
      cancelAnimationFrame(this.rafId);
      this.rafId = 0;
    }
  }
}
