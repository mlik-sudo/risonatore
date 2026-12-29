// ============================================================================
// RISONATORE — Vue Miroir Émotionnel (8 godets aquarelle, 0 émoji, 100 % privé)
// - Geste tactile sans conflit iOS Safari : tap court = légère, maintien/glisser
//   vers le haut = halo pigmentaire progressif (moyenne → forte)
// - Horodatage automatique sur Maintenant (rattrapage replié)
// - Toile Retina exportable PNG 1600×1040 (Frise du quart vs Composition libre)
// - Courbe émotionnelle superposée à la charge réelle des groupes du musée
// ============================================================================

import {
  EMOTION_PIGMENTS,
  EMOTION_TAGS,
  getEmotionMeta,
  computeEmotionSynthesis,
  computeShiftLoadCurves,
  buildDemoEmotionDrops
} from '../viz/fluxEngine.js';
import { renderWatercolorArtwork, exportArtworkPngDataUrl } from '../viz/mirrorCanvas.js';
import { escapeHtml } from './icons.js';

function fmtMin(m) {
  return `${Math.floor(m / 60)} h ${String(m % 60).padStart(2, '0')}`;
}

function renderCorrelatedChartSvg(drops, loadCurve) {
  const W = 380;
  const H = 136;
  const padL = 20;
  const padR = 14;
  const padT = 14;
  const padB = 22;
  const innerW = W - padL - padR;
  const innerH = H - padT - padB;
  const midY = padT + innerH * 0.5;

  const xOf = (min) => padL + Math.max(0, Math.min(1, (min - 540) / 480)) * innerW;

  // Gray museum group load mountain in background
  const maxLoad = Math.max(40, ...(loadCurve || []).map((p) => Math.max(p.real, p.master)));
  let loadArea = '';
  if (loadCurve && loadCurve.length > 0) {
    const pts = loadCurve
      .map((p, i) => {
        const val = p.real > 0 ? p.real : p.master;
        const y = padT + innerH - (val / maxLoad) * innerH * 0.85;
        return `${i === 0 ? 'M' : 'L'}${xOf(p.min).toFixed(1)},${y.toFixed(1)}`;
      })
      .join(' ');
    loadArea = `${pts} L${xOf(loadCurve[loadCurve.length - 1].min).toFixed(1)},${(padT + innerH).toFixed(1)} L${xOf(loadCurve[0].min).toFixed(1)},${(padT + innerH).toFixed(1)} Z`;
  }

  // Emotion valence spline & colored pigment dots
  const sorted = [...(drops || [])].sort((a, b) => a.minuteOfDay - b.minuteOfDay);
  const yValence = (drop) => {
    const meta = getEmotionMeta(drop.emotionId);
    const v = meta.valence * (0.72 + (drop.intensity || 1) * 0.16); // roughly -3.6 .. +3.4
    const normV = Math.max(-1, Math.min(1, v / 3.6));
    return midY - normV * (innerH * 0.44);
  };

  let linePath = '';
  if (sorted.length > 1) {
    linePath = sorted
      .map((d, i) => `${i === 0 ? 'M' : 'L'}${xOf(d.minuteOfDay).toFixed(1)},${yValence(d).toFixed(1)}`)
      .join(' ');
  }

  const dots = sorted
    .map((d) => {
      const meta = getEmotionMeta(d.emotionId);
      const r = 3.2 + (d.intensity || 1) * 1.1;
      return `<circle cx="${xOf(d.minuteOfDay).toFixed(1)}" cy="${yValence(d).toFixed(1)}" r="${r.toFixed(1)}" fill="${meta.color}" stroke="#FBF9F4" stroke-width="1.3"/>`;
    })
    .join('');

  const ticks = [9, 11, 13, 15, 17];

  return `
    <svg viewBox="0 0 ${W} ${H}" class="chart-svg" role="img" aria-label="Progression horaire des émotions superposée à la charge groupes du musée">
      ${loadArea ? `<path d="${loadArea}" fill="rgba(82, 90, 85, 0.12)" stroke="rgba(82, 90, 85, 0.22)" stroke-width="0.9"/>` : ''}
      <line x1="${padL}" y1="${midY.toFixed(1)}" x2="${padL + innerW}" y2="${midY.toFixed(1)}" stroke="#CFC7B8" stroke-width="1" stroke-dasharray="3 3"/>
      <text x="${padL - 5}" y="${padT + 8}" text-anchor="end" font-size="10" fill="#525A55">+</text>
      <text x="${padL - 5}" y="${padT + innerH - 2}" text-anchor="end" font-size="11" fill="#525A55">−</text>
      ${linePath ? `<path d="${linePath}" fill="none" stroke="#4D544F" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round"/>` : ''}
      ${dots}
      ${ticks
        .map(
          (hr) =>
            `<text x="${xOf(hr * 60).toFixed(1)}" y="${H - 5}" text-anchor="middle" font-size="9.5" fill="#525A55">${hr}h</text>`
        )
        .join('')}
    </svg>
  `;
}

export function renderMiroirView(container, state, { onAddDrop, onDeleteLast, onClearDrops, onLoadDemoDrops, showToast }) {
  const drops = state.emotionDrops || [];
  const loadCurve = computeShiftLoadCurves(state.groups, state.settings.activeMuseum, state.rules, state.pondSim);
  const synth = computeEmotionSynthesis(drops, loadCurve);

  const openPigments = EMOTION_PIGMENTS.filter((p) => p.pole === 'open');
  const heavyPigments = EMOTION_PIGMENTS.filter((p) => p.pole === 'heavy');
  const layout = state.mirrorLayout || 'frise';

  container.innerHTML = `
    <div style="margin-bottom:12px">
      <h2 class="sheet-title">Miroir Émotionnel</h2>
      <span class="brand-sub">Strictement privé en local · jamais inclus dans les exports opérationnels</span>
    </div>

    <!-- TOILE AQUARELLE GÉNÉRATIVE -->
    <div class="card" style="padding:12px">
      <div class="artwork-wrap">
        <canvas id="mirrorCanvas" class="artwork-canvas" width="960" height="624" aria-label="Toile aquarelle générative du quart"></canvas>
      </div>
      ${
        layout === 'frise'
          ? `<div class="frise-axis"><span>9 h</span><span>11 h</span><span>13 h</span><span>15 h</span><span>17 h</span></div>`
          : ''
      }
      <div class="artwork-toolbar">
        <button type="button" id="toggleMirrorLayoutBtn" class="btn btn-secondary btn-sm">
          ${layout === 'frise' ? 'Frise 9h–17h' : 'Composition libre'}
        </button>
        <button type="button" id="mirrorGalleryBtn" class="btn btn-secondary btn-sm">Galerie</button>
        <button type="button" id="exportMirrorPngBtn" class="btn btn-secondary btn-sm">PNG HD</button>
        <button type="button" id="demoMirrorBtn" class="btn btn-ghost btn-sm">Démo</button>
      </div>
    </div>

    <!-- 8 GODETS DE PIGMENTS (GESTE TACTILE iOS-SAFE) -->
    <div class="card" style="margin-top:12px">
      <div class="group-card-top" style="margin-bottom:6px">
        <h3 class="section-label" style="margin:0">Godets de pigments · ${state.mirrorCustomMin !== null ? fmtMin(state.mirrorCustomMin) : 'Maintenant'}</h3>
        <button type="button" id="toggleRetroTimeBtn" class="chip" style="min-height:28px;padding:2px 10px;font-size:11px">
          ${state.mirrorShowRetroTime ? 'Fermer heure' : 'Rattraper'}
        </button>
      </div>
      <p class="brand-sub" style="margin:0 0 10px">Tap court : touche légère · Maintenir ou glisser vers le haut : moyenne à forte</p>

      ${
        state.mirrorShowRetroTime
          ? `
        <div class="retro-time-bar">
          <button type="button" class="btn btn-secondary btn-sm" data-retro-shift="-15">−15m</button>
          <strong class="tabular">${fmtMin(state.mirrorCustomMin ?? currentMinuteOfDay())}</strong>
          <button type="button" class="btn btn-secondary btn-sm" data-retro-shift="15">+15m</button>
          <button type="button" class="btn btn-ghost btn-sm" id="resetRetroNowBtn">Maintenant</button>
        </div>
      `
          : ''
      }

      <div class="pole-label">Pôle lumineux · Ouvert</div>
      <div class="pigment-grid">
        ${openPigments.map(renderPigmentButton).join('')}
      </div>

      <div class="pole-label" style="margin-top:14px">Pôle lourd · Tendu</div>
      <div class="pigment-grid">
        ${heavyPigments.map(renderPigmentButton).join('')}
      </div>

      <div style="margin-top:14px">
        <span class="section-label">Contexte facultatif</span>
        <div class="filter-strip" style="margin-top:4px">
          ${EMOTION_TAGS.map(
            (t) =>
              `<button type="button" class="chip ${state.mirrorSelectedTag === t ? 'is-active' : ''}" data-mirror-tag="${escapeHtml(t)}">${escapeHtml(t)}</button>`
          ).join('')}
        </div>
      </div>
    </div>

    <!-- SYNTHÈSE STATISTIQUE CORRÉLÉE -->
    <div class="kpi-grid-2x2" style="margin-top:12px">
      <div class="kpi-card" style="cursor:default">
        <span class="kpi-label">Équilibre</span>
        <span class="kpi-value" style="font-size:18px">${synth.openPct} % / ${synth.heavyPct} %</span>
        <div class="balance-bar">
          <span style="width:${synth.openPct}%;background:var(--pigment-fluidite)"></span>
          <span style="width:${synth.heavyPct}%;background:var(--pigment-stress)"></span>
        </div>
      </div>
      <div class="kpi-card" style="cursor:default">
        <span class="kpi-label">Dominante</span>
        <span class="kpi-value" style="font-size:17px">${synth.dominant ? escapeHtml(synth.dominant.label) : '—'}</span>
        <span class="kpi-sub">${synth.dominantCount ? `${synth.dominantCount} mention(s)` : 'En attente'}</span>
      </div>
      <div class="kpi-card" style="cursor:default">
        <span class="kpi-label">Moments saisis</span>
        <span class="kpi-value">${synth.count}</span>
        <span class="kpi-sub">${escapeHtml(synth.timeSpanLabel)}</span>
      </div>
      <div class="kpi-card" style="cursor:default">
        <span class="kpi-label">Volatilité</span>
        <span class="kpi-value" style="font-size:18px">${escapeHtml(synth.volatilityLabel)}</span>
        <span class="kpi-sub">Amplitude moy. ${synth.avgAmplitude}</span>
      </div>
    </div>

    <div class="card">
      <div class="group-card-top" style="margin-bottom:6px">
        <span class="section-label" style="margin:0">Progression horaire</span>
        <span class="brand-sub">Aire grise : charge groupes musée</span>
      </div>
      ${renderCorrelatedChartSvg(drops, loadCurve)}
    </div>

    <div class="card" style="margin-top:12px">
      <h3 class="section-label">Synthèse du quart</h3>
      <p style="margin:0;font-size:14px;line-height:1.5;color:var(--color-text)">
        ${escapeHtml(synth.summarySentences.join(' '))}
      </p>
    </div>

    <details class="card" style="margin-top:12px">
      <summary style="font-size:13px;font-weight:600;color:var(--color-secondary);cursor:pointer">
        Journal chronologique (${drops.length})
      </summary>
      <div style="display:flex;flex-direction:column;gap:8px;margin-top:10px">
        <div class="tool-row-2">
          <button type="button" id="deleteLastDropBtn" class="btn btn-secondary btn-sm" ${drops.length === 0 ? 'disabled' : ''}>Supprimer la dernière</button>
          <button type="button" id="clearMirrorDropsBtn" class="btn btn-ghost btn-sm" style="color:var(--status-alert)" ${drops.length === 0 ? 'disabled' : ''}>Toile vierge</button>
        </div>
        ${drops
          .slice()
          .reverse()
          .map((d) => {
            const m = getEmotionMeta(d.emotionId);
            return `
            <div class="gline">
              <div class="gline-left">
                <span class="pond-dot" style="background:${m.color}"></span>
                <span class="mono" style="font-size:12px">${fmtMin(d.minuteOfDay)}</span>
                <span>${escapeHtml(m.label)}</span>
              </div>
              <div class="gline-tags">
                ${d.tag ? `<span class="badge badge-neutral">${escapeHtml(d.tag)}</span>` : ''}
                <span class="badge badge-neutral">${['', 'Légère', 'Moyenne', 'Forte'][d.intensity || 1]}</span>
              </div>
            </div>
          `;
          })
          .join('')}
      </div>
    </details>
  `;

  // Render watercolor artwork immediately
  const canvas = container.querySelector('#mirrorCanvas');
  renderWatercolorArtwork(canvas, drops, { layout });

  // Bind pigment wells with iOS-safe tactile intensity (tap court / press-hold / swipe-up)
  container.querySelectorAll('[data-pigment-id]').forEach((btn) => {
    let startTs = 0;
    let startY = 0;
    let haloTimer = null;
    let active = false;

    const resetVisual = () => {
      active = false;
      clearInterval(haloTimer);
      btn.style.removeProperty('--halo-scale');
      btn.classList.remove('is-pressing');
    };

    const computeIntensity = (nowTs, curY) => {
      const heldMs = nowTs - startTs;
      const dragUp = Math.max(0, startY - curY);
      if (heldMs >= 520 || dragUp >= 32) return 3;
      if (heldMs >= 210 || dragUp >= 14) return 2;
      return 1;
    };

    btn.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      active = true;
      startTs = performance.now();
      startY = e.clientY;
      btn.setPointerCapture?.(e.pointerId);
      btn.classList.add('is-pressing');
      haloTimer = setInterval(() => {
        if (!active) return;
        const lvl = computeIntensity(performance.now(), startY);
        btn.style.setProperty('--halo-scale', String(1 + lvl * 0.14));
      }, 60);
    });

    btn.addEventListener('pointermove', (e) => {
      if (!active) return;
      const lvl = computeIntensity(performance.now(), e.clientY);
      btn.style.setProperty('--halo-scale', String(1 + lvl * 0.14));
    });

    btn.addEventListener('pointerup', (e) => {
      if (!active) return;
      const intensity = computeIntensity(performance.now(), e.clientY);
      resetVisual();
      const minuteOfDay = state.mirrorCustomMin ?? currentMinuteOfDay();
      onAddDrop({
        emotionId: btn.dataset.pigmentId,
        intensity,
        minuteOfDay,
        tag: state.mirrorSelectedTag || null
      });
    });

    btn.addEventListener('pointercancel', resetVisual);

    // Keyboard accessibility fallback
    btn.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        onAddDrop({
          emotionId: btn.dataset.pigmentId,
          intensity: 1,
          minuteOfDay: state.mirrorCustomMin ?? currentMinuteOfDay(),
          tag: state.mirrorSelectedTag || null
        });
      }
    });
  });

  // Bind toolbar & controls
  container.querySelector('#toggleMirrorLayoutBtn')?.addEventListener('click', () => {
    state.mirrorLayout = layout === 'frise' ? 'libre' : 'frise';
    renderMiroirView(container, state, { onAddDrop, onDeleteLast, onClearDrops, onLoadDemoDrops, showToast });
  });

  container.querySelector('#exportMirrorPngBtn')?.addEventListener('click', () => {
    const url = exportArtworkPngDataUrl(drops, { layout });
    const a = document.createElement('a');
    a.href = url;
    a.download = `risonatore-miroir-${state.shiftDateISO}.png`;
    a.click();
    showToast('Toile PNG haute définition (1600×1040) exportée');
  });

  container.querySelector('#mirrorGalleryBtn')?.addEventListener('click', () => {
    openMirrorGallery(drops, layout);
  });

  container.querySelector('#demoMirrorBtn')?.addEventListener('click', () => {
    onLoadDemoDrops(buildDemoEmotionDrops(state.shiftDateISO));
  });

  container.querySelector('#toggleRetroTimeBtn')?.addEventListener('click', () => {
    state.mirrorShowRetroTime = !state.mirrorShowRetroTime;
    if (state.mirrorShowRetroTime && state.mirrorCustomMin === null) {
      state.mirrorCustomMin = currentMinuteOfDay();
    }
    renderMiroirView(container, state, { onAddDrop, onDeleteLast, onClearDrops, onLoadDemoDrops, showToast });
  });

  container.querySelectorAll('[data-retro-shift]').forEach((b) => {
    b.addEventListener('click', () => {
      const base = state.mirrorCustomMin ?? currentMinuteOfDay();
      state.mirrorCustomMin = Math.max(540, Math.min(1080, base + Number(b.dataset.retroShift)));
      renderMiroirView(container, state, { onAddDrop, onDeleteLast, onClearDrops, onLoadDemoDrops, showToast });
    });
  });

  container.querySelector('#resetRetroNowBtn')?.addEventListener('click', () => {
    state.mirrorCustomMin = null;
    state.mirrorShowRetroTime = false;
    renderMiroirView(container, state, { onAddDrop, onDeleteLast, onClearDrops, onLoadDemoDrops, showToast });
  });

  container.querySelectorAll('[data-mirror-tag]').forEach((b) => {
    b.addEventListener('click', () => {
      const t = b.dataset.mirrorTag;
      state.mirrorSelectedTag = state.mirrorSelectedTag === t ? null : t;
      renderMiroirView(container, state, { onAddDrop, onDeleteLast, onClearDrops, onLoadDemoDrops, showToast });
    });
  });

  container.querySelector('#deleteLastDropBtn')?.addEventListener('click', onDeleteLast);
  container.querySelector('#clearMirrorDropsBtn')?.addEventListener('click', onClearDrops);
}

function renderPigmentButton(p) {
  return `
    <button type="button" class="pigment-btn" data-pigment-id="${p.id}" aria-label="${escapeHtml(p.label)}">
      <span class="pigment-well" style="--pigment-color:${p.color}">
        <span class="pigment-halo"></span>
        <span class="pigment-dot" style="background:${p.color}"></span>
      </span>
      <span class="pigment-name">${escapeHtml(p.label)}</span>
    </button>
  `;
}

function openMirrorGallery(drops, layout) {
  const overlay = document.getElementById('fullscreenOverlay');
  if (!overlay) return;
  overlay.hidden = false;
  overlay.className = 'fullscreen-overlay is-gallery';
  overlay.innerHTML = `
    <canvas id="galleryCanvas" width="1600" height="1040" class="gallery-canvas"></canvas>
    <div class="fullscreen-hud">
      <span>Miroir Émotionnel · Galerie</span>
      <button type="button" id="exitGalleryBtn" class="btn btn-secondary btn-sm">Fermer</button>
    </div>
  `;
  const c = overlay.querySelector('#galleryCanvas');
  renderWatercolorArtwork(c, drops, { layout });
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
