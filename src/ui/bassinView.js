// ============================================================================
// RISONATORE — Vue Bassin vivant (Analytique ↔ Plein Écran Veille + Simulation)
// ============================================================================

import { computePondState, computeShiftLoadCurves } from '../viz/fluxEngine.js';
import { PondRenderer, WakeLockGuard } from '../viz/pondCanvas.js';
import { museumLabel, escapeHtml } from './icons.js';

let pondRenderer = null;
let fullscreenRenderer = null;
const wakeLock = new WakeLockGuard();

function formatMinHHMM(min) {
  const h = Math.floor(min / 60);
  const m = min % 60;
  return `${h} h ${String(m).padStart(2, '0')}`;
}

function renderDualCurveSvg(points, currentMin) {
  if (!points || points.length === 0) return '';
  const W = 380;
  const H = 128;
  const padL = 26;
  const padR = 12;
  const padT = 14;
  const padB = 22;
  const innerW = W - padL - padR;
  const innerH = H - padT - padB;

  const maxY = Math.max(
    40,
    ...points.map((p) => Math.max(p.master, p.real))
  );

  const xOf = (min) => padL + ((min - 540) / 480) * innerW;
  const yOf = (val) => padT + innerH - (val / maxY) * innerH;

  const masterPath = points
    .map((p, i) => `${i === 0 ? 'M' : 'L'}${xOf(p.min).toFixed(1)},${yOf(p.master).toFixed(1)}`)
    .join(' ');
  const realPath = points
    .map((p, i) => `${i === 0 ? 'M' : 'L'}${xOf(p.min).toFixed(1)},${yOf(p.real).toFixed(1)}`)
    .join(' ');
  const realArea = `${realPath} L${xOf(points[points.length - 1].min).toFixed(1)},${(padT + innerH).toFixed(1)} L${xOf(points[0].min).toFixed(1)},${(padT + innerH).toFixed(1)} Z`;

  const nowX = Math.max(padL, Math.min(padL + innerW, xOf(currentMin)));
  const ticks = [9, 11, 13, 15, 17];

  return `
    <svg viewBox="0 0 ${W} ${H}" class="chart-svg" role="img" aria-label="Courbe du quart Master théorique contre Réel caisse">
      <line x1="${padL}" y1="${padT + innerH}" x2="${padL + innerW}" y2="${padT + innerH}" stroke="#DDD5C6" stroke-width="1"/>
      <line x1="${padL}" y1="${padT + innerH * 0.5}" x2="${padL + innerW}" y2="${padT + innerH * 0.5}" stroke="#DDD5C6" stroke-width="0.7" stroke-dasharray="3 3"/>
      <text x="${padL - 4}" y="${padT + 4}" text-anchor="end" font-size="9" fill="#525A55">${maxY}</text>
      <text x="${padL - 4}" y="${padT + innerH + 3}" text-anchor="end" font-size="9" fill="#525A55">0</text>
      <path d="${realArea}" fill="rgba(31, 78, 61, 0.12)"/>
      <path d="${masterPath}" fill="none" stroke="#8C867A" stroke-width="1.6" stroke-dasharray="4 3"/>
      <path d="${realPath}" fill="none" stroke="#1F4E3D" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/>
      <line x1="${nowX.toFixed(1)}" y1="${padT}" x2="${nowX.toFixed(1)}" y2="${padT + innerH}" stroke="#9A5B13" stroke-width="1.2" stroke-dasharray="2 2"/>
      ${ticks
        .map(
          (hr) =>
            `<text x="${xOf(hr * 60).toFixed(1)}" y="${H - 5}" text-anchor="middle" font-size="9.5" fill="#525A55">${hr}h</text>`
        )
        .join('')}
    </svg>
  `;
}

export function stopBassinAnimation() {
  pondRenderer?.stop();
  fullscreenRenderer?.stop();
}

export function renderBassinView(container, state, { onOpenGroup, onToggleNightMode }) {
  const now = new Date();
  const realNowMin = Math.max(540, Math.min(1020, now.getHours() * 60 + now.getMinutes()));
  const sim = state.pondSim;
  const activeMin = sim.enabled ? sim.simMinute : realNowMin;

  const pondState = computePondState(state.groups, state.settings.activeMuseum, state.rules, activeMin, sim);
  const curves = computeShiftLoadCurves(state.groups, state.settings.activeMuseum, state.rules, sim);

  const tempBadgeClass =
    pondState.temperature.tone === 'alert'
      ? 'badge-alert'
      : pondState.temperature.tone === 'warn'
        ? 'badge-warn'
        : pondState.temperature.tone === 'primary'
          ? 'badge-primary'
          : 'badge-ok';

  container.innerHTML = `
    <div class="bassin-head">
      <div>
        <h2 class="sheet-title">${escapeHtml(museumLabel(state.settings.activeMuseum))} · Bassin vivant</h2>
        <span class="brand-sub">Pouls des groupes suivis · ${formatMinHHMM(activeMin)}${sim.enabled ? ' (Simulation)' : ''}</span>
      </div>
      <div class="bassin-head-btns">
        <button type="button" id="toggleNightPondBtn" class="btn btn-secondary btn-sm" aria-pressed="${Boolean(state.settings.pondNightMode)}">
          ${state.settings.pondNightMode ? 'Papier' : 'Nuit OLED'}
        </button>
        <button type="button" id="openPondStandbyBtn" class="btn btn-primary btn-sm">Veille</button>
      </div>
    </div>

    <div class="kpi-grid-2x2">
      <div class="kpi-card" style="cursor:default">
        <span class="kpi-label">Groupes actifs</span>
        <span class="kpi-value">${pondState.activeGroupCount}</span>
        <span class="kpi-sub">${pondState.approaching.length} en approche</span>
      </div>
      <div class="kpi-card" style="cursor:default">
        <span class="kpi-label">Visiteurs suivis</span>
        <span class="kpi-value">${pondState.realVisitorsNow} <span style="font-size:14px;font-weight:500;color:var(--color-text-secondary)">/ ${pondState.capacityRef}</span></span>
        <span class="kpi-sub">Master prévu : ${pondState.masterVisitorsNow}</span>
      </div>
      <div class="kpi-card" style="cursor:default">
        <span class="kpi-label">Température</span>
        <span style="padding-top:4px"><span class="badge ${tempBadgeClass}">${escapeHtml(pondState.temperature.label)}</span></span>
        <span class="kpi-sub">${Math.round(pondState.loadRatio * 100)} % du repère</span>
      </div>
      <div class="kpi-card" style="cursor:default">
        <span class="kpi-label">Tendance 15 min</span>
        <span class="kpi-value" style="font-size:16px;padding-top:4px">+${pondState.enteringSoon} ent. · −${pondState.exitingSoon} sort.</span>
        <span class="kpi-sub">${pondState.exiting.length} en sortie</span>
      </div>
    </div>

    <div class="pond-canvas-wrap ${state.settings.pondNightMode ? 'is-night' : ''}">
      <canvas id="pondCanvas" class="pond-canvas" aria-label="Bassin vivant des groupes"></canvas>
    </div>

    <div class="pond-pills-block">
      ${
        pondState.active.length > 0
          ? `<div class="group-meta-row">${pondState.active
              .map(
                (g) =>
                  `<button type="button" class="pond-group-pill" data-pond-group="${escapeHtml(g.id)}"><span class="pond-dot" style="background:${g.color}"></span>${escapeHtml(g.name)} <strong>${g.count}</strong></button>`
              )
              .join('')}</div>`
          : `<p class="brand-sub" style="margin:0">Aucun banc confirmé à ${formatMinHHMM(activeMin)} — valide un groupe au Comptoir ou active la Simulation ci-dessous.</p>`
      }
      ${
        pondState.approaching.length > 0
          ? `<div class="group-meta-row" style="margin-top:6px"><span class="brand-sub">En approche (Master) :</span>${pondState.approaching
              .map(
                (g) =>
                  `<button type="button" class="pond-group-pill is-ghost" data-pond-group="${escapeHtml(g.id)}">${escapeHtml(g.name)} (${g.delayMin > 0 ? `+${g.delayMin} min` : `dans ${g.etaMin} min`})</button>`
              )
              .join('')}</div>`
          : ''
      }
    </div>

    <div class="card" style="margin-top:12px">
      <div class="group-card-top" style="margin-bottom:6px">
        <span class="section-label" style="margin:0">Courbe du quart · 9 h – 17 h</span>
        <div class="legend-inline">
          <span><i class="legend-dash"></i> Master</span>
          <span><i class="legend-solid"></i> Réel caisse</span>
        </div>
      </div>
      ${renderDualCurveSvg(curves, activeMin)}
    </div>

    <details class="card" style="margin-top:12px" ${sim.drawerOpen ? 'open' : ''}>
      <summary id="simDrawerSummary" style="font-size:13px;font-weight:600;color:var(--color-secondary);cursor:pointer">
        Simulation / Démo du quart ${sim.enabled ? `· ${formatMinHHMM(sim.simMinute)}` : '(replié en quart réel)'}
      </summary>
      <div class="sim-controls">
        <div class="stepper-row">
          <div class="stepper-info">
            <span class="stepper-title">Activer la simulation sur le Master</span>
            <span class="stepper-hint">Projette les collisions de vagues sans modifier tes données réelles</span>
          </div>
          <button type="button" id="toggleSimEnabledBtn" class="toggle-pill ${sim.enabled ? 'is-on' : ''}">${sim.enabled ? 'Actif' : 'Inactif'}</button>
        </div>

        <label class="slider-field">
          <div class="group-card-top"><span>Heure du quart</span><strong class="tabular">${formatMinHHMM(sim.simMinute)}</strong></div>
          <input type="range" id="simMinuteRange" min="540" max="1020" step="5" value="${sim.simMinute}" />
        </label>

        <label class="slider-field">
          <div class="group-card-top"><span>Retard vague du matin (9 h – 11 h)</span><strong class="tabular">+${sim.morningDelayMin} min</strong></div>
          <input type="range" id="simDelayRange" min="0" max="45" step="5" value="${sim.morningDelayMin}" />
        </label>

        <label class="slider-field">
          <div class="group-card-top"><span>Écart d’effectif réel vs Master</span><strong class="tabular">${sim.headcountDeltaPct >= 0 ? `+${sim.headcountDeltaPct}` : sim.headcountDeltaPct} %</strong></div>
          <input type="range" id="simDeltaRange" min="-30" max="40" step="5" value="${sim.headcountDeltaPct}" />
        </label>
      </div>
    </details>
  `;

  // Mount / restart 30 FPS Canvas
  const canvas = container.querySelector('#pondCanvas');
  pondRenderer?.destroy();
  pondRenderer = new PondRenderer(canvas);
  pondRenderer.setState(pondState, { nightMode: Boolean(state.settings.pondNightMode) });
  if (state.activeTab === 'bassin') pondRenderer.start();

  // Bind controls
  container.querySelector('#toggleNightPondBtn')?.addEventListener('click', onToggleNightMode);
  container.querySelector('#openPondStandbyBtn')?.addEventListener('click', () =>
    openAmbientStandby(pondState, state.settings.pondNightMode, museumLabel(state.settings.activeMuseum))
  );

  container.querySelectorAll('[data-pond-group]').forEach((btn) => {
    btn.addEventListener('click', () => onOpenGroup(btn.dataset.pondGroup));
  });

  container.querySelector('#simDrawerSummary')?.addEventListener('click', () => {
    sim.drawerOpen = !sim.drawerOpen;
  });

  container.querySelector('#toggleSimEnabledBtn')?.addEventListener('click', () => {
    sim.enabled = !sim.enabled;
    sim.drawerOpen = true;
    renderBassinView(container, state, { onOpenGroup, onToggleNightMode });
  });

  container.querySelector('#simMinuteRange')?.addEventListener('input', (e) => {
    sim.enabled = true;
    sim.drawerOpen = true;
    sim.simMinute = Number(e.target.value);
    renderBassinView(container, state, { onOpenGroup, onToggleNightMode });
  });

  container.querySelector('#simDelayRange')?.addEventListener('input', (e) => {
    sim.enabled = true;
    sim.drawerOpen = true;
    sim.morningDelayMin = Number(e.target.value);
    renderBassinView(container, state, { onOpenGroup, onToggleNightMode });
  });

  container.querySelector('#simDeltaRange')?.addEventListener('input', (e) => {
    sim.enabled = true;
    sim.drawerOpen = true;
    sim.headcountDeltaPct = Number(e.target.value);
    renderBassinView(container, state, { onOpenGroup, onToggleNightMode });
  });
}

function openAmbientStandby(pondState, nightMode, title) {
  const overlay = document.getElementById('fullscreenOverlay');
  if (!overlay) return;
  overlay.hidden = false;
  overlay.className = `fullscreen-overlay ${nightMode ? 'is-night' : ''}`;
  overlay.innerHTML = `
    <canvas id="fullscreenPondCanvas" class="fullscreen-canvas"></canvas>
    <div class="fullscreen-hud">
      <span>${escapeHtml(title)} · ${escapeHtml(pondState.temperature.label)} · ${pondState.realVisitorsNow} suivis</span>
      <button type="button" id="exitFullscreenBtn" class="btn btn-secondary btn-sm">Quitter veille</button>
    </div>
  `;

  const fsCanvas = overlay.querySelector('#fullscreenPondCanvas');
  fullscreenRenderer?.destroy();
  fullscreenRenderer = new PondRenderer(fsCanvas);
  fullscreenRenderer.setState(pondState, { nightMode: Boolean(nightMode) });
  fullscreenRenderer.start();
  wakeLock.enable();

  const close = () => {
    fullscreenRenderer?.destroy();
    fullscreenRenderer = null;
    wakeLock.disable();
    overlay.hidden = true;
    overlay.innerHTML = '';
  };

  overlay.querySelector('#exitFullscreenBtn')?.addEventListener('click', close);
  fsCanvas.addEventListener('click', close);
}
