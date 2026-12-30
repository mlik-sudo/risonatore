// ============================================================================
// RISONATORE — Ondes aquatiques discrètes (fond du panneau Bassin)
// Uniquement des vagues souples sans bandes diagonales, pause auto hors onglet
// ============================================================================

export class WaterCausticLayer {
  constructor(canvas) {
    this.canvas = canvas;
    this.ctx = canvas ? canvas.getContext('2d', { alpha: true }) : null;
    this.running = false;
    this.rafId = 0;
    this.night = false;
    this.lastFrameMs = 0;
    this.phase = 0;
    this._onFrame = this._onFrame.bind(this);
  }

  setNight(isNight) {
    const next = Boolean(isNight);
    if (this.night !== next) {
      this.night = next;
      this.drawFrame(this.phase);
    }
  }

  start() {
    if (!this.ctx) return;
    const reduced = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    this.drawFrame(this.phase);
    if (reduced || this.running) return;
    this.running = true;
    this.lastFrameMs = performance.now();
    this.rafId = requestAnimationFrame(this._onFrame);
  }

  stop() {
    this.running = false;
    if (this.rafId) {
      cancelAnimationFrame(this.rafId);
      this.rafId = 0;
    }
  }

  _onFrame(now) {
    if (!this.running) return;
    if (document.hidden) {
      this.lastFrameMs = now;
      this.rafId = requestAnimationFrame(this._onFrame);
      return;
    }
    const dt = now - this.lastFrameMs;
    // Calm ~24 fps wave drift for serene water motion & low iPhone battery draw
    if (dt >= 42) {
      this.lastFrameMs = now;
      this.phase += Math.min(dt, 100) * 0.00048;
      this.drawFrame(this.phase);
    }
    this.rafId = requestAnimationFrame(this._onFrame);
  }

  drawFrame(t) {
    const ctx = this.ctx;
    const canvas = this.canvas;
    if (!ctx || !canvas) return;

    const W = canvas.width;
    const H = canvas.height;
    // Transparent canvas so the single continuous CSS gradient of the Bassin panel stays seamless
    ctx.clearRect(0, 0, W, H);

    // 1. Very soft horizontal water swells (no diagonal bands)
    ctx.save();
    for (let layer = 0; layer < 3; layer++) {
      const yBase = H * (0.30 + layer * 0.22);
      const amp = 8 + layer * 4;
      const freq = 0.010 + layer * 0.003;
      const speed = (layer % 2 === 0 ? 1 : -0.78) * (0.95 + layer * 0.28);

      ctx.beginPath();
      ctx.moveTo(0, H);
      for (let x = 0; x <= W; x += 12) {
        const y =
          yBase +
          Math.sin(x * freq + t * speed + layer * 2.0) * amp +
          Math.cos(x * freq * 0.55 - t * speed * 0.65) * (amp * 0.45);
        ctx.lineTo(x, y);
      }
      ctx.lineTo(W, H);
      ctx.closePath();

      const waveGrad = ctx.createLinearGradient(0, yBase - amp, 0, yBase + 72);
      if (this.night) {
        waveGrad.addColorStop(0, `rgba(98, 206, 224, ${0.055 - layer * 0.012})`);
        waveGrad.addColorStop(1, 'rgba(14, 44, 56, 0)');
      } else {
        waveGrad.addColorStop(0, `rgba(116, 194, 212, ${0.095 - layer * 0.018})`);
        waveGrad.addColorStop(1, 'rgba(216, 236, 241, 0)');
      }
      ctx.fillStyle = waveGrad;
      ctx.fill();
    }
    ctx.restore();

    // 2. Discreet, delicate horizontal water wave lines (extra gentle behind the curve)
    ctx.save();
    ctx.globalCompositeOperation = 'screen';

    const waves = [
      // Behind the curve (y: 0.26..0.44): extra discreet so chart remains crystal-clear
      { y: 0.28, amp: 8, freq: 0.012, speed: 0.9, width: 1.5, alpha: 0.24 },
      { y: 0.39, amp: 7, freq: 0.015, speed: -0.75, width: 1.3, alpha: 0.22 },
      // Below the curve (group rows & lower panel): gently visible living ripples
      { y: 0.54, amp: 10, freq: 0.011, speed: 0.82, width: 1.8, alpha: 0.34 },
      { y: 0.68, amp: 9, freq: 0.014, speed: -0.95, width: 1.6, alpha: 0.30 },
      { y: 0.83, amp: 10, freq: 0.012, speed: 0.72, width: 1.5, alpha: 0.24 }
    ];

    for (let i = 0; i < waves.length; i++) {
      const w = waves[i];
      const yCenter = H * w.y;
      ctx.beginPath();
      for (let x = -10; x <= W + 10; x += 8) {
        const wave1 = Math.sin(x * w.freq + t * w.speed + i * 2.2) * w.amp;
        const wave2 = Math.sin(x * w.freq * 1.8 - t * w.speed * 0.7 + i) * (w.amp * 0.32);
        const y = yCenter + wave1 + wave2;
        if (x === -10) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      }

      // Soft outer water glow
      ctx.strokeStyle = this.night
        ? `rgba(122, 224, 240, ${(w.alpha * 0.16).toFixed(3)})`
        : `rgba(255, 255, 255, ${(w.alpha * 0.34).toFixed(3)})`;
      ctx.lineWidth = w.width * 3.6;
      ctx.lineCap = 'round';
      ctx.stroke();

      // Delicate inner ripple filament
      ctx.strokeStyle = this.night
        ? `rgba(182, 242, 252, ${(w.alpha * 0.28).toFixed(3)})`
        : `rgba(255, 255, 255, ${(w.alpha * 0.72).toFixed(3)})`;
      ctx.lineWidth = w.width;
      ctx.stroke();
    }

    ctx.restore();
  }
}
