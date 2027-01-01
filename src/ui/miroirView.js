// ============================================================================
// RISONATORE — Vue Miroir Émotionnel : « Toile du jour » (9 h – 17 h, 100 % local)
// - Toile papier aquarelle vierge au départ, 9 h – 17 h
// - 8 godets de pigments : toucher = léger, maintenir = intense
// - Étale chaque nouvelle tache d'aquarelle en 1 s, puis reste fixe
// - Annuler la dernière trace + compteur simple sous la toile
// ============================================================================

import { EMOTION_PIGMENTS } from '../viz/fluxEngine.js';
import {
  WATERCOLOR_PALETTE,
  renderWatercolorArtwork,
  exportArtworkPngDataUrl
} from '../viz/mirrorCanvas.js';
import {
  renderAtelierSection,
  renderGalerieSection,
  openMandalaJourney,
  openDechargeJourney,
  openSavedDrawingViewer
} from './mirrorPractices.js';
import { escapeHtml } from './icons.js';

const SHIFT_START_MIN = 9 * 60;
const SHIFT_END_MIN = 17 * 60;

function fmtMin(m) {
  return `${Math.floor(m / 60)}\u00A0h\u00A0${String(m % 60).padStart(2, '0')}`;
}

function formatMomentsPhrase(count) {
  if (count === 0) return '0 moment noté aujourd’hui';
  if (count === 1) return '1 moment noté aujourd’hui';
  return `${count} moments notés aujourd’hui`;
}

export function renderMiroirView(
  container,
  state,
  { onAddDrop, onDeleteLast, onSaveDrawing, onDeleteDrawing, showToast }
) {
  const drops = state.emotionDrops || [];
  const drawings = state.mirrorDrawings || [];
  const subTab = state.mirrorSubTab || 'toile';
  const openPigments = EMOTION_PIGMENTS.filter((p) => p.pole === 'open');
  const heavyPigments = EMOTION_PIGMENTS.filter((p) => p.pole === 'heavy');
  const nowMin = currentMinuteOfDay();

  // Consume one-shot 1-second watercolor spread animation ID (so re-renders stay 100% static)
  const animateDropId = subTab === 'toile' ? state.lastAddedDropId || null : null;
  if (subTab === 'toile') state.lastAddedDropId = null;

  const rerender = () =>
    renderMiroirView(container, state, {
      onAddDrop,
      onDeleteLast,
      onSaveDrawing,
      onDeleteDrawing,
      showToast
    });

  const bodyHtml =
    subTab === 'toile'
      ? `
    <!-- TOILE DU JOUR (PAPIER AQUARELLE 9 h – 17 h) -->
    <section class="card mirror-paper-card">
      <div class="mirror-paper-frame">
        <canvas id="mirrorCanvas" class="mirror-canvas" width="1120" height="590" aria-label="Toile aquarelle du jour de 9 h à 17 h"></canvas>
      </div>

      <p class="mirror-count-line tabular" id="mirrorCountLine">${escapeHtml(formatMomentsPhrase(drops.length))}</p>

      <div class="mirror-actions-row">
        <button type="button" id="undoLastDropBtn" class="btn btn-secondary btn-sm" ${drops.length === 0 ? 'disabled' : ''}>
          Annuler la dernière
        </button>
        <button type="button" id="mirrorGalleryBtn" class="btn btn-ghost btn-sm" ${drops.length === 0 ? 'disabled' : ''}>
          Plein écran
        </button>
        <button type="button" id="exportMirrorPngBtn" class="btn btn-ghost btn-sm" ${drops.length === 0 ? 'disabled' : ''}>
          Enregistrer l’image
        </button>
      </div>
    </section>

    <!-- 8 GODETS DE PIGMENTS (TAP COURT = LÉGER · MAINTENIR = INTENSE) -->
    <section class="card mirror-godets-card">
      <div class="group-card-top" style="margin-bottom:4px">
        <div>
          <h3 class="mirror-godets-title">Godets de pigments</h3>
          <p class="mirror-godets-sub">Toucher : léger · Maintenir : intense</p>
        </div>
        <button type="button" id="toggleRetroTimeBtn" class="text-link-btn mirror-retro-btn" style="font-size:12.5px">
          ${state.mirrorShowRetroTime ? 'Fermer' : state.mirrorCustomMin !== null ? fmtMin(state.mirrorCustomMin) : 'Rattraper'}
        </button>
      </div>

      ${
        state.mirrorShowRetroTime
          ? `
        <div class="retro-time-bar">
          <button type="button" class="btn btn-secondary btn-sm" data-retro-shift="-15">−15m</button>
          <strong class="tabular">${fmtMin(state.mirrorCustomMin ?? Math.max(SHIFT_START_MIN, Math.min(SHIFT_END_MIN, nowMin)))}</strong>
          <button type="button" class="btn btn-secondary btn-sm" data-retro-shift="15">+15m</button>
          <button type="button" class="btn btn-ghost btn-sm" id="resetRetroNowBtn">Maintenant</button>
        </div>
      `
          : ''
      }

      <div class="mirror-pole-row">
        <span class="mirror-pole-label">Pôle Lumineux</span>
        <div class="pigment-grid">
          ${openPigments.map(renderGodetButton).join('')}
        </div>
      </div>

      <div class="mirror-pole-row" style="margin-top:14px">
        <span class="mirror-pole-label">Pôle Tendu</span>
        <div class="pigment-grid">
          ${heavyPigments.map(renderGodetButton).join('')}
        </div>
      </div>
    </section>
  `
      : subTab === 'atelier'
        ? `<div id="mirrorAtelierHost"></div>`
        : `<div id="mirrorGalerieHost"></div>`;

  container.innerHTML = `
    <div class="mirror-header">
      <h2 class="sheet-title">Miroir Émotionnel</h2>
      <span class="brand-sub">Observation privée · Local</span>
    </div>

    <div class="mirror-subtab-bar" role="tablist" aria-label="Sections du Miroir">
      <button type="button" class="mirror-subtab-btn ${subTab === 'toile' ? 'is-active' : ''}" role="tab" aria-selected="${subTab === 'toile'}" data-mirror-subtab="toile">Toile du jour</button>
      <button type="button" class="mirror-subtab-btn ${subTab === 'atelier' ? 'is-active' : ''}" role="tab" aria-selected="${subTab === 'atelier'}" data-mirror-subtab="atelier">Atelier intérieur</button>
      <button type="button" class="mirror-subtab-btn ${subTab === 'galerie' ? 'is-active' : ''}" role="tab" aria-selected="${subTab === 'galerie'}" data-mirror-subtab="galerie">Galerie${drawings.length ? ` (${drawings.length})` : ''}</button>
    </div>

    ${bodyHtml}
  `;

  // Bind 3 sub-tabs at top of Miroir
  container.querySelectorAll('[data-mirror-subtab]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const next = btn.dataset.mirrorSubtab;
      if (!next || next === state.mirrorSubTab) return;
      state.mirrorSubTab = next;
      rerender();
    });
  });

  if (subTab === 'atelier') {
    const host = container.querySelector('#mirrorAtelierHost');
    if (host) {
      renderAtelierSection(host, drops, {
        activePractice: state.atelierPractice || 'mandala',
        onSelectPractice: (nextPractice) => {
          state.atelierPractice = nextPractice;
          rerender();
        },
        onStartPractice: (practiceId, selectedMoment) => {
          const onKeepDrawing = async (payload) => {
            await onSaveDrawing?.(payload);
          };
          if (practiceId === 'decharge') {
            openDechargeJourney(selectedMoment, { onKeepDrawing });
          } else {
            openMandalaJourney(selectedMoment, { onKeepDrawing });
          }
        }
      });
    }
    return;
  }

  if (subTab === 'galerie') {
    const host = container.querySelector('#mirrorGalerieHost');
    if (host) {
      renderGalerieSection(host, drawings, {
        onOpenDrawing: (drawing) => {
          openSavedDrawingViewer(drawing, {
            onDelete: async (id) => {
              await onDeleteDrawing?.(id);
            },
            showToast
          });
        },
        onGoAtelier: () => {
          state.mirrorSubTab = 'atelier';
          rerender();
        }
      });
    }
    return;
  }

  // Render watercolor canvas (with optional 1-second spread for the newest trace)
  const canvas = container.querySelector('#mirrorCanvas');
  renderWatercolorArtwork(canvas, drops, { nowMin, animateDropId });

  // Bind 8 watercolor godets: short tap = light (1), hold = intense (3)
  container.querySelectorAll('[data-pigment-id]').forEach((btn) => {
    let startTs = 0;
    let haloTimer = null;
    let active = false;

    const resetVisual = () => {
      active = false;
      clearInterval(haloTimer);
      btn.style.removeProperty('--halo-scale');
      btn.classList.remove('is-pressing');
    };

    const computeIntensity = (nowTs) => {
      const heldMs = nowTs - startTs;
      if (heldMs >= 420) return 3; // Maintenir = intense
      if (heldMs >= 240) return 2;
      return 1; // Toucher = léger
    };

    const resolveDropMinute = () => {
      if (state.mirrorCustomMin !== null) return state.mirrorCustomMin;
      // Current timestamp clamped to 9 h – 17 h canvas
      return Math.max(SHIFT_START_MIN, Math.min(SHIFT_END_MIN, currentMinuteOfDay()));
    };

    btn.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      active = true;
      startTs = performance.now();
      btn.setPointerCapture?.(e.pointerId);
      btn.classList.add('is-pressing');
      btn.style.setProperty('--halo-scale', '1.10');
      haloTimer = setInterval(() => {
        if (!active) return;
        const lvl = computeIntensity(performance.now());
        btn.style.setProperty('--halo-scale', String(1.06 + lvl * 0.14));
      }, 50);
    });

    btn.addEventListener('pointerup', () => {
      if (!active) return;
      const intensity = computeIntensity(performance.now());
      resetVisual();
      onAddDrop({
        emotionId: btn.dataset.pigmentId,
        intensity,
        minuteOfDay: resolveDropMinute(),
        tag: null
      });
    });

    btn.addEventListener('pointercancel', resetVisual);

    btn.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        onAddDrop({
          emotionId: btn.dataset.pigmentId,
          intensity: 1,
          minuteOfDay: resolveDropMinute(),
          tag: null
        });
      }
    });
  });

  // Undo last trace
  container.querySelector('#undoLastDropBtn')?.addEventListener('click', onDeleteLast);

  // Fullscreen watercolor view
  container.querySelector('#mirrorGalleryBtn')?.addEventListener('click', () => {
    openMirrorGallery(drops, nowMin);
  });

  // Export HD PNG
  container.querySelector('#exportMirrorPngBtn')?.addEventListener('click', () => {
    const url = exportArtworkPngDataUrl(drops, { nowMin });
    const a = document.createElement('a');
    a.href = url;
    a.download = `risonatore-toile-${state.shiftDateISO}.png`;
    a.click();
    showToast('Image enregistrée');
  });

  // Discreet Rattraper (never paints future hours during 9 h – 17 h)
  container.querySelector('#toggleRetroTimeBtn')?.addEventListener('click', () => {
    state.mirrorShowRetroTime = !state.mirrorShowRetroTime;
    if (state.mirrorShowRetroTime && state.mirrorCustomMin === null) {
      state.mirrorCustomMin = Math.max(SHIFT_START_MIN, Math.min(SHIFT_END_MIN, currentMinuteOfDay()));
    }
    rerender();
  });

  container.querySelectorAll('[data-retro-shift]').forEach((b) => {
    b.addEventListener('click', () => {
      const curNow = currentMinuteOfDay();
      const maxAllowed = curNow >= SHIFT_START_MIN && curNow <= SHIFT_END_MIN ? curNow : SHIFT_END_MIN;
      const base = state.mirrorCustomMin ?? Math.min(maxAllowed, SHIFT_END_MIN);
      state.mirrorCustomMin = Math.max(SHIFT_START_MIN, Math.min(maxAllowed, base + Number(b.dataset.retroShift)));
      rerender();
    });
  });

  container.querySelector('#resetRetroNowBtn')?.addEventListener('click', () => {
    state.mirrorCustomMin = null;
    state.mirrorShowRetroTime = false;
    rerender();
  });
}

function renderGodetButton(p) {
  const pal = WATERCOLOR_PALETTE[p.id] || { color: p.color, label: p.label };
  return `
    <button type="button" class="pigment-btn mirror-godet-btn" data-pigment-id="${p.id}" aria-label="${escapeHtml(pal.label)}">
      <span class="pigment-well mirror-godet-well" style="--pigment-color:${pal.color}">
        <span class="pigment-halo"></span>
        <span class="pigment-dot mirror-godet-paint" style="--paint-hex:${pal.color}"></span>
      </span>
      <span class="pigment-name">${escapeHtml(pal.label)}</span>
    </button>
  `;
}

function openMirrorGallery(drops, nowMin) {
  const overlay = document.getElementById('fullscreenOverlay');
  if (!overlay) return;
  overlay.hidden = false;
  overlay.className = 'fullscreen-overlay is-gallery';
  overlay.innerHTML = `
    <div class="gallery-topbar">
      <span class="gallery-title">Toile du jour · 9\u00A0h – 17\u00A0h</span>
      <button type="button" id="exitGalleryBtn" class="btn btn-secondary btn-sm gallery-close-btn">Fermer</button>
    </div>
    <div class="gallery-stage">
      <canvas id="galleryCanvas" width="1600" height="920" class="gallery-canvas"></canvas>
    </div>
  `;
  const c = overlay.querySelector('#galleryCanvas');
  renderWatercolorArtwork(c, drops, { nowMin, animateDropId: null });
  const close = () => {
    overlay.hidden = true;
    overlay.innerHTML = '';
  };
  overlay.querySelector('#exitGalleryBtn')?.addEventListener('click', close);
  c.addEventListener('click', close);
}

export function currentMinuteOfDay(date = new Date()) {
  return date.getHours() * 60 + date.getMinutes();
}
