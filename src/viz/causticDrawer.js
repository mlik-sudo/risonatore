// ============================================================================
// RISONATORE — Caustiques aquatiques vivantes (couche Liquid Glass du Bassin)
// Rendu procédural léger 24 fps, pause automatique hors onglet & Reduce Motion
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
    // Cap gently at ~26 fps for serene underwater flow & minimal iPhone battery use
    if (dt >= 38) {
      this.lastFrameMs = now;
      this.phase += Math.min(dt, 100) * 0.00055;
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
    ctx.clearRect(0, 0, W, H);

    // 1. Soft translucent water-surface gradient base
    const baseGrad = ctx.createLinearGradient(0, 0, 0, H);
    if (this.night) {
      baseGrad.addColorStop(0, 'rgba(18, 52, 65, 0.72)');
      baseGrad.addColorStop(0.32, 'rgba(14, 46, 58, 0.88)');
      baseGrad.addColorStop(1, 'rgba(11, 37, 48, 0.96)');
    } else {
      baseGrad.addColorStop(0, 'rgba(220, 238, 243, 0.76)');
      baseGrad.addColorStop(0.28, 'rgba(202, 231, 240, 0.86)');
      baseGrad.addColorStop(0.68, 'rgba(184, 222, 234, 0.92)');
      baseGrad.addColorStop(1, 'rgba(204, 232, 240, 0.96)');
    }
    ctx.fillStyle = baseGrad;
    ctx.fillRect(0, 0, W, H);

    // 2. Gentle layered liquid wave swells (translucent aqua depth bands)
    ctx.save();
    for (let layer = 0; layer < 3; layer++) {
      const yBase = H * (0.28 + layer * 0.22);
      const amp = 10 + layer * 5;
      const freq = 0.011 + layer * 0.004;
      const speed = (layer % 2 === 0 ? 1 : -0.8) * (1.1 + layer * 0.35);

      ctx.beginPath();
      ctx.moveTo(0, H);
      for (let x = 0; x <= W; x += 12) {
        const y =
          yBase +
          Math.sin(x * freq + t * speed + layer * 1.9) * amp +
          Math.cos(x * freq * 0.55 - t * speed * 0.7) * (amp * 0.55);
        ctx.lineTo(x, y);
      }
      ctx.lineTo(W, H);
      ctx.closePath();

      const waveGrad = ctx.createLinearGradient(0, yBase - amp, 0, yBase + 80);
      if (this.night) {
        waveGrad.addColorStop(0, `rgba(92, 206, 226, ${0.09 - layer * 0.02})`);
        waveGrad.addColorStop(1, 'rgba(12, 42, 54, 0)');
      } else {
        waveGrad.addColorStop(0, `rgba(116, 196, 214, ${0.18 - layer * 0.03})`);
        waveGrad.addColorStop(1, 'rgba(216, 238, 244, 0)');
      }
      ctx.fillStyle = waveGrad;
      ctx.fill();
    }
    ctx.restore();

    // 3. Sunlit diagonal & curved underwater caustic light filaments (Image 3 signature shimmer)
    ctx.save();
    ctx.globalCompositeOperation = 'screen';

    // Diagonal sunbeams refracting through water glass
    for (let r = 0; r < 5; r++) {
      const sway = Math.sin(t * 0.85 + r * 1.45) * 26;
      const xTop = W * (0.08 + r * 0.23) + sway;
      const xBot = xTop + W * 0.34 + Math.cos(t * 0.65 + r) * 18;
      const beamW = 22 + (r % 3) * 14;

      const beamGrad = ctx.createLinearGradient(xTop, H * 0.16, xBot, H);
      if (this.night) {
        beamGrad.addColorStop(0, 'rgba(120, 224, 242, 0)');
        beamGrad.addColorStop(0.35, 'rgba(120, 224, 242, 0.11)');
        beamGrad.addColorStop(0.75, 'rgba(160, 240, 252, 0.07)');
        beamGrad.addColorStop(1, 'rgba(120, 224, 242, 0)');
      } else {
        beamGrad.addColorStop(0, 'rgba(255, 255, 255, 0)');
        beamGrad.addColorStop(0.32, 'rgba(255, 255, 255, 0.36)');
        beamGrad.addColorStop(0.72, 'rgba(224, 250, 255, 0.24)');
        beamGrad.addColorStop(1, 'rgba(255, 255, 255, 0)');
      }

      ctx.beginPath();
      ctx.moveTo(xTop - beamW * 0.35, H * 0.16);
      ctx.lineTo(xTop + beamW * 0.35, H * 0.16);
      ctx.lineTo(xBot + beamW, H);
      ctx.lineTo(xBot - beamW, H);
      ctx.closePath();
      ctx.fillStyle = beamGrad;
      ctx.fill();
    }

    // Crisp luminous water-crest caustic arcs (soft glowing filaments)
    const arcs = [
      { y: 0.34, amp: 13, freq: 0.014, speed: 1.05, width: 2.4, alpha: 0.62 },
      { y: 0.44, amp: 10, freq: 0.018, speed: -0.9, width: 1.8, alpha: 0.48 },
      { y: 0.58, amp: 15, freq: 0.012, speed: 0.78, width: 2.6, alpha: 0.56 },
      { y: 0.72, amp: 12, freq: 0.016, speed: -1.12, width: 2.0, alpha: 0.46 },
      { y: 0.86, amp: 14, freq: 0.013, speed: 0.88, width: 2.2, alpha: 0.42 }
    ];

    for (let i = 0; i < arcs.length; i++) {
      const a = arcs[i];
      const yCenter = H * a.y;
      ctx.beginPath();
      for (let x = -10; x <= W + 10; x += 8) {
        const wave1 = Math.sin(x * a.freq + t * a.speed + i * 2.1) * a.amp;
        const wave2 = Math.sin(x * a.freq * 1.9 - t * a.speed * 0.75 + i) * (a.amp * 0.38);
        const y = yCenter + wave1 + wave2;
        if (x === -10) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      }

      // Soft outer caustic glow
      ctx.strokeStyle = this.night
        ? `rgba(118, 224, 242, ${(a.alpha * 0.22).toFixed(3)})`
        : `rgba(255, 255, 255, ${(a.alpha * 0.42).toFixed(3)})`;
      ctx.lineWidth = a.width * 4.2;
      ctx.lineCap = 'round';
      ctx.stroke();

      // Sharp inner specular caustic thread
      ctx.strokeStyle = this.night
        ? `rgba(186, 244, 255, ${(a.alpha * 0.34).toFixed(3)})`
        : `rgba(255, 255, 255, ${(a.alpha * 0.86).toFixed(3)})`;
      ctx.lineWidth = a.width;
      ctx.stroke();
    }

    // Floating caustic highlights (soft diamond glints like sunlit pool refraction)
    for (let g = 0; g < 7; g++) {
      const gx = ((g * 67 + t * (16 + g * 3)) % (W + 60)) - 30;
      const gy = H * (0.34 + ((g * 0.13) % 0.56)) + Math.sin(t * 1.3 + g * 1.7) * 9;
      const r = 16 + (g % 3) * 10;
      const glint = ctx.createRadialGradient(gx, gy, 1, gx, gy, r);
      if (this.night) {
        glint.addColorStop(0, 'rgba(170, 242, 255, 0.22)');
        glint.addColorStop(0.5, 'rgba(110, 214, 236, 0.07)');
        glint.addColorStop(1, 'rgba(110, 214, 236, 0)');
      } else {
        glint.addColorStop(0, 'rgba(255, 255, 255, 0.65)');
        glint.addColorStop(0.45, 'rgba(220, 248, 255, 0.22)');
        glint.addColorStop(1, 'rgba(220, 248, 255, 0)');
      }
      ctx.fillStyle = glint;
      ctx.beginPath();
      ctx.ellipse(gx, gy, r * 1.5, r * 0.55, -0.18, 0, Math.PI * 2);
      ctx.fill();
    }

    ctx.restore();
  }
}
