// ============================================================================
// RISONATORE — Vue Bassin 3D WebGL (Golfe du Saint-Laurent)
// Un vrai aquarium photoréaliste 3D connecté en direct à la calculatrice
// ============================================================================

import { computePondState, computeShiftLoadCurves, mapPondStateTo3D, ESPECES } from '../viz/fluxEngine.js';
import { creerBassin } from '../bassin3d/bassin.mjs';
import { WakeLockGuard, UnderwaterSoundscape } from '../viz/pondCanvas.js';
import { WaterCausticLayer } from '../viz/causticDrawer.js';
import { museumLabel, escapeHtml } from './icons.js';

const wakeLock = new WakeLockGuard();
const soundscape = new UnderwaterSoundscape();

let activeBassin = null;
let causticLayer = null;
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

function buildSmoothBezierPath(coords, minY, maxY) {
  if (!coords || coords.length === 0) return '';
  if (coords.length === 1) return `M${coords[0][0].toFixed(1)},${coords[0][1].toFixed(1)}`;
  const n = coords.length;
  const dx = [];
  const slopes = [];
  for (let i = 0; i < n - 1; i++) {
    const h = Math.max(0.001, coords[i + 1][0] - coords[i][0]);
    dx.push(h);
    slopes.push((coords[i + 1][1] - coords[i][1]) / h);
  }
  // Fritsch-Carlson monotone tangents: zero overshoot or dips on flat plateaus
  const tangents = new Array(n).fill(0);
  tangents[0] = slopes[0];
  tangents[n - 1] = slopes[n - 2];
  for (let i = 1; i < n - 1; i++) {
    if (slopes[i - 1] * slopes[i] <= 0) {
      tangents[i] = 0;
    } else {
      const w1 = 2 * dx[i] + dx[i - 1];
      const w2 = dx[i] + 2 * dx[i - 1];
      tangents[i] = (w1 + w2) / (w1 / slopes[i - 1] + w2 / slopes[i]);
    }
  }
  const clampY = (y) => Math.max(minY, Math.min(maxY, y));
  let d = `M${coords[0][0].toFixed(1)},${coords[0][1].toFixed(1)}`;
  for (let i = 0; i < n - 1; i++) {
    const [x1, y1] = coords[i];
    const [x2, y2] = coords[i + 1];
    const h3 = dx[i] / 3;
    const cp1x = x1 + h3;
    const cp1y = clampY(y1 + tangents[i] * h3);
    const cp2x = x2 - h3;
    const cp2y = clampY(y2 - tangents[i + 1] * h3);
    d += ` C${cp1x.toFixed(1)},${cp1y.toFixed(1)} ${cp2x.toFixed(1)},${cp2y.toFixed(1)} ${x2.toFixed(1)},${y2.toFixed(1)}`;
  }
  return d;
}

function renderDualCurveSvg(points, currentMin) {
  if (!points || points.length === 0) return '';
  // Bound displayed timeline strictly to the active shift window (9 h – 17 h) to avoid isolated midnight spikes
  const SHIFT_START = 9 * 60;
  const SHIFT_END = 17 * 60;
  const shiftPoints = points.filter((p) => p.min >= SHIFT_START && p.min <= SHIFT_END);
  const activePoints = shiftPoints.length >= 2 ? shiftPoints : points;

  const W = 380;
  const H = 126;
  const padL = 26;
  const padR = 14;
  const padT = 24;
  const padB = 22;
  const innerW = W - padL - padR;
  const innerH = H - padT - padB;
  const baseY = padT + innerH;

  const minT = activePoints[0].min;
  const maxT = activePoints[activePoints.length - 1].min;
  const spanT = Math.max(60, maxT - minT);

  const rawMax = Math.max(50, ...activePoints.map((p) => Math.max(p.master, p.real)));
  const maxY = Math.ceil(rawMax / 25) * 25;
  const xOf = (min) => padL + ((min - minT) / spanT) * innerW;
  const yOf = (val) => padT + innerH - (val / maxY) * innerH;

  const masterCoords = activePoints.map((p) => [xOf(p.min), yOf(p.master)]);
  const realCoords = activePoints.map((p) => [xOf(p.min), yOf(p.real)]);
  const echoCoords = activePoints.map((p) => [xOf(p.min), Math.min(baseY, yOf(p.real * 0.65))]);

  const masterPath = buildSmoothBezierPath(masterCoords, padT, baseY);
  const realPath = buildSmoothBezierPath(realCoords, padT, baseY);
  const echoPath = buildSmoothBezierPath(echoCoords, padT, baseY);

  const firstX = xOf(activePoints[0].min).toFixed(1);
  const lastX = xOf(activePoints[activePoints.length - 1].min).toFixed(1);
  const realArea = `${realPath} L${lastX},${baseY.toFixed(1)} L${firstX},${baseY.toFixed(1)} Z`;
  const echoArea = `${echoPath} L${lastX},${baseY.toFixed(1)} L${firstX},${baseY.toFixed(1)} Z`;

  const inShiftWindow = currentMin >= minT && currentMin <= maxT;
  const clampedMin = Math.max(minT, Math.min(maxT, currentMin));
  const nowX = xOf(clampedMin);
  const curPt = activePoints.reduce(
    (best, p) => (Math.abs(p.min - clampedMin) < Math.abs(best.min - clampedMin) ? p : best),
    activePoints[0]
  );
  const nowY = yOf(curPt.real);

  const ticks = [9, 11, 13, 15, 17];

  return `
    <svg viewBox="0 0 ${W} ${H}" class="chart-svg liquid-ribbon-svg" role="img" aria-label="Courbe du quart de 9 h à 17 h">
      <defs>
        <linearGradient id="waterRibbonGrad" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stop-color="#1A889A" stop-opacity="0.28"/>
          <stop offset="72%" stop-color="#0D5E6D" stop-opacity="0.09"/>
          <stop offset="100%" stop-color="#0D4550" stop-opacity="0"/>
        </linearGradient>
        <linearGradient id="waterEchoGrad" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stop-color="#43B4C4" stop-opacity="0.16"/>
          <stop offset="100%" stop-color="#0D4550" stop-opacity="0"/>
        </linearGradient>
      </defs>
      <g class="chart-legend" font-size="9" font-weight="600" fill="#35565F">
        <line x1="${padL}" y1="10" x2="${padL + 12}" y2="10" stroke="rgba(13, 69, 80, 0.45)" stroke-width="1.3" stroke-dasharray="3 2"/>
        <text x="${padL + 16}" y="13">Prévu</text>
        <line class="curve-real" x1="${padL + 52}" y1="10" x2="${padL + 64}" y2="10" stroke="#157A8C" stroke-width="2" stroke-linecap="round"/>
        <text x="${padL + 68}" y="13">Réel</text>
        ${
          !inShiftWindow
            ? `<text x="${(padL + innerW).toFixed(1)}" y="13" text-anchor="end" opacity="0.88">Hors quart 9 h–17 h · actif ${formatMinHHMM(currentMin)}</text>`
            : ''
        }
      </g>
      <text x="${padL - 5}" y="${padT + 4}" text-anchor="end" font-size="8.5" fill="#35565F" opacity="0.78">${maxY}</text>
      <text x="${padL - 5}" y="${baseY + 2}" text-anchor="end" font-size="8.5" fill="#35565F" opacity="0.78">0</text>
      ${ticks
        .map(
          (hr) =>
            `<line x1="${xOf(hr * 60).toFixed(1)}" y1="${padT}" x2="${xOf(hr * 60).toFixed(1)}" y2="${baseY}" stroke="rgba(13, 69, 80, 0.08)" stroke-width="1"/>`
        )
        .join('')}
      <line x1="${padL}" y1="${baseY}" x2="${padL + innerW}" y2="${baseY}" stroke="rgba(13, 69, 80, 0.14)" stroke-width="1"/>
      <line x1="${padL}" y1="${padT + innerH * 0.5}" x2="${padL + innerW}" y2="${padT + innerH * 0.5}" stroke="rgba(13, 69, 80, 0.11)" stroke-width="0.8" stroke-dasharray="3 3"/>
      <path d="${realArea}" fill="url(#waterRibbonGrad)"/>
      <path d="${echoArea}" fill="url(#waterEchoGrad)"/>
      <path d="${masterPath}" fill="none" stroke="rgba(13, 69, 80, 0.34)" stroke-width="1.35" stroke-dasharray="3 3"/>
      <path class="curve-real" d="${realPath}" fill="none" stroke="#157A8C" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/>
      ${
        inShiftWindow
          ? `<circle cx="${nowX.toFixed(1)}" cy="${nowY.toFixed(1)}" r="6.5" fill="rgba(21, 122, 140, 0.20)"/>
             <circle cx="${nowX.toFixed(1)}" cy="${nowY.toFixed(1)}" r="3.6" fill="#FFFFFF" stroke="#157A8C" stroke-width="2"/>`
          : ''
      }
      ${ticks
        .map(
          (hr) =>
            `<text x="${xOf(hr * 60).toFixed(1)}" y="${H - 5}" text-anchor="middle" font-size="9.5" fill="#35565F">${hr} h</text>`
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
  causticLayer?.stop();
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
    causticLayer?.stop();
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
    if (latestContext?.state?.activeTab === 'bassin') {
      causticLayer?.start();
    }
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
    // Exact inline framing: 54px progressive water-mist fade overlap at bottom (0 in fullscreen)
    marges: () => ({ droite: 0, dessous: isFullscreen ? 0 : 54 }),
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
          <button type="button" id="toggleNightPondBtn" class="celestial-toggle" aria-pressed="false" aria-label="Basculer Jour et Nuit">
            <span class="celestial-track" aria-hidden="true">
              <span class="celestial-stars"><i></i><i></i><i></i></span>
              <span class="celestial-rays"></span>
              <span class="celestial-orb">
                <span class="celestial-crater"></span>
              </span>
            </span>
          </button>
          <button type="button" id="openPondStandbyBtn" class="aquarium-icon-btn is-primary" aria-label="Plein écran méditatif">Plein écran ⤢</button>
        </div>
      </div>

      <div id="aquariumFsExitBar" class="aquarium-fs-bar" hidden>
        <button type="button" id="fsSoundBtn" class="aquarium-icon-btn">Son doux</button>
        <button type="button" id="fsExitBtn" class="aquarium-icon-btn is-primary">Quitter plein écran</button>
      </div>
    </div>

    <div class="liquid-drawer-shell">
      <canvas id="aquariumCausticBg" class="drawer-caustic-canvas" width="420" height="620" aria-hidden="true"></canvas>
      <div id="aquariumDataHost"></div>

      <div class="bassin-disclosures">
      <details class="card liquid-card">
        <summary style="font-size:13px;font-weight:600;color:var(--color-primary);cursor:pointer">
          Langage secret de l’aquarium (pour l’œil expert)
        </summary>
        <div class="species-legend-grid">
          <div class="species-legend-item"><span><strong>1 poisson ou banc</strong> = 1 groupe validé à la caisse (entre à la nage, s’éloigne à sa sortie)</span></div>
          <div class="species-legend-item"><span><strong>1 étoile de mer</strong> au fond = ~50 visiteurs · <strong>1 anémone rouge</strong> = ~250 visiteurs</span></div>
          <div class="species-legend-item"><span><strong>Scolaire :</strong> Harengs / Saumon · <strong>TO :</strong> Sébastes / Esturgeon · <strong>CDJ Ville :</strong> Raie · <strong>BP :</strong> Bar · <strong>Standard :</strong> Maquereaux / Morue</span></div>
        </div>
      </details>

      <details class="card liquid-card" id="simDrawerDetails">
        <summary id="simDrawerSummary" style="font-size:13px;font-weight:600;color:var(--color-primary);cursor:pointer">
          Simulation / Démo du quart (projeter les vagues du Master)
        </summary>
        <div class="sim-controls">
          <div class="stepper-row">
            <div class="stepper-info">
              <span class="stepper-title">Activer la simulation sur le Master</span>
              <span class="stepper-hint">Projette les groupes prévus sans modifier tes données réelles</span>
            </div>
            <button type="button" id="toggleSimEnabledBtn" class="glass-orb-toggle" aria-pressed="false" aria-label="Activer la simulation sur le Master">
              <span class="glass-orb-track" aria-hidden="true">
                <span class="glass-orb-ripple"></span>
                <span class="glass-orb-knob"></span>
              </span>
            </button>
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
      </div>
    </div>
  `;

  stage = container.querySelector('#aquarium3dStage');
  const causticCanvas = container.querySelector('#aquariumCausticBg');
  if (causticCanvas) {
    causticLayer = new WaterCausticLayer(causticCanvas);
  }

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

  container.querySelector('#toggleNightPondBtn')?.addEventListener('click', () => {
    if (latestContext?.handlers?.onToggleNightMode) {
      latestContext.handlers.onToggleNightMode();
    }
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

  // Lazy-boot the 3D WebGL engine & live underwater caustics ONLY when Bassin is visible
  if (state.activeTab === 'bassin') {
    boot3DEngineIfNeeded(container);
    causticLayer?.setNight(Boolean(state.settings.pondNightMode));
    causticLayer?.start();
  } else {
    causticLayer?.stop();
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

  const nightOn = Boolean(state.settings.pondNightMode);
  container.classList.toggle('is-night-water', nightOn);
  causticLayer?.setNight(nightOn);
  const nightBtn = container.querySelector('#toggleNightPondBtn');
  if (nightBtn) {
    nightBtn.setAttribute('aria-pressed', String(nightOn));
    nightBtn.classList.toggle('is-night', nightOn);
  }

  const pill = container.querySelector('#aquariumMuseumPill');
  if (pill) {
    pill.textContent = museumLabel(state.settings.activeMuseum);
  }

  // Sync stable Simulation readouts without touching the <input type="range"> DOM nodes
  const simBtn = container.querySelector('#toggleSimEnabledBtn');
  if (simBtn) {
    simBtn.classList.toggle('is-on', Boolean(sim.enabled));
    simBtn.setAttribute('aria-pressed', String(Boolean(sim.enabled)));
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

  const displayTempLabel =
    pondState.temperature.tone === 'alert' || pondState.temperature.label === 'Surchauffe'
      ? 'Achalandé'
      : pondState.temperature.label;

  const tempPillClass =
    pondState.temperature.tone === 'alert'
      ? 'temp-pill is-busy'
      : pondState.temperature.tone === 'warn'
        ? 'temp-pill is-warn'
        : 'temp-pill is-ok';

  const activeColorById = new Map((pondState.active || []).map((g) => [g.id, g.color]));

  dataHost.innerHTML = `
    <section class="liquid-drawer aquarium-drawer">
      <div class="aquarium-drawer-head">
        <div>
          <div class="aquarium-big-count tabular">${pondState.realVisitorsNow} ${personWord}</div>
          <div class="aquarium-sub-count">${pondState.activeGroupCount} ${groupWord}</div>
        </div>
        <div class="aquarium-time-col">
          <span class="aquarium-time tabular">${formatMinHHMM(activeMin)}</span>
          <span class="${tempPillClass}">${escapeHtml(displayTempLabel)}</span>
        </div>
      </div>

      <div class="aquarium-gauge-wrap" aria-label="Jauge d’affluence de 0 à 250 personnes">
        <div class="aquarium-gauge-track">
          <div class="aquarium-gauge-fill" style="width:${gaugePct}%"></div>
        </div>
        <div class="aquarium-gauge-labels aquarium-gauge-ticks tabular">
          <span class="gauge-tick" style="left:0%">0</span>
          <span class="gauge-tick is-mid" style="left:20%">50</span>
          <span class="gauge-tick is-mid" style="left:60%">150</span>
          <span class="gauge-tick is-end" style="right:0">250</span>
        </div>
      </div>

      ${renderDualCurveSvg(curves, activeMin)}

      ${
        list3D.length > 0
          ? `<div class="aquarium-group-rows">${list3D
              .map((g) => {
                const dotColor = activeColorById.get(g.id) || '#1E7A8C';
                return `
                  <button type="button" class="aquarium-group-row ${selectedFishId === g.id ? 'is-selected' : ''}" data-pond-group="${escapeHtml(g.id)}">
                    <span class="pond-dot" style="background:${dotColor}"></span>
                    <span class="aquarium-group-row-name">${escapeHtml(g.nom)}</span>
                    <strong class="aquarium-group-row-count tabular">${g.n}</strong>
                  </button>
                `;
              })
              .join('')}</div>`
          : `<p class="aquarium-empty-hint">En attente d’un passage validé à la caisse.</p>`
      }
    </section>
  `;

  dataHost.querySelectorAll('[data-pond-group]').forEach((btn) => {
    btn.addEventListener('click', () => onOpenGroup(btn.dataset.pondGroup));
  });
}
