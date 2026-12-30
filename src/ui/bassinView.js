// ============================================================================
// RISONATORE — Vue Bassin 3D WebGL (Golfe du Saint-Laurent)
// Un vrai aquarium photoréaliste 3D connecté en direct à la calculatrice
// ============================================================================

import { computePondState, computeShiftLoadCurves, mapPondStateTo3D, ESPECES } from '../viz/fluxEngine.js';
import { creerBassin } from '../bassin3d/bassin.mjs';
import { WakeLockGuard, UnderwaterSoundscape } from '../viz/pondCanvas.js';
import { museumLabel, escapeHtml } from './icons.js';

const wakeLock = new WakeLockGuard();
const soundscape = new UnderwaterSoundscape();

let activeBassin = null;
let bassinInitPromise = null;
let isFullscreen = false;
let selectedFishId = null;
let latestPondState = null;
let latestCallbacks = null;
let latestContext = null;
let fsHudTimer = null;

function formatMinHHMM(min) {
  if (!Number.isFinite(min)) return '-- h --';
  const wrapped = ((Math.floor(min) % 1440) + 1440) % 1440;
  const h = Math.floor(wrapped / 60);
  const m = wrapped % 60;
  return `${h} h ${String(m).padStart(2, '0')}`;
}

function buildSmoothBezierPath(coords) {
  if (!coords || coords.length === 0) return '';
  if (coords.length === 1) return `M${coords[0][0].toFixed(1)},${coords[0][1].toFixed(1)}`;
  let d = `M${coords[0][0].toFixed(1)},${coords[0][1].toFixed(1)}`;
  for (let i = 0; i < coords.length - 1; i++) {
    const p0 = coords[Math.max(0, i - 1)];
    const p1 = coords[i];
    const p2 = coords[i + 1];
    const p3 = coords[Math.min(coords.length - 1, i + 2)];
    const cp1x = p1[0] + (p2[0] - p0[0]) / 6;
    const cp1y = p1[1] + (p2[1] - p0[1]) / 6;
    const cp2x = p2[0] - (p3[0] - p1[0]) / 6;
    const cp2y = p2[1] - (p3[1] - p1[1]) / 6;
    d += ` C${cp1x.toFixed(1)},${cp1y.toFixed(1)} ${cp2x.toFixed(1)},${cp2y.toFixed(1)} ${p2[0].toFixed(1)},${p2[1].toFixed(1)}`;
  }
  return d;
}

function renderDualCurveSvg(points, currentMin) {
  if (!points || points.length === 0) return '';
  const W = 380;
  const H = 122;
  const padL = 24;
  const padR = 12;
  const padT = 14;
  const padB = 22;
  const innerW = W - padL - padR;
  const innerH = H - padT - padB;
  const baseY = padT + innerH;

  const minT = points[0].min;
  const maxT = points[points.length - 1].min;
  const spanT = Math.max(60, maxT - minT);

  const maxY = Math.max(50, ...points.map((p) => Math.max(p.master, p.real)));
  const xOf = (min) => padL + ((min - minT) / spanT) * innerW;
  const yOf = (val) => padT + innerH - (val / maxY) * innerH;

  const masterCoords = points.map((p) => [xOf(p.min), yOf(p.master)]);
  const realCoords = points.map((p) => [xOf(p.min), yOf(p.real)]);
  // Secondary stratified liquid wave slightly softer beneath main ribbon
  const echoCoords = points.map((p) => [xOf(p.min), Math.min(baseY, yOf(p.real * 0.68))]);

  const masterPath = buildSmoothBezierPath(masterCoords);
  const realPath = buildSmoothBezierPath(realCoords);
  const echoPath = buildSmoothBezierPath(echoCoords);

  const firstX = xOf(points[0].min).toFixed(1);
  const lastX = xOf(points[points.length - 1].min).toFixed(1);
  const realArea = `${realPath} L${lastX},${baseY.toFixed(1)} L${firstX},${baseY.toFixed(1)} Z`;
  const echoArea = `${echoPath} L${lastX},${baseY.toFixed(1)} L${firstX},${baseY.toFixed(1)} Z`;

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
    <svg viewBox="0 0 ${W} ${H}" class="chart-svg liquid-ribbon-svg" role="img" aria-label="Courbe liquide des entrées et sorties du musée">
      <defs>
        <linearGradient id="waterRibbonGrad" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stop-color="#1A889A" stop-opacity="0.34"/>
          <stop offset="65%" stop-color="#0D5E6D" stop-opacity="0.14"/>
          <stop offset="100%" stop-color="#0D4550" stop-opacity="0.02"/>
        </linearGradient>
        <linearGradient id="waterEchoGrad" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stop-color="#43B4C4" stop-opacity="0.22"/>
          <stop offset="100%" stop-color="#0D4550" stop-opacity="0.0"/>
        </linearGradient>
        <linearGradient id="waterStrokeGrad" x1="0" y1="0" x2="1" y2="0">
          <stop offset="0%" stop-color="#0D6C7A"/>
          <stop offset="50%" stop-color="#1B97A8"/>
          <stop offset="100%" stop-color="#0D5A68"/>
        </linearGradient>
      </defs>
      <line x1="${padL}" y1="${baseY}" x2="${padL + innerW}" y2="${baseY}" stroke="rgba(13, 69, 80, 0.16)" stroke-width="1"/>
      <line x1="${padL}" y1="${padT + innerH * 0.5}" x2="${padL + innerW}" y2="${padT + innerH * 0.5}" stroke="rgba(13, 69, 80, 0.09)" stroke-width="0.8" stroke-dasharray="3 3"/>
      <path d="${realArea}" fill="url(#waterRibbonGrad)"/>
      <path d="${echoArea}" fill="url(#waterEchoGrad)"/>
      <path d="${masterPath}" fill="none" stroke="rgba(13, 69, 80, 0.34)" stroke-width="1.35" stroke-dasharray="4 3"/>
      <path d="${realPath}" fill="none" stroke="url(#waterStrokeGrad)" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/>
      <line x1="${nowX.toFixed(1)}" y1="${padT}" x2="${nowX.toFixed(1)}" y2="${baseY}" stroke="#167B8C" stroke-width="1.2" opacity="0.45"/>
      <circle cx="${nowX.toFixed(1)}" cy="${nowY.toFixed(1)}" r="7" fill="rgba(27, 151, 168, 0.18)"/>
      <circle cx="${nowX.toFixed(1)}" cy="${nowY.toFixed(1)}" r="3.8" fill="#FFFFFF" stroke="#0D6C7A" stroke-width="2"/>
      ${ticks
        .map(
          (hr) =>
            `<text x="${xOf(hr * 60).toFixed(1)}" y="${H - 5}" text-anchor="middle" font-size="9.5" fill="#3B5B63">${hr % 24} h</text>`
        )
        .join('')}
    </svg>
  `;
}

function syncSoundButtons() {
  const on = soundscape.playing;
  const normBtn = document.getElementById('toggleSoundPondBtn');
  if (normBtn) {
    normBtn.textContent = on ? 'Son actif' : 'Son';
    normBtn.setAttribute('aria-pressed', String(on));
  }
  const fsBtn = document.getElementById('fsSoundBtn');
  if (fsBtn) {
    fsBtn.textContent = on ? 'Couper son' : 'Son doux';
  }
}

export function isBassinFullscreen() {
  return isFullscreen;
}

export function exitBassinFullscreen() {
  if (isFullscreen) setFullscreen(false);
}

export function stopBassinAnimation() {
  activeBassin?.marche(false);
  if (isFullscreen) {
    setFullscreen(false);
  }
  soundscape.stop();
  syncSoundButtons();
}

function setFullscreen(next) {
  isFullscreen = Boolean(next);
  const stage = document.getElementById('aquarium3dStage');
  const fsExitBar = document.getElementById('aquariumFsExitBar');
  if (stage) {
    stage.classList.toggle('is-fullscreen', isFullscreen);
  }
  document.body.classList.toggle('bassin-fullscreen-active', isFullscreen);
  activeBassin?.plein(isFullscreen);

  if (isFullscreen) {
    wakeLock.acquire();
    if (fsExitBar) {
      fsExitBar.hidden = false;
      fsExitBar.classList.remove('is-faded');
      clearTimeout(fsHudTimer);
      fsHudTimer = setTimeout(() => fsExitBar.classList.add('is-faded'), 2600);
    }
  } else {
    wakeLock.release();
    clearTimeout(fsHudTimer);
    if (fsExitBar) fsExitBar.hidden = true;
  }
}

function syncSelectedGroupPills() {
  document.querySelectorAll('#aquariumDataHost [data-pond-group]').forEach((btn) => {
    btn.classList.toggle('is-selected', btn.dataset.pondGroup === selectedFishId);
  });
}

function boot3DEngineIfNeeded(container) {
  if (activeBassin || bassinInitPromise) return;
  const stage = container.querySelector('#aquarium3dStage');
  const canvas = container.querySelector('#aquarium3dCanvas');
  const etiquette = container.querySelector('#aquarium3dEtiquette');
  const loadingEl = container.querySelector('#aquarium3dLoading');
  if (!stage || !canvas || !etiquette) return;

  if (loadingEl) {
    loadingEl.hidden = false;
    loadingEl.innerHTML = `
      <div class="aquarium3d-loading-bar"><div id="aquarium3dProgress" style="width:8%"></div></div>
      <span>Préparation du bassin 3D du Saint-Laurent…</span>
    `;
  }

  bassinInitPromise = creerBassin({
    boite: stage,
    toile: canvas,
    etiquette,
    // Exact inline framing: stage is a standalone card with 18px bottom drawer overlap (0 in fullscreen)
    marges: () => ({ droite: 0, dessous: isFullscreen ? 0 : 18 }),
    toucher: (groupId) => {
      selectedFishId = groupId;
      activeBassin?.choisir(groupId);
      syncSelectedGroupPills();
      if (!groupId) {
        etiquette.dataset.rich = '';
        etiquette.hidden = true;
        return;
      }
      const match = latestPondState?.active?.find((g) => g.id === groupId);
      if (match) {
        etiquette.dataset.rich = '1';
        etiquette.innerHTML = `<strong>${escapeHtml(match.name)}</strong> · ${match.count} pers.<span>${formatMinHHMM(match.entryMin)} → ${formatMinHHMM(match.exitMin)}</span>`;
        etiquette.hidden = false;
      }
    },
    avance: (pct) => {
      const pEl = container.querySelector('#aquarium3dProgress');
      if (pEl) pEl.style.width = `${Math.round(pct * 100)}%`;
    },
    perdu: () => {
      const prev = activeBassin;
      activeBassin = null;
      bassinInitPromise = null;
      prev?.fermer();
      const oldCanvas = container.querySelector('#aquarium3dCanvas');
      if (oldCanvas) {
        const freshCanvas = document.createElement('canvas');
        freshCanvas.id = 'aquarium3dCanvas';
        freshCanvas.className = 'aquarium3d-canvas';
        freshCanvas.setAttribute('role', 'img');
        freshCanvas.setAttribute('aria-label', 'Aquarium 3D du Golfe du Saint-Laurent');
        oldCanvas.replaceWith(freshCanvas);
      }
      if (loadingEl) {
        loadingEl.hidden = false;
        loadingEl.innerHTML = `
          <span>Mémoire graphique libérée par le navigateur.</span>
          <button type="button" id="retry3dBassinBtn" class="aquarium-icon-btn is-primary">Relancer le bassin 3D</button>
        `;
        loadingEl.querySelector('#retry3dBassinBtn')?.addEventListener('click', () => boot3DEngineIfNeeded(container));
      }
    }
  })
    .then((instance) => {
      activeBassin = instance;
      bassinInitPromise = null;
      if (loadingEl) loadingEl.hidden = true;
      if (latestCallbacks?.syncNow) latestCallbacks.syncNow();
      return instance;
    })
    .catch((err) => {
      bassinInitPromise = null;
      if (loadingEl) {
        loadingEl.hidden = false;
        loadingEl.innerHTML = `
          <span style="text-align:center;padding:0 16px">${escapeHtml(err?.message || 'Bassin 3D temporairement indisponible.')}</span>
          <button type="button" id="retry3dBassinBtn" class="aquarium-icon-btn is-primary">Réessayer</button>
        `;
        loadingEl.querySelector('#retry3dBassinBtn')?.addEventListener('click', () => boot3DEngineIfNeeded(container));
      }
    });
}

function ensure3DStageMounted(container) {
  let stage = container.querySelector('#aquarium3dStage');
  if (stage) return stage;

  container.innerHTML = `
    <div id="aquarium3dStage" class="aquarium3d-stage">
      <canvas id="aquarium3dCanvas" class="aquarium3d-canvas" role="img" aria-label="Aquarium 3D du Golfe du Saint-Laurent"></canvas>
      <div id="aquarium3dLoading" class="aquarium3d-loading" hidden></div>
      <div id="aquarium3dEtiquette" class="fish-inspect-tag" hidden></div>

      <div class="aquarium-top-bar" id="aquariumNormalBar">
        <span class="aquarium-pill" id="aquariumMuseumPill">Biodôme</span>
        <div class="aquarium-top-btns">
          <button type="button" id="toggleSoundPondBtn" class="aquarium-icon-btn" aria-pressed="false">Son</button>
          <button type="button" id="openPondStandbyBtn" class="aquarium-icon-btn is-primary" aria-label="Plein écran méditatif">Plein écran ⤢</button>
        </div>
      </div>

      <div id="aquariumFsExitBar" class="aquarium-fs-bar" hidden>
        <button type="button" id="fsSoundBtn" class="aquarium-icon-btn">Son doux</button>
        <button type="button" id="fsExitBtn" class="aquarium-icon-btn is-primary">Quitter plein écran</button>
      </div>
    </div>

    <div id="aquariumDataHost"></div>

    <details class="card liquid-card" style="margin-top:10px">
      <summary style="font-size:13px;font-weight:600;color:var(--color-primary);cursor:pointer">
        Langage secret de l’aquarium (pour l’œil expert)
      </summary>
      <div class="species-legend-grid">
        <div class="species-legend-item"><span><strong>1 poisson ou banc</strong> = 1 groupe validé à la caisse (entre à la nage, s’éloigne à sa sortie)</span></div>
        <div class="species-legend-item"><span><strong>1 étoile de mer</strong> au fond = ~50 visiteurs · <strong>1 anémone rouge</strong> = ~250 visiteurs</span></div>
        <div class="species-legend-item"><span><strong>Scolaire :</strong> Harengs / Saumon · <strong>TO :</strong> Sébastes / Esturgeon · <strong>CDJ Ville :</strong> Raie · <strong>BP :</strong> Bar · <strong>Standard :</strong> Maquereaux / Morue</span></div>
      </div>
    </details>

    <details class="card liquid-card" id="simDrawerDetails" style="margin-top:10px">
      <summary id="simDrawerSummary" style="font-size:13px;font-weight:600;color:var(--color-primary);cursor:pointer">
        Simulation / Démo du quart (projeter les vagues du Master)
      </summary>
      <div class="sim-controls">
        <div class="stepper-row">
          <div class="stepper-info">
            <span class="stepper-title">Activer la simulation sur le Master</span>
            <span class="stepper-hint">Projette les groupes prévus sans modifier tes données réelles</span>
          </div>
          <button type="button" id="toggleSimEnabledBtn" class="toggle-pill">Inactif</button>
        </div>

        <label class="slider-field">
          <div class="group-card-top"><span>Heure du quart</span><strong id="simMinuteVal" class="tabular">11 h 25</strong></div>
          <input type="range" id="simMinuteRange" min="540" max="1020" step="5" value="685" />
        </label>

        <label class="slider-field">
          <div class="group-card-top"><span>Retard vague du matin (9 h – 11 h)</span><strong id="simDelayVal" class="tabular">+15 min</strong></div>
          <input type="range" id="simDelayRange" min="0" max="45" step="5" value="15" />
        </label>

        <label class="slider-field">
          <div class="group-card-top"><span>Écart d’effectif réel vs Master</span><strong id="simDeltaVal" class="tabular">0 %</strong></div>
          <input type="range" id="simDeltaRange" min="-30" max="40" step="5" value="0" />
        </label>
      </div>
    </details>
  `;

  stage = container.querySelector('#aquarium3dStage');

  stage.addEventListener('pointerup', () => {
    if (!isFullscreen) return;
    const fsBar = document.getElementById('aquariumFsExitBar');
    if (!fsBar) return;
    fsBar.classList.remove('is-faded');
    clearTimeout(fsHudTimer);
    fsHudTimer = setTimeout(() => fsBar.classList.add('is-faded'), 3200);
  });

  container.querySelector('#toggleSoundPondBtn')?.addEventListener('click', () => {
    soundscape.toggle();
    syncSoundButtons();
  });

  container.querySelector('#openPondStandbyBtn')?.addEventListener('click', () => {
    setFullscreen(true);
  });

  container.querySelector('#fsExitBtn')?.addEventListener('click', (e) => {
    e.stopPropagation();
    setFullscreen(false);
  });

  container.querySelector('#fsSoundBtn')?.addEventListener('click', (e) => {
    e.stopPropagation();
    soundscape.toggle();
    syncSoundButtons();
  });

  // Stable Simulation controls (never destroyed during pointer drag!)
  const refreshFromSim = () => {
    if (latestContext) {
      renderBassinView(latestContext.container, latestContext.state, latestContext.handlers);
    }
  };

  container.querySelector('#simDrawerDetails')?.addEventListener('toggle', (e) => {
    if (latestContext?.state?.pondSim) {
      latestContext.state.pondSim.drawerOpen = e.currentTarget.open;
    }
  });

  container.querySelector('#toggleSimEnabledBtn')?.addEventListener('click', () => {
    if (!latestContext) return;
    latestContext.state.pondSim.enabled = !latestContext.state.pondSim.enabled;
    refreshFromSim();
  });

  container.querySelector('#simMinuteRange')?.addEventListener('input', (e) => {
    if (!latestContext) return;
    latestContext.state.pondSim.enabled = true;
    latestContext.state.pondSim.simMinute = Number(e.target.value);
    refreshFromSim();
  });

  container.querySelector('#simDelayRange')?.addEventListener('input', (e) => {
    if (!latestContext) return;
    latestContext.state.pondSim.enabled = true;
    latestContext.state.pondSim.morningDelayMin = Number(e.target.value);
    refreshFromSim();
  });

  container.querySelector('#simDeltaRange')?.addEventListener('input', (e) => {
    if (!latestContext) return;
    latestContext.state.pondSim.enabled = true;
    latestContext.state.pondSim.headcountDeltaPct = Number(e.target.value);
    refreshFromSim();
  });

  return stage;
}

export function renderBassinView(container, state, handlers) {
  const { onOpenGroup } = handlers;
  latestContext = { container, state, handlers };
  ensure3DStageMounted(container);

  // Lazy-boot the 3D WebGL engine ONLY when the Bassin tab is actually visible (non-zero size!)
  if (state.activeTab === 'bassin') {
    boot3DEngineIfNeeded(container);
  }

  const now = new Date();
  const realNowMin = now.getHours() * 60 + now.getMinutes();
  const sim = state.pondSim;
  const activeMin = sim.enabled ? sim.simMinute : realNowMin;

  const pondState = computePondState(state.groups, state.settings.activeMuseum, state.rules, activeMin, sim);
  const curves = computeShiftLoadCurves(state.groups, state.settings.activeMuseum, state.rules, sim);
  const { list: list3D, code: code3D } = mapPondStateTo3D(pondState, state.shiftDateISO);
  latestPondState = pondState;

  const baseDayMs = new Date(`${state.shiftDateISO}T00:00:00`).getTime();
  const displayNowMs = sim.enabled ? baseDayMs + activeMin * 60000 : Date.now();

  const syncNow = () => {
    if (!activeBassin) return;
    activeBassin.montrer(list3D, code3D, displayNowMs);
    activeBassin.plein(isFullscreen);
    activeBassin.marche(state.activeTab === 'bassin');
  };
  latestCallbacks = { syncNow };
  syncNow();

  const pill = container.querySelector('#aquariumMuseumPill');
  if (pill) {
    pill.textContent = `${museumLabel(state.settings.activeMuseum)}${sim.enabled ? ' · Simulation' : ''}`;
  }

  // Sync stable Simulation readouts without touching the <input type="range"> DOM nodes
  const simBtn = container.querySelector('#toggleSimEnabledBtn');
  if (simBtn) {
    simBtn.classList.toggle('is-on', Boolean(sim.enabled));
    simBtn.textContent = sim.enabled ? 'Actif' : 'Inactif';
  }
  const simSum = container.querySelector('#simDrawerSummary');
  if (simSum) {
    simSum.textContent = `Simulation / Démo du quart ${sim.enabled ? `· ${formatMinHHMM(sim.simMinute)}` : '(projeter les vagues du Master)'}`;
  }
  const simMinVal = container.querySelector('#simMinuteVal');
  if (simMinVal) simMinVal.textContent = formatMinHHMM(sim.simMinute);
  const simDelayVal = container.querySelector('#simDelayVal');
  if (simDelayVal) simDelayVal.textContent = `+${sim.morningDelayMin} min`;
  const simDeltaVal = container.querySelector('#simDeltaVal');
  if (simDeltaVal) simDeltaVal.textContent = `${sim.headcountDeltaPct >= 0 ? `+${sim.headcountDeltaPct}` : sim.headcountDeltaPct} %`;

  const gaugePct = Math.max(0, Math.min(100, Math.round((pondState.realVisitorsNow / 250) * 100)));
  const personWord = pondState.realVisitorsNow > 1 ? 'personnes' : 'personne';
  const groupWord = pondState.activeGroupCount > 1 ? 'groupes' : 'groupe';
  const statusText =
    pondState.activeGroupCount > 0
      ? `${pondState.temperature.label} · ${pondState.activeGroupCount} groupe(s) en visite réelle`
      : pondState.approaching.length > 0
        ? `${pondState.approaching.length} groupe(s) en approche · En attente caisse`
        : 'Aucun passage enregistré · En attente caisse';

  const dataHost = container.querySelector('#aquariumDataHost');
  if (!dataHost) return;

  dataHost.innerHTML = `
    <section class="card liquid-drawer aquarium-drawer">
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

      <div class="aquarium-gauge-wrap" aria-label="Jauge d’affluence de 0 à 250 personnes">
        <div class="aquarium-gauge-track">
          <div class="aquarium-gauge-fill" style="width:${gaugePct}%"></div>
        </div>
        <div class="aquarium-gauge-labels tabular">
          <span>0</span>
          <span>50 (★)</span>
          <span>150</span>
          <span>250 (❀)</span>
        </div>
      </div>

      ${renderDualCurveSvg(curves, activeMin)}

      <div class="aquarium-flow-legend">
        <span>▲ Entrées imminentes : <strong>${pondState.enteringSoon}</strong></span>
        <span>▼ Sorties &lt; 15 min : <strong>${pondState.exitingSoon}</strong></span>
      </div>

      ${
        list3D.length > 0
          ? `<div class="group-meta-row" style="margin-top:10px">${list3D
              .map((g) => {
                const espName = ESPECES[g.esp]?.nom || g.esp;
                return `<button type="button" class="pond-group-pill ${selectedFishId === g.id ? 'is-selected' : ''}" data-pond-group="${escapeHtml(g.id)}"><strong>${escapeHtml(g.nom)}</strong> · ${g.n} <span style="opacity:0.75">(${escapeHtml(espName)})</span></button>`;
              })
              .join('')}</div>`
          : ''
      }
    </section>
  `;

  dataHost.querySelectorAll('[data-pond-group]').forEach((btn) => {
    btn.addEventListener('click', () => onOpenGroup(btn.dataset.pondGroup));
  });
}
