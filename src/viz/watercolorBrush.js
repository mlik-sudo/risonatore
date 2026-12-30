// ============================================================================
// RISONATORE — Pinceau Aquarelle Partagé (Mandala & Toile du jour)
// 1. Bords doux et ondulés en splines C1 continues, zéro petite dentelure.
// 2. Effilage organique au début et à la fin + largeur sensible à la vitesse.
// 3. Couleurs riches : poches de pigment concentré et zones presque transparentes.
// 4. Fusion humide sur humide : quand deux couleurs se touchent, elles se fondent
//    l'une dans l'autre (saignement directionnel source-atop + fusion optique lumineuse).
// 5. Étalement doux sur papier mouillé (1000 ms) après chaque trait.
// ============================================================================

export const WATERCOLOR_PALETTE = Object.freeze({
  serenite: { color: '#3E8FAE', label: 'Sérénité', yBand: 0.34 },
  fluidite: { color: '#4EA06E', label: 'Fluidité', yBand: 0.26 },
  chaleur: { color: '#E59B28', label: 'Chaleur', yBand: 0.58 },
  fierte: { color: '#EC66A8', label: 'Fierté', yBand: 0.42 },
  fatigue: { color: '#4F6598', label: 'Fatigue', yBand: 0.68 },
  stress: { color: '#CC6A1E', label: 'Stress', yBand: 0.50 },
  frustration: { color: '#75346A', label: 'Frustration', yBand: 0.64 },
  colere: { color: '#D63F2B', label: 'Colère', yBand: 0.38 }
});

const paperCache = new Map();
const toothCache = new Map();

export function mulberry32(seed) {
  let a = seed >>> 0;
  return function () {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function hexToRgb(hex) {
  const clean = String(hex || '#3E8FAE').replace('#', '');
  return {
    r: parseInt(clean.slice(0, 2), 16),
    g: parseInt(clean.slice(2, 4), 16),
    b: parseInt(clean.slice(4, 6), 16)
  };
}

export function liftRgb(rgb, amount) {
  return {
    r: Math.round(rgb.r + (255 - rgb.r) * amount),
    g: Math.round(rgb.g + (255 - rgb.g) * amount),
    b: Math.round(rgb.b + (255 - rgb.b) * amount)
  };
}

export function enrichPigmentRgb(rgb) {
  // Richer, purer watercolor pigment (higher chroma, gently deepened without ever graying/blackening)
  const avg = (rgb.r + rgb.g + rgb.b) / 3;
  const boost = (v) => Math.max(0, Math.min(255, Math.round((avg + (v - avg) * 1.24) * 0.90)));
  return { r: boost(rgb.r), g: boost(rgb.g), b: boost(rgb.b) };
}

function smoothstep(edge0, edge1, x) {
  const t = Math.max(0, Math.min(1, (x - edge0) / Math.max(1e-5, edge1 - edge0)));
  return t * t * (3 - 2 * t);
}

/**
 * Generates and caches warm cold-press cotton watercolor paper (Arches 300g feel).
 */
export function getCottonPaperCanvas(w, h, seed = 20261230) {
  const key = `${w}x${h}:${seed}`;
  if (paperCache.has(key)) return paperCache.get(key);

  const off = document.createElement('canvas');
  off.width = w;
  off.height = h;
  const ctx = off.getContext('2d');

  ctx.fillStyle = '#FCFBF7';
  ctx.fillRect(0, 0, w, h);

  const vg = ctx.createRadialGradient(
    w * 0.5,
    h * 0.46,
    Math.min(w, h) * 0.22,
    w * 0.5,
    h * 0.5,
    Math.max(w, h) * 0.74
  );
  vg.addColorStop(0, 'rgba(255, 255, 253, 0.38)');
  vg.addColorStop(1, 'rgba(222, 214, 198, 0.20)');
  ctx.fillStyle = vg;
  ctx.fillRect(0, 0, w, h);

  const rng = mulberry32(seed);
  const grainCount = Math.min(6200, Math.round((w * h) / 160));
  for (let i = 0; i < grainCount; i++) {
    const x = rng() * w;
    const y = rng() * h;
    const s = 0.8 + rng() * 1.9;
    const warm = rng() > 0.45;
    ctx.fillStyle = warm
      ? `rgba(166, 152, 132, ${(0.019 + rng() * 0.026).toFixed(3)})`
      : `rgba(255, 255, 255, ${(0.18 + rng() * 0.22).toFixed(3)})`;
    ctx.fillRect(x, y, s * 1.2, s * 0.85);
  }

  paperCache.set(key, off);
  return off;
}

/**
 * Generates and caches a tactile multi-octave cold-press cotton paper tooth alpha mask.
 * Pigment settles more deeply in paper valleys and breathes lightly over paper ridges.
 */
export function getCottonToothMask(w, h) {
  const key = `${w}x${h}`;
  if (toothCache.has(key)) return toothCache.get(key);

  const TS = 240;
  const tile = document.createElement('canvas');
  tile.width = TS;
  tile.height = TS;
  const tctx = tile.getContext('2d');
  const img = tctx.createImageData(TS, TS);
  const data = img.data;
  const rng = mulberry32(991733);

  const makeGrid = (gw) => {
    const arr = new Float32Array(gw * gw);
    for (let i = 0; i < arr.length; i++) arr[i] = rng();
    return arr;
  };
  const g1 = makeGrid(20);
  const g2 = makeGrid(48);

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
      const n = sample(g1, 20, u, v) * 0.48 + sample(g2, 48, u, v) * 0.36 + rng() * 0.16;
      const alpha = Math.round((0.58 + n * 0.42) * 255);
      const idx = (y * TS + x) * 4;
      data[idx] = 255;
      data[idx + 1] = 255;
      data[idx + 2] = 255;
      data[idx + 3] = alpha;
    }
  }
  tctx.putImageData(img, 0, 0);

  const full = document.createElement('canvas');
  full.width = w;
  full.height = h;
  const fctx = full.getContext('2d');
  fctx.fillStyle = fctx.createPattern(tile, 'repeat');
  fctx.fillRect(0, 0, w, h);

  toothCache.set(key, full);
  return full;
}

/**
 * Builds a smooth, evenly resampled brushstroke spine with:
 * - Tapered start & tapered end (s'affine au début et à la fin)
 * - Finger-speed-sensitive width (lent = plus ample, rapide = plus fin)
 * - Smooth unit normals for continuous undulating borders (zero teeth)
 */
export function buildWatercolorSpine(rawPoints, baseRadius) {
  if (!rawPoints || !rawPoints.length) return { samples: [], totalLen: 0, isDot: true };
  if (rawPoints.length === 1) {
    return {
      samples: [{ x: rawPoints[0].x, y: rawPoints[0].y, nx: 0, ny: -1, s: 0, halfW: baseRadius * 0.92 }],
      totalLen: 0,
      isDot: true
    };
  }

  // 1. Compute smoothed speed per raw point (px / ms)
  const speeds = new Array(rawPoints.length).fill(0.5);
  let emaSpeed = 0.55;
  for (let i = 1; i < rawPoints.length; i++) {
    const dx = rawPoints[i].x - rawPoints[i - 1].x;
    const dy = rawPoints[i].y - rawPoints[i - 1].y;
    const dist = Math.hypot(dx, dy);
    const dt = Math.max(4, (rawPoints[i].t ?? i * 16) - (rawPoints[i - 1].t ?? (i - 1) * 16));
    const inst = dist / dt; // px per ms (typical finger: 0.15 slow .. 2.2 fast)
    emaSpeed = emaSpeed * 0.72 + inst * 0.28;
    speeds[i] = emaSpeed;
  }
  speeds[0] = speeds[1];

  // 2. Smoothly resample along Catmull-Rom / quadratic midpoints
  const dense = [];
  const stepPx = Math.max(4, Math.min(10, baseRadius * 0.38));

  const pushPt = (x, y, spd) => {
    if (!dense.length) {
      dense.push({ x, y, spd, s: 0 });
      return;
    }
    const prev = dense[dense.length - 1];
    const d = Math.hypot(x - prev.x, y - prev.y);
    if (d < 1.0) return;
    dense.push({ x, y, spd, s: prev.s + d });
  };

  pushPt(rawPoints[0].x, rawPoints[0].y, speeds[0]);
  for (let i = 0; i < rawPoints.length - 1; i++) {
    const p0 = rawPoints[Math.max(0, i - 1)];
    const p1 = rawPoints[i];
    const p2 = rawPoints[i + 1];
    const p3 = rawPoints[Math.min(rawPoints.length - 1, i + 2)];
    const segLen = Math.hypot(p2.x - p1.x, p2.y - p1.y);
    const subSteps = Math.max(1, Math.ceil(segLen / stepPx));
    for (let k = 1; k <= subSteps; k++) {
      const t = k / subSteps;
      const t2 = t * t;
      const t3 = t2 * t;
      // Catmull-Rom spline interpolation (silky smooth, passes through every finger sample)
      const x =
        0.5 *
        (2 * p1.x +
          (-p0.x + p2.x) * t +
          (2 * p0.x - 5 * p1.x + 4 * p2.x - p3.x) * t2 +
          (-p0.x + 3 * p1.x - 3 * p2.x + p3.x) * t3);
      const y =
        0.5 *
        (2 * p1.y +
          (-p0.y + p2.y) * t +
          (2 * p0.y - 5 * p1.y + 4 * p2.y - p3.y) * t2 +
          (-p0.y + 3 * p1.y - 3 * p2.y + p3.y) * t3);
      const spd = speeds[i] + (speeds[i + 1] - speeds[i]) * t;
      pushPt(x, y, spd);
    }
  }

  const totalLen = dense[dense.length - 1].s;
  if (totalLen < baseRadius * 0.45 || dense.length < 3) {
    const mid = dense[Math.floor(dense.length / 2)];
    return {
      samples: [{ x: mid.x, y: mid.y, nx: 0, ny: -1, s: 0, halfW: baseRadius * 0.96 }],
      totalLen: 0,
      isDot: true
    };
  }

  // 3. Compute smooth normals, speed-responsive factor, and graceful start/end taper
  const taperInLen = Math.min(totalLen * 0.34, Math.max(baseRadius * 2.4, 24));
  const taperOutLen = Math.min(totalLen * 0.38, Math.max(baseRadius * 2.8, 28));

  const samples = dense.map((pt, i) => {
    const prev = dense[Math.max(0, i - 1)];
    const next = dense[Math.min(dense.length - 1, i + 1)];
    let tx = next.x - prev.x;
    let ty = next.y - prev.y;
    const len = Math.hypot(tx, ty) || 1;
    tx /= len;
    ty /= len;
    const nx = -ty;
    const ny = tx;

    // Speed factor: slow finger (~0.15 px/ms) -> 1.24x fuller pool; fast swipe (~1.8 px/ms) -> 0.56x sleek fine stroke
    const speedFactor = Math.max(0.54, Math.min(1.24, 1.28 - pt.spd * 0.42));

    // Graceful brush entry & exit taper (affiné au début et à la fin)
    const entryTaper = 0.20 + 0.80 * smoothstep(0, taperInLen, pt.s);
    const exitTaper = 0.16 + 0.84 * smoothstep(0, taperOutLen, totalLen - pt.s);
    const taper = Math.min(entryTaper, exitTaper);

    return {
      x: pt.x,
      y: pt.y,
      nx,
      ny,
      s: pt.s,
      frac: pt.s / Math.max(1, totalLen),
      halfW: Math.max(1.8, baseRadius * speedFactor * taper)
    };
  });

  return { samples, totalLen, isDot: false };
}

/**
 * Traces a single C1-smooth closed wavy watercolor ribbon (or soft undulating dot)
 * with ZERO tiny teeth or polygon facets.
 */
function traceSmoothClosedSpline(ctx, pts) {
  const n = pts.length;
  if (n < 3) return;
  const last = pts[n - 1];
  const first = pts[0];
  ctx.beginPath();
  ctx.moveTo((last.x + first.x) * 0.5, (last.y + first.y) * 0.5);
  for (let i = 0; i < n; i++) {
    const cur = pts[i];
    const next = pts[(i + 1) % n];
    ctx.quadraticCurveTo(cur.x, cur.y, (cur.x + next.x) * 0.5, (cur.y + next.y) * 0.5);
  }
  ctx.closePath();
}

function buildWavyRibbonContour(spine, baseRadius, scaleBoost, seed) {
  const rng = mulberry32(seed);
  if (spine.isDot) {
    const c = spine.samples[0];
    const N = 22;
    const p2 = rng() * Math.PI * 2;
    const p3 = rng() * Math.PI * 2;
    const a2 = 0.12 + rng() * 0.08;
    const a3 = 0.06 + rng() * 0.06;
    const rBase = c.halfW * 1.12 * scaleBoost;
    const pts = [];
    for (let i = 0; i < N; i++) {
      const th = (i / N) * Math.PI * 2;
      // Low-frequency harmonics ONLY (2 and 3) -> soft undulating puddle, ZERO tiny teeth!
      const mod = 1 + a2 * Math.sin(2 * th + p2) + a3 * Math.cos(3 * th + p3);
      pts.push({
        x: c.x + Math.cos(th) * rBase * mod,
        y: c.y + Math.sin(th) * rBase * mod
      });
    }
    return pts;
  }

  // Subsample spine cleanly so edge control points are smooth and wide-spaced (wavelength >> step -> zero teeth!)
  const { samples, totalLen } = spine;
  const targetCount = Math.max(8, Math.min(48, Math.round(totalLen / Math.max(8, baseRadius * 0.65))));
  const picked = [];
  for (let i = 0; i < targetCount; i++) {
    const idx = Math.min(samples.length - 1, Math.round((i / (targetCount - 1)) * (samples.length - 1)));
    picked.push(samples[idx]);
  }

  // Low-frequency organic watercolor edge waves (wavelength ~4-6x brush radius -> smooth wavy borders!)
  const k1 = (Math.PI * 2) / Math.max(55, baseRadius * 4.4);
  const k2 = (Math.PI * 2) / Math.max(95, baseRadius * 7.2);
  const p1 = rng() * Math.PI * 2;
  const p2 = rng() * Math.PI * 2;
  const p3 = rng() * Math.PI * 2;
  const p4 = rng() * Math.PI * 2;

  const leftPts = [];
  const rightPts = [];

  for (let i = 0; i < picked.length; i++) {
    const sp = picked[i];
    const edgeEnvelope = smoothstep(0, 0.14, sp.frac) * smoothstep(0, 0.16, 1 - sp.frac);
    const waveL = 1 + edgeEnvelope * (0.16 * Math.sin(sp.s * k1 + p1) + 0.08 * Math.cos(sp.s * k2 + p2));
    const waveR = 1 + edgeEnvelope * (0.16 * Math.sin(sp.s * k1 + p3) + 0.08 * Math.cos(sp.s * k2 + p4));
    const wL = sp.halfW * scaleBoost * waveL;
    const wR = sp.halfW * scaleBoost * waveR;
    leftPts.push({ x: sp.x + sp.nx * wL, y: sp.y + sp.ny * wL });
    rightPts.push({ x: sp.x - sp.nx * wR, y: sp.y - sp.ny * wR });
  }

  // Add subtle rounded start tip and fine exit tip along tangent
  const first = picked[0];
  const second = picked[1] || first;
  const t0x = second.x - first.x;
  const t0y = second.y - first.y;
  const t0l = Math.hypot(t0x, t0y) || 1;
  const startTip = {
    x: first.x - (t0x / t0l) * first.halfW * 0.9 * scaleBoost,
    y: first.y - (t0y / t0l) * first.halfW * 0.9 * scaleBoost
  };

  const last = picked[picked.length - 1];
  const prev = picked[picked.length - 2] || last;
  const t1x = last.x - prev.x;
  const t1y = last.y - prev.y;
  const t1l = Math.hypot(t1x, t1y) || 1;
  const endTip = {
    x: last.x + (t1x / t1l) * last.halfW * 0.95 * scaleBoost,
    y: last.y + (t1y / t1l) * last.halfW * 0.95 * scaleBoost
  };

  return [startTip, ...leftPts, endTip, ...rightPts.reverse()];
}

/**
 * Transforms a single point under a dihedral symmetry entry ({ cx, cy, angle, mirror }).
 */
function transformPoint(p, tr) {
  if (!tr) return p;
  const dx = (p.x - tr.cx) * (tr.mirror ? -1 : 1);
  const dy = p.y - tr.cy;
  const cos = Math.cos(tr.angle);
  const sin = Math.sin(tr.angle);
  return {
    x: tr.cx + dx * cos - dy * sin,
    y: tr.cy + dx * sin + dy * cos
  };
}

/**
 * Renders a rich, wet watercolor stroke (with optional dihedral symmetry transforms) onto `washCanvas`:
 * - Soft undulating borders (zero tiny teeth)
 * - Concentrated pigment pools in some areas, near-transparent cotton paper in others
 * - Organic paper tooth grain integrated inside the color
 * - Smooth 1-second wet-paper bloom expansion (`bloomProgress` in [0..1])
 */
export function renderWetStrokeWash(
  washCanvas,
  spine,
  {
    colorHex,
    baseRadius,
    seed = 1,
    bloomProgress = 1,
    transforms = null,
    clipCircle = null,
    fastPreview = false
  }
) {
  const w = washCanvas.width;
  const h = washCanvas.height;
  const ctx = washCanvas.getContext('2d');
  ctx.clearRect(0, 0, w, h);
  if (!spine || !spine.samples.length) return;

  const baseRgb = hexToRgb(colorHex);
  const airyRgb = liftRgb(baseRgb, 0.24);
  const richRgb = enrichPigmentRgb(baseRgb);
  const easedBloom = 1 - Math.pow(1 - Math.max(0, Math.min(1, bloomProgress)), 3);
  // 1-second wet-paper bloom gently spreads the wavy border outward by +11%
  const bloomScale = 0.97 + 0.13 * easedBloom;

  const trList = transforms && transforms.length ? transforms : [null];
  const baseContour = buildWavyRibbonContour(spine, baseRadius, bloomScale, seed);
  const outerSoftContour = buildWavyRibbonContour(spine, baseRadius, bloomScale * 1.07, seed + 17);
  const innerPoolContour = buildWavyRibbonContour(spine, baseRadius, bloomScale * 0.93, seed + 31);

  ctx.save();
  if (clipCircle) {
    ctx.beginPath();
    ctx.arc(clipCircle.cx, clipCircle.cy, clipCircle.r, 0, Math.PI * 2);
    ctx.clip();
  }

  // 1. Soft wavy outer bleed (feathered water edge, ZERO tiny teeth, ZERO harsh pale outline)
  ctx.globalCompositeOperation = 'source-over';
  const shells = fastPreview
    ? [{ pts: baseContour, alpha: 0.42, rgb: baseRgb }]
    : [
        { pts: outerSoftContour, alpha: 0.13, rgb: airyRgb },
        { pts: baseContour, alpha: 0.26, rgb: airyRgb },
        { pts: innerPoolContour, alpha: 0.22, rgb: baseRgb }
      ];

  for (const sh of shells) {
    ctx.fillStyle = `rgba(${sh.rgb.r},${sh.rgb.g},${sh.rgb.b},${sh.alpha.toFixed(3)})`;
    for (let t = 0; t < trList.length; t++) {
      const tr = trList[t];
      const tPts = tr ? sh.pts.map((p) => transformPoint(p, tr)) : sh.pts;
      traceSmoothClosedSpline(ctx, tPts);
      ctx.fill();
    }
  }

  // 2. Rich pigment variation strictly INSIDE the wavy wash (source-atop):
  //    concentrated pools in several organic zones, leaving other zones nearly transparent!
  if (!fastPreview) {
    ctx.globalCompositeOperation = 'source-atop';
    const rng = mulberry32(seed ^ 0x9e3779b9);
    const { samples } = spine;
    const poolCount = spine.isDot ? 3 : Math.max(3, Math.min(7, Math.round(samples.length / 8) + 2));

    // Organic concentrated pigment pools along the brushstroke
    for (let k = 0; k < poolCount; k++) {
      const frac = spine.isDot ? 0 : 0.08 + ((k + rng() * 0.65) / poolCount) * 0.84;
      const sp = samples[Math.min(samples.length - 1, Math.floor(frac * samples.length))];
      const offsetNorm = (rng() - 0.5) * sp.halfW * 1.15;
      const px = sp.x + sp.nx * offsetNorm;
      const py = sp.y + sp.ny * offsetNorm;
      const pr = Math.max(baseRadius * 0.72, sp.halfW * (1.25 + rng() * 0.85)) * bloomScale;
      const peakA = 0.34 + rng() * 0.30; // some spots deeply rich, others soft!

      for (let t = 0; t < trList.length; t++) {
        const tp = trList[t] ? transformPoint({ x: px, y: py }, trList[t]) : { x: px, y: py };
        const grad = ctx.createRadialGradient(tp.x, tp.y, pr * 0.08, tp.x, tp.y, pr);
        grad.addColorStop(0, `rgba(${richRgb.r},${richRgb.g},${richRgb.b},${peakA.toFixed(3)})`);
        grad.addColorStop(0.62, `rgba(${baseRgb.r},${baseRgb.g},${baseRgb.b},${(peakA * 0.58).toFixed(3)})`);
        grad.addColorStop(1, `rgba(${baseRgb.r},${baseRgb.g},${baseRgb.b},0)`);
        ctx.fillStyle = grad;
        ctx.beginPath();
        ctx.arc(tp.x, tp.y, pr, 0, Math.PI * 2);
        ctx.fill();
      }
    }

    // Subtle localized capillary richness along parts of the wavy edge (strictly inside wash!)
    ctx.strokeStyle = `rgba(${richRgb.r},${richRgb.g},${richRgb.b},0.34)`;
    ctx.lineWidth = Math.max(2.2, baseRadius * 0.20);
    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';
    for (let t = 0; t < trList.length; t++) {
      const tr = trList[t];
      const tPts = tr ? baseContour.map((p) => transformPoint(p, tr)) : baseContour;
      traceSmoothClosedSpline(ctx, tPts);
      ctx.stroke();
    }

    // Delicate breathing water highlight in 1–2 spots -> keeps sections almost transparent!
    const liftCount = spine.isDot ? 1 : 2;
    ctx.globalCompositeOperation = 'destination-out';
    for (let k = 0; k < liftCount; k++) {
      const sp = samples[Math.min(samples.length - 1, Math.floor((0.25 + k * 0.45 + rng() * 0.15) * samples.length))];
      const lr = Math.max(baseRadius * 0.55, sp.halfW * (0.95 + rng() * 0.45));
      for (let t = 0; t < trList.length; t++) {
        const tp = trList[t] ? transformPoint({ x: sp.x, y: sp.y }, trList[t]) : { x: sp.x, y: sp.y };
        const lg = ctx.createRadialGradient(tp.x, tp.y, 0, tp.x, tp.y, lr);
        lg.addColorStop(0, 'rgba(0,0,0,0.44)');
        lg.addColorStop(0.6, 'rgba(0,0,0,0.18)');
        lg.addColorStop(1, 'rgba(0,0,0,0)');
        ctx.fillStyle = lg;
        ctx.beginPath();
        ctx.arc(tp.x, tp.y, lr, 0, Math.PI * 2);
        ctx.fill();
      }
    }
  }

  // 3. Modulate the entire watercolor wash with cold-press cotton paper tooth grain
  ctx.globalCompositeOperation = 'destination-in';
  ctx.globalAlpha = 1;
  ctx.drawImage(getCottonToothMask(w, h), 0, 0);

  ctx.restore();
}

/**
 * Wet-on-wet watercolor color fusion onto a persistent pigment canvas (`targetCtx`):
 * When two colors touch, they genuinely bleed & melt bidirectionally into one another
 * instead of stacking like separate translucent ribbons!
 * - New color softly flows INTO adjacent existing wet paint (`source-atop`, zero halo on dry white paper)
 * - Existing underlying color diffuses gently BACK into the new stroke's wet contact zone
 * - Optical lifted `multiply` + airy `source-over` keep fused hues rich, luminous, and NEVER black
 */
export function fuseWetWashOntoPigmentCanvas(
  targetCtx,
  washCanvas,
  scratchCanvas,
  colorHex,
  { clipCircle = null, bleedStrength = 1, baseRadius = 16 } = {}
) {
  const w = washCanvas.width;
  const h = washCanvas.height;
  const baseRgb = hexToRgb(colorHex);
  const mixRgb = liftRgb(baseRgb, 0.18);
  const sctx = scratchCanvas.getContext('2d');

  // Capture existing underlying wet paint BEFORE modifying targetCtx, so existing color
  // can diffuse gently back into the newly applied wet stroke where they touch!
  sctx.clearRect(0, 0, w, h);
  sctx.globalCompositeOperation = 'source-over';
  sctx.globalAlpha = 1;
  sctx.drawImage(targetCtx.canvas, 0, 0);

  targetCtx.save();
  if (clipCircle) {
    targetCtx.beginPath();
    targetCtx.arc(clipCircle.cx, clipCircle.cy, clipCircle.r, 0, Math.PI * 2);
    targetCtx.clip();
  }

  const dirs = [
    [1, 0], [-1, 0], [0, 1], [0, -1],
    [0.7, 0.7], [-0.7, 0.7], [0.7, -0.7], [-0.7, -0.7]
  ];

  // Step 1: Bidirectional wet-on-wet bleed — new pigment flows softly INTO existing touching paint
  // (source-atop guarantees dry white paper outside stays 100% untouched!)
  if (bleedStrength > 0.05) {
    targetCtx.globalCompositeOperation = 'source-atop';
    const nearSpread = Math.max(4, Math.min(13, baseRadius * 0.48)) * bleedStrength;
    const farSpread = Math.max(8, Math.min(24, baseRadius * 0.92)) * bleedStrength;

    targetCtx.globalAlpha = 0.14 * bleedStrength;
    for (const [dx, dy] of dirs) {
      targetCtx.drawImage(washCanvas, dx * nearSpread, dy * nearSpread);
    }
    targetCtx.globalAlpha = 0.08 * bleedStrength;
    for (const [dx, dy] of dirs) {
      targetCtx.drawImage(washCanvas, dx * farSpread, dy * farSpread);
    }
  }

  // Step 2: Lay down the new translucent watercolor body (rich on dry paper, vivid on overlap)
  targetCtx.globalCompositeOperation = 'source-over';
  targetCtx.globalAlpha = 0.54;
  targetCtx.drawImage(washCanvas, 0, 0);

  // Step 3: Diffuse existing underlying color gently BACK across the new stroke's contact boundary
  // so touching colors melt smoothly without creating a hard stacked ribbon seam!
  if (bleedStrength > 0.05) {
    sctx.globalCompositeOperation = 'destination-in';
    sctx.globalAlpha = 1;
    sctx.drawImage(washCanvas, 0, 0);

    const backSpread = Math.max(3, Math.min(10, baseRadius * 0.36)) * bleedStrength;
    targetCtx.globalCompositeOperation = 'source-atop';
    targetCtx.globalAlpha = 0.08 * bleedStrength;
    for (const [dx, dy] of dirs) {
      targetCtx.drawImage(scratchCanvas, dx * backSpread, dy * backSpread);
    }
  }

  // Step 4: Gentle high-chroma optical multiply (adds watercolor depth without collapsing 3+ colors to gray!)
  const vividMixRgb = liftRgb(enrichPigmentRgb(baseRgb), 0.30);
  sctx.clearRect(0, 0, w, h);
  sctx.globalCompositeOperation = 'source-over';
  sctx.globalAlpha = 1;
  sctx.drawImage(washCanvas, 0, 0);
  sctx.globalCompositeOperation = 'source-in';
  sctx.fillStyle = `rgba(${vividMixRgb.r},${vividMixRgb.g},${vividMixRgb.b},0.72)`;
  sctx.fillRect(0, 0, w, h);

  targetCtx.globalCompositeOperation = 'multiply';
  targetCtx.globalAlpha = 0.30;
  targetCtx.drawImage(scratchCanvas, 0, 0);

  // Step 5: Chroma-preserving saturation lift strictly inside the overlap zone so even 3 or 4
  // complementary colors crossing at the same pixel remain vividly colored — NEVER gray or muddy!
  const pureChromaRgb = enrichPigmentRgb(baseRgb);
  sctx.clearRect(0, 0, w, h);
  sctx.globalCompositeOperation = 'source-over';
  sctx.globalAlpha = 1;
  sctx.drawImage(washCanvas, 0, 0);
  sctx.globalCompositeOperation = 'source-in';
  sctx.fillStyle = `rgb(${pureChromaRgb.r},${pureChromaRgb.g},${pureChromaRgb.b})`;
  sctx.fillRect(0, 0, w, h);

  targetCtx.globalCompositeOperation = 'saturation';
  targetCtx.globalAlpha = 0.42;
  targetCtx.drawImage(scratchCanvas, 0, 0);

  targetCtx.restore();
}

/**
 * Renders a round, organic, uniquely-shaped watercolor drop onto `washCanvas` (for Toile du jour):
 * - Soft undulating irregular drop silhouette (no two drops share the same shape, zero teeth)
 * - Clearly distinct size & pigment richness between Léger (1) and Intense (3)
 * - Slightly denser capillary border inside the edge + cotton paper grain
 */
export function renderWatercolorDropWash(
  washCanvas,
  { cx, cy, radius, colorHex, intensity = 1, seed = 1, bloomProgress = 1 }
) {
  const w = washCanvas.width;
  const h = washCanvas.height;
  const ctx = washCanvas.getContext('2d');
  ctx.clearRect(0, 0, w, h);

  const rng = mulberry32(seed);
  const baseRgb = hexToRgb(colorHex);
  const airyRgb = liftRgb(baseRgb, intensity === 1 ? 0.24 : intensity === 2 ? 0.14 : 0.06);
  const richRgb = enrichPigmentRgb(baseRgb);

  const p = Math.max(0.08, Math.min(1, bloomProgress));
  const eased = 1 - Math.pow(1 - p, 3);
  const spread = 0.34 + 0.66 * eased;

  // Unique organic round-but-irregular drop contour per seed (low-frequency harmonics, zero teeth!)
  const N = 26;
  const aspectX = 0.90 + rng() * 0.24;
  const aspectY = 0.88 + rng() * 0.24;
  const rot = rng() * Math.PI * 2;
  const cosR = Math.cos(rot);
  const sinR = Math.sin(rot);

  const p2 = rng() * Math.PI * 2;
  const p3 = rng() * Math.PI * 2;
  const p4 = rng() * Math.PI * 2;
  const p5 = rng() * Math.PI * 2;
  const a2 = 0.08 + rng() * 0.12;
  const a3 = 0.06 + rng() * 0.10;
  const a4 = 0.03 + rng() * 0.06;
  const a5 = 0.015 + rng() * 0.035;

  const buildDropPts = (scaleMul) => {
    const pts = [];
    const rScaled = radius * spread * scaleMul;
    for (let i = 0; i < N; i++) {
      const th = (i / N) * Math.PI * 2;
      const mod =
        1 +
        a2 * Math.sin(2 * th + p2) +
        a3 * Math.cos(3 * th + p3) +
        a4 * Math.sin(4 * th + p4) +
        a5 * Math.cos(5 * th + p5);
      const lx = Math.cos(th) * rScaled * aspectX * mod;
      const ly = Math.sin(th) * rScaled * aspectY * mod;
      pts.push({
        x: cx + lx * cosR - ly * sinR,
        y: cy + lx * sinR + ly * cosR
      });
    }
    return pts;
  };

  const outerPts = buildDropPts(1.06);
  const mainPts = buildDropPts(1.00);
  const innerPts = buildDropPts(0.92);

  // Markedly stronger color richness for Intense vs delicate airy Léger
  const bodyAlpha = intensity === 1 ? 0.34 : intensity === 2 ? 0.54 : 0.76;
  const rimAlpha = intensity === 1 ? 0.28 : intensity === 2 ? 0.44 : 0.64;

  ctx.save();
  // 1. Soft feathered outer water bleed (smooth wet edge on paper)
  ctx.globalCompositeOperation = 'source-over';
  traceSmoothClosedSpline(ctx, outerPts);
  ctx.fillStyle = `rgba(${airyRgb.r},${airyRgb.g},${airyRgb.b},${(bodyAlpha * 0.22).toFixed(3)})`;
  ctx.fill();

  // 2. Main translucent watercolor drop body with gentle lighter luminous center -> richer toward rim
  traceSmoothClosedSpline(ctx, mainPts);
  const rGrad = Math.max(4, radius * spread * 1.18);
  const grad = ctx.createRadialGradient(cx - rGrad * 0.10, cy - rGrad * 0.08, rGrad * 0.08, cx, cy, rGrad);
  grad.addColorStop(0, `rgba(${airyRgb.r},${airyRgb.g},${airyRgb.b},${(bodyAlpha * 0.56).toFixed(3)})`);
  grad.addColorStop(0.62, `rgba(${baseRgb.r},${baseRgb.g},${baseRgb.b},${(bodyAlpha * 0.80).toFixed(3)})`);
  grad.addColorStop(0.92, `rgba(${richRgb.r},${richRgb.g},${richRgb.b},${(bodyAlpha * 0.96).toFixed(3)})`);
  grad.addColorStop(1, `rgba(${baseRgb.r},${baseRgb.g},${baseRgb.b},${(bodyAlpha * 0.52).toFixed(3)})`);
  ctx.fillStyle = grad;
  ctx.fill();

  // 3. Inside-clipped watercolor pooling + slightly denser organic drying edge (source-atop)
  ctx.globalCompositeOperation = 'source-atop';

  // Subtle internal concentrated pigment pools (especially lush on Intense!)
  const poolCount = intensity === 1 ? 1 : intensity === 2 ? 2 : 3;
  for (let k = 0; k < poolCount; k++) {
    const ang = rng() * Math.PI * 2;
    const dist = radius * spread * (0.18 + rng() * 0.34);
    const px = cx + Math.cos(ang) * dist;
    const py = cy + Math.sin(ang) * dist;
    const pr = radius * spread * (0.45 + rng() * 0.35);
    const pg = ctx.createRadialGradient(px, py, pr * 0.05, px, py, pr);
    pg.addColorStop(0, `rgba(${richRgb.r},${richRgb.g},${richRgb.b},${(bodyAlpha * 0.45).toFixed(3)})`);
    pg.addColorStop(1, `rgba(${richRgb.r},${richRgb.g},${richRgb.b},0)`);
    ctx.fillStyle = pg;
    ctx.beginPath();
    ctx.arc(px, py, pr, 0, Math.PI * 2);
    ctx.fill();
  }

  // Slightly denser watercolor drying border strictly inside the drop's irregular rim
  traceSmoothClosedSpline(ctx, mainPts);
  ctx.strokeStyle = `rgba(${richRgb.r},${richRgb.g},${richRgb.b},${rimAlpha.toFixed(3)})`;
  ctx.lineWidth = Math.max(2.0, radius * spread * (intensity === 1 ? 0.09 : 0.11));
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';
  ctx.stroke();

  // Soft interior water highlight so lighter drops breathe delicately
  traceSmoothClosedSpline(ctx, innerPts);
  ctx.globalCompositeOperation = 'destination-out';
  const hg = ctx.createRadialGradient(cx, cy, 0, cx, cy, Math.max(4, radius * spread * 0.72));
  hg.addColorStop(0, `rgba(0,0,0,${intensity === 1 ? '0.26' : intensity === 2 ? '0.18' : '0.11'})`);
  hg.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = hg;
  ctx.fill();

  // 4. Cold-press cotton paper tooth grain
  ctx.globalCompositeOperation = 'destination-in';
  ctx.globalAlpha = 1;
  ctx.drawImage(getCottonToothMask(w, h), 0, 0);

  ctx.restore();
}
