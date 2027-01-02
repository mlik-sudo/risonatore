// ============================================================================
// RISONATORE — Reflets de soleil aquatiques « glass water » (Bassin uniquement)
// - Réseau cellulaire Voronoi déformé périodique (vrais reflets de piscine :
//   lignes blanches courbes et irrégulières qui se rejoignent, zéro bande droite).
// - Deux textures légères pré-calculées UNE seule fois (zéro flou par image).
// - Boucle invisible exacte de 12,5 s par glissement périodique contre-courant.
// - Mode nuit bleu nuit plus doux ; arrêt hors Bassin ; image fixe si Reduce Motion.
// ============================================================================

const TILE_SIZE = 256;
const LOOP_DURATION_MS = 12500; // Seamless 12.5 s loop (within 10–15 s spec)

let cachedTiles = null;

function mulberry32(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Generates well-spaced organic seeds on the periodic unit torus [0, 1) x [0, 1)
 * using jittered stratified grid cells so caustic cells vary organically without clumping.
 */
function buildTorusSeeds(cols, rows, seed) {
  const rng = mulberry32(seed);
  const pts = [];
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const u = (c + 0.14 + rng() * 0.72) / cols;
      const v = (r + 0.14 + rng() * 0.72) / rows;
      pts.push([u, v]);
    }
  }
  return pts;
}

/**
 * Pre-bakes a seamless, tileable, domain-warped Voronoi cellular caustic web ONCE.
 * Produces curved, irregular luminous pool-bottom sunlight lines that branch and meet
 * at glowing Y-junctions — NEVER straight lines or parallel bands.
 */
function bakeVoronoiCausticTile({ cols, rows, seed, warpAmp, warpPhase, isNight }) {
  const canvas = document.createElement('canvas');
  canvas.width = TILE_SIZE;
  canvas.height = TILE_SIZE;
  const ctx = canvas.getContext('2d');
  const img = ctx.createImageData(TILE_SIZE, TILE_SIZE);
  const data = img.data;

  const seeds = buildTorusSeeds(cols, rows, seed);
  const count = seeds.length;
  const TWO_PI = Math.PI * 2;

  for (let py = 0; py < TILE_SIZE; py++) {
    const v0 = py / TILE_SIZE;
    const sin2v = Math.sin(TWO_PI * v0 + warpPhase);
    const cos4v = Math.cos(TWO_PI * 2 * v0 - warpPhase * 0.7);

    for (let px = 0; px < TILE_SIZE; px++) {
      const u0 = px / TILE_SIZE;
      // Smooth periodic domain warp bends every Voronoi ridge into flowing curved water caustics
      const du =
        warpAmp * sin2v +
        warpAmp * 0.52 * Math.cos(TWO_PI * (u0 - v0) + warpPhase * 1.3) +
        warpAmp * 0.28 * Math.sin(TWO_PI * 2 * u0 + TWO_PI * v0);
      const dv =
        warpAmp * Math.cos(TWO_PI * u0 + warpPhase * 0.85) +
        warpAmp * 0.50 * Math.sin(TWO_PI * (u0 + v0) - warpPhase * 0.6) +
        warpAmp * 0.26 * cos4v;

      let u = u0 + du;
      let v = v0 + dv;
      u = u - Math.floor(u);
      v = v - Math.floor(v);

      // Find 1st, 2nd, and 3rd nearest wrapped torus distances (F1, F2, F3)
      let d1 = 99;
      let d2 = 99;
      let d3 = 99;

      for (let i = 0; i < count; i++) {
        let dx = Math.abs(u - seeds[i][0]);
        if (dx > 0.5) dx = 1 - dx;
        let dy = Math.abs(v - seeds[i][1]);
        if (dy > 0.5) dy = 1 - dy;
        const dSq = dx * dx + dy * dy;
        if (dSq < d1) {
          d3 = d2;
          d2 = d1;
          d1 = dSq;
        } else if (dSq < d2) {
          d3 = d2;
          d2 = dSq;
        } else if (dSq < d3) {
          d3 = dSq;
        }
      }

      const f1 = Math.sqrt(d1);
      const f2 = Math.sqrt(d2);
      const f3 = Math.sqrt(d3);

      const edge = f2 - f1; // 0 right on the curved sunlit caustic line!
      const node = f3 - f1; // small at glowing 3-way pool-light intersections!

      // Soft refractive aqua-white halo + crisp luminous sunlit filament + glowing junction sparkle
      const halo = edge < 0.145 ? Math.pow(1 - edge / 0.145, 2.2) * 0.36 : 0;
      const ridge = edge < 0.044 ? Math.pow(1 - edge / 0.044, 2.4) * 0.96 : 0;
      const sparkle = node < 0.092 ? Math.pow(1 - node / 0.092, 2.5) * 0.58 : 0;

      const lum = Math.min(1, halo + ridge + sparkle);
      const idx = (py * TILE_SIZE + px) * 4;

      if (lum < 0.008) {
        data[idx] = 0;
        data[idx + 1] = 0;
        data[idx + 2] = 0;
        data[idx + 3] = 0;
      } else if (isNight) {
        // Midnight-blue moonlit caustics: softer, serene cyan-ice filaments
        const coreMix = Math.min(1, ridge + sparkle * 0.7);
        data[idx] = Math.round(78 + coreMix * 114);
        data[idx + 1] = Math.round(168 + coreMix * 74);
        data[idx + 2] = Math.round(212 + coreMix * 42);
        data[idx + 3] = Math.round(lum * 138);
      } else {
        // Sunlit clear pool caustics: bright white curved filaments with soft aqua-white halo
        const coreMix = Math.min(1, ridge + sparkle * 0.8);
        data[idx] = Math.round(224 + coreMix * 31);
        data[idx + 1] = Math.round(248 + coreMix * 7);
        data[idx + 2] = 255;
        data[idx + 3] = Math.round(lum * 224);
      }
    }
  }

  ctx.putImageData(img, 0, 0);
  return canvas;
}

function getCausticTiles() {
  if (cachedTiles) return cachedTiles;
  cachedTiles = {
    dayA: bakeVoronoiCausticTile({ cols: 4, rows: 4, seed: 41091, warpAmp: 0.046, warpPhase: 0.7, isNight: false }),
    dayB: bakeVoronoiCausticTile({ cols: 3, rows: 3, seed: 88217, warpAmp: 0.054, warpPhase: 2.3, isNight: false }),
    nightA: bakeVoronoiCausticTile({ cols: 4, rows: 4, seed: 41091, warpAmp: 0.046, warpPhase: 0.7, isNight: true }),
    nightB: bakeVoronoiCausticTile({ cols: 3, rows: 3, seed: 88217, warpAmp: 0.054, warpPhase: 2.3, isNight: true })
  };
  return cachedTiles;
}

export class WaterCausticLayer {
  constructor(canvas) {
    this.canvas = canvas;
    this.ctx = canvas ? canvas.getContext('2d', { alpha: true }) : null;
    this.running = false;
    this.rafId = 0;
    this.night = false;
    this.lastFrameMs = 0;
    // Start at a balanced, rich static composition (used directly when Reduce Motion is enabled)
    this.elapsedMs = 2100;
    this._onFrame = this._onFrame.bind(this);
  }

  setNight(isNight) {
    const next = Boolean(isNight);
    if (this.night !== next) {
      this.night = next;
      this.drawFrame(this.elapsedMs);
    }
  }

  start() {
    if (!this.ctx) return;
    const reduced = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    this.drawFrame(this.elapsedMs);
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
    // Smooth ~30 fps lightweight texture glide (zero blur per frame, minimal iPhone battery draw)
    if (dt >= 33) {
      this.lastFrameMs = now;
      this.elapsedMs = (this.elapsedMs + Math.min(dt, 100)) % LOOP_DURATION_MS;
      this.drawFrame(this.elapsedMs);
    }
    this.rafId = requestAnimationFrame(this._onFrame);
  }

  /**
   * Draws a pre-baked seamless periodic caustic tile using CanvasPattern('repeat')
   * so the GPU wraps edges with ZERO sub-pixel seam and zero per-frame blur!
   */
  _drawTiledLayer(tile, scaleW, scaleH, ox, oy, alpha) {
    const ctx = this.ctx;
    const W = this.canvas.width;
    const H = this.canvas.height;
    const sx = scaleW / TILE_SIZE;
    const sy = scaleH / TILE_SIZE;
    const pattern = ctx.createPattern(tile, 'repeat');
    if (!pattern) return;

    ctx.save();
    ctx.globalAlpha = alpha;
    ctx.translate(ox, oy);
    ctx.scale(sx, sy);
    ctx.fillStyle = pattern;
    ctx.fillRect(-ox / sx, -oy / sy, W / sx, H / sy);
    ctx.restore();
  }

  drawFrame(elapsedMs) {
    const ctx = this.ctx;
    const canvas = this.canvas;
    if (!ctx || !canvas) return;

    const tiles = getCausticTiles();
    const W = canvas.width;
    const H = canvas.height;
    ctx.clearRect(0, 0, W, H);

    // Exact periodic phase p in [0, 1) over LOOP_DURATION_MS (12.5 s) -> 100% invisible loop!
    const p = ((elapsedMs % LOOP_DURATION_MS) + LOOP_DURATION_MS) % LOOP_DURATION_MS / LOOP_DURATION_MS;
    const theta = p * Math.PI * 2;

    const tileA = this.night ? tiles.nightA : tiles.dayA;
    const tileB = this.night ? tiles.nightB : tiles.dayB;

    // Slightly stretched horizontally (pool-perspective aspect) at two non-commensurate scales
    const scaleAW = 320;
    const scaleAH = 232;
    const scaleBW = 384;
    const scaleBH = 278;

    // Exact integer-period drifts + periodic sinusoidal water sway -> frame(0) === frame(12.5s)!
    const oxA = p * scaleAW + Math.sin(theta) * 14;
    const oyA = p * scaleAH * 1 + Math.cos(theta) * 9;
    const oxB = -p * scaleBW + Math.cos(theta) * 12;
    const oyB = p * scaleBH * 1 - Math.sin(theta) * 10;

    // Gentle opposing shimmer breath so crossing filaments brighten organically like real sunlight
    const breathA = 0.88 + Math.sin(theta) * 0.10;
    const breathB = 0.78 + Math.cos(theta) * 0.10;

    ctx.save();
    ctx.globalCompositeOperation = 'screen';
    this._drawTiledLayer(tileA, scaleAW, scaleAH, oxA, oyA, (this.night ? 0.62 : 0.84) * breathA);
    this._drawTiledLayer(tileB, scaleBW, scaleBH, oxB, oyB, (this.night ? 0.48 : 0.66) * breathB);
    ctx.restore();
  }
}
