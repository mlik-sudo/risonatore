// ============================================================================
// RISONATORE — Miroir Émotionnel : Pratiques (5 guides) & Galerie locale
// - 5 cartes illustrées : Mandala de l'instant, Décharge sans forme,
//   Dialogue avec le trait, Cartographie corporelle, Pont des médiums
// - Feuille de dessin au doigt : 8 couleurs aquarelle, taille de pinceau,
//   Annuler et Terminer. Seul le guide change.
// - Consigne en une phrase sans promesse de soin ; durée indicative sans chrono.
// - Stockage 100 % local sur le téléphone (jamais dans les exports caisse).
// ============================================================================

import { EMOTION_PIGMENTS } from '../viz/fluxEngine.js';
import { WATERCOLOR_PALETTE } from '../viz/mirrorCanvas.js';
import { MandalaStudioEngine, MANDALA_SIZE } from './mandalaEngine.js';
import { escapeHtml } from './icons.js';

export const MIRROR_PRACTICES = Object.freeze([
  {
    id: 'mandala',
    title: 'Mandala de l’instant',
    guide: 'circle',
    guideLabel: 'Symétrie miroir · 6, 8 ou 12 branches',
    durationLabel: '~ 3 à 5 min',
    prompt: 'Trace librement dans le cercle : chaque geste se répète en miroir autour du centre, sans chercher de résultat précis.',
    defaultBrush: 'medium'
  },
  {
    id: 'decharge',
    title: 'Décharge sans forme',
    guide: 'blank',
    guideLabel: 'Guide : feuille vide',
    durationLabel: '~ 5 min',
    prompt: 'Couvre la feuille librement de traits, de taches ou de courbes en changeant de couleur dès que l’envie vient.',
    defaultBrush: 'large'
  },
  {
    id: 'dialogue',
    title: 'Dialogue avec le trait',
    guide: 'fine-line',
    guideLabel: 'Guide : trait fin',
    durationLabel: '~ 3 min',
    prompt: 'Prolonge ce trait fin ou réponds-lui d’un geste lent, en variant librement la direction et le rythme.',
    defaultBrush: 'fine'
  },
  {
    id: 'cartographie',
    title: 'Cartographie corporelle',
    guide: 'silhouette',
    guideLabel: 'Guide : silhouette',
    durationLabel: '~ 4 min',
    prompt: 'Pose une couleur dans les zones de la silhouette où tu perçois aujourd’hui une sensation ou une densité particulière.',
    defaultBrush: 'medium'
  },
  {
    id: 'pont',
    title: 'Pont des médiums',
    guide: 'grid',
    guideLabel: 'Guide : grille légère',
    durationLabel: '~ 4 min',
    prompt: 'Appuie-toi sur la grille légère pour remplir certaines cases, ou laisse librement la couleur déborder des lignes.',
    defaultBrush: 'medium'
  }
]);

const BRUSH_SIZES = Object.freeze([
  { id: 'fine', label: 'Fin', radius: 7, dotPx: 6 },
  { id: 'medium', label: 'Moyen', radius: 17, dotPx: 11 },
  { id: 'large', label: 'Large', radius: 30, dotPx: 16 }
]);

const MANDALA_BRANCH_OPTIONS = Object.freeze([6, 8, 12]);

const CANVAS_W = 960;
const CANVAS_H = 1140;

const practicePaperCache = new Map();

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
  const clean = hex.replace('#', '');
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

/**
 * Generates and caches cold-press cotton paper + subtle guide for a practice sheet.
 */
function getPracticeBaseSurface(guide) {
  if (practicePaperCache.has(guide)) return practicePaperCache.get(guide);

  const off = document.createElement('canvas');
  off.width = CANVAS_W;
  off.height = CANVAS_H;
  const ctx = off.getContext('2d');

  // Warm cold-press cotton watercolor paper
  ctx.fillStyle = '#FCFBF8';
  ctx.fillRect(0, 0, CANVAS_W, CANVAS_H);

  const vg = ctx.createRadialGradient(
    CANVAS_W * 0.5,
    CANVAS_H * 0.48,
    CANVAS_W * 0.22,
    CANVAS_W * 0.5,
    CANVAS_H * 0.5,
    CANVAS_H * 0.68
  );
  vg.addColorStop(0, 'rgba(255, 255, 253, 0.35)');
  vg.addColorStop(1, 'rgba(224, 216, 202, 0.20)');
  ctx.fillStyle = vg;
  ctx.fillRect(0, 0, CANVAS_W, CANVAS_H);

  const rng = mulberry32(20261231);
  for (let i = 0; i < 4200; i++) {
    const x = rng() * CANVAS_W;
    const y = rng() * CANVAS_H;
    const s = 0.8 + rng() * 1.9;
    const warm = rng() > 0.46;
    ctx.fillStyle = warm
      ? `rgba(170, 158, 140, ${(0.018 + rng() * 0.022).toFixed(3)})`
      : `rgba(255, 255, 255, ${(0.18 + rng() * 0.22).toFixed(3)})`;
    ctx.fillRect(x, y, s * 1.15, s * 0.85);
  }

  drawPracticeGuide(ctx, guide, CANVAS_W, CANVAS_H);
  practicePaperCache.set(guide, off);
  return off;
}

/**
 * Draws the subtle graphite guide unique to each of the 5 practices.
 */
function drawPracticeGuide(ctx, guide, w, h) {
  ctx.save();
  ctx.strokeStyle = 'rgba(78, 96, 104, 0.32)';
  ctx.fillStyle = 'rgba(78, 96, 104, 0.36)';
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';

  if (guide === 'circle') {
    // Mandala de l'instant : un cercle centré + point central discret
    const cx = w * 0.5;
    const cy = h * 0.5;
    const r = Math.min(w, h) * 0.37;
    ctx.lineWidth = 2.4;
    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, Math.PI * 2);
    ctx.stroke();

    // Very faint compass center dot
    ctx.beginPath();
    ctx.arc(cx, cy, 4.5, 0, Math.PI * 2);
    ctx.fill();
  } else if (guide === 'fine-line') {
    // Dialogue avec le trait : un trait fin organique qui invite à répondre
    ctx.strokeStyle = 'rgba(66, 86, 94, 0.42)';
    ctx.lineWidth = 2.1;
    ctx.beginPath();
    ctx.moveTo(w * 0.14, h * 0.52);
    ctx.bezierCurveTo(w * 0.34, h * 0.44, w * 0.54, h * 0.58, w * 0.86, h * 0.47);
    ctx.stroke();
  } else if (guide === 'silhouette') {
    // Cartographie corporelle : silhouette humaine simple et sobre, centrée
    const cx = w * 0.5;
    ctx.strokeStyle = 'rgba(74, 92, 100, 0.36)';
    ctx.lineWidth = 2.6;

    // Head
    ctx.beginPath();
    ctx.arc(cx, h * 0.165, w * 0.068, 0, Math.PI * 2);
    ctx.stroke();

    // Neck, shoulders, arms, torso, legs (clean symmetrical schematic silhouette)
    ctx.beginPath();
    // Right side of neck -> shoulder -> outer arm -> hand -> inner arm -> torso -> leg -> foot
    ctx.moveTo(cx - w * 0.026, h * 0.228);
    ctx.quadraticCurveTo(cx - w * 0.032, h * 0.258, cx - w * 0.088, h * 0.272);
    ctx.quadraticCurveTo(cx - w * 0.175, h * 0.286, cx - w * 0.212, h * 0.355);
    ctx.quadraticCurveTo(cx - w * 0.246, h * 0.445, cx - w * 0.255, h * 0.545);
    ctx.quadraticCurveTo(cx - w * 0.260, h * 0.585, cx - w * 0.232, h * 0.590);
    ctx.quadraticCurveTo(cx - w * 0.204, h * 0.590, cx - w * 0.195, h * 0.545);
    ctx.quadraticCurveTo(cx - w * 0.178, h * 0.448, cx - w * 0.140, h * 0.382);
    ctx.quadraticCurveTo(cx - w * 0.118, h * 0.455, cx - w * 0.106, h * 0.525);
    ctx.quadraticCurveTo(cx - w * 0.125, h * 0.580, cx - w * 0.120, h * 0.640);
    ctx.lineTo(cx - w * 0.105, h * 0.855);
    ctx.quadraticCurveTo(cx - w * 0.102, h * 0.892, cx - w * 0.068, h * 0.892);
    ctx.quadraticCurveTo(cx - w * 0.036, h * 0.892, cx - w * 0.034, h * 0.852);
    ctx.lineTo(cx - w * 0.018, h * 0.635);
    ctx.quadraticCurveTo(cx, h * 0.618, cx + w * 0.018, h * 0.635);
    ctx.lineTo(cx + w * 0.034, h * 0.852);
    ctx.quadraticCurveTo(cx + w * 0.036, h * 0.892, cx + w * 0.068, h * 0.892);
    ctx.quadraticCurveTo(cx + w * 0.102, h * 0.892, cx + w * 0.105, h * 0.855);
    ctx.lineTo(cx + w * 0.120, h * 0.640);
    ctx.quadraticCurveTo(cx + w * 0.125, h * 0.580, cx + w * 0.106, h * 0.525);
    ctx.quadraticCurveTo(cx + w * 0.118, h * 0.455, cx + w * 0.140, h * 0.382);
    ctx.quadraticCurveTo(cx + w * 0.178, h * 0.448, cx + w * 0.195, h * 0.545);
    ctx.quadraticCurveTo(cx + w * 0.204, h * 0.590, cx + w * 0.232, h * 0.590);
    ctx.quadraticCurveTo(cx + w * 0.260, h * 0.585, cx + w * 0.255, h * 0.545);
    ctx.quadraticCurveTo(cx + w * 0.246, h * 0.445, cx + w * 0.212, h * 0.355);
    ctx.quadraticCurveTo(cx + w * 0.175, h * 0.286, cx + w * 0.088, h * 0.272);
    ctx.quadraticCurveTo(cx + w * 0.032, h * 0.258, cx + w * 0.026, h * 0.228);
    ctx.stroke();
  } else if (guide === 'grid') {
    // Pont des médiums : grille légère régulière
    const padX = Math.round(w * 0.10);
    const padY = Math.round(h * 0.09);
    const cols = 6;
    const rows = 7;
    const innerW = w - padX * 2;
    const innerH = h - padY * 2;
    const stepX = innerW / cols;
    const stepY = innerH / rows;

    ctx.strokeStyle = 'rgba(78, 98, 108, 0.22)';
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    for (let c = 0; c <= cols; c++) {
      const x = Math.round(padX + c * stepX) + 0.5;
      ctx.moveTo(x, padY);
      ctx.lineTo(x, padY + innerH);
    }
    for (let r = 0; r <= rows; r++) {
      const y = Math.round(padY + r * stepY) + 0.5;
      ctx.moveTo(padX, y);
      ctx.lineTo(padX + innerW, y);
    }
    ctx.stroke();
  }
  // guide === 'blank' (Décharge sans forme) -> pure blank cotton paper
  ctx.restore();
}

/**
 * Renders a single smooth finger stroke with soft luminous watercolor texture (never harsh black).
 */
function renderStroke(ctx, stroke) {
  const pts = stroke.points;
  if (!pts || !pts.length) return;
  const baseRgb = hexToRgb(stroke.color);
  const softRgb = liftRgb(baseRgb, 0.12);
  const mixRgb = liftRgb(baseRgb, 0.34);
  const r = stroke.radius;

  ctx.save();
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';

  const tracePath = () => {
    ctx.beginPath();
    if (pts.length === 1) {
      ctx.arc(pts[0].x, pts[0].y, r * 0.52, 0, Math.PI * 2);
      return true; // single tap dot
    }
    ctx.moveTo(pts[0].x, pts[0].y);
    if (pts.length === 2) {
      ctx.lineTo(pts[1].x, pts[1].y);
    } else {
      for (let i = 1; i < pts.length - 1; i++) {
        const midX = (pts[i].x + pts[i + 1].x) * 0.5;
        const midY = (pts[i].y + pts[i + 1].y) * 0.5;
        ctx.quadraticCurveTo(pts[i].x, pts[i].y, midX, midY);
      }
      const last = pts[pts.length - 1];
      ctx.lineTo(last.x, last.y);
    }
    return false;
  };

  // Pass 1: Soft wet outer halo (watercolor diffusion)
  ctx.globalCompositeOperation = 'source-over';
  if (pts.length === 1) {
    const g = ctx.createRadialGradient(pts[0].x, pts[0].y, r * 0.1, pts[0].x, pts[0].y, r * 1.15);
    g.addColorStop(0, `rgba(${softRgb.r},${softRgb.g},${softRgb.b},0.46)`);
    g.addColorStop(0.7, `rgba(${softRgb.r},${softRgb.g},${softRgb.b},0.28)`);
    g.addColorStop(1, `rgba(${softRgb.r},${softRgb.g},${softRgb.b},0)`);
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(pts[0].x, pts[0].y, r * 1.15, 0, Math.PI * 2);
    ctx.fill();
  } else {
    tracePath();
    ctx.strokeStyle = `rgba(${softRgb.r},${softRgb.g},${softRgb.b},0.20)`;
    ctx.lineWidth = r * 1.55;
    ctx.stroke();

    // Pass 2: Main luminous translucent watercolor stroke
    tracePath();
    ctx.strokeStyle = `rgba(${softRgb.r},${softRgb.g},${softRgb.b},0.48)`;
    ctx.lineWidth = r * 1.05;
    ctx.stroke();

    // Pass 3: Gentle lifted optical multiply glaze for rich luminous blending where strokes cross
    ctx.globalCompositeOperation = 'multiply';
    tracePath();
    ctx.strokeStyle = `rgba(${mixRgb.r},${mixRgb.g},${mixRgb.b},0.24)`;
    ctx.lineWidth = r * 0.86;
    ctx.stroke();
  }

  ctx.restore();
}

/**
 * Custom delicate watercolor-on-paper SVG illustrations for the 5 Practice cards.
 */
function renderPracticeIllustrationSvg(practiceId) {
  switch (practiceId) {
    case 'mandala':
      return `
        <svg viewBox="0 0 88 88" class="practice-card-svg" aria-hidden="true">
          <rect width="88" height="88" rx="14" fill="#FCFBF7"/>
          <circle cx="44" cy="44" r="30" fill="none" stroke="#6E848E" stroke-width="1.2" opacity="0.5"/>
          <ellipse cx="44" cy="31" rx="11" ry="8" fill="#5FA0BA" opacity="0.42"/>
          <ellipse cx="56" cy="44" rx="9" ry="11" fill="#E8A63C" opacity="0.44"/>
          <ellipse cx="44" cy="56" rx="12" ry="8" fill="#E5786C" opacity="0.40"/>
          <ellipse cx="32" cy="44" rx="9" ry="11" fill="#6FAD84" opacity="0.44"/>
          <circle cx="44" cy="44" r="9" fill="#FCFBF7" opacity="0.65"/>
          <circle cx="44" cy="44" r="5" fill="#974B76" opacity="0.45"/>
          <circle cx="44" cy="44" r="1.7" fill="#506670" opacity="0.55"/>
        </svg>`;
    case 'decharge':
      return `
        <svg viewBox="0 0 88 88" class="practice-card-svg" aria-hidden="true">
          <rect width="88" height="88" rx="14" fill="#FCFBF7"/>
          <path d="M16 56 C24 30, 48 22, 70 36" fill="none" stroke="#D4792B" stroke-width="10" stroke-linecap="round" opacity="0.34"/>
          <path d="M20 34 C38 48, 54 62, 72 48" fill="none" stroke="#DF4E38" stroke-width="8" stroke-linecap="round" opacity="0.32"/>
          <path d="M26 66 C40 50, 56 32, 66 20" fill="none" stroke="#5FA0BA" stroke-width="9" stroke-linecap="round" opacity="0.34"/>
          <ellipse cx="34" cy="46" rx="14" ry="9" fill="#E8A63C" opacity="0.28"/>
        </svg>`;
    case 'dialogue':
      return `
        <svg viewBox="0 0 88 88" class="practice-card-svg" aria-hidden="true">
          <rect width="88" height="88" rx="14" fill="#FCFBF7"/>
          <path d="M12 48 C28 36, 48 56, 76 41" fill="none" stroke="#4D646E" stroke-width="1.4" stroke-linecap="round" opacity="0.65"/>
          <path d="M22 44 C34 28, 52 34, 62 46" fill="none" stroke="#5FA0BA" stroke-width="4.5" stroke-linecap="round" opacity="0.46"/>
          <path d="M30 50 C42 64, 58 58, 70 46" fill="none" stroke="#E5786C" stroke-width="3.8" stroke-linecap="round" opacity="0.44"/>
          <circle cx="54" cy="46" r="5" fill="#6FAD84" opacity="0.38"/>
        </svg>`;
    case 'cartographie':
      return `
        <svg viewBox="0 0 88 88" class="practice-card-svg" aria-hidden="true">
          <rect width="88" height="88" rx="14" fill="#FCFBF7"/>
          <ellipse cx="44" cy="34" rx="12" ry="8" fill="#E8A63C" opacity="0.42"/>
          <ellipse cx="44" cy="47" rx="9" ry="9" fill="#5FA0BA" opacity="0.42"/>
          <ellipse cx="44" cy="20" rx="6" ry="5" fill="#E5786C" opacity="0.34"/>
          <circle cx="44" cy="19" r="6.5" fill="none" stroke="#5A727C" stroke-width="1.35" opacity="0.62"/>
          <path d="M39 27 C31 28, 27 36, 26 49 C26 52, 30 52, 31 48 L34 38 L35 55 L36 74 C36 77, 41 77, 41 74 L43 57 L45 57 L47 74 C47 77, 52 77, 52 74 L53 55 L54 38 L57 48 C58 52, 62 52, 62 49 C61 36, 57 28, 49 27" fill="none" stroke="#5A727C" stroke-width="1.35" stroke-linecap="round" stroke-linejoin="round" opacity="0.62"/>
        </svg>`;
    case 'pont':
    default:
      return `
        <svg viewBox="0 0 88 88" class="practice-card-svg" aria-hidden="true">
          <rect width="88" height="88" rx="14" fill="#FCFBF7"/>
          <g stroke="#68808A" stroke-width="0.9" opacity="0.34">
            <line x1="18" y1="18" x2="18" y2="70"/><line x1="35" y1="18" x2="35" y2="70"/>
            <line x1="53" y1="18" x2="53" y2="70"/><line x1="70" y1="18" x2="70" y2="70"/>
            <line x1="18" y1="18" x2="70" y2="18"/><line x1="18" y1="35" x2="70" y2="35"/>
            <line x1="18" y1="53" x2="70" y2="53"/><line x1="18" y1="70" x2="70" y2="70"/>
          </g>
          <rect x="20" y="20" width="14" height="14" rx="4" fill="#5FA0BA" opacity="0.45"/>
          <rect x="37" y="37" width="15" height="15" rx="5" fill="#E8A63C" opacity="0.46"/>
          <ellipse cx="57" cy="48" rx="13" ry="10" fill="#6FAD84" opacity="0.40"/>
          <rect x="20" y="54" width="15" height="14" rx="5" fill="#974B76" opacity="0.38"/>
        </svg>`;
  }
}

/**
 * Renders the 5 illustrated Practice cards inside Miroir > Pratiques.
 */
export function renderPratiquesSection(host, { onOpenPractice }) {
  host.innerHTML = `
    <div class="practices-list">
      ${MIRROR_PRACTICES.map(
        (p) => `
        <button type="button" class="practice-card" data-practice-id="${p.id}">
          <div class="practice-card-art">
            ${renderPracticeIllustrationSvg(p.id)}
          </div>
          <div class="practice-card-body">
            <div class="practice-card-top">
              <h3 class="practice-card-title">${escapeHtml(p.title)}</h3>
              <span class="practice-duration-pill">${escapeHtml(p.durationLabel)}</span>
            </div>
            <p class="practice-card-prompt">${escapeHtml(p.prompt)}</p>
            <span class="practice-card-guide">${escapeHtml(p.guideLabel)}</span>
          </div>
        </button>
      `
      ).join('')}
    </div>
  `;

  host.querySelectorAll('[data-practice-id]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const practice = MIRROR_PRACTICES.find((p) => p.id === btn.dataset.practiceId);
      if (practice) onOpenPractice(practice);
    });
  });
}

function formatDrawingDate(tsMs) {
  const d = new Date(tsMs || Date.now());
  const day = d.getDate();
  const months = ['janv.', 'févr.', 'mars', 'avr.', 'mai', 'juin', 'juil.', 'août', 'sept.', 'oct.', 'nov.', 'déc.'];
  const mo = months[d.getMonth()] || '';
  const hh = d.getHours();
  const mm = String(d.getMinutes()).padStart(2, '0');
  return `${day} ${mo} · ${hh}\u00A0h\u00A0${mm}`;
}

/**
 * Renders the local-only Galerie inside Miroir > Galerie.
 */
export function renderGalerieSection(host, drawings, { onOpenDrawing, onGoPratiques }) {
  const list = Array.isArray(drawings) ? drawings : [];
  if (!list.length) {
    host.innerHTML = `
      <section class="card galerie-empty-card">
        <div class="galerie-empty-icon" aria-hidden="true">
          <svg viewBox="0 0 64 64" width="48" height="48">
            <rect x="8" y="10" width="48" height="44" rx="10" fill="#FCFBF7" stroke="#8FA8B2" stroke-width="1.6"/>
            <ellipse cx="26" cy="30" rx="10" ry="7" fill="#5FA0BA" opacity="0.38"/>
            <ellipse cx="38" cy="36" rx="10" ry="7" fill="#E8A63C" opacity="0.40"/>
          </svg>
        </div>
        <h3 class="galerie-empty-title">Aucun dessin enregistré</h3>
        <p class="galerie-empty-sub">Tes feuilles terminées depuis Pratiques sont rangées ici, sur ce téléphone uniquement.</p>
        <button type="button" id="goPratiquesFromEmptyBtn" class="btn btn-secondary btn-sm">Ouvrir Pratiques</button>
      </section>
    `;
    host.querySelector('#goPratiquesFromEmptyBtn')?.addEventListener('click', onGoPratiques);
    return;
  }

  host.innerHTML = `
    <p class="galerie-count-note tabular">${list.length} ${list.length === 1 ? 'dessin rangé' : 'dessins rangés'} sur cet appareil</p>
    <div class="galerie-grid">
      ${list
        .map(
          (item) => `
        <button type="button" class="galerie-card" data-drawing-id="${escapeHtml(item.id)}">
          <div class="galerie-thumb-frame">
            <img src="${item.dataUrl}" alt="${escapeHtml(item.practiceTitle)}" class="galerie-thumb-img" loading="lazy" />
          </div>
          <div class="galerie-card-meta">
            <span class="galerie-card-title">${escapeHtml(item.practiceTitle)}</span>
            <span class="galerie-card-date tabular">${escapeHtml(formatDrawingDate(item.createdAtMs))}</span>
          </div>
        </button>
      `
        )
        .join('')}
    </div>
  `;

  host.querySelectorAll('[data-drawing-id]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const found = list.find((d) => d.id === btn.dataset.drawingId);
      if (found) onOpenDrawing(found);
    });
  });
}

/**
 * Opens the interactive finger-drawing sheet for a selected practice inside #fullscreenOverlay.
 * 8 colors, brush size selector, Annuler (undo last stroke), and Terminer (save to local Galerie).
 */
export function openPracticeStudio(practice, { onFinish, onClose }) {
  const overlay = document.getElementById('fullscreenOverlay');
  if (!overlay) return;

  const isMandala = practice.id === 'mandala';
  const pigments = EMOTION_PIGMENTS.map((p) => {
    const pal = WATERCOLOR_PALETTE[p.id] || { color: p.color, label: p.label };
    return { id: p.id, label: pal.label, color: pal.color };
  });

  let activeColor = pigments[0].color;
  let activeColorLabel = pigments[0].label;
  let activeBrushId = practice.defaultBrush || 'medium';
  let activeBranches = 8;
  const strokes = [];
  let currentStroke = null;
  let activePointerId = null;
  let mandalaEngine = null;

  const getBrushRadius = () => {
    const found = BRUSH_SIZES.find((b) => b.id === activeBrushId);
    return found ? found.radius : 17;
  };

  const canvasW = isMandala ? MANDALA_SIZE : CANVAS_W;
  const canvasH = isMandala ? MANDALA_SIZE : CANVAS_H;

  overlay.hidden = false;
  overlay.className = `fullscreen-overlay is-practice-studio${isMandala ? ' is-mandala-studio' : ''}`;
  overlay.innerHTML = `
    <div class="practice-studio-topbar">
      <button type="button" id="closePracticeStudioBtn" class="btn btn-ghost btn-sm studio-nav-btn">Pratiques</button>
      <div class="studio-heading">
        <span class="studio-title">${escapeHtml(practice.title)}</span>
        <span class="studio-duration">${escapeHtml(practice.durationLabel)}</span>
      </div>
      <button type="button" id="finishPracticeBtn" class="btn btn-primary btn-sm studio-finish-btn">Terminer</button>
    </div>

    <p class="studio-prompt-line">${escapeHtml(practice.prompt)}</p>

    <div class="studio-stage">
      <canvas id="practiceDrawCanvas" class="studio-draw-canvas${isMandala ? ' is-mandala-canvas' : ''}" width="${canvasW}" height="${canvasH}" aria-label="Feuille de dessin : ${escapeHtml(practice.title)}"></canvas>
    </div>

    <div class="studio-toolbar">
      <div class="studio-colors-row" role="radiogroup" aria-label="Couleurs">
        ${pigments
          .map(
            (p, idx) => `
          <button
            type="button"
            class="studio-swatch ${idx === 0 ? 'is-selected' : ''}"
            data-studio-color="${p.color}"
            data-studio-label="${escapeHtml(p.label)}"
            aria-label="${escapeHtml(p.label)}"
            aria-checked="${idx === 0 ? 'true' : 'false'}"
            role="radio"
            style="--swatch-hex:${p.color}"
          >
            <span class="studio-swatch-fill"></span>
          </button>
        `
          )
          .join('')}
      </div>

      ${
        isMandala
          ? `
        <div class="studio-symmetry-row">
          <span class="studio-symmetry-label">Symétrie</span>
          <div class="studio-symmetry-group" role="radiogroup" aria-label="Nombre de branches de symétrie">
            ${MANDALA_BRANCH_OPTIONS.map(
              (n) => `
              <button
                type="button"
                class="studio-sym-btn ${n === activeBranches ? 'is-selected' : ''}"
                data-mandala-branches="${n}"
                aria-checked="${n === activeBranches ? 'true' : 'false'}"
                role="radio"
              >${n} branches</button>
            `
            ).join('')}
          </div>
        </div>
      `
          : ''
      }

      <div class="studio-controls-row">
        <div class="studio-brush-group" role="radiogroup" aria-label="Taille de pinceau">
          ${BRUSH_SIZES.map(
            (b) => `
            <button
              type="button"
              class="studio-brush-btn ${b.id === activeBrushId ? 'is-selected' : ''}"
              data-brush-id="${b.id}"
              aria-checked="${b.id === activeBrushId ? 'true' : 'false'}"
              role="radio"
            >
              <span class="studio-brush-dot" style="width:${b.dotPx}px;height:${b.dotPx}px"></span>
              <span>${b.label}</span>
            </button>
          `
          ).join('')}
        </div>

        <button type="button" id="studioUndoBtn" class="btn btn-secondary btn-sm studio-undo-btn" disabled>
          Annuler
        </button>
      </div>
    </div>
  `;

  const canvas = overlay.querySelector('#practiceDrawCanvas');
  const undoBtn = overlay.querySelector('#studioUndoBtn');

  const canvasCoords = (e) => {
    const rect = canvas.getBoundingClientRect();
    const x = ((e.clientX - rect.left) / Math.max(1, rect.width)) * canvasW;
    const y = ((e.clientY - rect.top) / Math.max(1, rect.height)) * canvasH;
    return { x, y };
  };

  if (isMandala) {
    mandalaEngine = new MandalaStudioEngine(canvas, {
      branches: activeBranches,
      color: activeColor,
      radius: getBrushRadius()
    });

    const syncUndo = () => {
      if (undoBtn) undoBtn.disabled = mandalaEngine.getStrokeCount() === 0;
    };

    canvas.addEventListener('pointerdown', (e) => {
      if (activePointerId !== null && activePointerId !== e.pointerId) return;
      e.preventDefault();
      const pt = canvasCoords(e);
      if (!mandalaEngine.startStroke(pt.x, pt.y)) return;
      activePointerId = e.pointerId;
      canvas.setPointerCapture?.(e.pointerId);
    });

    canvas.addEventListener('pointermove', (e) => {
      if (e.pointerId !== activePointerId) return;
      e.preventDefault();
      const pt = canvasCoords(e);
      mandalaEngine.moveStroke(pt.x, pt.y);
    });

    const finishMandalaStroke = (e) => {
      if (e.pointerId !== activePointerId) return;
      activePointerId = null;
      mandalaEngine.endStroke();
      syncUndo();
    };

    canvas.addEventListener('pointerup', finishMandalaStroke);
    canvas.addEventListener('pointercancel', finishMandalaStroke);

    overlay.querySelectorAll('[data-mandala-branches]').forEach((btn) => {
      btn.addEventListener('click', () => {
        activeBranches = Number(btn.dataset.mandalaBranches) || 8;
        mandalaEngine.setBranches(activeBranches);
        overlay.querySelectorAll('[data-mandala-branches]').forEach((b) => {
          const sel = b === btn;
          b.classList.toggle('is-selected', sel);
          b.setAttribute('aria-checked', String(sel));
        });
      });
    });

    undoBtn?.addEventListener('click', () => {
      mandalaEngine.undo();
      syncUndo();
    });
  } else {
    const ctx = canvas.getContext('2d');
    const baseSurface = getPracticeBaseSurface(practice.guide);

    const redrawAll = () => {
      ctx.clearRect(0, 0, CANVAS_W, CANVAS_H);
      ctx.drawImage(baseSurface, 0, 0);
      for (const s of strokes) renderStroke(ctx, s);
      if (currentStroke) renderStroke(ctx, currentStroke);
      if (undoBtn) undoBtn.disabled = strokes.length === 0;
    };

    redrawAll();

    canvas.addEventListener('pointerdown', (e) => {
      if (activePointerId !== null && activePointerId !== e.pointerId) return;
      e.preventDefault();
      activePointerId = e.pointerId;
      canvas.setPointerCapture?.(e.pointerId);
      const pt = canvasCoords(e);
      currentStroke = {
        color: activeColor,
        colorLabel: activeColorLabel,
        radius: getBrushRadius(),
        points: [pt]
      };
      redrawAll();
    });

    canvas.addEventListener('pointermove', (e) => {
      if (!currentStroke || e.pointerId !== activePointerId) return;
      e.preventDefault();
      const pt = canvasCoords(e);
      const prev = currentStroke.points[currentStroke.points.length - 1];
      const dist = Math.hypot(pt.x - prev.x, pt.y - prev.y);
      if (dist < 2.2) return;
      currentStroke.points.push(pt);
      redrawAll();
    });

    const endStroke = (e) => {
      if (!currentStroke || e.pointerId !== activePointerId) return;
      strokes.push(currentStroke);
      currentStroke = null;
      activePointerId = null;
      redrawAll();
    };

    canvas.addEventListener('pointerup', endStroke);
    canvas.addEventListener('pointercancel', endStroke);

    undoBtn?.addEventListener('click', () => {
      if (!strokes.length) return;
      strokes.pop();
      redrawAll();
    });
  }

  // Color swatches
  overlay.querySelectorAll('[data-studio-color]').forEach((btn) => {
    btn.addEventListener('click', () => {
      activeColor = btn.dataset.studioColor;
      activeColorLabel = btn.dataset.studioLabel || '';
      mandalaEngine?.setColor(activeColor);
      overlay.querySelectorAll('[data-studio-color]').forEach((b) => {
        const sel = b === btn;
        b.classList.toggle('is-selected', sel);
        b.setAttribute('aria-checked', String(sel));
      });
    });
  });

  // Brush size buttons
  overlay.querySelectorAll('[data-brush-id]').forEach((btn) => {
    btn.addEventListener('click', () => {
      activeBrushId = btn.dataset.brushId;
      mandalaEngine?.setRadius(getBrushRadius());
      overlay.querySelectorAll('[data-brush-id]').forEach((b) => {
        const sel = b === btn;
        b.classList.toggle('is-selected', sel);
        b.setAttribute('aria-checked', String(sel));
      });
    });
  });

  const closeOverlay = () => {
    mandalaEngine?.destroy();
    overlay.hidden = true;
    overlay.className = 'fullscreen-overlay';
    overlay.innerHTML = '';
    onClose?.();
  };

  overlay.querySelector('#closePracticeStudioBtn')?.addEventListener('click', closeOverlay);

  // Terminer -> save drawing into local Galerie on phone only (Mandala exports WITHOUT guides!)
  overlay.querySelector('#finishPracticeBtn')?.addEventListener('click', async () => {
    const dataUrl = mandalaEngine ? mandalaEngine.exportFinishedPng() : canvas.toDataURL('image/png');
    mandalaEngine?.destroy();
    overlay.hidden = true;
    overlay.className = 'fullscreen-overlay';
    overlay.innerHTML = '';
    await onFinish({
      practiceId: practice.id,
      practiceTitle: practice.title,
      dataUrl
    });
  });
}

/**
 * Opens a saved drawing from the local Galerie in an unobstructed fullscreen viewer.
 */
export function openSavedDrawingViewer(drawing, { onDelete, showToast }) {
  const overlay = document.getElementById('fullscreenOverlay');
  if (!overlay || !drawing) return;

  overlay.hidden = false;
  overlay.className = 'fullscreen-overlay is-gallery';
  overlay.innerHTML = `
    <div class="gallery-topbar">
      <div class="viewer-heading">
        <span class="gallery-title">${escapeHtml(drawing.practiceTitle)}</span>
        <span class="viewer-date tabular">${escapeHtml(formatDrawingDate(drawing.createdAtMs))}</span>
      </div>
      <div class="viewer-actions">
        <button type="button" id="downloadSavedDrawingBtn" class="btn btn-ghost btn-sm gallery-close-btn">PNG</button>
        <button type="button" id="deleteSavedDrawingBtn" class="btn btn-ghost btn-sm gallery-close-btn viewer-delete-btn">Supprimer</button>
        <button type="button" id="exitSavedViewerBtn" class="btn btn-secondary btn-sm gallery-close-btn">Fermer</button>
      </div>
    </div>
    <div class="gallery-stage">
      <img src="${drawing.dataUrl}" alt="${escapeHtml(drawing.practiceTitle)}" class="gallery-canvas" />
    </div>
  `;

  const close = () => {
    overlay.hidden = true;
    overlay.className = 'fullscreen-overlay';
    overlay.innerHTML = '';
  };

  overlay.querySelector('#exitSavedViewerBtn')?.addEventListener('click', close);

  overlay.querySelector('#downloadSavedDrawingBtn')?.addEventListener('click', () => {
    const a = document.createElement('a');
    a.href = drawing.dataUrl;
    a.download = `risonatore-${drawing.practiceId || 'pratique'}-${drawing.shiftDateISO || 'local'}.png`;
    a.click();
    showToast?.('Dessin PNG téléchargé');
  });

  overlay.querySelector('#deleteSavedDrawingBtn')?.addEventListener('click', async () => {
    close();
    await onDelete?.(drawing.id);
  });
}
