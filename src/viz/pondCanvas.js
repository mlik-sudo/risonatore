// ============================================================================
// RISONATORE — Vrai Bassin Aquatique du Saint-Laurent (60 FPS Retina)
// Décor marin photoréaliste + rayons de soleil + caustiques + bancs d'espèces
// Chaque banc = un vrai groupe validé à la caisse (entrée & sortie temps réel)
// ============================================================================

import { getSpeciesForGroupType } from './fluxEngine.js';

function seeded(seed) {
  let s = seed % 2147483647;
  if (s <= 0) s += 2147483646;
  return () => {
    s = (s * 16807) % 2147483647;
    return (s - 1) / 2147483646;
  };
}

function hashStr(str) {
  let h = 2166136261;
  const s = String(str || 'fish');
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return Math.abs(h);
}

// Shared preloaded St. Lawrence underwater backdrop image
let sharedBackdropImg = null;
let backdropLoaded = false;

function getBackdropImage(onLoadCb) {
  if (typeof Image === 'undefined') return null;
  if (!sharedBackdropImg) {
    sharedBackdropImg = new Image();
    sharedBackdropImg.src = './assets/bassin-stlaurent.jpg';
    sharedBackdropImg.onload = () => {
      backdropLoaded = true;
      if (onLoadCb) onLoadCb();
    };
  }
  return sharedBackdropImg;
}

/**
 * Optional meditative underwater soundscape (100% Web Audio API, 0 external files).
 * Muted by default; toggled in 1 tap for calm relaxation / fullscreen meditation.
 */
export class UnderwaterSoundscape {
  constructor() {
    this.ctx = null;
    this.gain = null;
    this.playing = false;
  }

  toggle() {
    if (this.playing) {
      this.stop();
      return false;
    }
    this.start();
    return true;
  }

  start() {
    if (this.playing || typeof window === 'undefined') return;
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) return;
    try {
      this.ctx = new AudioCtx();
      const bufferSize = this.ctx.sampleRate * 3;
      const noiseBuffer = this.ctx.createBuffer(1, bufferSize, this.ctx.sampleRate);
      const output = noiseBuffer.getChannelData(0);
      let lastOut = 0;
      for (let i = 0; i < bufferSize; i++) {
        const white = Math.random() * 2 - 1;
        output[i] = (lastOut + 0.02 * white) / 1.02;
        lastOut = output[i];
        output[i] *= 1.8;
      }
      const whiteNoise = this.ctx.createBufferSource();
      whiteNoise.buffer = noiseBuffer;
      whiteNoise.loop = true;

      const filter = this.ctx.createBiquadFilter();
      filter.type = 'lowpass';
      filter.frequency.value = 260;
      filter.Q.value = 1.4;

      // Gentle slow LFO breathing on the water filter
      const lfo = this.ctx.createOscillator();
      const lfoGain = this.ctx.createGain();
      lfo.frequency.value = 0.12;
      lfoGain.gain.value = 90;
      lfo.connect(lfoGain);
      lfoGain.connect(filter.frequency);
      lfo.start();

      this.gain = this.ctx.createGain();
      this.gain.gain.setValueAtTime(0.001, this.ctx.currentTime);
      this.gain.gain.exponentialRampToValueAtTime(0.14, this.ctx.currentTime + 1.4);

      whiteNoise.connect(filter);
      filter.connect(this.gain);
      this.gain.connect(this.ctx.destination);
      whiteNoise.start();
      this.playing = true;
    } catch {
      this.playing = false;
    }
  }

  stop() {
    if (!this.playing) return;
    try {
      if (this.gain && this.ctx) {
        this.gain.gain.exponentialRampToValueAtTime(0.0001, this.ctx.currentTime + 0.4);
      }
      setTimeout(() => {
        try {
          this.ctx?.close();
        } catch {
          // ignore
        }
        this.ctx = null;
        this.gain = null;
      }, 450);
    } catch {
      // ignore
    }
    this.playing = false;
  }
}

export class PondRenderer {
  constructor(canvas, { onSelectGroup = null } = {}) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.onSelectGroup = onSelectGroup;
    this.pondState = null;
    this.nightMode = false;
    this.rafId = null;
    this.lastFrameTs = 0;
    this.time = 0;
    this.schools = new Map();
    this.bubbles = [];
    this.plankton = [];
    this.kelp = [];
    this.width = 360;
    this.height = 420;
    this.dpr = Math.min(window.devicePixelRatio || 1, 2);

    this._initAtmosphere();
    getBackdropImage(() => this._render(0.016));
    this._bindResize();
    this._bindTapInspect();
    this._bindVisibility();
  }

  _initAtmosphere() {
    const rng = seeded(45501);
    this.bubbles = Array.from({ length: 28 }, () => ({
      x: rng(),
      y: rng(),
      r: 1.1 + rng() * 2.8,
      speed: 0.016 + rng() * 0.026,
      wobble: rng() * Math.PI * 2,
      alpha: 0.14 + rng() * 0.24
    }));

    this.plankton = Array.from({ length: 42 }, () => ({
      x: rng(),
      y: 0.12 + rng() * 0.78,
      r: 0.7 + rng() * 1.4,
      vx: 0.004 + rng() * 0.007,
      phase: rng() * Math.PI * 2,
      alpha: 0.12 + rng() * 0.22
    }));

    // Foreground kelp fronds framing left & right edges (drawn over mid/far fish for 3D depth)
    this.kelp = [
      { x: 0.04, h: 0.34, w: 12, hue: 'rgba(138, 108, 44, 0.52)', phase: 0.2 },
      { x: 0.08, h: 0.24, w: 9, hue: 'rgba(155, 58, 72, 0.45)', phase: 1.5 },
      { x: 0.93, h: 0.30, w: 11, hue: 'rgba(136, 104, 42, 0.48)', phase: 2.3 },
      { x: 0.97, h: 0.22, w: 8, hue: 'rgba(72, 118, 78, 0.44)', phase: 3.1 }
    ];
  }

  _bindResize() {
    this._onResize = () => {
      if (!this.canvas) return;
      const rect = this.canvas.getBoundingClientRect();
      this.width = Math.max(240, rect.width || 360);
      this.height = Math.max(240, rect.height || 420);
      this.dpr = Math.min(window.devicePixelRatio || 1, 2);
      this.canvas.width = Math.round(this.width * this.dpr);
      this.canvas.height = Math.round(this.height * this.dpr);
    };
    this._onResize();
    window.addEventListener('resize', this._onResize);
  }

  _bindTapInspect() {
    this._onPointerDown = (e) => {
      if (!this.onSelectGroup || !this.canvas) return;
      const rect = this.canvas.getBoundingClientRect();
      const px = e.clientX - rect.left;
      const py = e.clientY - rect.top;

      let best = null;
      let bestDist = 48;
      for (const school of this.schools.values()) {
        if (school.isGhost) continue;
        for (const f of school.fish) {
          const d = Math.hypot(f.x - px, f.y - py);
          if (d < bestDist) {
            bestDist = d;
            best = school;
          }
        }
      }
      if (best) {
        this.onSelectGroup(best.groupData);
      } else {
        this.onSelectGroup(null);
      }
    };
    this.canvas.addEventListener('pointerdown', this._onPointerDown);
  }

  _bindVisibility() {
    this._onVisChange = () => {
      if (document.hidden) {
        this.stop();
      } else if (this.pondState) {
        this.start();
      }
    };
    document.addEventListener('visibilitychange', this._onVisChange);
  }

  setState(pondState, { nightMode = false } = {}) {
    this.pondState = pondState;
    this.nightMode = nightMode;
    this._syncSchools();
    if (!this.rafId) this._render(0.016);
  }

  _syncSchools() {
    if (!this.pondState) return;
    const desired = new Map();
    for (const g of this.pondState.approaching) {
      desired.set(`app:${g.id}`, { ...g, zone: 'approaching', isGhost: true });
    }
    for (const g of this.pondState.active) {
      desired.set(`act:${g.id}`, { ...g, zone: 'active', isGhost: false });
    }
    for (const g of this.pondState.exiting) {
      desired.set(`ext:${g.id}`, { ...g, zone: 'exiting', isGhost: false });
    }

    for (const key of this.schools.keys()) {
      if (!desired.has(key)) this.schools.delete(key);
    }

    for (const [key, g] of desired.entries()) {
      if (this.schools.has(key)) {
        const existing = this.schools.get(key);
        existing.groupData = g;
        existing.zone = g.zone;
        continue;
      }

      const rng = seeded(hashStr(key));
      const species = g.species || getSpeciesForGroupType(g.groupType);
      const count = g.isGhost
        ? Math.max(2, Math.min(5, Math.round((g.count || 15) / 14)))
        : Math.max(3, Math.min(12, Math.round((g.count || 15) / 5)));

      // Depth plane z: 0.55 (distant in blue mist) to 1.12 (close & crisp)
      const depth = g.isGhost ? 0.55 : 0.68 + rng() * 0.44;
      const dir = g.zone === 'exiting' ? 1 : rng() > 0.45 ? 1 : -1;
      const centerX =
        g.zone === 'approaching'
          ? this.width * (0.06 + rng() * 0.14)
          : g.zone === 'exiting'
            ? this.width * (0.76 + rng() * 0.18)
            : this.width * (0.2 + rng() * 0.6);
      const centerY = this.height * (0.22 + rng() * 0.46);

      const fish = Array.from({ length: count }, (_, i) => ({
        x: centerX + (rng() - 0.5) * 68,
        y: centerY + (rng() - 0.5) * 42,
        vx: dir * (16 + rng() * 14) * species.speed * depth,
        vy: (rng() - 0.5) * 5,
        size: (13 + rng() * 5.5) * species.scale * depth,
        phase: rng() * Math.PI * 2 + i * 0.6,
        zOffset: (rng() - 0.5) * 0.08
      }));

      this.schools.set(key, {
        key,
        groupData: g,
        species,
        zone: g.zone,
        isGhost: g.isGhost,
        depth,
        targetX: centerX,
        targetY: centerY,
        retargetIn: 2.5 + rng() * 4.5,
        fish
      });
    }
  }

  start() {
    if (this.rafId) return;
    this.lastFrameTs = performance.now();
    const tick = (now) => {
      this.rafId = requestAnimationFrame(tick);
      const dt = Math.min(0.05, (now - this.lastFrameTs) / 1000);
      this.lastFrameTs = now;
      this._render(dt);
    };
    this.rafId = requestAnimationFrame(tick);
  }

  stop() {
    if (this.rafId) {
      cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }
  }

  destroy() {
    this.stop();
    window.removeEventListener('resize', this._onResize);
    this.canvas?.removeEventListener('pointerdown', this._onPointerDown);
    document.removeEventListener('visibilitychange', this._onVisChange);
  }

  _render(dt) {
    this.time += dt;
    const ctx = this.ctx;
    const W = this.width;
    const H = this.height;
    if (!ctx) return;

    ctx.save();
    ctx.scale(this.dpr, this.dpr);

    const loadRatio = this.pondState?.loadRatio ?? 0;

    // 1. Photorealistic St. Lawrence Reef Backdrop (object-fit: cover + subtle optical breathe)
    const img = getBackdropImage();
    if (img && backdropLoaded && img.naturalWidth > 0) {
      const imgAspect = img.naturalWidth / img.naturalHeight;
      const canvasAspect = W / H;
      let drawW = W;
      let drawH = H;
      if (canvasAspect > imgAspect) {
        drawW = W * 1.03;
        drawH = drawW / imgAspect;
      } else {
        drawH = H * 1.03;
        drawW = drawH * imgAspect;
      }
      const dx = (W - drawW) / 2 + Math.sin(this.time * 0.25) * 3;
      const dy = (H - drawH) / 2 + Math.cos(this.time * 0.19) * 2;
      ctx.drawImage(img, dx, dy, drawW, drawH);
    } else {
      // Fallback deep St. Lawrence gradient before image finishes decoding
      const grad = ctx.createLinearGradient(0, 0, 0, H);
      grad.addColorStop(0, '#1C6E83');
      grad.addColorStop(0.55, '#0F445B');
      grad.addColorStop(1, '#2B3A3D');
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, W, H);
    }

    // 2. Subtle ecological load tint + Night OLED mood
    if (this.nightMode) {
      ctx.fillStyle = 'rgba(5, 14, 24, 0.44)';
      ctx.fillRect(0, 0, W, H);
    } else if (loadRatio > 0.75) {
      ctx.fillStyle = `rgba(110, 68, 28, ${Math.min(0.22, (loadRatio - 0.75) * 0.45)})`;
      ctx.fillRect(0, 0, W, H);
    } else if (loadRatio > 0.35) {
      ctx.fillStyle = 'rgba(12, 54, 72, 0.10)';
      ctx.fillRect(0, 0, W, H);
    }

    // 3. Volumetric animated sunbeams (god rays from water surface)
    this._drawSunbeams(ctx, W, H);

    // 4. Shimmering sunlit caustics dancing across the sandy floor
    this._drawCaustics(ctx, W, H);

    // 5. Floating luminous plankton particles
    this._drawPlankton(ctx, W, H, dt);

    // 6. Update & draw schools sorted back-to-front by depth (3D parallax!)
    const sortedSchools = [...this.schools.values()].sort((a, b) => a.depth - b.depth);
    for (const school of sortedSchools) {
      this._updateSchool(school, W, H, dt);
      this._drawSchool(ctx, school, H);
    }

    // 7. Gentle foreground kelp fronds swaying along the edges (in front of fish)
    this._drawForegroundKelp(ctx, W, H);

    // 8. Rising micro-bubbles
    this._drawBubbles(ctx, W, H, dt);

    ctx.restore();
  }

  _drawSunbeams(ctx, W, H) {
    ctx.save();
    ctx.globalCompositeOperation = 'screen';
    const rayAlpha = this.nightMode ? 0.035 : 0.085;
    for (let i = 0; i < 5; i++) {
      const baseX = W * (0.14 + i * 0.18) + Math.sin(this.time * (0.28 + i * 0.05) + i * 1.4) * 26;
      const topW = 28 + (i % 3) * 16;
      const botW = topW * 2.8;
      const skew = 45 + i * 10;

      const grad = ctx.createLinearGradient(baseX, 0, baseX + skew, H * 0.85);
      grad.addColorStop(0, `rgba(180, 240, 250, ${rayAlpha * 1.4})`);
      grad.addColorStop(0.55, `rgba(130, 215, 232, ${rayAlpha * 0.65})`);
      grad.addColorStop(1, 'rgba(130, 215, 232, 0)');

      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.moveTo(baseX - topW / 2, 0);
      ctx.lineTo(baseX + topW / 2, 0);
      ctx.lineTo(baseX + skew + botW / 2, H * 0.88);
      ctx.lineTo(baseX + skew - botW / 2, H * 0.88);
      ctx.closePath();
      ctx.fill();
    }
    ctx.restore();
  }

  _drawCaustics(ctx, W, H) {
    ctx.save();
    ctx.globalCompositeOperation = 'screen';
    const yStart = H * 0.72;
    ctx.strokeStyle = this.nightMode ? 'rgba(110, 195, 215, 0.08)' : 'rgba(235, 245, 215, 0.16)';
    ctx.lineWidth = 1.4;
    for (let r = 0; r < 6; r++) {
      const yBase = yStart + r * (H * 0.048);
      ctx.beginPath();
      for (let x = 0; x <= W; x += 22) {
        const wave =
          Math.sin(x * 0.028 + this.time * 1.15 + r * 1.3) * 5 +
          Math.cos(x * 0.017 - this.time * 0.75 + r) * 3;
        if (x === 0) ctx.moveTo(x, yBase + wave);
        else ctx.lineTo(x, yBase + wave);
      }
      ctx.stroke();
    }
    ctx.restore();
  }

  _drawPlankton(ctx, W, H, dt) {
    ctx.save();
    for (const p of this.plankton) {
      p.x += p.vx * dt;
      if (p.x > 1.04) p.x = -0.04;
      const py = p.y * H + Math.sin(this.time * 0.8 + p.phase) * 5;
      const px = p.x * W;
      const a = p.alpha * (0.6 + 0.4 * Math.sin(this.time * 1.6 + p.phase));
      ctx.fillStyle = this.nightMode ? `rgba(170, 225, 240, ${a * 0.7})` : `rgba(220, 248, 255, ${a})`;
      ctx.beginPath();
      ctx.arc(px, py, p.r, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  }

  _drawForegroundKelp(ctx, W, H) {
    ctx.save();
    for (const k of this.kelp) {
      const bx = k.x * W;
      const by = H + 6;
      const tipX = bx + Math.sin(this.time * 0.9 + k.phase) * 18;
      const tipY = H - k.h * H;
      const ctrlX = bx + Math.sin(this.time * 0.9 + k.phase - 0.7) * 12;
      const ctrlY = (by + tipY) * 0.5;

      ctx.strokeStyle = k.hue;
      ctx.lineWidth = k.w;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(bx, by);
      ctx.quadraticCurveTo(ctrlX, ctrlY, tipX, tipY);
      ctx.stroke();
    }
    ctx.restore();
  }

  _drawBubbles(ctx, W, H, dt) {
    ctx.save();
    for (const b of this.bubbles) {
      b.y -= b.speed * dt;
      if (b.y < -0.05) {
        b.y = 1.02;
        b.x = (b.x + 0.37) % 1;
      }
      const bx = b.x * W + Math.sin(this.time * 1.8 + b.wobble) * 5;
      const by = b.y * H;
      ctx.strokeStyle = `rgba(215, 245, 255, ${b.alpha})`;
      ctx.lineWidth = 0.9;
      ctx.beginPath();
      ctx.arc(bx, by, b.r, 0, Math.PI * 2);
      ctx.stroke();
      // Tiny specular highlight dot
      ctx.fillStyle = `rgba(255, 255, 255, ${b.alpha * 1.1})`;
      ctx.beginPath();
      ctx.arc(bx - b.r * 0.3, by - b.r * 0.3, b.r * 0.25, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  }

  _updateSchool(school, W, H, dt) {
    school.retargetIn -= dt;
    if (school.retargetIn <= 0) {
      school.retargetIn = 3.5 + (hashStr(school.key + Math.floor(this.time)) % 40) / 10;
      if (school.zone === 'approaching') {
        school.targetX = W * 0.14;
        school.targetY = H * (0.28 + ((hashStr(school.key) % 40) / 100));
      } else if (school.zone === 'exiting') {
        school.targetX = W * 1.08;
        school.targetY = H * 0.45;
      } else {
        // Gentle wandering across the open St. Lawrence corridor
        const r1 = (Math.sin(this.time * 0.23 + hashStr(school.key)) + 1) * 0.5;
        const r2 = (Math.cos(this.time * 0.19 + hashStr(school.key) * 0.7) + 1) * 0.5;
        school.targetX = W * (0.16 + r1 * 0.68);
        school.targetY = H * (0.20 + r2 * 0.46);
      }
    }

    let cx = 0;
    let cy = 0;
    for (const f of school.fish) {
      cx += f.x;
      cy += f.y;
    }
    cx /= school.fish.length;
    cy /= school.fish.length;

    const maxSpeed = (school.isGhost ? 16 : 32) * school.species.speed * school.depth;
    for (const f of school.fish) {
      // Cohesion toward school center + steer gently toward corridor target
      const ax = (school.targetX - f.x) * 0.16 + (cx - f.x) * 0.55;
      const ay = (school.targetY - f.y) * 0.22 + (cy - f.y) * 0.55;

      // Soft separation between fish in the same school
      let sx = 0;
      let sy = 0;
      for (const o of school.fish) {
        if (o === f) continue;
        const dx = f.x - o.x;
        const dy = f.y - o.y;
        const d2 = dx * dx + dy * dy;
        const minSep = f.size * 2.1;
        if (d2 > 0.1 && d2 < minSep * minSep) {
          const d = Math.sqrt(d2);
          sx += (dx / d) * 32;
          sy += (dy / d) * 32;
        }
      }

      f.vx += (ax + sx) * dt;
      f.vy += (ay + sy) * dt;

      // Gentle vertical cruise damping (real fish swim mostly horizontally!)
      f.vy *= 0.96;

      const sp = Math.hypot(f.vx, f.vy) || 1;
      if (sp > maxSpeed) {
        f.vx = (f.vx / sp) * maxSpeed;
        f.vy = (f.vy / sp) * maxSpeed;
      } else if (sp < maxSpeed * 0.42) {
        f.vx = (f.vx / sp) * maxSpeed * 0.42;
        f.vy = (f.vy / sp) * maxSpeed * 0.42;
      }

      f.x += f.vx * dt;
      f.y += f.vy * dt;

      // Keep gracefully inside the water column (above the sandy floor, below surface)
      if (school.zone !== 'exiting') {
        if (f.x < 18) f.vx += 24 * dt;
        if (f.x > W - 18) f.vx -= 24 * dt;
      } else if (f.x > W + 40) {
        f.x = W * 0.72;
      }
      if (f.y < H * 0.16) f.vy += 20 * dt;
      if (f.y > H * 0.72) f.vy -= 22 * dt;
    }
  }

  _drawSchool(ctx, school, H) {
    const sp = school.species;
    const depthAlpha = school.isGhost ? 0.34 : 0.68 + (school.depth - 0.55) * 0.55;

    for (const f of school.fish) {
      const facingLeft = f.vx < 0;
      const pitch = Math.max(-0.28, Math.min(0.28, Math.atan2(f.vy, Math.abs(f.vx) + 12)));
      const tailWag = Math.sin(this.time * (5.2 * sp.speed) + f.phase) * (f.size * 0.28);

      // Soft shadow cast on the sandy floor below
      if (!school.isGhost && f.y > H * 0.38) {
        const floorY = H * 0.84 + (f.y - H * 0.5) * 0.18;
        const shadowAlpha = Math.max(0.03, 0.14 * (1 - (floorY - f.y) / (H * 0.6)));
        ctx.save();
        ctx.fillStyle = `rgba(8, 22, 28, ${shadowAlpha})`;
        ctx.beginPath();
        ctx.ellipse(f.x, Math.min(H - 12, floorY), f.size * 0.95, f.size * 0.24, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      }

      ctx.save();
      ctx.translate(f.x, f.y);
      if (facingLeft) ctx.scale(-1, 1);
      ctx.rotate(pitch);
      ctx.globalAlpha = Math.min(0.96, depthAlpha);

      const L = f.size;
      const Hbody = L * 0.36;

      // Forked translucent caudal tail fin (animated!)
      ctx.fillStyle = school.isGhost ? 'rgba(185, 225, 238, 0.45)' : sp.fin;
      ctx.beginPath();
      ctx.moveTo(-L * 0.72, 0);
      ctx.quadraticCurveTo(-L * 1.12, -Hbody * 0.95 + tailWag * 0.5, -L * 1.38, -Hbody * 0.92 + tailWag);
      ctx.lineTo(-L * 1.08, tailWag * 0.6);
      ctx.lineTo(-L * 1.38, Hbody * 0.92 + tailWag);
      ctx.quadraticCurveTo(-L * 1.12, Hbody * 0.95 + tailWag * 0.5, -L * 0.72, 0);
      ctx.closePath();
      ctx.fill();

      // Dorsal fin
      ctx.beginPath();
      ctx.moveTo(L * 0.12, -Hbody * 0.85);
      ctx.quadraticCurveTo(-L * 0.15, -Hbody * 1.55, -L * 0.48, -Hbody * 0.65);
      ctx.closePath();
      ctx.fill();

      // Fusiform realistic fish body with 3-stop aquatic gradient
      const bodyGrad = ctx.createLinearGradient(0, -Hbody, 0, Hbody);
      if (school.isGhost) {
        bodyGrad.addColorStop(0, 'rgba(145, 198, 214, 0.7)');
        bodyGrad.addColorStop(1, 'rgba(205, 235, 245, 0.35)');
      } else {
        bodyGrad.addColorStop(0, sp.bodyTop);
        bodyGrad.addColorStop(0.55, sp.bodyMid);
        bodyGrad.addColorStop(1, sp.belly);
      }

      ctx.fillStyle = bodyGrad;
      ctx.beginPath();
      ctx.moveTo(L * 0.85, 0);
      ctx.bezierCurveTo(L * 0.45, -Hbody * 1.15, -L * 0.25, -Hbody * 1.05, -L * 0.82, tailWag * 0.22);
      ctx.bezierCurveTo(-L * 0.25, Hbody * 1.05, L * 0.45, Hbody * 1.15, L * 0.85, 0);
      ctx.closePath();
      ctx.fill();

      // Subtle lateral shimmer highlight
      if (!school.isGhost) {
        ctx.strokeStyle = 'rgba(255, 255, 255, 0.32)';
        ctx.lineWidth = Math.max(0.8, L * 0.05);
        ctx.beginPath();
        ctx.moveTo(L * 0.45, -Hbody * 0.2);
        ctx.quadraticCurveTo(0, -Hbody * 0.36, -L * 0.45, -Hbody * 0.08);
        ctx.stroke();

        // Pectoral fin
        ctx.fillStyle = sp.fin;
        ctx.beginPath();
        ctx.moveTo(L * 0.16, Hbody * 0.22);
        ctx.quadraticCurveTo(-L * 0.08, Hbody * 0.95, -L * 0.22, Hbody * 0.55);
        ctx.closePath();
        ctx.fill();

        // Realistic dark eye with bright iris ring
        ctx.fillStyle = 'rgba(235, 245, 248, 0.88)';
        ctx.beginPath();
        ctx.arc(L * 0.52, -Hbody * 0.18, Math.max(1.4, L * 0.105), 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = '#0D1B22';
        ctx.beginPath();
        ctx.arc(L * 0.54, -Hbody * 0.18, Math.max(0.9, L * 0.065), 0, Math.PI * 2);
        ctx.fill();
      }

      // Slight blue atmospheric mist glaze for distant fish (depth cue!)
      if (!school.isGhost && school.depth < 0.85) {
        ctx.fillStyle = `rgba(18, 92, 118, ${(0.85 - school.depth) * 0.55})`;
        ctx.beginPath();
        ctx.ellipse(0, 0, L * 0.85, Hbody, 0, 0, Math.PI * 2);
        ctx.fill();
      }

      ctx.restore();
    }
  }
}

export class WakeLockGuard {
  constructor() {
    this.sentinel = null;
  }

  async acquire() {
    try {
      if (navigator.wakeLock?.request) {
        this.sentinel = await navigator.wakeLock.request('screen');
      }
    } catch {
      // Ignored if unavailable or battery saver blocks it
    }
  }

  async release() {
    try {
      if (this.sentinel) {
        await this.sentinel.release();
        this.sentinel = null;
      }
    } catch {
      // Ignored
    }
  }
}
