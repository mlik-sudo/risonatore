// ============================================================================
// RISONATORE — Extracteur PDF 100 % local dans le navigateur (pdf.js)
// Reconstitue les lignes triées par coordonnées Y/X (fidèle aux tableaux SSRS
// Master et aux documents Preuve de paiement / Demande de facturation).
// Zéro upload serveur : le fichier PDF reste strictement en RAM locale.
// ============================================================================

const PDFJS_CDN = 'https://cdn.jsdelivr.net/npm/pdfjs-dist@4.8.69/build/';
const PDFJS_CACHE = 'risonatore-pdfjs-v1';

let pdfjsLibPromise = null;

async function ensurePdfJsLoaded() {
  if (pdfjsLibPromise) return pdfjsLibPromise;
  pdfjsLibPromise = (async () => {
    const mod = await import(`${PDFJS_CDN}pdf.min.mjs`);
    mod.GlobalWorkerOptions.workerSrc = `${PDFJS_CDN}pdf.worker.min.mjs`;
    // Warm CacheStorage so subsequent offline shifts work with zero network
    if ('caches' in window) {
      caches
        .open(PDFJS_CACHE)
        .then((c) => c.addAll([`${PDFJS_CDN}pdf.min.mjs`, `${PDFJS_CDN}pdf.worker.min.mjs`]).catch(() => {}))
        .catch(() => {});
    }
    return mod;
  })();
  return pdfjsLibPromise;
}

/**
 * Reconstructs clean reading-order text lines from pdf.js text items using Y/X
 * coordinates so 5-column SSRS tables and Statement rows align deterministically.
 */
export function groupPdfItemsIntoLines(items, yTolerance = 3.2) {
  const positioned = [];
  for (const it of items || []) {
    const text = String(it.str || '').trim();
    if (!text) continue;
    const x = it.transform ? it.transform[4] : 0;
    const y = it.transform ? it.transform[5] : 0;
    positioned.push({ text, x, y });
  }
  // PDF Y origin is bottom-left -> sort top-to-bottom (descending Y), then left-to-right (ascending X)
  positioned.sort((a, b) => b.y - a.y || a.x - b.x);

  const rows = [];
  for (const p of positioned) {
    const last = rows[rows.length - 1];
    if (last && Math.abs(last.y - p.y) <= yTolerance) {
      last.items.push(p);
    } else {
      rows.push({ y: p.y, items: [p] });
    }
  }

  return rows
    .map((r) => {
      r.items.sort((a, b) => a.x - b.x);
      return r.items.map((i) => i.text).join(' ').replace(/\s+/g, ' ').trim();
    })
    .filter(Boolean);
}

/**
 * Extracts an array of per-page strings from a local PDF `File` / `ArrayBuffer`.
 */
export async function extractTextPagesFromPdfFile(file, onStatus) {
  onStatus?.('Chargement du lecteur PDF local…');
  const pdfjs = await ensurePdfJsLoaded();
  const data = file instanceof ArrayBuffer ? new Uint8Array(file) : new Uint8Array(await file.arrayBuffer());

  onStatus?.('Lecture des pages PDF en RAM (0 upload)…');
  const doc = await pdfjs.getDocument({ data }).promise;
  const pages = [];

  for (let p = 1; p <= doc.numPages; p++) {
    onStatus?.(`Extraction page ${p} / ${doc.numPages}…`);
    const page = await doc.getPage(p);
    const content = await page.getTextContent();
    const lines = groupPdfItemsIntoLines(content.items);
    pages.push(lines.join('\n'));
  }

  return { pageCount: doc.numPages, pages };
}
