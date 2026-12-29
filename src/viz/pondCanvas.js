// ============================================================================
// RISONATORE — Bassin vivant (HTML5 Canvas zen · 30 FPS adaptatif · OLED opt.)
// - Eau céladon/jade → ardoise → ambre trouble selon la charge
// - Ombres translucides (Master prévu) en Approche ↔ Bancs colorés (Réel caisse)
// - Galets & roseaux submergés qui s'estompent quand l'eau se densifie
// - Pause automatique sur `document.hidden` + Screen Wake Lock résilient
// ============================================================================

const WATER_PALETTES = {
  light: {
    fluide: ['#E3ECE6', '#D1DFD6'],
    actif: ['#D5E1DA', '#BECFC6'],
    dense: ['#C9C7BC', '#B5B2A3'],
    surchauffe: ['#CBB39C', '#B79A80'],
    stone: 'rgba(66, 78, 71, 0.14)',
    reed: 'rgba(46, 74, 59, 0.24)',
    ripple: 'rgba(255, 255, 255, 0.36)',
    zoneText: 'rgba(31, 36, 33, 0.42)'
  },
  night: {
    fluide: ['#13201C', '#0D1714'],
    actif: ['#162624', '#101C1B'],
    dense: ['#1E211E', '#141714'],
    surchauffe: ['#291E18', '#1A130F'],
    stone: 'rgba(180, 200, 190, 0.08)',
    reed: 'rgba(128, 175, 152, 0.22)',
    ripple: 'rgba(210, 232, 222, 0.14)',
    zoneText: 'rgba(235, 230, 220, 0.40)'
  }
};

function seededRand(seed) {
  let x = Math.sin(seed * 9301 + 49297) * 233280;
  return x - Math.floor(x);
}

export class PondRenderer {
  constructor(canvas) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.pondState = null;
    this.nightMode = false;
    this.rafId = null;
    this.lastFrameTs = 0;
    this.simTime = 0;
    this.ripples = [];
    this.reducedMotion =
      typeof window !== 'undefined' &&
      window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

    this._boundFrame = this._frame.bind(this);
    this._boundVis = this._onVisibility.bind(this);
    document.addEventListener('visibilitychange', this._boundVis);
  }

  setState(pondState, { nightMode = false } = {}) {
    this.pondState = pondState;
    this.nightMode = nightMode;
    this._resizeIfNeeded();
    if (this.reducedMotion) {
      this._draw(0);
    }
  }

  start() {
    this._resizeIfNeeded();
    if (this.reducedMotion) {
      this._draw(0);
      return;
    }
    if (!this.rafId) {
      this.lastFrameTs = performance.now();
      this.rafId = requestAnimationFrame(this._boundFrame);
    }
  }

  stop() {
    if (this.rafId) {
      cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }
  }

  destroy() {
    this.stop();
    document.removeEventListener('visibilitychange', this._boundVis);
  }

  _onVisibility() {
    if (document.hidden) this.stop();
    else if (this.pondState) this.start();
  }

  _resizeIfNeeded() {
    if (!this.canvas) return;
    const rect = this.canvas.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const w = Math.round(rect.width * dpr);
    const h = Math.round(rect.height * dpr);
    if (this.canvas.width !== w || this.canvas.height !== h) {
      this.canvas.width = w;
      this.canvas.height = h;
    }
  }

  _frame(ts) {
    this.rafId = requestAnimationFrame(this._boundFrame);
    // Cap cleanly at 30 FPS for iPhone battery & calm zen feel
    const dt = ts - this.lastFrameTs;
    if (dt < 33) return;
    this.lastFrameTs = ts;
    this.simTime += Math.min(dt, 100) / 1000;
    this._resizeIfNeeded();
    this._draw(this.simTime);
  }

  _draw(t) {
    const ctx = this.ctx;
    const w = this.canvas.width;
    const h = this.canvas.height;
    if (!w || !h) return;

    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const state = this.pondState;
    const tempKey = state?.temperature?.key || 'fluide';
    const clarity = state?.temperature?.clarity ?? 0.92;
    const pal = WATER_PALETTES[this.nightMode ? 'night' : 'light'];
    const [cTop, cBot] = pal[tempKey] || pal.fluide;

    // 1. Water gradient backdrop
    const grad = ctx.createLinearGradient(0, 0, w, h);
    grad.addColorStop(0, cTop);
    grad.addColorStop(1, cBot);
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, w, h);

    // 2. Submerged stones & reeds (fade out gently as water becomes denser)
    ctx.save();
    ctx.globalAlpha = clarity;
    this._drawSubmergedBed(ctx, w, h, dpr, t, pal);
    ctx.restore();

    // 3. Soft organic surface ripples
    this._drawRipples(ctx, w, h, dpr, t, pal);

    // 4. Approaching Master silhouettes (left zone: 8%..24% width)
    const approaching = state?.approaching || [];
    approaching.forEach((g, idx) => {
      const cx = w * (0.11 + (idx % 2) * 0.08);
      const cy = h * ((idx + 1) / (approaching.length + 1));
      this._drawSchool(ctx, cx, cy, g.count, g.color, t, dpr, idx * 17 + 1, { ghost: true });
    });

    // 5. Active real koi schools (center ecosystem: 24%..80% width)
    const active = state?.active || [];
    active.forEach((g, idx) => {
      const baseX = w * (0.26 + g.progress * 0.52);
      const laneY = h * (0.2 + (((idx * 0.618033) % 1) * 0.6));
      const driftX = Math.sin(t * 0.45 + idx * 2.1) * 14 * dpr;
      const driftY = Math.cos(t * 0.35 + idx * 1.7) * 10 * dpr;
      this._drawSchool(ctx, baseX + driftX, laneY + driftY, g.count, g.color, t, dpr, idx * 31 + 7, { ghost: false });
    });

    // 6. Exiting schools (right zone: 82%..95% width)
    const exiting = state?.exiting || [];
    exiting.forEach((g, idx) => {
      const cx = w * (0.83 + g.progress * 0.14);
      const cy = h * (0.28 + ((idx * 0.37) % 0.5));
      this._drawSchool(ctx, cx, cy, g.count, g.color, t, dpr, idx * 13 + 3, { ghost: false, alpha: 1 - g.progress * 0.7 });
    });

    // 7. Subtle spatial zone labels (Approche · Écosystème · Sortie)
    ctx.save();
    ctx.fillStyle = pal.zoneText;
    ctx.font = `italic ${Math.round(12 * dpr)}px Georgia, serif`;
    ctx.textBaseline = 'bottom';
    ctx.textAlign = 'left';
    ctx.fillText('Approche', 14 * dpr, h - 10 * dpr);
    ctx.textAlign = 'center';
    ctx.fillText('Écosystème', w / 2, h - 10 * dpr);
    ctx.textAlign = 'right';
    ctx.fillText('Sortie', w - 14 * dpr, h - 10 * dpr);
    ctx.restore();
  }

  _drawSubmergedBed(ctx, w, h, dpr, t, pal) {
    // 7 river pebbles
    ctx.fillStyle = pal.stone;
    for (let i = 0; i < 7; i++) {
      const px = seededRand(i + 1) * w;
      const py = seededRand(i + 11) * h;
      const rx = (18 + seededRand(i + 21) * 26) * dpr;
      const ry = rx * (0.55 + seededRand(i + 31) * 0.25);
      const rot = seededRand(i + 41) * Math.PI;
      ctx.beginPath();
      ctx.ellipse(px, py, rx, ry, rot, 0, Math.PI * 2);
      ctx.fill();
    }

    // Gentle swaying reeds from bottom/top edges
    ctx.strokeStyle = pal.reed;
    ctx.lineWidth = 1.6 * dpr;
    ctx.lineCap = 'round';
    const tufts = [
      [0.18, 0.96, -1],
      [0.37, 0.98, -1],
      [0.64, 0.97, -1],
      [0.78, 0.08, 1]
    ];
    for (let ti = 0; ti < tufts.length; ti++) {
      const [fx, fy, dir] = tufts[ti];
      const bx = fx * w;
      const by = fy * h;
      for (let b = -1; b <= 1; b++) {
        const sway = Math.sin(t * 0.7 + ti * 1.9 + b) * 7 * dpr;
        const len = (34 + Math.abs(b) * 14) * dpr;
        ctx.beginPath();
        ctx.moveTo(bx + b * 6 * dpr, by);
        ctx.quadraticCurveTo(bx + b * 10 * dpr + sway * 0.5, by + dir * len * 0.55, bx + b * 14 * dpr + sway, by + dir * len);
        ctx.stroke();
      }
    }
  }

  _drawRipples(ctx, w, h, dpr, t, pal) {
    ctx.strokeStyle = pal.ripple;
    ctx.lineWidth = 1 * dpr;
    for (let i = 0; i < 3; i++) {
      const phase = ((t * 0.22 + i * 0.33) % 1);
      const rx = (0.2 + seededRand(i + 77) * 0.6) * w;
      const ry = (0.22 + seededRand(i + 88) * 0.56) * h;
      const radius = (8 + phase * 36) * dpr;
      ctx.save();
      ctx.globalAlpha = (1 - phase) * 0.55;
      ctx.beginPath();
      ctx.arc(rx, ry, radius, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
    }
  }

  _drawSchool(ctx, cx, cy, count, color, t, dpr, seed, { ghost = false, alpha = 1 } = {}) {
    // Map visitor count (10..120) -> 4..26 organic koi silhouettes
    const fishCount = Math.max(4, Math.min(26, Math.round(count / 4.2)));
    const spread = (16 + Math.sqrt(fishCount) * 8.5) * dpr;

    ctx.save();
    ctx.globalAlpha = ghost ? 0.34 : alpha;

    for (let i = 0; i < fishCount; i++) {
      // Golden-angle spiral scatter (never a rigid grid!)
      const angle = i * 2.39996 + seed;
      const dist = Math.sqrt((i + 0.5) / fishCount) * spread;
      const wobX = Math.sin(t * 1.4 + i * 1.3 + seed) * 3.5 * dpr;
      const wobY = Math.cos(t * 1.1 + i * 1.7 + seed) * 2.5 * dpr;
      const fx = cx + Math.cos(angle) * dist * 1.15 + wobX;
      const fy = cy + Math.sin(angle) * dist * 0.85 + wobY;
      const heading = Math.sin(t * 0.7 + i * 0.8 + seed) * 0.22;
      const tailWag = Math.sin(t * 4.2 + i * 1.9 + seed) * 2.2 * dpr;
      const len = (8.5 + (i % 3) * 1.3) * dpr;
      const wid = len * 0.34;

      ctx.save();
      ctx.translate(fx, fy);
      ctx.rotate(heading);

      // Soft bottom shadow
      if (!ghost) {
        ctx.fillStyle = 'rgba(20, 28, 24, 0.14)';
        ctx.beginPath();
        ctx.ellipse(1.5 * dpr, 3 * dpr, len * 0.55, wid * 0.7, 0, 0, Math.PI * 2);
        ctx.fill();
      }

      // Organic koi teardrop body
      ctx.fillStyle = ghost ? (this.nightMode ? '#9CB0A6' : '#525A55') : color;
      ctx.beginPath();
      ctx.moveTo(len * 0.55, 0);
      ctx.quadraticCurveTo(len * 0.15, -wid, -len * 0.45, tailWag * 0.35);
      ctx.lineTo(-len * 0.82, tailWag - wid * 0.55);
      ctx.lineTo(-len * 0.64, tailWag * 0.5);
      ctx.lineTo(-len * 0.82, tailWag + wid * 0.55);
      ctx.lineTo(-len * 0.45, tailWag * 0.35);
      ctx.quadraticCurveTo(len * 0.15, wid, len * 0.55, 0);
      ctx.closePath();
      ctx.fill();

      ctx.restore();
    }

    ctx.restore();
  }
}

/**
 * Resilient Screen Wake Lock controller for ambient counter standby.
 */
export class WakeLockGuard {
  constructor() {
    this.sentinel = null;
    this.wanted = false;
    this._onVis = this._onVisibility.bind(this);
    document.addEventListener('visibilitychange', this._onVis);
  }

  async enable() {
    this.wanted = true;
    await this._acquire();
  }

  async disable() {
    this.wanted = false;
    if (this.sentinel) {
      try {
        await this.sentinel.release();
      } catch {
        // ignore
      }
      this.sentinel = null;
    }
  }

  async _acquire() {
    if (!this.wanted || document.hidden || !('wakeLock' in navigator)) return;
    try {
      this.sentinel = await navigator.wakeLock.request('screen');
    } catch {
      this.sentinel = null;
    }
  }

  _onVisibility() {
    if (!document.hidden && this.wanted) this._acquire();
  }
}
