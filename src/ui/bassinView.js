// ============================================================================
// RISONATORE — Vue Bassin Aquatique du Saint-Laurent
// Mode immersif plein écran méditatif ↔ Mode analytique (jauge 50–250 & courbe)
// ============================================================================

import { computePondState, computeShiftLoadCurves, ST_LAWRENCE_SPECIES } from '../viz/fluxEngine.js';
import { PondRenderer, WakeLockGuard, UnderwaterSoundscape } from '../viz/pondCanvas.js';
import { museumLabel, escapeHtml } from './icons.js';

let pondRenderer = null;
let fullscreenRenderer = null;
const wakeLock = new WakeLockGuard();
const soundscape = new UnderwaterSoundscape();

function formatMinHHMM(min) {
  if (!Number.isFinite(min)) return '-- h --';
  const h = Math.floor(min / 60);
  const m = min % 60;
  return `${h} h ${String(m).padStart(2, '0')}`;
}

function renderDualCurveSvg(points, currentMin) {
  if (!points || points.length === 0) return '';
  const W = 380;
  const H = 120;
  const padL = 24;
  const padR = 12;
  const padT = 12;
  const padB = 22;
  const innerW = W - padL - padR;
  const innerH = H - padT - padB;

  const minT = points[0].min;
  const maxT = points[points.length - 1].min;
  const spanT = Math.max(60, maxT - minT);

  const maxY = Math.max(50, ...points.map((p) => Math.max(p.master, p.real)));
  const xOf = (min) => padL + ((min - minT) / spanT) * innerW;
  const yOf = (val) => padT + innerH - (val / maxY) * innerH;

  const masterPath = points
    .map((p, i) => `${i === 0 ? 'M' : 'L'}${xOf(p.min).toFixed(1)},${yOf(p.master).toFixed(1)}`)
    .join(' ');
  const realPath = points
    .map((p, i) => `${i === 0 ? 'M' : 'L'}${xOf(p.min).toFixed(1)},${yOf(p.real).toFixed(1)}`)
    .join(' ');
  const realArea = `${realPath} L${xOf(points[points.length - 1].min).toFixed(1)},${(padT + innerH).toFixed(1)} L${xOf(points[0].min).toFixed(1)},${(padT + innerH).toFixed(1)} Z`;

  const nowX = Math.max(padL, Math.min(padL + innerW, xOf(currentMin)));
  const curPt = points.reduce((best, p) => (Math.abs(p.min - currentMin) < Math.abs(best.min - currentMin) ? p : best), points[0]);
  const nowY = yOf(curPt.real);
  const startHr = Math.ceil(minT / 60);
  const endHr = Math.floor(maxT / 60);
  const tickStep = endHr - startHr > 10 ? 3 : 2;
  const ticks = [];
  for (let hr = startHr; hr <= endHr; hr += tickStep) ticks.push(hr);
  if (ticks[ticks.length - 1] !== endHr) ticks.push(endHr);

  return `
    <svg viewBox="0 0 ${W} ${H}" class="chart-svg" role="img" aria-label="Courbe des entrées et sorties du musée de 9 h à 17 h">
      <line x1="${padL}" y1="${padT + innerH}" x2="${padL + innerW}" y2="${padT + innerH}" stroke="#D8D2C5" stroke-width="1"/>
      <line x1="${padL}" y1="${padT + innerH * 0.5}" x2="${padL + innerW}" y2="${padT + innerH * 0.5}" stroke="#E2DDD2" stroke-width="0.8" stroke-dasharray="3 3"/>
      <path d="${realArea}" fill="rgba(22, 92, 108, 0.14)"/>
      <path d="${masterPath}" fill="none" stroke="#9AA09B" stroke-width="1.4" stroke-dasharray="4 3"/>
      <path d="${realPath}" fill="none" stroke="#165C6C" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/>
      <line x1="${nowX.toFixed(1)}" y1="${padT}" x2="${nowX.toFixed(1)}" y2="${padT + innerH}" stroke="#165C6C" stroke-width="1.2" opacity="0.55"/>
      <circle cx="${nowX.toFixed(1)}" cy="${nowY.toFixed(1)}" r="4" fill="#FFFFFF" stroke="#165C6C" stroke-width="2"/>
      ${ticks
        .map(
          (hr) =>
            `<text x="${xOf(hr * 60).toFixed(1)}" y="${H - 5}" text-anchor="middle" font-size="9.5" fill="#525A55">${hr} h</text>`
        )
        .join('')}
    </svg>
  `;
}

export function stopBassinAnimation() {
  pondRenderer?.stop();
  fullscreenRenderer?.stop();
  soundscape.stop();
}

export function renderBassinView(container, state, { onOpenGroup, onToggleNightMode }) {
  const now = new Date();
  // Use true current local minute so groups validated at any hour (including evening tests) appear immediately!
  const realNowMin = now.getHours() * 60 + now.getMinutes();
  const sim = state.pondSim;
  const activeMin = sim.enabled ? sim.simMinute : realNowMin;

  const pondState = computePondState(state.groups, state.settings.activeMuseum, state.rules, activeMin, sim);
  const curves = computeShiftLoadCurves(state.groups, state.settings.activeMuseum, state.rules, sim);

  const gaugePct = Math.max(0, Math.min(100, Math.round((pondState.realVisitorsNow / 250) * 100)));
  const personWord = pondState.realVisitorsNow > 1 ? 'personnes' : 'personne';
  const groupWord = pondState.activeGroupCount > 1 ? 'groupes' : 'groupe';

  const statusText =
    pondState.activeGroupCount > 0
      ? `${pondState.temperature.label} · ${pondState.activeGroupCount} banc(s) en visite réelle`
      : pondState.approaching.length > 0
        ? `${pondState.approaching.length} groupe(s) en approche · En attente caisse`
        : 'Aucun passage enregistré · En attente caisse';

  container.innerHTML = `
    <div class="aquarium-stage ${state.settings.pondNightMode ? 'is-night' : ''}">
      <canvas id="pondCanvas" class="aquarium-canvas" aria-label="Aquarium vivant du Golfe du Saint-Laurent"></canvas>
      <div class="aquarium-top-bar">
        <span class="aquarium-pill">${escapeHtml(museumLabel(state.settings.activeMuseum))}${sim.enabled ? ' · Simulation' : ''}</span>
        <div class="aquarium-top-btns">
          <button type="button" id="toggleSoundPondBtn" class="aquarium-icon-btn" aria-pressed="${soundscape.playing}" title="Ambiance sous-marine">
            ${soundscape.playing ? 'Son actif' : 'Son'}
          </button>
          <button type="button" id="toggleNightPondBtn" class="aquarium-icon-btn" aria-pressed="${Boolean(state.settings.pondNightMode)}">
            ${state.settings.pondNightMode ? 'Jour' : 'Nuit'}
          </button>
          <button type="button" id="openPondStandbyBtn" class="aquarium-icon-btn is-primary" title="Plein écran méditatif" aria-label="Ouvrir en plein écran">
            Plein écran ⤢
          </button>
        </div>
      </div>
      <div id="fishInspectTag" class="fish-inspect-tag" hidden></div>
    </div>

    <section class="card aquarium-drawer">
      <div class="aquarium-drawer-head">
        <div>
          <div class="aquarium-big-count tabular">${pondState.realVisitorsNow} ${personWord}</div>
          <div class="aquarium-sub-count">${pondState.activeGroupCount} ${groupWord} · Master prévu : ${pondState.masterVisitorsNow}</div>
        </div>
        <div class="aquarium-time-col">
          <span class="aquarium-time tabular">${formatMinHHMM(activeMin)}</span>
          <span class="badge ${pondState.temperature.tone === 'alert' ? 'badge-alert' : pondState.temperature.tone === 'warn' ? 'badge-warn' : 'badge-ok'}">${escapeHtml(pondState.temperature.label)}</span>
        </div>
      </div>

      <div class="aquarium-status-pill">${escapeHtml(statusText)}</div>

      <div class="aquarium-gauge-wrap" aria-label="Jauge d’affluence de 50 à 250 personnes">
        <div class="aquarium-gauge-track">
          <div class="aquarium-gauge-fill" style="width:${gaugePct}%"></div>
        </div>
        <div class="aquarium-gauge-labels tabular">
          <span>0</span>
          <span>50</span>
          <span>150</span>
          <span>250</span>
        </div>
      </div>

      ${renderDualCurveSvg(curves, activeMin)}

      <div class="aquarium-flow-legend">
        <span>▲ Entrées imminentes : <strong>${pondState.enteringSoon}</strong></span>
        <span>▼ Sorties &lt; 15 min : <strong>${pondState.exitingSoon}</strong></span>
      </div>

      ${
        pondState.active.length > 0
          ? `<div class="group-meta-row" style="margin-top:10px">${pondState.active
              .map(
                (g) =>
                  `<button type="button" class="pond-group-pill" data-pond-group="${escapeHtml(g.id)}"><span class="pond-dot" style="background:${g.species?.bodyMid || g.color}"></span>${escapeHtml(g.name)} <strong>${g.count}</strong> · <span style="opacity:0.75">${escapeHtml(g.species?.name || '')}</span></button>`
              )
              .join('')}</div>`
          : ''
      }
    </section>

    <details class="card" style="margin-top:10px">
      <summary style="font-size:13px;font-weight:600;color:var(--color-secondary);cursor:pointer">
        Clé de lecture expert (Espèces du Saint-Laurent ↔ Catégories)
      </summary>
      <div class="species-legend-grid">
        ${Object.values(ST_LAWRENCE_SPECIES)
          .map(
            (sp) => `
              <div class="species-legend-item">
                <span class="pond-dot" style="background:${sp.bodyMid}"></span>
                <span><strong>${escapeHtml(sp.name)}</strong> · ${escapeHtml(sp.role)}</span>
              </div>
            `
          )
          .join('')}
      </div>
    </details>

    <details class="card" style="margin-top:10px" ${sim.drawerOpen ? 'open' : ''}>
      <summary id="simDrawerSummary" style="font-size:13px;font-weight:600;color:var(--color-secondary);cursor:pointer">
        Simulation / Démo du quart ${sim.enabled ? `· ${formatMinHHMM(sim.simMinute)}` : '(tester les bancs maintenant)'}
      </summary>
      <div class="sim-controls">
        <div class="stepper-row">
          <div class="stepper-info">
            <span class="stepper-title">Activer la simulation sur le Master</span>
            <span class="stepper-hint">Fait nager les groupes prévus sans toucher à tes vraies données</span>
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

  const inspectEl = container.querySelector('#fishInspectTag');
  const canvas = container.querySelector('#pondCanvas');
  pondRenderer?.destroy();
  pondRenderer = new PondRenderer(canvas, {
    onSelectGroup: (g) => {
      if (!inspectEl) return;
      if (!g) {
        inspectEl.hidden = true;
        return;
      }
      inspectEl.innerHTML = `
        <strong>${escapeHtml(g.name)}</strong> · ${g.count} pers.
        <span>${escapeHtml(g.species?.name || '')} · ${formatMinHHMM(g.entryMin)} → ${formatMinHHMM(g.exitMin)}</span>
      `;
      inspectEl.hidden = false;
    }
  });
  pondRenderer.setState(pondState, { nightMode: Boolean(state.settings.pondNightMode) });
  if (state.activeTab === 'bassin') pondRenderer.start();

  container.querySelector('#toggleSoundPondBtn')?.addEventListener('click', (e) => {
    const on = soundscape.toggle();
    e.currentTarget.textContent = on ? 'Son actif' : 'Son';
    e.currentTarget.setAttribute('aria-pressed', String(on));
  });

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
    <div id="fsInspectTag" class="fish-inspect-tag" style="bottom:84px" hidden></div>
    <div id="fsHud" class="fullscreen-hud">
      <span>${escapeHtml(title)} · ${pondState.activeGroupCount} groupe(s) · ${pondState.realVisitorsNow} pers.</span>
      <div style="display:flex;gap:8px">
        <button type="button" id="fsSoundBtn" class="btn btn-secondary btn-sm">${soundscape.playing ? 'Couper son' : 'Son doux'}</button>
        <button type="button" id="exitFullscreenBtn" class="btn btn-secondary btn-sm">Quitter</button>
      </div>
    </div>
  `;

  const fsCanvas = overlay.querySelector('#fullscreenPondCanvas');
  const fsHud = overlay.querySelector('#fsHud');
  const fsInspect = overlay.querySelector('#fsInspectTag');
  let hudTimer = setTimeout(() => {
    if (fsHud) fsHud.style.opacity = '0';
  }, 3200);

  const revealHud = () => {
    if (!fsHud) return;
    fsHud.style.opacity = '1';
    clearTimeout(hudTimer);
    hudTimer = setTimeout(() => {
      if (fsHud) fsHud.style.opacity = '0';
    }, 3500);
  };

  fullscreenRenderer?.destroy();
  fullscreenRenderer = new PondRenderer(fsCanvas, {
    onSelectGroup: (g) => {
      revealHud();
      if (!fsInspect) return;
      if (!g) {
        fsInspect.hidden = true;
        return;
      }
      fsInspect.innerHTML = `
        <strong>${escapeHtml(g.name)}</strong> · ${g.count} pers.
        <span>${escapeHtml(g.species?.name || '')} · ${formatMinHHMM(g.entryMin)} → ${formatMinHHMM(g.exitMin)}</span>
      `;
      fsInspect.hidden = false;
    }
  });
  fullscreenRenderer.setState(pondState, { nightMode });
  fullscreenRenderer.start();
  wakeLock.acquire();

  overlay.querySelector('#fsSoundBtn')?.addEventListener('click', (e) => {
    e.stopPropagation();
    const on = soundscape.toggle();
    e.currentTarget.textContent = on ? 'Couper son' : 'Son doux';
    revealHud();
  });

  overlay.querySelector('#exitFullscreenBtn')?.addEventListener('click', (e) => {
    e.stopPropagation();
    clearTimeout(hudTimer);
    fullscreenRenderer?.destroy();
    fullscreenRenderer = null;
    wakeLock.release();
    overlay.hidden = true;
  });
}
