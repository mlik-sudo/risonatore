// ============================================================================
// RISONATORE — Pipeline Photo PP-OCR 100 % sur l'appareil (iPhone Safari safe)
// Inspiré directement de `astrolabe-planetarium/js/ppOcr.js` & `sheetOcr.js` :
//   1. Prétraitement anti-moiré LCD + normalisation d'éclairage locale (image
//      intégrale) + recadrage optionnel feuille blanche / zone tableau Galaxy
//   2. PP-OCRv3 DBNet détecteur + PP-OCRv5 Latin/Français via ONNX WASM
//      (single-thread SIMD, 9,8 Mo mis en cache hors-ligne `ppocr-models-v1`)
//   3. Regroupement géométrique en lignes Y/X + signalement explicite des zones
//      incertaines (`uncertainLines`, jamais de devinette silencieuse)
// ============================================================================

const ORT_CDN = 'https://cdn.jsdelivr.net/npm/onnxruntime-web@1.20.1/dist/';
const MODEL_CACHE = 'ppocr-models-v1';
const MODEL_URLS = {
  det: 'https://huggingface.co/monkt/paddleocr-onnx/resolve/main/detection/v3/det.onnx',
  rec: 'https://huggingface.co/monkt/paddleocr-onnx/resolve/main/languages/latin/rec.onnx',
  dict: 'https://huggingface.co/monkt/paddleocr-onnx/resolve/main/languages/latin/dict.txt'
};

let detSession = null;
let recSession = null;
let vocab = null;
let initPromise = null;

async function ensureOrtLoaded() {
  if (window.ort) return window.ort;
  await new Promise((resolve, reject) => {
    const s = document.createElement('script');
    s.src = `${ORT_CDN}ort.min.js`;
    s.onload = resolve;
    s.onerror = () => reject(new Error('Impossible de charger ONNX Runtime Web'));
    document.head.appendChild(s);
  });
  return window.ort;
}

async function fetchCachedBuffer(url) {
  if ('caches' in window) {
    try {
      const cache = await caches.open(MODEL_CACHE);
      const hit = await cache.match(url);
      if (hit && hit.ok) return await hit.arrayBuffer();
      const res = await fetch(url, { mode: 'cors' });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const clone = res.clone();
      const buf = await res.arrayBuffer();
      cache.put(url, clone).catch(() => {});
      return buf;
    } catch {
      // fallback below
    }
  }
  const res = await fetch(url, { mode: 'cors' });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return await res.arrayBuffer();
}

export async function ensurePpOcrReady(onStatus) {
  if (detSession && recSession && vocab) return;
  if (initPromise) return initPromise;

  initPromise = (async () => {
    try {
      onStatus?.('Initialisation IA locale (ONNX WASM)…');
      const ort = await ensureOrtLoaded();
      ort.env.wasm.wasmPaths = ORT_CDN;
      ort.env.wasm.numThreads = 1;
      ort.env.wasm.simd = true;

      onStatus?.('Chargement modèles PP-OCR français (9,8 Mo, cache hors-ligne)…');
      const [detBuf, recBuf, dictBuf] = await Promise.all([
        fetchCachedBuffer(MODEL_URLS.det),
        fetchCachedBuffer(MODEL_URLS.rec),
        fetchCachedBuffer(MODEL_URLS.dict)
      ]);

      const chars = new TextDecoder('utf-8').decode(dictBuf).split(/\r?\n/);
      while (chars.length && chars[chars.length - 1] === '') chars.pop();
      vocab = ['<blank>', ...chars, ' '];

      const opts = { executionProviders: ['wasm'], graphOptimizationLevel: 'all' };
      detSession = await ort.InferenceSession.create(new Uint8Array(detBuf), opts);
      recSession = await ort.InferenceSession.create(new Uint8Array(recBuf), opts);
    } catch (err) {
      initPromise = null;
      throw err;
    }
  })();

  return initPromise;
}

/**
 * Erases rainbow LCD moiré interference & uneven desk shadows using luminance
 * conversion + O(1) integral-image local background division (Astrolabe method).
 * Also auto-crops a bright white sheet when photographed against a dark viewer backdrop.
 */
function preprocessPhotoToCleanCanvas(imgSource, width, height, { autoCropWhiteSheet = true, screenMode = false } = {}) {
  // 1. Optional white-sheet bounding box detection on fast proxy (great for Statement screen photos!)
  let sx = 0;
  let sy = 0;
  let sw = width;
  let sh = height;

  if (autoCropWhiteSheet) {
    const pScale = 480 / Math.max(width, height);
    const pw = Math.max(32, Math.round(width * pScale));
    const ph = Math.max(32, Math.round(height * pScale));
    const pc = document.createElement('canvas');
    pc.width = pw;
    pc.height = ph;
    const pctx = pc.getContext('2d', { willReadFrequently: true });
    pctx.drawImage(imgSource, 0, 0, pw, ph);
    const d = pctx.getImageData(0, 0, pw, ph).data;

    let minX = pw, maxX = 0, minY = ph, maxY = 0, bright = 0;
    for (let y = 0; y < ph; y++) {
      for (let x = 0; x < pw; x++) {
        const idx = (y * pw + x) * 4;
        const lum = (d[idx] * 77 + d[idx + 1] * 150 + d[idx + 2] * 29) >> 8;
        if (lum > 168) {
          bright++;
          if (x < minX) minX = x;
          if (x > maxX) maxX = x;
          if (y < minY) minY = y;
          if (y > maxY) maxY = y;
        }
      }
    }
    const areaRatio = (maxX - minX) * (maxY - minY) / (pw * ph);
    if (bright > pw * ph * 0.12 && areaRatio > 0.18 && areaRatio < 0.92) {
      const pad = 8;
      sx = Math.max(0, Math.floor(((minX - pad) / pw) * width));
      sy = Math.max(0, Math.floor(((minY - pad) / ph) * height));
      sw = Math.min(width - sx, Math.ceil(((maxX - minX + pad * 2) / pw) * width));
      sh = Math.min(height - sy, Math.ceil(((maxY - minY + pad * 2) / ph) * height));
    }
  }

  // 2. Cap working canvas at 1800px max edge for crisp 8pt text without iPhone OOM
  const targetMax = screenMode ? 1800 : 1600;
  const scale = Math.min(1, targetMax / Math.max(sw, sh));
  const cw = Math.max(64, Math.round(sw * scale));
  const ch = Math.max(64, Math.round(sh * scale));

  const canvas = document.createElement('canvas');
  canvas.width = cw;
  canvas.height = ch;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  ctx.drawImage(imgSource, sx, sy, sw, sh, 0, 0, cw, ch);

  const imgData = ctx.getImageData(0, 0, cw, ch);
  const rgba = imgData.data;
  const gray = new Uint8Array(cw * ch);

  // Convert to pure luminance (immediately kills chroma rainbow moiré!)
  for (let i = 0, p = 0; i < gray.length; i++, p += 4) {
    gray[i] = (rgba[p] * 77 + rgba[p + 1] * 150 + rgba[p + 2] * 29) >> 8;
  }

  // Integral image for O(1) local illumination normalization (kills slow moiré bands & shadows)
  const stride = cw + 1;
  const integral = new Float64Array((cw + 1) * (ch + 1));
  for (let y = 0; y < ch; y++) {
    let rowSum = 0;
    const yOff = y * cw;
    const curOff = (y + 1) * stride;
    const prevOff = y * stride;
    for (let x = 0; x < cw; x++) {
      rowSum += gray[yOff + x];
      integral[curOff + x + 1] = integral[prevOff + x + 1] + rowSum;
    }
  }

  const rad = Math.max(24, Math.round(cw / 18));
  for (let y = 0; y < ch; y++) {
    const y0 = Math.max(0, y - rad);
    const y1 = Math.min(ch - 1, y + rad);
    const r0 = y0 * stride;
    const r1 = (y1 + 1) * stride;
    const dy = y1 - y0 + 1;
    const yOff = y * cw;
    for (let x = 0; x < cw; x++) {
      const x0 = Math.max(0, x - rad);
      const x1 = Math.min(cw - 1, x + rad);
      const sum = integral[r1 + x1 + 1] - integral[r0 + x1 + 1] - integral[r1 + x0] + integral[r0 + x0];
      const bg = Math.max(40, sum / (dy * (x1 - x0 + 1)));
      const ratio = (gray[yOff + x] / bg) * 240;
      const val = Math.round(((ratio - 108) * 255) / 128);
      const clamped = val < 0 ? 0 : val > 255 ? 255 : val;
      const p = (yOff + x) * 4;
      rgba[p] = clamped;
      rgba[p + 1] = clamped;
      rgba[p + 2] = clamped;
    }
  }

  ctx.putImageData(imgData, 0, 0);
  return canvas;
}

async function detectBoxes(canvas, ort) {
  const W0 = canvas.width;
  const H0 = canvas.height;
  const targetMax = 1280;
  const scale = targetMax / Math.max(W0, H0);
  const dw = Math.max(64, Math.round((W0 * scale) / 32) * 32);
  const dh = Math.max(64, Math.round((H0 * scale) / 32) * 32);

  const detCanvas = document.createElement('canvas');
  detCanvas.width = dw;
  detCanvas.height = dh;
  const dctx = detCanvas.getContext('2d', { willReadFrequently: true });
  dctx.drawImage(canvas, 0, 0, dw, dh);
  const rgba = dctx.getImageData(0, 0, dw, dh).data;

  const hw = dw * dh;
  const tensorData = new Float32Array(3 * hw);
  const m0 = 0.485, m1 = 0.456, m2 = 0.406;
  const s0 = 1 / (255 * 0.229), s1 = 1 / (255 * 0.224), s2 = 1 / (255 * 0.225);

  for (let i = 0, p = 0; i < hw; i++, p += 4) {
    tensorData[i] = rgba[p + 2] * s0 - m0 / 0.229;
    tensorData[hw + i] = rgba[p + 1] * s1 - m1 / 0.224;
    tensorData[2 * hw + i] = rgba[p] * s2 - m2 / 0.225;
  }

  const out = await detSession.run({ [detSession.inputNames[0]]: new ort.Tensor('float32', tensorData, [1, 3, dh, dw]) });
  const prob = out[detSession.outputNames[0]].data;

  const visited = new Uint8Array(hw);
  const stack = new Int32Array(Math.min(hw, 65536));
  const boxes = [];

  for (let y = 0; y < dh; y++) {
    const rowOff = y * dw;
    for (let x = 0; x < dw; x++) {
      const idx = rowOff + x;
      if (prob[idx] <= 0.30 || visited[idx]) continue;
      let sp = 0, x0 = x, x1 = x, y0 = y, y1 = y, cnt = 0, psum = 0;
      stack[sp++] = idx;
      visited[idx] = 1;
      while (sp > 0) {
        const cur = stack[--sp];
        const cy = (cur / dw) | 0;
        const cx = cur - cy * dw;
        cnt++;
        psum += prob[cur];
        if (cx < x0) x0 = cx;
        if (cx > x1) x1 = cx;
        if (cy < y0) y0 = cy;
        if (cy > y1) y1 = cy;
        const neighbors = [
          cx > 0 ? cur - 1 : -1,
          cx + 1 < dw ? cur + 1 : -1,
          cy > 0 ? cur - dw : -1,
          cy + 1 < dh ? cur + dw : -1
        ];
        for (const n of neighbors) {
          if (n >= 0 && !visited[n] && prob[n] > 0.30 && sp < stack.length) {
            visited[n] = 1;
            stack[sp++] = n;
          }
        }
      }
      const bw = x1 - x0 + 1;
      const bh = y1 - y0 + 1;
      if (cnt >= 10 && bw >= 4 && bh >= 3 && psum / cnt >= 0.42) {
        const padY = Math.max(2, Math.round(bh * 0.42));
        const padX = Math.max(3, Math.round(bh * 0.55));
        const bx0 = Math.max(0, Math.floor(((x0 - padX) * W0) / dw));
        const by0 = Math.max(0, Math.floor(((y0 - padY) * H0) / dh));
        const bx1 = Math.min(W0, Math.ceil(((x1 + 1 + padX) * W0) / dw));
        const by1 = Math.min(H0, Math.ceil(((y1 + 1 + padY) * H0) / dh));
        if (bx1 - bx0 >= 4 && by1 - by0 >= 4) boxes.push({ x0: bx0, y0: by0, x1: bx1, y1: by1 });
      }
    }
  }
  return boxes;
}

async function recognizeBoxes(canvas, boxes, ort, onProgress) {
  const REC_H = 48;
  const MAX_W = 640;
  const BATCH = 8;

  const items = boxes
    .map((b) => {
      const cw = Math.max(1, b.x1 - b.x0);
      const ch = Math.max(1, b.y1 - b.y0);
      const rw = Math.min(MAX_W, Math.max(16, Math.round((cw * REC_H) / ch)));
      return { ...b, rw };
    })
    .sort((a, b) => a.rw - b.rw);

  const cropCanvas = document.createElement('canvas');
  cropCanvas.height = REC_H;
  const cctx = cropCanvas.getContext('2d', { willReadFrequently: true });
  const results = [];
  let done = 0;

  for (let start = 0; start < items.length; start += BATCH) {
    const batch = items.slice(start, start + BATCH);
    const maxW = Math.ceil(batch[batch.length - 1].rw / 4) * 4;
    const planeSize = REC_H * maxW;
    const sampleSize = 3 * planeSize;
    const data = new Float32Array(batch.length * sampleSize);
    if (cropCanvas.width < maxW) cropCanvas.width = maxW;

    for (let bi = 0; bi < batch.length; bi++) {
      const it = batch[bi];
      cctx.clearRect(0, 0, it.rw, REC_H);
      cctx.drawImage(canvas, it.x0, it.y0, it.x1 - it.x0, it.y1 - it.y0, 0, 0, it.rw, REC_H);
      const rgba = cctx.getImageData(0, 0, it.rw, REC_H).data;
      const base = bi * sampleSize;
      for (let y = 0; y < REC_H; y++) {
        const dstRow = y * maxW;
        const srcRow = y * it.rw * 4;
        for (let x = 0; x < it.rw; x++) {
          const p = srcRow + x * 4;
          data[base + dstRow + x] = rgba[p + 2] / 127.5 - 1.0;
          data[base + planeSize + dstRow + x] = rgba[p + 1] / 127.5 - 1.0;
          data[base + 2 * planeSize + dstRow + x] = rgba[p] / 127.5 - 1.0;
        }
      }
    }

    const out = await recSession.run({
      [recSession.inputNames[0]]: new ort.Tensor('float32', data, [batch.length, 3, REC_H, maxW])
    });
    const outTensor = out[recSession.outputNames[0]];
    const [, seqLen, numClasses] = outTensor.dims;
    const logits = outTensor.data;

    for (let bi = 0; bi < batch.length; bi++) {
      const it = batch[bi];
      const bBase = bi * seqLen * numClasses;
      let prev = -1, str = '', confSum = 0, confCnt = 0;
      for (let t = 0; t < seqLen; t++) {
        const off = bBase + t * numClasses;
        let bestIdx = 0, bestVal = logits[off];
        for (let c = 1; c < numClasses; c++) {
          if (logits[off + c] > bestVal) {
            bestVal = logits[off + c];
            bestIdx = c;
          }
        }
        if (bestIdx !== 0 && bestIdx !== prev && bestIdx < vocab.length) {
          str += vocab[bestIdx];
          confSum += bestVal;
          confCnt++;
        }
        prev = bestIdx;
      }
      const clean = str.trim();
      if (clean) {
        results.push({
          text: clean,
          score: confCnt ? confSum / confCnt : 0,
          x0: it.x0,
          y0: it.y0,
          x1: it.x1,
          y1: it.y1,
          yc: (it.y0 + it.y1) / 2,
          h: it.y1 - it.y0
        });
      }
    }
    done += batch.length;
    onProgress?.(done, items.length);
    await new Promise((r) => setTimeout(r, 0));
  }

  return results;
}

/**
 * Groups recognized OCR boxes into horizontal lines and flags low-confidence lines
 * so the UI always highlights doubts explicitly in amber.
 */
export function groupOcrBoxesIntoLines(boxes) {
  if (!boxes || !boxes.length) return { text: '', lines: [], uncertainLines: [] };
  const sorted = [...boxes].sort((a, b) => a.yc - b.yc || a.x0 - b.x0);
  const rows = [];
  for (const b of sorted) {
    const tol = Math.max(10, (b.h || 18) * 0.65);
    const last = rows[rows.length - 1];
    if (last && Math.abs(last.yc - b.yc) <= tol) {
      last.boxes.push(b);
    } else {
      rows.push({ yc: b.yc, boxes: [b] });
    }
  }

  const lines = [];
  const uncertainLines = [];
  for (const r of rows) {
    r.boxes.sort((a, b) => a.x0 - b.x0);
    const lineText = r.boxes.map((b) => b.text).join(' ').trim();
    const minScore = Math.min(...r.boxes.map((b) => b.score ?? 1));
    lines.push(lineText);
    if (minScore < 0.72) {
      uncertainLines.push({ text: lineText, confidence: Number(minScore.toFixed(2)) });
    }
  }
  return { text: lines.join('\n'), lines, uncertainLines };
}

/**
 * Full on-device photo OCR entry point (image stays strictly in local RAM).
 */
export async function runLocalPhotoOcr(file, { screenMode = false, autoCropWhiteSheet = true, onStatus } = {}) {
  await ensurePpOcrReady(onStatus);
  const bmp = await createImageBitmap(file);
  try {
    onStatus?.('Prétraitement anti-moiré & recadrage local…');
    const cleanCanvas = preprocessPhotoToCleanCanvas(bmp, bmp.width, bmp.height, {
      autoCropWhiteSheet,
      screenMode
    });
    onStatus?.('Détection des lignes (PP-OCR local)…');
    const boxes = await detectBoxes(cleanCanvas, window.ort);
    if (!boxes.length) return { text: '', lines: [], uncertainLines: [] };
    const recognized = await recognizeBoxes(cleanCanvas, boxes, window.ort, (done, total) => {
      onStatus?.(`Lecture IA locale… ${done} / ${total} zones`);
    });
    return groupOcrBoxesIntoLines(recognized);
  } finally {
    bmp.close?.();
  }
}
