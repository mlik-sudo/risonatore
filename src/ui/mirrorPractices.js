// ============================================================================
// RISONATORE — Miroir Émotionnel : « Atelier intérieur » (Mandala) & Galerie
// Parcours sobre en 4 temps (sans émoji, sans score, sans interprétation) :
//   1. Choisir : une trace de la Toile du jour (heure, émotion, intensité) ou « Partir de rien »
//   2. Explorer : Mandala aquarelle à symétrie miroir, couleur de l'émotion pré-choisie
//   3. Regarder : le dessin s'affiche seul, sans boutons, puis « Qu'est-ce que tu remarques ? »
//   4. Garder ou laisser partir : range dessin + mot + moment en Galerie, ou dissout en douceur
// ============================================================================

import { EMOTION_PIGMENTS } from '../viz/fluxEngine.js';
import { WATERCOLOR_PALETTE } from '../viz/mirrorCanvas.js';
import { MandalaStudioEngine, MANDALA_SIZE } from './mandalaEngine.js';
import { DechargeStudioEngine } from './dechargeEngine.js';
import { escapeHtml } from './icons.js';

const BRUSH_SIZES = Object.freeze([
  { id: 'fine', label: 'Fin', radius: 7, dotPx: 6 },
  { id: 'medium', label: 'Moyen', radius: 17, dotPx: 11 },
  { id: 'large', label: 'Large', radius: 30, dotPx: 16 }
]);

const MANDALA_BRANCH_OPTIONS = Object.freeze([6, 8, 12]);
const LOOK_PAUSE_MS = 3200;

function fmtMin(m) {
  return `${Math.floor(m / 60)}\u00A0h\u00A0${String(m % 60).padStart(2, '0')}`;
}

function intensityWord(level) {
  const n = Number(level || 1);
  if (n >= 3) return 'Intense';
  if (n === 2) return 'Modéré';
  return 'Léger';
}

function getPigmentInfo(emotionId) {
  const pal = WATERCOLOR_PALETTE[emotionId];
  if (pal) return { id: emotionId, label: pal.label, color: pal.color };
  const found = EMOTION_PIGMENTS.find((p) => p.id === emotionId);
  if (found) return { id: found.id, label: found.label, color: found.color };
  return { id: 'serenite', label: 'Sérénité', color: '#5FA0BA' };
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

function formatMomentSummary(moment) {
  if (!moment) return 'Partir de rien';
  const parts = [];
  if (Number.isFinite(moment.minuteOfDay)) parts.push(fmtMin(moment.minuteOfDay));
  if (moment.emotionLabel) parts.push(moment.emotionLabel);
  if (moment.intensityLabel) parts.push(moment.intensityLabel);
  return parts.join(' · ') || 'Partir de rien';
}

function renderMandalaMiniSvg() {
  return `
    <svg viewBox="0 0 72 72" class="atelier-free-svg" aria-hidden="true">
      <rect width="72" height="72" rx="14" fill="#FCFBF7"/>
      <circle cx="36" cy="36" r="24" fill="none" stroke="#6E848E" stroke-width="1.2" opacity="0.45"/>
      <circle cx="36" cy="36" r="15" fill="none" stroke="#6E848E" stroke-width="0.9" stroke-dasharray="3 4" opacity="0.30"/>
      <circle cx="36" cy="36" r="2.1" fill="#506670" opacity="0.52"/>
    </svg>
  `;
}

function renderDechargeMiniSvg() {
  return `
    <svg viewBox="0 0 72 72" class="atelier-free-svg" aria-hidden="true">
      <rect width="72" height="72" rx="14" fill="#FCFBF7"/>
      <path d="M14 48 C24 26, 42 22, 58 34" fill="none" stroke="#CC6A1E" stroke-width="7" stroke-linecap="round" opacity="0.34"/>
      <path d="M18 32 C34 44, 46 52, 60 40" fill="none" stroke="#3E8FAE" stroke-width="5.5" stroke-linecap="round" opacity="0.36"/>
      <circle cx="54" cy="24" r="2.2" fill="#EC66A8" opacity="0.45"/>
      <circle cx="24" cy="54" r="1.8" fill="#E59B28" opacity="0.48"/>
    </svg>
  `;
}

/**
 * Step 1 — Choisir (inside Miroir > Atelier intérieur).
 * Lets the user switch between Mandala de l'instant & Décharge sans forme, then
 * pick one trace from today's Toile du jour (heure, émotion, intensité), or « Partir de rien ».
 */
export function renderAtelierSection(
  host,
  drops,
  { activePractice = 'mandala', onSelectPractice, onStartPractice }
) {
  const traces = Array.isArray(drops)
    ? [...drops].sort((a, b) => (b.tsMs || 0) - (a.tsMs || 0) || b.minuteOfDay - a.minuteOfDay)
    : [];
  const isDecharge = activePractice === 'decharge';

  host.innerHTML = `
    <section class="card atelier-intro-card">
      <div class="atelier-practice-switch" role="tablist" aria-label="Pratique de l’Atelier intérieur">
        <button type="button" class="atelier-practice-pill ${!isDecharge ? 'is-active' : ''}" role="tab" aria-selected="${!isDecharge}" data-atelier-practice="mandala">Mandala de l’instant</button>
        <button type="button" class="atelier-practice-pill ${isDecharge ? 'is-active' : ''}" role="tab" aria-selected="${isDecharge}" data-atelier-practice="decharge">Décharge sans forme</button>
      </div>

      <div class="atelier-heading-row">
        <div>
          <h3 class="atelier-title">${isDecharge ? 'Décharge sans forme' : 'Mandala de l’instant'}</h3>
          <p class="atelier-sub">Choisis un moment de ta Toile du jour ou pars d’une feuille vierge.</p>
        </div>
        <span class="atelier-step-pill">1. Choisir</span>
      </div>

      <button type="button" id="atelierStartBlankBtn" class="atelier-blank-card">
        <div class="atelier-blank-art">${isDecharge ? renderDechargeMiniSvg() : renderMandalaMiniSvg()}</div>
        <div class="atelier-blank-body">
          <span class="atelier-blank-title">Partir de rien</span>
          <span class="atelier-blank-sub">${isDecharge ? 'Grande feuille libre · aucun guide' : 'Feuille blanche · couleur libre'}</span>
        </div>
      </button>

      <div class="atelier-traces-section">
        <span class="atelier-section-label">Traces de la Toile du jour</span>
        ${
          traces.length
            ? `
          <div class="atelier-trace-list">
            ${traces
              .map((drop) => {
                const pig = getPigmentInfo(drop.emotionId);
                const intens = intensityWord(drop.intensity);
                return `
                  <button type="button" class="atelier-trace-row" data-atelier-drop-id="${escapeHtml(drop.id)}">
                    <span class="atelier-trace-swatch" style="--trace-hex:${pig.color}" aria-hidden="true"></span>
                    <span class="atelier-trace-time tabular">${escapeHtml(fmtMin(drop.minuteOfDay))}</span>
                    <span class="atelier-trace-emotion">${escapeHtml(pig.label)}</span>
                    <span class="atelier-trace-intensity">${escapeHtml(intens)}</span>
                  </button>
                `;
              })
              .join('')}
          </div>
        `
            : `
          <p class="atelier-no-traces">Aucune trace notée sur la Toile du jour pour le moment.</p>
        `
        }
      </div>
    </section>
  `;

  host.querySelectorAll('[data-atelier-practice]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const next = btn.dataset.atelierPractice;
      if (next && next !== activePractice) onSelectPractice?.(next);
    });
  });

  host.querySelector('#atelierStartBlankBtn')?.addEventListener('click', () => {
    onStartPractice?.(activePractice, null);
  });

  host.querySelectorAll('[data-atelier-drop-id]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const found = traces.find((d) => d.id === btn.dataset.atelierDropId);
      if (!found) return;
      const pig = getPigmentInfo(found.emotionId);
      onStartPractice?.(activePractice, {
        dropId: found.id,
        minuteOfDay: found.minuteOfDay,
        emotionId: found.emotionId,
        emotionLabel: pig.label,
        emotionColor: pig.color,
        intensity: found.intensity,
        intensityLabel: intensityWord(found.intensity)
      });
    });
  });
}

/**
 * Steps 2, 3 & 4 — Explorer (Mandala watercolor studio) -> Regarder (silent pause + optional note)
 * -> Garder ou laisser partir.
 * Can exit cleanly at any moment. Zero interpretation, zero score, zero advice, zero emoji.
 */
export function openMandalaJourney(selectedMoment, { onKeepDrawing, onExit }) {
  const overlay = document.getElementById('fullscreenOverlay');
  if (!overlay) return;

  const pigments = EMOTION_PIGMENTS.map((p) => {
    const pal = WATERCOLOR_PALETTE[p.id] || { color: p.color, label: p.label };
    return { id: p.id, label: pal.label, color: pal.color };
  });

  const initialPigment = selectedMoment?.emotionId
    ? pigments.find((p) => p.id === selectedMoment.emotionId) || pigments[0]
    : pigments[0];

  let activeColor = initialPigment.color;
  let activeBrushId = 'medium';
  let activeBranches = 8;
  let activePointerId = null;
  let mandalaEngine = null;
  let lookTimer = null;
  let dissolveTimer = null;

  const getBrushRadius = () => {
    const found = BRUSH_SIZES.find((b) => b.id === activeBrushId);
    return found ? found.radius : 17;
  };

  const cleanupTimers = () => {
    clearTimeout(lookTimer);
    clearTimeout(dissolveTimer);
    lookTimer = null;
    dissolveTimer = null;
  };

  const onKeyDown = (e) => {
    if (e.key === 'Escape') {
      e.stopPropagation();
      exitJourney();
    }
  };

  const exitJourney = () => {
    cleanupTimers();
    document.removeEventListener('keydown', onKeyDown, true);
    mandalaEngine?.destroy();
    mandalaEngine = null;
    overlay.hidden = true;
    overlay.className = 'fullscreen-overlay';
    overlay.innerHTML = '';
    onExit?.();
  };

  document.addEventListener('keydown', onKeyDown, true);

  // --------------------------------------------------------------------------
  // STEP 2 : EXPLORER (Mandala watercolor symmetry sheet)
  // --------------------------------------------------------------------------
  const momentSubtitle = selectedMoment
    ? formatMomentSummary(selectedMoment)
    : 'Partir de rien';

  overlay.hidden = false;
  overlay.className = 'fullscreen-overlay is-practice-studio is-mandala-studio';
  overlay.innerHTML = `
    <div class="practice-studio-topbar">
      <button type="button" id="closePracticeStudioBtn" class="btn btn-ghost btn-sm studio-nav-btn">Quitter</button>
      <div class="studio-heading">
        <span class="studio-title">Mandala de l’instant</span>
        <span class="studio-duration tabular">${escapeHtml(momentSubtitle)}</span>
      </div>
      <button type="button" id="finishPracticeBtn" class="btn btn-primary btn-sm studio-finish-btn">Terminer</button>
    </div>

    <div class="studio-stage">
      <canvas id="practiceDrawCanvas" class="studio-draw-canvas is-mandala-canvas" width="${MANDALA_SIZE}" height="${MANDALA_SIZE}" aria-label="Feuille Mandala de l’instant"></canvas>
    </div>

    <div class="studio-toolbar">
      <div class="studio-colors-row" role="radiogroup" aria-label="Couleurs">
        ${pigments
          .map(
            (p) => `
          <button
            type="button"
            class="studio-swatch ${p.id === initialPigment.id ? 'is-selected' : ''}"
            data-studio-color="${p.color}"
            data-studio-label="${escapeHtml(p.label)}"
            aria-label="${escapeHtml(p.label)}"
            aria-checked="${p.id === initialPigment.id ? 'true' : 'false'}"
            role="radio"
            style="--swatch-hex:${p.color}"
          >
            <span class="studio-swatch-fill"></span>
          </button>
        `
          )
          .join('')}
      </div>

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

  mandalaEngine = new MandalaStudioEngine(canvas, {
    branches: activeBranches,
    color: activeColor,
    radius: getBrushRadius()
  });

  const syncUndo = () => {
    if (undoBtn) undoBtn.disabled = mandalaEngine.getStrokeCount() === 0;
  };

  const canvasCoords = (e) => {
    const rect = canvas.getBoundingClientRect();
    const x = ((e.clientX - rect.left) / Math.max(1, rect.width)) * MANDALA_SIZE;
    const y = ((e.clientY - rect.top) / Math.max(1, rect.height)) * MANDALA_SIZE;
    return { x, y };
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

  overlay.querySelectorAll('[data-studio-color]').forEach((btn) => {
    btn.addEventListener('click', () => {
      activeColor = btn.dataset.studioColor;
      mandalaEngine?.setColor(activeColor);
      overlay.querySelectorAll('[data-studio-color]').forEach((b) => {
        const sel = b === btn;
        b.classList.toggle('is-selected', sel);
        b.setAttribute('aria-checked', String(sel));
      });
    });
  });

  overlay.querySelectorAll('[data-mandala-branches]').forEach((btn) => {
    btn.addEventListener('click', () => {
      activeBranches = Number(btn.dataset.mandalaBranches) || 8;
      mandalaEngine?.setBranches(activeBranches);
      overlay.querySelectorAll('[data-mandala-branches]').forEach((b) => {
        const sel = b === btn;
        b.classList.toggle('is-selected', sel);
        b.setAttribute('aria-checked', String(sel));
      });
    });
  });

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

  undoBtn?.addEventListener('click', () => {
    mandalaEngine?.undo();
    syncUndo();
  });

  overlay.querySelector('#closePracticeStudioBtn')?.addEventListener('click', exitJourney);

  // --------------------------------------------------------------------------
  // STEP 3 & 4 : REGARDER (seul sans boutons quelques secondes) -> QUESTION -> GARDER / LAISSER PARTIR
  // --------------------------------------------------------------------------
  overlay.querySelector('#finishPracticeBtn')?.addEventListener('click', () => {
    const finishedDataUrl = mandalaEngine.exportFinishedPng();
    mandalaEngine.destroy();
    mandalaEngine = null;
    enterLookStage(finishedDataUrl);
  });

  function enterLookStage(dataUrl) {
    // Phase 3A: Display the finished Mandala ALONE, with ZERO buttons, for a few seconds
    overlay.className = 'fullscreen-overlay is-practice-studio is-look-stage is-look-silent';
    overlay.innerHTML = `
      <div class="look-topbar" id="lookTopbar" hidden>
        <button type="button" id="lookExitBtn" class="btn btn-ghost btn-sm studio-nav-btn">Quitter</button>
        <span class="look-moment-tag tabular">${escapeHtml(momentSubtitle)}</span>
        <span class="look-spacer" aria-hidden="true"></span>
      </div>

      <div class="look-artwork-stage" id="lookArtworkStage">
        <img src="${dataUrl}" alt="Mandala terminé" class="look-artwork-img" id="lookArtworkImg" />
      </div>

      <div class="look-reflection-panel" id="lookReflectionPanel" hidden>
        <label class="look-question-label" for="lookNoteInput">Qu’est-ce que tu remarques ?</label>
        <textarea
          id="lookNoteInput"
          class="look-note-input"
          rows="2"
          maxlength="240"
          placeholder="Un mot, une forme, ou rien du tout (facultatif)"
        ></textarea>

        <div class="look-decision-row" id="lookDecisionRow">
          <button type="button" id="letGoBtn" class="btn btn-ghost btn-sm look-letgo-btn">Laisser partir</button>
          <button type="button" id="keepDrawingBtn" class="btn btn-primary btn-sm look-keep-btn">Garder</button>
        </div>

        <div class="look-confirm-box" id="lookConfirmBox" hidden>
          <p class="look-confirm-text">Laisser partir ce dessin ? Il ne sera pas conservé.</p>
          <div class="look-confirm-actions">
            <button type="button" id="cancelLetGoBtn" class="btn btn-ghost btn-sm">Revenir</button>
            <button type="button" id="confirmLetGoBtn" class="btn btn-secondary btn-sm look-confirm-delete-btn">Confirmer</button>
          </div>
        </div>
      </div>
    `;

    const topbar = overlay.querySelector('#lookTopbar');
    const panel = overlay.querySelector('#lookReflectionPanel');
    const artworkImg = overlay.querySelector('#lookArtworkImg');
    const decisionRow = overlay.querySelector('#lookDecisionRow');
    const confirmBox = overlay.querySelector('#lookConfirmBox');
    const noteInput = overlay.querySelector('#lookNoteInput');

    const revealReflection = () => {
      overlay.classList.remove('is-look-silent');
      overlay.classList.add('is-look-ready');
      if (topbar) topbar.hidden = false;
      if (panel) panel.hidden = false;
    };

    lookTimer = setTimeout(revealReflection, LOOK_PAUSE_MS);

    overlay.querySelector('#lookExitBtn')?.addEventListener('click', exitJourney);

    // Garder -> save drawing + optional word + moment to local Galerie
    overlay.querySelector('#keepDrawingBtn')?.addEventListener('click', async () => {
      const note = noteInput ? noteInput.value.trim() : '';
      cleanupTimers();
      document.removeEventListener('keydown', onKeyDown, true);
      overlay.hidden = true;
      overlay.className = 'fullscreen-overlay';
      overlay.innerHTML = '';
      await onKeepDrawing?.({
        practiceId: 'mandala',
        practiceTitle: 'Mandala de l’instant',
        dataUrl,
        note,
        moment: selectedMoment
          ? {
              minuteOfDay: selectedMoment.minuteOfDay,
              emotionId: selectedMoment.emotionId,
              emotionLabel: selectedMoment.emotionLabel,
              emotionColor: selectedMoment.emotionColor,
              intensity: selectedMoment.intensity,
              intensityLabel: selectedMoment.intensityLabel
            }
          : null
      });
    });

    // Laisser partir -> confirmation first, then gentle dissolve
    overlay.querySelector('#letGoBtn')?.addEventListener('click', () => {
      if (decisionRow) decisionRow.hidden = true;
      if (confirmBox) confirmBox.hidden = false;
    });

    overlay.querySelector('#cancelLetGoBtn')?.addEventListener('click', () => {
      if (confirmBox) confirmBox.hidden = true;
      if (decisionRow) decisionRow.hidden = false;
    });

    overlay.querySelector('#confirmLetGoBtn')?.addEventListener('click', () => {
      if (panel) panel.classList.add('is-fading-out');
      if (topbar) topbar.classList.add('is-fading-out');
      if (artworkImg) artworkImg.classList.add('is-dissolving');
      const reducedMotion = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
      dissolveTimer = setTimeout(exitJourney, reducedMotion ? 160 : 720);
    });
  }
}

/**
 * « Décharge sans forme » — Parcours sobre en 4 temps (Choisir -> Explorer -> Regarder -> Garder / Laisser partir).
 * - Feuille coton plein écran, aucun guide, aucun cercle, aucune symétrie.
 * - Consigne d'ouverture qui disparaît au premier trait : « Laisse aller ta main. Rien à représenter. »
 * - Multi-touch gestuel : lent = fin/dense, rapide = large/sec + éclaboussures, immobile = flaque qui s'étend.
 * - Barre 8 couleurs discrète qui s'efface pendant qu'on peint ; ni taille de pinceau ni Annuler.
 * - « Laisser partir » : après confirmation, dilution dans l'eau pendant 3 s jusqu'au papier blanc.
 */
export function openDechargeJourney(selectedMoment, { onKeepDrawing, onExit }) {
  const overlay = document.getElementById('fullscreenOverlay');
  if (!overlay) return;

  const pigments = EMOTION_PIGMENTS.map((p) => {
    const pal = WATERCOLOR_PALETTE[p.id] || { color: p.color, label: p.label };
    return { id: p.id, label: pal.label, color: pal.color };
  });

  const initialPigment = selectedMoment?.emotionId
    ? pigments.find((p) => p.id === selectedMoment.emotionId) || pigments[0]
    : pigments[0];

  const momentSubtitle = selectedMoment
    ? formatMomentSummary(selectedMoment)
    : 'Partir de rien';

  // Match canvas aspect ratio closely to the iPhone screen so the paper fills almost the entire viewport!
  const vw = Math.max(320, window.innerWidth || 375);
  const vh = Math.max(480, window.innerHeight || 812);
  const canvasW = vw <= vh ? 900 : Math.min(1500, Math.round(900 * (vw / vh)));
  const canvasH = vw <= vh ? Math.min(1760, Math.max(1100, Math.round(900 * (vh / vw)))) : 900;

  const savedScrollY = window.scrollY || 0;
  let engine = null;
  let lookTimer = null;
  let dilutionRaf = 0;
  let finishTimer = null;
  let hideBarTimer = null;

  const preventGesture = (e) => e.preventDefault();
  const preventMultiTouchZoom = (e) => {
    // Block ANY 2+ finger Safari pinch-zoom across the entire document while Décharge is open
    if (e.touches && e.touches.length > 1) {
      e.preventDefault();
    }
  };
  const preventOverlayScroll = (e) => {
    // Allow normal touch/caret inside the optional reflection textarea, block all other scroll/zoom gestures
    if (e.target && e.target.closest?.('#lookNoteInput')) return;
    e.preventDefault();
  };

  const restoreViewportScale = () => {
    try {
      document.activeElement?.blur?.();
      window.scrollTo({ top: savedScrollY, left: 0, behavior: 'instant' });
    } catch {
      window.scrollTo(0, savedScrollY);
    }
    const vpMeta = document.querySelector('meta[name="viewport"]');
    if (vpMeta && window.visualViewport && window.visualViewport.scale > 1.01) {
      vpMeta.setAttribute(
        'content',
        'width=device-width, initial-scale=1.0, maximum-scale=1.0, viewport-fit=cover'
      );
    }
  };

  const cleanup = () => {
    clearTimeout(lookTimer);
    clearTimeout(finishTimer);
    clearTimeout(hideBarTimer);
    if (dilutionRaf) {
      cancelAnimationFrame(dilutionRaf);
      dilutionRaf = 0;
    }
    document.removeEventListener('keydown', onKeyDown, true);
    document.removeEventListener('gesturestart', preventGesture, true);
    document.removeEventListener('gesturechange', preventGesture, true);
    document.removeEventListener('gestureend', preventGesture, true);
    document.removeEventListener('touchstart', preventMultiTouchZoom, true);
    document.removeEventListener('touchmove', preventMultiTouchZoom, true);
    overlay.removeEventListener('touchmove', preventOverlayScroll);
    document.documentElement.classList.remove('decharge-lock-scroll');
    document.body.classList.remove('decharge-lock-scroll');
    engine?.destroy();
    engine = null;
    restoreViewportScale();
  };

  const exitJourney = () => {
    cleanup();
    overlay.hidden = true;
    overlay.className = 'fullscreen-overlay';
    overlay.innerHTML = '';
    onExit?.();
  };

  const onKeyDown = (e) => {
    if (e.key === 'Escape') {
      e.stopPropagation();
      exitJourney();
    }
  };

  document.addEventListener('keydown', onKeyDown, true);
  document.addEventListener('gesturestart', preventGesture, { passive: false, capture: true });
  document.addEventListener('gesturechange', preventGesture, { passive: false, capture: true });
  document.addEventListener('gestureend', preventGesture, { passive: false, capture: true });
  document.addEventListener('touchstart', preventMultiTouchZoom, { passive: false, capture: true });
  document.addEventListener('touchmove', preventMultiTouchZoom, { passive: false, capture: true });
  overlay.addEventListener('touchmove', preventOverlayScroll, { passive: false });
  document.documentElement.classList.add('decharge-lock-scroll');
  document.body.classList.add('decharge-lock-scroll');

  overlay.hidden = false;
  overlay.className = 'fullscreen-overlay is-decharge-studio';
  overlay.innerHTML = `
    <div class="decharge-paper-wrap">
      <canvas id="dechargeCanvas" class="decharge-canvas" width="${canvasW}" height="${canvasH}" aria-label="Feuille libre — Décharge sans forme"></canvas>
      <p class="decharge-opening-prompt" id="dechargePrompt">Laisse aller ta main. Rien à représenter.</p>
    </div>

    <div class="decharge-floating-top">
      <button type="button" id="closeDechargeBtn" class="btn btn-ghost btn-sm decharge-pill-btn">Quitter</button>
      <button type="button" id="finishDechargeBtn" class="btn btn-primary btn-sm decharge-pill-btn decharge-finish-btn">Terminer</button>
    </div>

    <div class="decharge-color-dock" id="dechargeColorDock" role="radiogroup" aria-label="Couleurs">
      ${pigments
        .map(
          (p) => `
        <button
          type="button"
          class="decharge-swatch ${p.id === initialPigment.id ? 'is-selected' : ''}"
          data-decharge-color="${p.color}"
          data-decharge-label="${escapeHtml(p.label)}"
          aria-label="${escapeHtml(p.label)}"
          aria-checked="${p.id === initialPigment.id ? 'true' : 'false'}"
          role="radio"
          style="--swatch-hex:${p.color}"
        >
          <span class="studio-swatch-fill"></span>
        </button>
      `
        )
        .join('')}
    </div>
  `;

  const canvas = overlay.querySelector('#dechargeCanvas');
  const promptEl = overlay.querySelector('#dechargePrompt');

  engine = new DechargeStudioEngine(canvas, {
    color: initialPigment.color,
    onFirstMark: () => {
      promptEl?.classList.add('is-hidden');
    },
    onActivityChange: (isPainting) => {
      clearTimeout(hideBarTimer);
      if (isPainting) {
        overlay.classList.add('is-painting');
      } else {
        hideBarTimer = setTimeout(() => {
          overlay.classList.remove('is-painting');
        }, 160);
      }
    }
  });

  const canvasCoords = (e) => {
    const rect = canvas.getBoundingClientRect();
    return {
      x: ((e.clientX - rect.left) / Math.max(1, rect.width)) * canvasW,
      y: ((e.clientY - rect.top) / Math.max(1, rect.height)) * canvasH
    };
  };

  // Multi-touch pointer handlers + strict scroll/zoom lock
  canvas.addEventListener('touchstart', (e) => e.preventDefault(), { passive: false });
  canvas.addEventListener('touchmove', (e) => e.preventDefault(), { passive: false });

  canvas.addEventListener('pointerdown', (e) => {
    e.preventDefault();
    try {
      canvas.setPointerCapture?.(e.pointerId);
    } catch {}
    const pt = canvasCoords(e);
    engine?.pointerDown(e.pointerId, pt.x, pt.y);
  });

  canvas.addEventListener('pointermove', (e) => {
    if (!engine?.getActivePointerCount()) return;
    e.preventDefault();
    const pt = canvasCoords(e);
    engine.pointerMove(e.pointerId, pt.x, pt.y);
  });

  const onEnd = (e) => {
    engine?.pointerUp(e.pointerId);
  };
  canvas.addEventListener('pointerup', onEnd);
  canvas.addEventListener('pointercancel', onEnd);
  canvas.addEventListener('lostpointercapture', onEnd);

  // Discreet 8-color swatch bar
  overlay.querySelectorAll('[data-decharge-color]').forEach((btn) => {
    btn.addEventListener('click', () => {
      engine?.setColor(btn.dataset.dechargeColor);
      overlay.querySelectorAll('[data-decharge-color]').forEach((b) => {
        const sel = b === btn;
        b.classList.toggle('is-selected', sel);
        b.setAttribute('aria-checked', String(sel));
      });
    });
  });

  overlay.querySelector('#closeDechargeBtn')?.addEventListener('click', exitJourney);

  // Step 3 & 4: Regarder (silent pause -> optional note -> Garder / Laisser partir with 3s water dilution!)
  overlay.querySelector('#finishDechargeBtn')?.addEventListener('click', () => {
    const exported = engine.exportFinishedArtwork();
    engine.destroy();
    engine = null;
    enterDechargeLookStage(exported);
  });

  function enterDechargeLookStage(exported) {
    const { dataUrl, paperCanvas, pigmentCanvas, w, h } = exported;

    overlay.className = 'fullscreen-overlay is-practice-studio is-look-stage is-look-silent is-decharge-look';
    overlay.innerHTML = `
      <div class="look-topbar" id="lookTopbar" hidden>
        <button type="button" id="lookExitBtn" class="btn btn-ghost btn-sm studio-nav-btn">Quitter</button>
        <span class="look-moment-tag tabular">${escapeHtml(momentSubtitle)}</span>
        <span class="look-spacer" aria-hidden="true"></span>
      </div>

      <div class="look-artwork-stage" id="lookArtworkStage">
        <canvas id="dechargeLookCanvas" class="look-artwork-img is-decharge-artwork" width="${w}" height="${h}" style="aspect-ratio:${w}/${h}" aria-label="Décharge sans forme terminée"></canvas>
      </div>

      <div class="look-reflection-panel" id="lookReflectionPanel" hidden>
        <label class="look-question-label" for="lookNoteInput">Qu’est-ce que tu remarques ?</label>
        <textarea
          id="lookNoteInput"
          class="look-note-input"
          rows="2"
          maxlength="240"
          placeholder="Un mot, une forme, ou rien du tout (facultatif)"
        ></textarea>

        <div class="look-decision-row" id="lookDecisionRow">
          <button type="button" id="letGoBtn" class="btn btn-ghost btn-sm look-letgo-btn">Laisser partir</button>
          <button type="button" id="keepDrawingBtn" class="btn btn-primary btn-sm look-keep-btn">Garder</button>
        </div>

        <div class="look-confirm-box" id="lookConfirmBox" hidden>
          <p class="look-confirm-text">Laisser partir ce dessin ? Il ne sera pas conservé.</p>
          <div class="look-confirm-actions">
            <button type="button" id="cancelLetGoBtn" class="btn btn-ghost btn-sm">Revenir</button>
            <button type="button" id="confirmLetGoBtn" class="btn btn-secondary btn-sm look-confirm-delete-btn">Confirmer</button>
          </div>
        </div>
      </div>
    `;

    const lookCanvas = overlay.querySelector('#dechargeLookCanvas');
    const lctx = lookCanvas.getContext('2d');
    lctx.drawImage(paperCanvas, 0, 0);
    lctx.drawImage(pigmentCanvas, 0, 0);

    const topbar = overlay.querySelector('#lookTopbar');
    const panel = overlay.querySelector('#lookReflectionPanel');
    const decisionRow = overlay.querySelector('#lookDecisionRow');
    const confirmBox = overlay.querySelector('#lookConfirmBox');
    const noteInput = overlay.querySelector('#lookNoteInput');

    lookTimer = setTimeout(() => {
      overlay.classList.remove('is-look-silent');
      overlay.classList.add('is-look-ready');
      if (topbar) topbar.hidden = false;
      if (panel) panel.hidden = false;
    }, LOOK_PAUSE_MS);

    overlay.querySelector('#lookExitBtn')?.addEventListener('click', exitJourney);

    overlay.querySelector('#keepDrawingBtn')?.addEventListener('click', async () => {
      const note = noteInput ? noteInput.value.trim() : '';
      cleanup();
      overlay.hidden = true;
      overlay.className = 'fullscreen-overlay';
      overlay.innerHTML = '';
      await onKeepDrawing?.({
        practiceId: 'decharge',
        practiceTitle: 'Décharge sans forme',
        dataUrl,
        note,
        moment: selectedMoment
          ? {
              minuteOfDay: selectedMoment.minuteOfDay,
              emotionId: selectedMoment.emotionId,
              emotionLabel: selectedMoment.emotionLabel,
              emotionColor: selectedMoment.emotionColor,
              intensity: selectedMoment.intensity,
              intensityLabel: selectedMoment.intensityLabel
            }
          : null
      });
    });

    overlay.querySelector('#letGoBtn')?.addEventListener('click', () => {
      if (decisionRow) decisionRow.hidden = true;
      if (confirmBox) confirmBox.hidden = false;
    });

    overlay.querySelector('#cancelLetGoBtn')?.addEventListener('click', () => {
      if (confirmBox) confirmBox.hidden = true;
      if (decisionRow) decisionRow.hidden = false;
    });

    // « Laisser partir » : après confirmation, la peinture se dilue dans l'eau pendant 3 secondes, jusqu'au papier blanc!
    overlay.querySelector('#confirmLetGoBtn')?.addEventListener('click', () => {
      if (panel) panel.classList.add('is-fading-out');
      if (topbar) topbar.classList.add('is-fading-out');

      const reducedMotion = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
      const DURATION_MS = 3000;
      const startMs = performance.now();
      const dirs = [
        [1, 0], [-1, 0], [0, 1], [0, -1],
        [0.7, 0.7], [-0.7, 0.7], [0.7, -0.7], [-0.7, -0.7]
      ];

      const animateWaterDilution = (now) => {
        const t = Math.min(1, (now - startMs) / DURATION_MS);
        const eased = 1 - Math.pow(1 - t, 2.2);

        // Pure cotton paper stays calm and solid underneath
        lctx.clearRect(0, 0, w, h);
        lctx.globalAlpha = 1;
        lctx.globalCompositeOperation = 'source-over';
        lctx.drawImage(paperCanvas, 0, 0);

        // Paint progressively dilutes into flowing clear water until alpha reaches 0 at 3.0s
        const remainingAlpha = Math.max(0, 1 - Math.pow(t, 1.35));
        if (remainingAlpha > 0.004) {
          if (reducedMotion) {
            lctx.globalAlpha = remainingAlpha;
            lctx.drawImage(pigmentCanvas, 0, 0);
          } else {
            const scale = 1 + eased * 0.075;
            const spread = eased * 38;
            const ox = (w - w * scale) * 0.5;
            const oy = (h - h * scale) * 0.5;

            // Core pigment softening & expanding outward in water
            lctx.globalAlpha = remainingAlpha * 0.45;
            lctx.drawImage(pigmentCanvas, ox, oy, w * scale, h * scale);

            // Soft 8-way aqueous diffusion halo simulating water carrying pigment away
            lctx.globalAlpha = remainingAlpha * 0.14;
            for (const [dx, dy] of dirs) {
              lctx.drawImage(
                pigmentCanvas,
                ox + dx * spread,
                oy + dy * spread,
                w * scale,
                h * scale
              );
            }
          }
          lctx.globalAlpha = 1;
        }

        if (t < 1) {
          dilutionRaf = requestAnimationFrame(animateWaterDilution);
        } else {
          dilutionRaf = 0;
          // Pure white cotton paper holds for a calm beat before returning to Atelier
          lctx.clearRect(0, 0, w, h);
          lctx.drawImage(paperCanvas, 0, 0);
          finishTimer = setTimeout(exitJourney, 320);
        }
      };

      dilutionRaf = requestAnimationFrame(animateWaterDilution);
    });
  }
}

/**
 * Renders the local-only Galerie inside Miroir > Galerie (drawing + optional word + moment).
 */
export function renderGalerieSection(host, drawings, { onOpenDrawing, onGoAtelier }) {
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
        <h3 class="galerie-empty-title">Aucun dessin gardé</h3>
        <p class="galerie-empty-sub">Les dessins que tu choisis de garder dans l’Atelier intérieur restent rangés ici, sur ce téléphone uniquement.</p>
        <button type="button" id="goAtelierFromEmptyBtn" class="btn btn-secondary btn-sm">Ouvrir l’Atelier intérieur</button>
      </section>
    `;
    host.querySelector('#goAtelierFromEmptyBtn')?.addEventListener('click', onGoAtelier);
    return;
  }

  host.innerHTML = `
    <p class="galerie-count-note tabular">${list.length} ${list.length === 1 ? 'dessin gardé' : 'dessins gardés'} sur cet appareil</p>
    <div class="galerie-grid">
      ${list
        .map((item) => {
          const momentText = item.moment ? formatMomentSummary(item.moment) : 'Partir de rien';
          const momentColor = item.moment?.emotionColor || '';
          const noteHtml = item.note
            ? `<span class="galerie-card-note">« ${escapeHtml(item.note)} »</span>`
            : '';
          return `
            <button type="button" class="galerie-card" data-drawing-id="${escapeHtml(item.id)}">
              <div class="galerie-thumb-frame">
                <img src="${item.dataUrl}" alt="${escapeHtml(item.practiceTitle)}" class="galerie-thumb-img" loading="lazy" />
              </div>
              <div class="galerie-card-meta">
                <span class="galerie-card-moment tabular">
                  ${momentColor ? `<span class="galerie-moment-dot" style="background:${momentColor}"></span>` : ''}
                  <span>${escapeHtml(momentText)}</span>
                </span>
                ${noteHtml}
                <span class="galerie-card-date tabular">${escapeHtml(formatDrawingDate(item.createdAtMs))}</span>
              </div>
            </button>
          `;
        })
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
 * Opens a saved drawing from the local Galerie in an unobstructed fullscreen viewer,
 * showing the artwork, the moment, and the optional word.
 */
export function openSavedDrawingViewer(drawing, { onDelete, showToast }) {
  const overlay = document.getElementById('fullscreenOverlay');
  if (!overlay || !drawing) return;

  const momentText = drawing.moment ? formatMomentSummary(drawing.moment) : 'Partir de rien';
  const momentColor = drawing.moment?.emotionColor || '';

  overlay.hidden = false;
  overlay.className = 'fullscreen-overlay is-gallery';
  overlay.innerHTML = `
    <div class="gallery-topbar">
      <div class="viewer-heading">
        <span class="gallery-title">${escapeHtml(drawing.practiceTitle || 'Mandala de l’instant')}</span>
        <span class="viewer-date tabular">${escapeHtml(formatDrawingDate(drawing.createdAtMs))}</span>
      </div>
      <div class="viewer-actions">
        <button type="button" id="downloadSavedDrawingBtn" class="btn btn-ghost btn-sm gallery-close-btn">PNG</button>
        <button type="button" id="deleteSavedDrawingBtn" class="btn btn-ghost btn-sm gallery-close-btn viewer-delete-btn">Supprimer</button>
        <button type="button" id="exitSavedViewerBtn" class="btn btn-secondary btn-sm gallery-close-btn">Fermer</button>
      </div>
    </div>
    <div class="gallery-stage">
      <img src="${drawing.dataUrl}" alt="${escapeHtml(drawing.practiceTitle || 'Mandala')}" class="gallery-canvas" />
    </div>
    <div class="viewer-meta-footer">
      <span class="viewer-moment-pill tabular">
        ${momentColor ? `<span class="galerie-moment-dot" style="background:${momentColor}"></span>` : ''}
        <span>${escapeHtml(momentText)}</span>
      </span>
      ${drawing.note ? `<p class="viewer-note-text">« ${escapeHtml(drawing.note)} »</p>` : ''}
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
    a.download = `risonatore-mandala-${drawing.shiftDateISO || 'local'}.png`;
    a.click();
    showToast?.('Dessin PNG téléchargé');
  });

  overlay.querySelector('#deleteSavedDrawingBtn')?.addEventListener('click', async () => {
    close();
    await onDelete?.(drawing.id);
  });
}
