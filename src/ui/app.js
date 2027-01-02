// ============================================================================
// RISONATORE — Contrôleur principal PWA (Tranche 1 : Comptoir de combat)
// ============================================================================

import {
  GROUP_TYPES,
  loadDefaultRulesConfig,
  calculateGroupTickets
} from '../rules/index.js';

import { parseMasterText } from '../ingestion/masterParser.js';
import { parseAndAuditBillingDocuments } from '../ingestion/billingParser.js';
import { parseVoiceTranscript } from '../ingestion/voiceParser.js';
import { extractTextPagesFromPdfFile } from '../ingestion/pdfExtractor.js';
import { runLocalPhotoOcr } from '../ingestion/photoOcr.js';

import { RisonatoreStore, getTodayISO } from '../store/db.js';
import {
  GROUP_STATUS,
  parseTimeToMin,
  computePunctuality,
  startGroupTimer,
  pauseGroupTimer,
  stopGroupTimer,
  computeElapsedBillingSec,
  formatDurationMMSS,
  formatTimeHHMM,
  getGroupLiveBadge,
  computeShiftSummary
} from '../store/shiftStats.js';
import { buildFictiveDemoGroups } from '../store/demoShift.js';
import {
  GROUP_TYPE_OPTIONS,
  MUSEUM_OPTIONS,
  museumLabel,
  groupTypeLabel,
  escapeHtml,
  formatFrenchDate
} from './icons.js';
import { EMOTION_PIGMENTS, getEmotionMeta, computeEmotionSynthesis } from '../viz/fluxEngine.js';
import { renderBassinView, stopBassinAnimation, isBassinFullscreen, exitBassinFullscreen } from './bassinView.js';
import { renderMiroirView, currentMinuteOfDay } from './miroirView.js';

const state = {
  rules: null,
  store: new RisonatoreStore(),
  shiftDateISO: getTodayISO(),
  settings: {
    activeMuseum: 'biodome',
    stationMode: 'caisse',
    showTimer: false,
    cdjVilleDivisor: 11
  },
  activeTab: 'comptoir',
  comptoirSubTab: 'master', // 'master' | 'audit'
  feedCardOpen: true,
  filter: 'all', // 'pending' | 'visited' | 'absent' | 'all'
  sortBy: 'time', // 'time' | 'category'
  searchQuery: '',
  bilanIncludePrivate: false,
  groups: [],
  // Active counter sheet state
  editingGroupId: null,
  draft: null,
  activeTimer: null,
  timerIntervalId: null,
  inclusiveMode: false,
  inclusiveTotal: 0,
  manualOverrides: {},
  // Tranche 2: voice & drawer state
  voiceListening: false,
  voiceTranscript: '',
  ambiguousCompanions: 0,
  importPreview: null,
  importStatus: '',
  auditResults: null,
  auditStatus: '',
  auditUncertainLines: [],
  // Tranche 3: Bassin Simulation & Private Miroir Emotion state
  emotionDrops: [],
  mirrorDrawings: [],
  mirrorSubTab: 'toile', // 'toile' | 'atelier' | 'galerie'
  atelierPractice: 'mandala', // 'mandala' | 'decharge'
  mirrorLayout: 'frise',
  mirrorShowRetroTime: false,
  mirrorCustomMin: null,
  mirrorSelectedTag: null,
  pondSim: {
    enabled: false,
    drawerOpen: false,
    simMinute: 11 * 60 + 25,
    morningDelayMin: 15,
    headcountDeltaPct: 0
  }
};

// DOM references
const els = {
  shiftDateLabel: document.getElementById('shiftDateLabel'),
  museumSelect: document.getElementById('museumSelect'),
  stationBtns: [...document.querySelectorAll('[data-station]')],
  openSettingsBtn: document.getElementById('openSettingsBtn'),
  tabBtns: [...document.querySelectorAll('[data-tab]')],
  views: {
    comptoir: document.getElementById('view-comptoir'),
    bassin: document.getElementById('view-bassin'),
    miroir: document.getElementById('view-miroir')
  },
  sheetOverlay: document.getElementById('sheetOverlay'),
  groupSheet: document.getElementById('groupSheet'),
  drawerOverlay: document.getElementById('drawerOverlay'),
  drawerSheet: document.getElementById('drawerSheet'),
  hingeRibbon: document.getElementById('hingeRibbon'),
  toast: document.getElementById('toast')
};

let hingeTimer = null;
function showGentleEmotionHinge() {
  if (!els.hingeRibbon) return;
  els.hingeRibbon.innerHTML = `
    <div class="group-card-top">
      <span style="font-size:12px;font-weight:600;color:var(--color-text-secondary)">Touche émotionnelle facultative (4 s)</span>
      <button type="button" id="dismissHingeBtn" style="border:none;background:none;font-size:12px;color:var(--color-text-secondary);cursor:pointer">Ignorer</button>
    </div>
    <div class="hinge-dots">
      ${EMOTION_PIGMENTS.map(
        (p) =>
          `<button type="button" class="hinge-dot-btn" data-hinge-emotion="${p.id}" style="background:${p.color}" title="${escapeHtml(p.label)}" aria-label="${escapeHtml(p.label)}"></button>`
      ).join('')}
    </div>
  `;
  els.hingeRibbon.hidden = false;
  clearTimeout(hingeTimer);
  hingeTimer = setTimeout(() => {
    els.hingeRibbon.hidden = true;
  }, 4200);

  els.hingeRibbon.querySelector('#dismissHingeBtn')?.addEventListener('click', () => {
    clearTimeout(hingeTimer);
    els.hingeRibbon.hidden = true;
  });

  els.hingeRibbon.querySelectorAll('[data-hinge-emotion]').forEach((b) => {
    b.addEventListener('click', async () => {
      clearTimeout(hingeTimer);
      els.hingeRibbon.hidden = true;
      await handleAddEmotionDrop({
        emotionId: b.dataset.hingeEmotion,
        intensity: 1,
        minuteOfDay: currentMinuteOfDay(),
        tag: null
      });
    });
  });
}

let toastTimer = null;
function showToast(msg) {
  els.toast.textContent = msg;
  els.toast.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => {
    els.toast.hidden = true;
  }, 2600);
}

// ============================================================================
// INIT
// ============================================================================
async function init() {
  if ('serviceWorker' in navigator) {
    let reloadedForSw = false;
    navigator.serviceWorker.addEventListener('controllerchange', () => {
      if (reloadedForSw) return;
      reloadedForSw = true;
      window.location.reload();
    });
    navigator.serviceWorker
      .register('./sw.js?v=2.19')
      .then((reg) => reg.update().catch(() => {}))
      .catch(() => {});
  }

  state.rules = await loadDefaultRulesConfig();
  await state.store.init();
  state.settings = await state.store.getSettings();
  state.groups = await state.store.listGroupsForDate(state.shiftDateISO);
  state.emotionDrops = await state.store.listEmotionDrops(state.shiftDateISO);
  state.mirrorDrawings = await state.store.listMirrorDrawings();

  els.shiftDateLabel.textContent = formatFrenchDate(state.shiftDateISO);
  els.museumSelect.value = state.settings.activeMuseum;
  syncStationButtons();
  bindGlobalEvents();
  renderAll();

  // Refresh late-expected badges & live 3D Bassin gently every 30s
  setInterval(() => {
    if (document.hidden) return;
    if (!state.draft && state.activeTab === 'comptoir') renderComptoir();
    if (state.activeTab === 'bassin' && !state.pondSim.enabled) renderBassinPreview();
  }, 30_000);
}

function bindGlobalEvents() {
  els.museumSelect.addEventListener('change', async () => {
    state.settings = await state.store.saveSettings({ activeMuseum: els.museumSelect.value });
    renderAll();
  });

  els.stationBtns.forEach((btn) => {
    btn.addEventListener('click', async () => {
      const mode = btn.dataset.station;
      state.settings = await state.store.saveSettings({ stationMode: mode });
      syncStationButtons();
      renderComptoir();
    });
  });

  const tabBarEl = document.querySelector('.tab-bar');
  const tabLensEl = tabBarEl?.querySelector('.tab-bar-lens');
  const tabOrder = ['comptoir', 'bassin', 'miroir'];
  let glideTimer = null;
  els.tabBtns.forEach((btn) => {
    btn.addEventListener('click', () => {
      const prevTab = state.activeTab;
      state.activeTab = btn.dataset.tab;
      const activeIdx = Math.max(0, tabOrder.indexOf(state.activeTab));
      if (tabBarEl) tabBarEl.dataset.activeIdx = String(activeIdx);
      const reducedMotion = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
      if (tabLensEl && prevTab !== state.activeTab && !reducedMotion) {
        tabLensEl.classList.remove('is-gliding');
        void tabLensEl.offsetWidth;
        tabLensEl.classList.add('is-gliding');
        clearTimeout(glideTimer);
        glideTimer = setTimeout(() => tabLensEl.classList.remove('is-gliding'), 420);
      }
      els.tabBtns.forEach((b) => {
        const active = b.dataset.tab === state.activeTab;
        b.classList.toggle('is-active', active);
        b.setAttribute('aria-selected', String(active));
        b.classList.remove('is-tab-anim');
      });
      Object.entries(els.views).forEach(([k, sec]) => {
        sec.classList.toggle('is-active', k === state.activeTab);
      });
      if (state.activeTab !== 'bassin') stopBassinAnimation();
      renderAll();
      if (!reducedMotion) {
        requestAnimationFrame(() => {
          btn.classList.remove('is-tab-anim');
          void btn.offsetWidth;
          btn.classList.add('is-tab-anim');
          clearTimeout(btn._animTimer);
          btn._animTimer = setTimeout(() => btn.classList.remove('is-tab-anim'), 760);
        });
      }
    });
  });

  els.openSettingsBtn.addEventListener('click', () => openDrawer('settings'));

  els.sheetOverlay.addEventListener('click', (e) => {
    if (e.target === els.sheetOverlay) closeGroupSheet();
  });
  els.drawerOverlay.addEventListener('click', (e) => {
    if (e.target === els.drawerOverlay) closeDrawer();
  });

  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
      if (isBassinFullscreen()) exitBassinFullscreen();
      else if (!els.sheetOverlay.hidden) closeGroupSheet();
      else if (!els.drawerOverlay.hidden) closeDrawer();
    }
  });

  // Water Glass tactile ripple (composite-only GPU transform+opacity, 0 battery overhead)
  document.addEventListener('pointerdown', (e) => {
    const target = e.target.closest('.tab-btn, .subtab-btn, .btn-primary, .aquarium-icon-btn');
    if (!target || window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return;
    const rect = target.getBoundingClientRect();
    const ripple = document.createElement('span');
    ripple.className = 'water-ripple';
    const size = Math.max(rect.width, rect.height) * 1.35;
    ripple.style.width = `${size}px`;
    ripple.style.height = `${size}px`;
    ripple.style.left = `${e.clientX - rect.left - size / 2}px`;
    ripple.style.top = `${e.clientY - rect.top - size / 2}px`;
    target.appendChild(ripple);
    ripple.addEventListener('animationend', () => ripple.remove(), { once: true });
  });
}

function syncStationButtons() {
  els.stationBtns.forEach((b) => {
    const active = b.dataset.station === state.settings.stationMode;
    b.classList.toggle('is-active', active);
    b.setAttribute('aria-pressed', String(active));
  });
}

function renderAll() {
  renderComptoir();
  renderBassinPreview();
  renderMiroirPreview();
}

// ============================================================================
// VIEW 1 : COMPTOIR (Master du jour | Vérifier & Audit)
// ============================================================================
function getFilteredGroups() {
  const m = state.settings.activeMuseum;
  const q = state.searchQuery.trim().toLowerCase();

  const filtered = state.groups.filter((g) => {
    if (m !== 'all') {
      const matchesMuseum =
        g.museum === m || (Array.isArray(g.multiSiteMuseums) && g.multiSiteMuseums.includes(m));
      if (!matchesMuseum) return false;
    }

    if (q) {
      const hay = `${g.reservationId || ''} ${g.groupName || ''} ${g.orderNumber || ''} ${groupTypeLabel(g.groupType)} ${(g.notes || []).join(' ')}`.toLowerCase();
      if (!hay.includes(q)) return false;
    }

    if (state.filter === 'pending') {
      return g.status === GROUP_STATUS.ATTENDU || g.status === GROUP_STATUS.EN_CAISSE;
    }
    if (state.filter === 'visited') {
      return g.status === GROUP_STATUS.VISITE || g.status === GROUP_STATUS.FIN_DE_VISITE;
    }
    if (state.filter === 'absent') {
      return g.status === GROUP_STATUS.ABSENT;
    }
    return true;
  });

  return filtered.sort((a, b) => {
    if (state.sortBy === 'category') {
      const ca = groupTypeLabel(a.groupType).localeCompare(groupTypeLabel(b.groupType), 'fr');
      if (ca !== 0) return ca;
    }
    const ta = parseTimeToMin(a.scheduledTime) ?? 9999;
    const tb = parseTimeToMin(b.scheduledTime) ?? 9999;
    if (ta !== tb) return ta - tb;
    return String(a.groupName || '').localeCompare(String(b.groupName || ''), 'fr');
  });
}

function formatAuditStatusLabel(status) {
  return { CONFORME: 'Conforme', A_VERIFIER: 'À vérifier', ANOMALIE: 'Anomalie' }[status] || status;
}

function renderAuditWorkspaceHtml() {
  const results = state.auditResults;
  const resultsHtml = results
    ? results
        .map((r) => {
          const stClass = r.audit.status === 'ANOMALIE' ? 'is-anomalie' : r.audit.status === 'CONFORME' ? 'is-conforme' : '';
          const badgeClass = r.audit.status === 'ANOMALIE' ? 'badge-alert' : r.audit.status === 'CONFORME' ? 'badge-ok' : 'badge-warn';
          return `
          <div class="audit-card ${stClass}">
            <div class="group-card-top">
              <div class="group-id-line">
                <span class="res-id">${escapeHtml(r.parsed.reservationId || `Page ${r.pageIndex}`)}</span>
                <span class="group-time">${escapeHtml(r.parsed.documentType)}</span>
              </div>
              <span class="badge ${badgeClass}">${escapeHtml(formatAuditStatusLabel(r.audit.status))}</span>
            </div>
            <div class="group-meta-row">
              ${r.masterMatched ? '<span class="badge badge-primary">Croisé avec Master</span>' : '<span class="badge badge-neutral">Hors Master</span>'}
              ${r.audit.museumSummaries.map((m) => `<span class="badge badge-neutral tabular">${escapeHtml(museumLabel(m.museum))} : ${m.netPaying} pay. + ${m.actualGroupGratuities} grat. (att. ${m.expectedGroupGratuities})</span>`).join('')}
            </div>
            ${
              r.audit.findings.length > 0
                ? `<div class="alert-stack">${r.audit.findings
                    .map(
                      (f) =>
                        `<div class="alert-box is-${f.severity === 'error' ? 'alert' : f.severity}">${escapeHtml(f.message)}</div>`
                    )
                    .join('')}</div>`
                : '<div class="alert-box is-info">Aucune anomalie détectée sur cette facturation.</div>'
            }
          </div>
        `;
        })
        .join('')
    : '';

  const uncertainHtml =
    state.auditUncertainLines.length > 0
      ? `
      <div class="alert-box is-warn">
        <strong>Zones OCR incertaines à vérifier à l’œil (${state.auditUncertainLines.length}) :</strong>
        ${state.auditUncertainLines.slice(0, 4).map((u) => `<div>« ${escapeHtml(u.text)} » (${Math.round(u.confidence * 100)} %)</div>`).join('')}
      </div>
    `
      : '';

  return `
    <div class="card" style="display:flex;flex-direction:column;gap:12px">
      <div>
        <h2 style="margin:0 0 2px;font-size:16px;font-weight:700">Vérifier une facturation</h2>
        <p style="margin:0;font-size:13px;color:var(--color-text-secondary)">Contrôle gratuités, frais de service 0–4, XTRA, TP & croisement Master par # résa.</p>
      </div>
      <div class="file-drop-grid">
        <label class="file-btn">
          <span>Photo écran / papier</span>
          <span class="file-btn-sub">Anti-moiré · PP-OCR</span>
          <input type="file" id="inlineAuditPhotoInput" accept="image/*" capture="environment" />
        </label>
        <label class="file-btn">
          <span>PDF Preuve / Demande</span>
          <span class="file-btn-sub">1 ou plusieurs pages</span>
          <input type="file" id="inlineAuditPdfInput" accept="application/pdf,.pdf" />
        </label>
      </div>

      ${state.auditStatus ? `<div class="status-banner">${escapeHtml(state.auditStatus)}</div>` : ''}
      ${uncertainHtml}
      ${resultsHtml}

      <details>
        <summary style="font-size:13px;font-weight:600;color:var(--color-secondary);cursor:pointer">Ou coller le texte d’une facture / écran Galaxy</summary>
        <div style="display:flex;flex-direction:column;gap:8px;margin-top:8px">
          <textarea id="inlineAuditPasteArea" class="paste-area" placeholder="Coller ici le contenu d’une Preuve de paiement ou d’un écran Galaxy…"></textarea>
          <button type="button" id="inlineRunAuditPasteBtn" class="btn btn-secondary btn-sm">Lancer la vérification</button>
        </div>
      </details>
    </div>
  `;
}

function renderComptoir() {
  const summary = computeShiftSummary(state.groups, state.settings.activeMuseum);
  const visibleGroups = getFilteredGroups();
  const isScan = state.settings.stationMode === 'scan';
  const isMasterTab = state.comptoirSubTab === 'master';

  const subTabsHtml = `
    <div class="subtab-bar ${!isMasterTab ? 'is-second' : ''}" role="tablist" aria-label="Espace Comptoir">
      <span class="subtab-lens" aria-hidden="true"></span>
      <button type="button" role="tab" class="subtab-btn ${isMasterTab ? 'is-active' : ''}" data-comptoir-subtab="master" aria-selected="${isMasterTab}">
        Master du jour
      </button>
      <button type="button" role="tab" class="subtab-btn ${!isMasterTab ? 'is-active' : ''}" data-comptoir-subtab="audit" aria-selected="${!isMasterTab}">
        Vérifier & Audit
      </button>
    </div>
  `;

  if (!isMasterTab) {
    els.views.comptoir.innerHTML = `${subTabsHtml}${renderAuditWorkspaceHtml()}`;
    bindComptoirSubTabs();
    bindInlineAuditEvents();
    return;
  }

  const feedCardHtml = `
    <section class="card feed-card">
      <button type="button" id="toggleFeedCardBtn" class="feed-card-head" aria-expanded="${state.feedCardOpen}">
        <span>Alimenter la journée</span>
        <span class="feed-chevron">${state.feedCardOpen ? '▴' : '▾'}</span>
      </button>
      ${
        state.feedCardOpen
          ? `
            <div class="feed-card-body">
              <div class="file-drop-grid">
                <button type="button" id="quickPhotoMasterBtn" class="file-btn">
                  <span>Prendre photo</span>
                  <span class="file-btn-sub">Master papier</span>
                </button>
                <button type="button" id="quickPdfMasterBtn" class="file-btn">
                  <span>Importer PDF</span>
                  <span class="file-btn-sub">Fichier local</span>
                </button>
              </div>
              <div class="feed-card-links">
                <button type="button" id="openImportMasterBtn" class="text-link-btn">Choisir photos déjà prises / coller texte</button>
                ${state.groups.length === 0 ? `<button type="button" data-load-demo class="text-link-btn">Journée démo</button>` : ''}
              </div>
            </div>
          `
          : ''
      }
    </section>
  `;

  const html = `
    ${subTabsHtml}
    ${isScan ? '<div class="status-banner" style="margin-bottom:10px">Mode Scan / Compostage actif (modifiable dans Réglages)</div>' : ''}
    ${feedCardHtml}

    <div class="comptoir-actions">
      <div class="search-row">
        <div class="search-wrap">
          <input
            id="groupSearchInput"
            type="search"
            class="search-input"
            placeholder="Groupe : nom, # résa ou dictée…"
            value="${escapeHtml(state.searchQuery)}"
            aria-label="Chercher un groupe"
          />
          <button type="button" id="searchVoiceBtn" class="search-mic-btn" title="Recherche vocale" aria-label="Recherche vocale">
            <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
              <rect x="9" y="2" width="6" height="12" rx="3"></rect>
              <path d="M5 10a7 7 0 0 0 14 0"></path>
              <line x1="12" y1="17" x2="12" y2="21"></line>
            </svg>
          </button>
        </div>
      </div>

      <div class="filter-strip" role="group" aria-label="Filtres de liste">
        ${renderFilterChip('pending', `${summary.pendingCount} Attendus`)}
        ${renderFilterChip('visited', `${summary.visitedCount} Passés`)}
        ${renderFilterChip('absent', `${summary.absentCount} Absents`)}
        ${renderFilterChip('all', `${summary.totalGroups} Tous`)}
      </div>

      <div class="sort-strip">
        <span>Ranger par :</span>
        <button type="button" class="sort-link ${state.sortBy === 'time' ? 'is-active' : ''}" data-sort="time">heure</button>
        <span aria-hidden="true">|</span>
        <button type="button" class="sort-link ${state.sortBy === 'category' ? 'is-active' : ''}" data-sort="category">catégorie</button>
      </div>
    </div>

    ${
      visibleGroups.length === 0
        ? renderEmptyState(state.groups.length === 0)
        : `<div class="group-list">${visibleGroups.map((g) => renderGroupCard(g, isScan)).join('')}</div>`
    }

    <div class="comptoir-bottom-actions">
      <button type="button" id="newWalkinBtn" class="btn btn-primary btn-block">+ Ajouter un groupe imprévu</button>
      <div class="tool-row-2">
        <button type="button" data-open-drawer="bilan" class="btn btn-secondary btn-sm">Bilan du jour</button>
        <button type="button" data-open-drawer="historique" class="btn btn-secondary btn-sm">Historique (${summary.visitedCount})</button>
      </div>
    </div>
  `;

  els.views.comptoir.innerHTML = html;
  bindComptoirSubTabs();

  // Bind comptoir events
  els.views.comptoir.querySelector('#toggleFeedCardBtn')?.addEventListener('click', () => {
    state.feedCardOpen = !state.feedCardOpen;
    renderComptoir();
  });

  els.views.comptoir.querySelector('#quickPhotoMasterBtn')?.addEventListener('click', () => openDrawer('import_master'));
  els.views.comptoir.querySelector('#quickPdfMasterBtn')?.addEventListener('click', () => openDrawer('import_master'));
  els.views.comptoir.querySelector('#openImportMasterBtn')?.addEventListener('click', () => openDrawer('import_master'));

  els.views.comptoir.querySelectorAll('[data-open-drawer]').forEach((b) => {
    b.addEventListener('click', () => openDrawer(b.dataset.openDrawer));
  });

  const searchInput = els.views.comptoir.querySelector('#groupSearchInput');
  searchInput?.addEventListener('input', (e) => {
    state.searchQuery = e.target.value;
    renderComptoir();
    const restored = els.views.comptoir.querySelector('#groupSearchInput');
    if (restored) {
      restored.focus();
      restored.setSelectionRange(restored.value.length, restored.value.length);
    }
  });

  els.views.comptoir.querySelector('#searchVoiceBtn')?.addEventListener('click', () => {
    const SpeechRec = window.SpeechRecognition || window.webkitSpeechRecognition;
    if (!SpeechRec) {
      showToast('Dictée vocale non supportée sur ce navigateur');
      return;
    }
    const rec = new SpeechRec();
    rec.lang = 'fr-CA';
    rec.interimResults = false;
    rec.maxAlternatives = 1;
    rec.onresult = (ev) => {
      const txt = ev.results?.[0]?.[0]?.transcript || '';
      if (txt) {
        state.searchQuery = txt.replace(/\s+/g, ' ').trim();
        renderComptoir();
      }
    };
    rec.onerror = () => showToast('Dictée interrompue');
    rec.start();
    showToast('Écoute en cours… dis un nom ou un # de réservation');
  });

  els.views.comptoir.querySelector('#newWalkinBtn')?.addEventListener('click', () => openWalkinSheet());
  els.views.comptoir.querySelector('#emptyWalkinBtn')?.addEventListener('click', () => openWalkinSheet());
  els.views.comptoir.querySelectorAll('[data-load-demo]').forEach((btn) => {
    btn.addEventListener('click', loadDemoShift);
  });

  els.views.comptoir.querySelectorAll('[data-filter]').forEach((chip) => {
    chip.addEventListener('click', () => {
      state.filter = chip.dataset.filter;
      renderComptoir();
    });
  });

  els.views.comptoir.querySelectorAll('[data-sort]').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.sortBy = btn.dataset.sort;
      renderComptoir();
    });
  });

  els.views.comptoir.querySelectorAll('.group-card').forEach((card) => {
    card.addEventListener('click', (e) => {
      if (e.target.closest('.scan-bar')) return;
      openGroupSheet(card.dataset.groupId);
    });
  });

  // Scan mode inline controls (Compostage + # de Bac)
  els.views.comptoir.querySelectorAll('[data-scan-toggle]').forEach((btn) => {
    btn.addEventListener('click', async (e) => {
      e.stopPropagation();
      const id = btn.dataset.scanToggle;
      const g = state.groups.find((x) => x.id === id);
      if (!g) return;
      g.scannedAtMs = g.scannedAtMs ? null : Date.now();
      await state.store.saveGroup(g);
      await state.store.appendEvent('group_scanned', state.shiftDateISO, {
        groupId: g.id,
        scanned: Boolean(g.scannedAtMs)
      });
      renderComptoir();
      showToast(g.scannedAtMs ? `Pointé au compostage (${formatTimeHHMM(g.scannedAtMs)})` : 'Pointage compostage retiré');
    });
  });

  els.views.comptoir.querySelectorAll('[data-bac-input]').forEach((inp) => {
    inp.addEventListener('click', (e) => e.stopPropagation());
    inp.addEventListener('change', async (e) => {
      const id = inp.dataset.bacInput;
      const g = state.groups.find((x) => x.id === id);
      if (!g) return;
      g.binNumber = e.target.value.trim();
      await state.store.saveGroup(g);
      showToast(g.binNumber ? `Bac #${g.binNumber} enregistré` : 'Numéro de bac effacé');
    });
  });
}

function bindComptoirSubTabs() {
  els.views.comptoir.querySelectorAll('[data-comptoir-subtab]').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.comptoirSubTab = btn.dataset.comptoirSubtab;
      renderComptoir();
    });
  });
}

function bindInlineAuditEvents() {
  els.views.comptoir.querySelector('#inlineAuditPdfInput')?.addEventListener('change', async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      state.auditResults = null;
      state.auditUncertainLines = [];
      state.auditStatus = 'Lecture PDF de facturation…';
      renderComptoir();
      const { pages } = await extractTextPagesFromPdfFile(file);
      state.auditResults = parseAndAuditBillingDocuments(pages, state.rules, state.groups);
      state.auditStatus = `${pages.length} page(s) vérifiée(s).`;
      renderComptoir();
    } catch (err) {
      state.auditStatus = `Erreur PDF : ${err.message}`;
      renderComptoir();
    }
  });

  els.views.comptoir.querySelector('#inlineAuditPhotoInput')?.addEventListener('change', async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      state.auditResults = null;
      state.auditUncertainLines = [];
      state.auditStatus = 'Prétraitement anti-moiré & PP-OCR local…';
      renderComptoir();
      const ocr = await runLocalPhotoOcr(file, {
        screenMode: true,
        autoCropWhiteSheet: true,
        onStatus: (st) => {
          const b = els.views.comptoir.querySelector('.status-banner');
          if (b) b.textContent = st;
        }
      });
      state.auditUncertainLines = ocr.uncertainLines;
      state.auditResults = parseAndAuditBillingDocuments([ocr.text], state.rules, state.groups);
      state.auditStatus = 'Photo analysée localement.';
      renderComptoir();
    } catch (err) {
      state.auditStatus = `Erreur PP-OCR : ${err.message}`;
      renderComptoir();
    }
  });

  els.views.comptoir.querySelector('#inlineRunAuditPasteBtn')?.addEventListener('click', () => {
    const txt = els.views.comptoir.querySelector('#inlineAuditPasteArea')?.value || '';
    if (!txt.trim()) return;
    state.auditUncertainLines = [];
    state.auditResults = parseAndAuditBillingDocuments([txt], state.rules, state.groups);
    state.auditStatus = 'Vérification terminée.';
    renderComptoir();
  });
}

function renderFilterChip(value, label) {
  const active = state.filter === value ? 'is-active' : '';
  return `<button type="button" class="chip ${active}" data-filter="${value}">${escapeHtml(label)}</button>`;
}

function renderEmptyState(noGroupsAtAll) {
  if (!noGroupsAtAll) {
    return `
      <div class="card empty-card">
        <h2>Aucun groupe dans ce filtre</h2>
        <p>Change le filtre, le musée actif ou enregistre un groupe imprévu.</p>
      </div>
    `;
  }
  return `
    <div class="card empty-card">
      <h2>Prêt pour le quart</h2>
      <p>Charge une journée démo fictive pour tester le comptoir dès maintenant, ou ouvre directement un groupe imprévu (client ==).</p>
      <div class="empty-actions">
        <button type="button" data-load-demo class="btn btn-primary btn-block">Charger journée démo fictive (5 groupes)</button>
        <button type="button" id="emptyWalkinBtn" class="btn btn-secondary btn-block">+ Calculer un groupe imprévu (==)</button>
      </div>
    </div>
  `;
}

function renderGroupCard(g, isScan) {
  const badge = getGroupLiveBadge(g);
  const badgeClass =
    badge.kind === 'ok'
      ? 'badge-ok'
      : badge.kind === 'warn'
        ? 'badge-warn'
        : badge.kind === 'active'
          ? 'badge-primary'
          : 'badge-neutral';

  const isMultiSite = Array.isArray(g.multiSiteMuseums) && g.multiSiteMuseums.length >= 2;
  const realCount = g.lastCalculation?.totalPresent;
  const countChip =
    realCount != null
      ? `${realCount} réels${g.expectedCount ? ` (Master ${g.expectedCount})` : ''}`
      : g.expectedCount
        ? `Master : ${g.expectedCount} pers.`
        : 'Effectif à saisir';

  const scanHtml = isScan
    ? `
      <div class="scan-bar">
        <input
          type="text"
          class="bac-input"
          data-bac-input="${escapeHtml(g.id)}"
          value="${escapeHtml(g.binNumber || '')}"
          placeholder="# Bac"
          aria-label="Numéro de bac"
        />
        <button type="button" class="btn btn-sm ${g.scannedAtMs ? 'btn-primary' : 'btn-secondary'}" data-scan-toggle="${escapeHtml(g.id)}" style="flex:1">
          ${g.scannedAtMs ? `Composté · ${formatTimeHHMM(g.scannedAtMs)}` : 'Pointer au compostage'}
        </button>
      </div>
    `
    : '';

  return `
    <article class="group-card" data-group-id="${escapeHtml(g.id)}">
      <div class="group-card-top">
        <div class="group-id-line">
          <span class="res-id">${escapeHtml(g.reservationId || 'IMPRÉVU ==')}</span>
          ${g.scheduledTime ? `<span class="group-time">${escapeHtml(g.scheduledTime)}</span>` : ''}
          <span class="group-time">${escapeHtml(museumLabel(g.museum))}</span>
        </div>
        <span class="badge ${badgeClass}">${escapeHtml(badge.text)}</span>
      </div>

      <h3 class="group-name">${escapeHtml(g.groupName || 'Groupe sans nom')}</h3>

      <div class="group-meta-row">
        <span class="badge badge-neutral tabular">${escapeHtml(countChip)}</span>
        ${g.visitOrderIndex >= 2 ? '<span class="badge badge-alert">XTRA · 2e+ site</span>' : isMultiSite ? '<span class="badge badge-warn">Multi-sites</span>' : ''}
        ${g.viaTourOperator || g.groupType === GROUP_TYPES.TOUR_OPERATEUR ? '<span class="badge badge-warn">TP · Facture aveugle</span>' : ''}
        ${g.isBillable ? '<span class="badge badge-primary">Facturable</span>' : ''}
        ${g.isDemanding ? '<span class="badge badge-alert">Exigeant</span>' : ''}
        ${g.binNumber ? `<span class="badge badge-neutral mono">Bac #${escapeHtml(g.binNumber)}</span>` : ''}
        ${g.scannedAtMs && !isScan ? `<span class="badge badge-ok">Composté ${formatTimeHHMM(g.scannedAtMs)}</span>` : ''}
      </div>

      ${g.notes && g.notes.length > 0 ? `<p class="group-note">${escapeHtml(g.notes[0])}</p>` : ''}
      ${scanHtml}
    </article>
  `;
}

async function loadDemoShift() {
  const demo = buildFictiveDemoGroups(state.shiftDateISO);
  for (const g of demo) {
    await state.store.saveGroup(g);
  }
  await state.store.appendEvent('demo_shift_loaded', state.shiftDateISO, { count: demo.length });
  state.groups = await state.store.listGroupsForDate(state.shiftDateISO);
  renderAll();
  showToast('Journée démo fictive chargée (5 groupes)');
}

// ============================================================================
// GROUP SHEET / ONE-HANDED CALCULATOR + SILENT STOPWATCH
// ============================================================================
function openWalkinSheet() {
  const id = `walkin-${Date.now()}`;
  const activeMuseum = state.settings.activeMuseum === 'all' ? 'biodome' : state.settings.activeMuseum;
  const fresh = {
    id,
    reservationId: '',
    source: 'walkin',
    shiftDateISO: state.shiftDateISO,
    groupName: '',
    groupType: GROUP_TYPES.AUTRES,
    museum: activeMuseum,
    visitOrderIndex: 1,
    multiSiteMuseums: [activeMuseum],
    scheduledTime: null,
    expectedCount: null,
    isBillable: false,
    singlePayment: true,
    viaTourOperator: false,
    isFirstNations: false,
    firstNationsAllCards: false,
    orderNumber: '',
    binNumber: '',
    isDemanding: false,
    demandingNote: '',
    notes: [],
    status: GROUP_STATUS.EN_CAISSE,
    scannedAtMs: null,
    arrivedAtMs: Date.now(),
    billedAtMs: null,
    billingDurationSec: null,
    arrivalPunctuality: { status: 'imprevu', deltaMin: null, label: 'Imprévu' },
    formInput: {
      nbAdultes: 0,
      nbAines: 0,
      nbEtudiants: 0,
      nbEnfants517: 0,
      nbEnfants04Total: 0,
      nbEnfants04Payants: 0,
      nbBus: 0,
      nbClasses: 0,
      nbAccompagnateursBP: 0,
      nbPremieresNations: 0
    }
  };
  openSheetWithDraft(fresh, true);
}

function openGroupSheet(groupId) {
  const g = state.groups.find((x) => x.id === groupId);
  if (!g) return;
  const nowMs = Date.now();
  const clone = structuredClone(g);
  if (!clone.arrivedAtMs) {
    clone.arrivedAtMs = nowMs;
    clone.arrivalPunctuality = computePunctuality(clone.scheduledTime, nowMs);
  }
  clone.singlePayment = clone.singlePayment !== false;
  clone.isFirstNations = Boolean(clone.isFirstNations);
  clone.firstNationsAllCards = Boolean(clone.firstNationsAllCards);
  openSheetWithDraft(clone, false);
}

function openSheetWithDraft(draft, isNewWalkin) {
  state.editingGroupId = isNewWalkin ? null : draft.id;
  state.draft = draft;
  state.inclusiveMode = false;
  state.inclusiveTotal = draft.expectedCount || 0;
  state.manualOverrides = {};
  state.voiceTranscript = '';
  state.ambiguousCompanions = 0;

  // Start silent stopwatch automatically on identification at counter!
  clearInterval(state.timerIntervalId);
  state.activeTimer = startGroupTimer(null, Date.now());
  state.timerIntervalId = setInterval(updateTimerPillOnly, 1000);

  els.sheetOverlay.hidden = false;
  document.body.style.overflow = 'hidden';
  renderGroupSheet();
}

function closeGroupSheet() {
  clearInterval(state.timerIntervalId);
  state.timerIntervalId = null;
  state.activeTimer = null;
  state.draft = null;
  state.editingGroupId = null;
  els.sheetOverlay.hidden = true;
  document.body.style.overflow = '';
}

function updateTimerPillOnly() {
  const el = els.groupSheet.querySelector('#timerElapsedValue');
  if (el && state.activeTimer) {
    el.textContent = formatDurationMMSS(computeElapsedBillingSec(state.activeTimer));
  }
}

function getCurrentCalculation() {
  const d = state.draft;
  const f = d.formInput;
  const hasManual = Object.keys(state.manualOverrides).length > 0;
  return calculateGroupTickets(
    {
      groupType: d.groupType,
      museum: d.museum,
      groupName: d.groupName,
      reservationId: d.reservationId || null,
      orderNumber: d.orderNumber || null,
      isBillable: d.isBillable,
      singlePayment: d.singlePayment,
      viaTourOperator: d.viaTourOperator,
      isFirstNations: d.isFirstNations,
      firstNationsAllCards: d.firstNationsAllCards,
      visitOrderIndex: d.visitOrderIndex,
      multiSiteMuseums: d.multiSiteMuseums,
      visitDateISO: state.shiftDateISO,
      cdjVilleDivisorOverride: state.settings.cdjVilleDivisor,
      manualGratuityOverrides: hasManual ? state.manualOverrides : null,
      ...f
    },
    state.rules
  );
}

function applyInclusiveTotalIfEnabled() {
  if (!state.inclusiveMode || !state.draft) return;
  const f = state.draft.formInput;
  const total = Math.max(0, Number(state.inclusiveTotal || 0));
  const others =
    Number(f.nbAdultes || 0) +
    Number(f.nbAines || 0) +
    Number(f.nbEtudiants || 0) +
    Number(f.nbEnfants04Total || 0) +
    Number(f.nbAccompagnateursBP || 0) +
    Number(f.nbPremieresNations || 0) +
    (state.draft.groupType === GROUP_TYPES.GROUPE_SCOLAIRE && !state.draft.viaTourOperator
      ? Number(f.nbClasses || 0)
      : 0);
  f.nbEnfants517 = Math.max(0, total - others);
}

function renderGroupSheet() {
  const d = state.draft;
  if (!d) return;
  applyInclusiveTotalIfEnabled();
  const calc = getCurrentCalculation();
  const f = d.formInput;
  const punct = d.arrivalPunctuality;
  const showClasses = d.groupType === GROUP_TYPES.GROUPE_SCOLAIRE || d.viaTourOperator || d.groupType === GROUP_TYPES.TOUR_OPERATEUR;
  const show04ServiceChip = f.nbEnfants04Total > 0 || d.groupType === GROUP_TYPES.GROUPE_0_4_PAYANT;
  const has04ServiceFee = Number(f.nbEnfants04Payants || 0) > 0;
  const deltaMaster = d.expectedCount != null ? calc.totalPresent - d.expectedCount : null;

  const timerHtml = state.settings.showTimer
    ? `
      <div class="timer-pill" aria-label="Chronomètre discret de facturation">
        <span class="timer-dot ${state.activeTimer?.paused ? 'is-paused' : ''}"></span>
        <span id="timerElapsedValue">${formatDurationMMSS(computeElapsedBillingSec(state.activeTimer))}</span>
        <button type="button" id="togglePauseTimerBtn" class="timer-toggle-btn">
          ${state.activeTimer?.paused ? 'Reprendre' : 'Pause'}
        </button>
      </div>
    `
    : '';

  els.groupSheet.innerHTML = `
    <div class="sheet-header">
      <div class="sheet-title-wrap">
        <div class="group-id-line">
          <span class="res-id">${escapeHtml(d.reservationId || 'IMPRÉVU ==')}</span>
          ${punct ? `<span class="badge ${punct.status === 'en_retard' ? 'badge-warn' : punct.status === 'a_l_heure' ? 'badge-ok' : 'badge-neutral'}">${escapeHtml(punct.label)}</span>` : ''}
          ${timerHtml}
        </div>
        <h2 id="sheetTitle" class="sheet-title">${escapeHtml(d.groupName || 'Nouveau groupe imprévu')}</h2>
      </div>
      <button type="button" id="closeSheetBtn" class="icon-btn" aria-label="Fermer sans enregistrer">
        <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><path d="M18 6L6 18M6 6l12 12"/></svg>
      </button>
    </div>

    <div class="sheet-body">
      ${d.notes && d.notes.length > 0 ? `<div class="alert-stack">${d.notes.map((n) => `<div class="alert-box is-info">${escapeHtml(n)}</div>`).join('')}</div>` : ''}

      <!-- LIVE CARTE GALAXY (pinned at top of sheet body for zero scrolling when counting) -->
      ${renderGalaxyCard(calc, deltaMaster)}

      <!-- PARAMÈTRES DU GROUPE -->
      <div>
        <h3 class="section-label">Catégorie & contexte Galaxy</h3>
        <div class="field-grid">
          <div class="field field-full">
            <label for="draftGroupName">Nom du groupe</label>
            <input id="draftGroupName" type="text" value="${escapeHtml(d.groupName)}" placeholder="Ex. École Saint-Jean" />
          </div>

          <div class="field field-full">
            <label for="draftGroupType">Type de groupe</label>
            <select id="draftGroupType">
              ${GROUP_TYPE_OPTIONS.map((o) => `<option value="${o.value}" ${o.value === d.groupType ? 'selected' : ''}>${escapeHtml(o.label)}</option>`).join('')}
            </select>
          </div>

          <div class="field">
            <label for="draftMuseum">Musée</label>
            <select id="draftMuseum">
              ${MUSEUM_OPTIONS.map((m) => `<option value="${m.value}" ${m.value === d.museum ? 'selected' : ''}>${escapeHtml(m.label)}</option>`).join('')}
            </select>
          </div>

          <div class="field">
            <label>Institution du jour</label>
            <div class="segmented" style="width:100%;justify-content:space-between">
              <button type="button" class="seg-btn ${d.visitOrderIndex === 1 ? 'is-active' : ''}" data-visit-order="1" style="flex:1">1re</button>
              <button type="button" class="seg-btn ${d.visitOrderIndex >= 2 ? 'is-active' : ''}" data-visit-order="2" style="flex:1">2e+ · XTRA</button>
            </div>
          </div>
        </div>

        <div class="toggle-pills" style="margin-top:10px">
          <button type="button" class="toggle-pill ${d.isBillable ? 'is-on' : ''}" data-toggle="isBillable">Facturable (Facturé À)</button>
          <button type="button" class="toggle-pill ${!d.singlePayment ? 'is-warn-on' : 'is-on'}" data-toggle="singlePayment">${d.singlePayment ? 'Paiement unique' : 'Paiement séparé'}</button>
          <button type="button" class="toggle-pill ${d.viaTourOperator ? 'is-warn-on' : ''}" data-toggle="viaTourOperator">Via Tour Opérateur</button>
          <button type="button" class="toggle-pill ${d.isFirstNations ? 'is-on' : ''}" data-toggle="isFirstNations">Premières Nations</button>
          ${d.isFirstNations && d.museum === 'jardin-botanique' ? `<button type="button" class="toggle-pill ${d.firstNationsAllCards ? 'is-on' : 'is-warn-on'}" data-toggle="firstNationsAllCards">${d.firstNationsAllCards ? 'Toutes cartes statut OK' : 'Cartes statut incomplètes'}</button>` : ''}
        </div>
      </div>

      <!-- EFFECTIFS RÉELS (STEPPERS 1 MAIN + DICTÉE VOCALE LOCALE) -->
      <div>
        <div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:8px;gap:8px">
          <h3 class="section-label" style="margin:0">Effectifs réels au comptoir</h3>
          <button type="button" id="toggleInclusiveBtn" class="chip ${state.inclusiveMode ? 'is-active' : ''}" style="min-height:30px;padding:3px 10px;font-size:12px">
            ${state.inclusiveMode ? 'Mode Total inclusif actif' : 'Saisir par Total inclusif'}
          </button>
        </div>

        <div class="voice-bar" style="margin-bottom:10px">
          <div class="voice-row">
            <button type="button" id="voiceMicBtn" class="btn btn-sm ${state.voiceListening ? 'btn-primary' : 'btn-secondary'}" style="flex-shrink:0">
              ${state.voiceListening ? 'Écoute…' : 'Dicter'}
            </button>
            <input
              type="text"
              id="voiceTextInput"
              class="voice-input"
              value="${escapeHtml(state.voiceTranscript)}"
              placeholder="Ex. 42 élèves, 2 classes, 4 adultes, 1 bus"
              aria-label="Dictée vocale ou saisie rapide"
            />
            <button type="button" id="applyVoiceTextBtn" class="btn btn-sm btn-ghost" style="flex-shrink:0">OK</button>
          </div>
          ${
            state.ambiguousCompanions > 0
              ? `
            <div class="alert-box is-warn" style="display:flex;flex-direction:column;gap:8px">
              <span><strong>${state.ambiguousCompanions} accompagnateur(s)</strong> détecté(s) — préciser le statut :</span>
              <div class="tool-row-2">
                <button type="button" id="resolveAccompBPBtn" class="btn btn-sm btn-primary">Handicap 1:1 (gratuit)</button>
                <button type="button" id="resolveAccompAdultBtn" class="btn btn-sm btn-secondary">Adultes (payants)</button>
              </div>
            </div>
          `
              : ''
          }
        </div>

        <div class="stepper-list">
          ${
            state.inclusiveMode
              ? renderStepperRow('__inclusiveTotal', 'Total annoncé par le responsable', 'Calcule automatiquement les Enfants 5-17', state.inclusiveTotal, [5, 10])
              : ''
          }
          ${renderStepperRow('nbAdultes', 'Adultes (18-64)', 'Payants (1re cible de gratuité)', f.nbAdultes, [5])}
          ${renderStepperRow('nbAines', 'Aînés (65+)', 'Payants', f.nbAines, [5])}
          ${renderStepperRow('nbEtudiants', 'Étudiants (18-25)', 'Avec carte', f.nbEtudiants, [5])}
          ${renderStepperRow('nbEnfants517', 'Enfants (5-17)', state.inclusiveMode ? 'Calculé automatiquement' : 'Élèves / jeunes', f.nbEnfants517, [5, 10], state.inclusiveMode)}
          ${renderStepperRow('nbEnfants04Total', 'Enfants moins de 5 ans (0–4)', has04ServiceFee ? 'Frais de service activés → payants' : 'Gratuits (exclus du calcul)', f.nbEnfants04Total, [5])}
          ${
            show04ServiceChip
              ? `
                <div class="stepper-row" style="padding-top:8px;padding-bottom:8px">
                  <div class="stepper-info">
                    <span class="stepper-title">Frais de service (0–4 ans) ?</span>
                    <span class="stepper-hint">Salle de dîner ou salle réservée → entrent dans le calcul</span>
                  </div>
                  <div class="chip-row" style="margin:0;flex-shrink:0">
                    <button type="button" class="chip ${!has04ServiceFee ? 'is-active' : ''}" data-04-fee="off">Non</button>
                    <button type="button" class="chip ${has04ServiceFee ? 'is-active' : ''}" data-04-fee="on">Oui · payants</button>
                  </div>
                </div>
              `
              : ''
          }
        </div>
      </div>

      <!-- GRATUITÉS FONCTIONNELLES & RÉFÉRENCES -->
      <div>
        <h3 class="section-label">Gratuités fonctionnelles & non-payants</h3>
        <div class="stepper-list">
          ${renderStepperRow('nbBus', 'Autobus', '1 chauffeur gratuit / bus (+ 1 guide si TO)', f.nbBus, [])}
          ${showClasses ? renderStepperRow('nbClasses', 'Nombre de classes', '1 enseignant / classe (exclu si TO)', f.nbClasses, []) : ''}
          ${renderStepperRow('nbAccompagnateursBP', 'Accompagnateurs handicap / CAL', 'Ratio 1:1 (retiré avant ratio 21e)', f.nbAccompagnateursBP, [])}
          ${renderStepperRow('nbPremieresNations', 'Premières Nations (gratuits)', 'Gratuité automatique (exclus du calcul)', f.nbPremieresNations || 0, [])}
        </div>

        <div class="field-grid" style="margin-top:10px">
          <div class="field">
            <label for="draftOrderNumber"># de commande (BC / TO)</label>
            <input id="draftOrderNumber" type="text" class="mono" value="${escapeHtml(d.orderNumber || '')}" placeholder="Ex. 25-22024/1" />
          </div>
          <div class="field">
            <label for="draftBinNumber"># de Bac (optionnel)</label>
            <input id="draftBinNumber" type="text" class="mono" value="${escapeHtml(d.binNumber || '')}" placeholder="Ex. 14" />
          </div>
        </div>

        <div class="stepper-row" style="margin-top:10px">
          <div class="stepper-info">
            <span class="stepper-title">Groupe exigeant / interaction difficile</span>
            <span class="stepper-hint">Apparaît dans le Volet 1 du bilan (0 donnée personnelle)</span>
          </div>
          <button type="button" id="toggleDemandingBtn" class="toggle-pill ${d.isDemanding ? 'is-on' : ''}">
            ${d.isDemanding ? 'Oui' : 'Non'}
          </button>
        </div>
        ${
          d.isDemanding
            ? `<div class="field" style="margin-top:6px">
                <label for="draftDemandingNote">Note factuelle courte (sans nom de personne)</label>
                <input id="draftDemandingNote" type="text" value="${escapeHtml(d.demandingNote || '')}" placeholder="Ex. Écart effectif important, tension horaire…" />
              </div>`
            : ''
        }
      </div>
    </div>

    <div class="sheet-footer">
      <button type="button" id="validateBillingBtn" class="btn btn-primary btn-block">
        Valider et envoyer au Bassin
      </button>
      <div class="sheet-footer-row">
        <button type="button" id="lateBillingBtn" class="btn btn-secondary btn-sm">Fin de visite</button>
        <button type="button" id="markAbsentBtn" class="btn btn-ghost btn-sm" style="color:var(--status-alert)">${d.status === GROUP_STATUS.ABSENT ? 'Remettre attendu' : 'Absent'}</button>
        <button type="button" id="cancelSheetBtn" class="btn btn-ghost btn-sm">Fermer</button>
      </div>
    </div>
  `;

  bindSheetEvents();
}

function renderStepperRow(fieldKey, title, hint, val, quickSteps = [], disabled = false) {
  return `
    <div class="stepper-row">
      <div class="stepper-info">
        <span class="stepper-title">${escapeHtml(title)}</span>
        <span class="stepper-hint">${escapeHtml(hint)}</span>
      </div>
      <div class="stepper-controls">
        <button type="button" class="step-btn" data-step="${fieldKey}" data-delta="-1" aria-label="Diminuer ${escapeHtml(title)}" ${disabled ? 'disabled' : ''}>−</button>
        <input
          type="text"
          inputmode="numeric"
          pattern="[0-9]*"
          class="step-val"
          data-val-input="${fieldKey}"
          value="${Number(val || 0)}"
          aria-label="${escapeHtml(title)}"
          ${disabled ? 'readonly' : ''}
        />
        <button type="button" class="step-btn" data-step="${fieldKey}" data-delta="1" aria-label="Augmenter ${escapeHtml(title)}" ${disabled ? 'disabled' : ''}>+</button>
        ${quickSteps.map((s) => `<button type="button" class="step-btn step-btn-quick" data-step="${fieldKey}" data-delta="${s}" ${disabled ? 'disabled' : ''}>+${s}</button>`).join('')}
      </div>
    </div>
  `;
}

function renderGalaxyCard(calc, deltaMaster) {
  const deltaBadge =
    deltaMaster === null
      ? ''
      : `<span class="badge ${deltaMaster === 0 ? 'badge-ok' : 'badge-warn'} tabular">Master ${deltaMaster >= 0 ? `+${deltaMaster}` : deltaMaster}</span>`;

  const alertsHtml = calc.alerts.length
    ? `<div class="alert-stack">${calc.alerts
        .map((a) => `<div class="alert-box is-${a.severity}">${escapeHtml(a.message)}</div>`)
        .join('')}</div>`
    : '';

  const payingLinesHtml = calc.galaxyCard.payingLines.length
    ? calc.galaxyCard.payingLines
        .map(
          (l) => `
          <div class="gline">
            <div class="gline-left">
              <span class="gline-qty">${l.qty}</span>
              <span>${escapeHtml(l.label)}</span>
            </div>
            <div class="gline-tags">
              <span class="badge ${l.pluTag.includes('XTRA') ? 'badge-alert' : 'badge-primary'} mono">${escapeHtml(l.pluTag)}</span>
              ${l.recommendBU ? '<span class="badge badge-ok mono">BU</span>' : ''}
            </div>
          </div>
        `
        )
        .join('')
    : `<div class="gline"><span style="color:var(--color-text-secondary)">Aucune ligne payante à saisir</span></div>`;

  const gratLinesHtml = calc.galaxyCard.gratuityLines
    .map((l) => {
      let detail = '';
      if (l.type === 'GROUPE' && l.breakdown) {
        const parts = Object.entries(l.breakdown)
          .filter(([, n]) => n > 0)
          .map(([k, n]) => `${n} ${shortCat(k)}`);
        if (parts.length) detail = ` (${parts.join(' · ')})`;
      }
      return `
        <div class="gline">
          <div class="gline-left">
            <span class="gline-qty">${l.qty}</span>
            <span>${escapeHtml(l.label)}${escapeHtml(detail)}</span>
          </div>
          <div class="gline-tags">
            <span class="badge badge-ok">Gratuit</span>
            ${l.recommendBU ? '<span class="badge badge-ok mono">BU</span>' : ''}
          </div>
        </div>
      `;
    })
    .join('');

  const docsHtml = calc.galaxyCard.documents
    .map(
      (doc) =>
        `<span class="badge ${doc.code === 'FACTURE_AVEUGLE' ? 'badge-alert' : 'badge-neutral'}">${escapeHtml(doc.label)} (${doc.copies}×)</span>`
    )
    .join('');

  const cascadeHtml =
    calc.groupGratuities > 0
      ? `
      <details class="cascade-box">
        <summary>Ajuster la répartition des ${calc.groupGratuities} gratuité(s) groupe</summary>
        <div class="toggle-pills" style="margin-top:8px">
          ${['adultes', 'aines', 'etudiants', 'enfants517']
            .map((cat) => {
              const assigned = calc.gratuityDistribution[cat] || 0;
              return `<button type="button" class="toggle-pill ${assigned > 0 ? 'is-on' : ''}" data-cascade-bump="${cat}">${escapeHtml(shortCat(cat))} : ${assigned}</button>`;
            })
            .join('')}
          ${Object.keys(state.manualOverrides).length ? `<button type="button" class="toggle-pill" id="resetCascadeBtn">Auto</button>` : ''}
        </div>
      </details>
    `
      : '';

  return `
    <div class="galaxy-card" id="galaxyCard">
      <div class="galaxy-head">
        <h3 class="galaxy-title">Carte Galaxy · ${escapeHtml(calc.galaxyCard.pluPrefix)}</h3>
        ${deltaBadge}
      </div>

      <div class="galaxy-kpis">
        <div class="gkpi gkpi-primary">
          <span class="gkpi-label">Payants nets</span>
          <span class="gkpi-num">${calc.netPaying}</span>
        </div>
        <div class="gkpi">
          <span class="gkpi-label">Gratuités gr.</span>
          <span class="gkpi-num">${calc.groupGratuities}</span>
        </div>
        <div class="gkpi">
          <span class="gkpi-label">Total présents</span>
          <span class="gkpi-num">${calc.totalPresent}</span>
        </div>
      </div>

      ${alertsHtml}

      <div class="galaxy-lines">
        ${payingLinesHtml}
        ${gratLinesHtml}
      </div>

      ${cascadeHtml}

      <div class="group-meta-row">
        ${docsHtml}
      </div>

      <p class="checklist-line">Clôture : 2 copies · initiales/ligne · signature/page · matricule · avertir compostage</p>
    </div>
  `;
}

function shortCat(k) {
  return (
    {
      adultes: 'Adultes',
      aines: 'Aînés',
      etudiants: 'Étudiants',
      enfants517: 'Enfants 5-17',
      enfants04Payants: '0-4 frais'
    }[k] || k
  );
}

function bindSheetEvents() {
  const s = els.groupSheet;
  const d = state.draft;

  s.querySelector('#closeSheetBtn')?.addEventListener('click', closeGroupSheet);
  s.querySelector('#cancelSheetBtn')?.addEventListener('click', closeGroupSheet);

  s.querySelector('#togglePauseTimerBtn')?.addEventListener('click', () => {
    if (state.activeTimer.paused) {
      state.activeTimer = startGroupTimer(state.activeTimer, Date.now());
    } else {
      state.activeTimer = pauseGroupTimer(state.activeTimer, Date.now());
    }
    renderGroupSheet();
  });

  s.querySelector('#draftGroupName')?.addEventListener('input', (e) => {
    d.groupName = e.target.value;
    s.querySelector('#sheetTitle').textContent = d.groupName || 'Nouveau groupe imprévu';
    refreshGalaxyCardOnly();
  });

  s.querySelector('#draftGroupType')?.addEventListener('change', (e) => {
    d.groupType = e.target.value;
    if (d.groupType === GROUP_TYPES.TOUR_OPERATEUR) d.viaTourOperator = true;
    state.manualOverrides = {};
    renderGroupSheet();
  });

  s.querySelector('#draftMuseum')?.addEventListener('change', (e) => {
    d.museum = e.target.value;
    renderGroupSheet();
  });

  s.querySelectorAll('[data-visit-order]').forEach((btn) => {
    btn.addEventListener('click', () => {
      d.visitOrderIndex = Number(btn.dataset.visitOrder);
      renderGroupSheet();
    });
  });

  s.querySelectorAll('[data-toggle]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const k = btn.dataset.toggle;
      d[k] = !d[k];
      renderGroupSheet();
    });
  });

  s.querySelector('#toggleInclusiveBtn')?.addEventListener('click', () => {
    state.inclusiveMode = !state.inclusiveMode;
    if (state.inclusiveMode) {
      state.inclusiveTotal = getCurrentCalculation().totalPresent || d.expectedCount || 0;
    }
    renderGroupSheet();
  });

  s.querySelectorAll('[data-step]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const key = btn.dataset.step;
      const delta = Number(btn.dataset.delta);
      if (key === '__inclusiveTotal') {
        state.inclusiveTotal = Math.max(0, Number(state.inclusiveTotal || 0) + delta);
      } else {
        const was04FeeActive = Number(d.formInput.nbEnfants04Payants || 0) > 0;
        d.formInput[key] = Math.max(0, Number(d.formInput[key] || 0) + delta);
        if (key === 'nbEnfants04Total') {
          d.formInput.nbEnfants04Payants = was04FeeActive ? d.formInput.nbEnfants04Total : 0;
        }
      }
      renderGroupSheet();
    });
  });

  s.querySelectorAll('[data-val-input]').forEach((inp) => {
    inp.addEventListener('change', () => {
      const key = inp.dataset.valInput;
      const n = Math.max(0, parseInt(inp.value, 10) || 0);
      if (key === '__inclusiveTotal') {
        state.inclusiveTotal = n;
      } else {
        const was04FeeActive = Number(d.formInput.nbEnfants04Payants || 0) > 0;
        d.formInput[key] = n;
        if (key === 'nbEnfants04Total') {
          d.formInput.nbEnfants04Payants = was04FeeActive ? d.formInput.nbEnfants04Total : 0;
        }
      }
      renderGroupSheet();
    });
  });

  s.querySelectorAll('[data-04-fee]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const enabled = btn.dataset['04Fee'] === 'on';
      d.formInput.nbEnfants04Payants = enabled ? Number(d.formInput.nbEnfants04Total || 0) : 0;
      renderGroupSheet();
    });
  });

  s.querySelector('#draftOrderNumber')?.addEventListener('input', (e) => {
    d.orderNumber = e.target.value.trim();
    refreshGalaxyCardOnly();
  });

  s.querySelector('#draftBinNumber')?.addEventListener('input', (e) => {
    d.binNumber = e.target.value.trim();
  });

  s.querySelector('#toggleDemandingBtn')?.addEventListener('click', () => {
    d.isDemanding = !d.isDemanding;
    if (!d.isDemanding) d.demandingNote = '';
    renderGroupSheet();
  });

  s.querySelector('#draftDemandingNote')?.addEventListener('input', (e) => {
    d.demandingNote = e.target.value;
  });

  s.querySelector('#markAbsentBtn')?.addEventListener('click', async () => {
    d.status = d.status === GROUP_STATUS.ABSENT ? GROUP_STATUS.ATTENDU : GROUP_STATUS.ABSENT;
    await state.store.saveGroup(d);
    await state.store.appendEvent('group_status_changed', state.shiftDateISO, {
      groupId: d.id,
      status: d.status
    });
    state.groups = await state.store.listGroupsForDate(state.shiftDateISO);
    closeGroupSheet();
    renderAll();
    showToast(d.status === GROUP_STATUS.ABSENT ? 'Groupe marqué absent' : 'Groupe remis en attendu');
  });

  s.querySelectorAll('[data-cascade-bump]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const cat = btn.dataset.cascadeBump;
      const calc = getCurrentCalculation();
      const next = ((state.manualOverrides[cat] ?? calc.gratuityDistribution[cat] ?? 0) + 1) % (calc.groupGratuities + 1);
      state.manualOverrides = { [cat]: next };
      renderGroupSheet();
    });
  });

  s.querySelector('#resetCascadeBtn')?.addEventListener('click', () => {
    state.manualOverrides = {};
    renderGroupSheet();
  });

  // Voice dictation handlers
  const applyTranscript = (text) => {
    state.voiceTranscript = text;
    const parsed = parseVoiceTranscript(text);
    if (!parsed.hasAnyMatch) {
      showToast('Aucun chiffre ou catégorie détecté dans la dictée');
      return;
    }
    Object.assign(d.formInput, parsed.fields);
    if (parsed.inferred.groupType) d.groupType = parsed.inferred.groupType;
    if (parsed.inferred.viaTourOperator) d.viaTourOperator = true;
    if (parsed.inferred.visitOrderIndex) d.visitOrderIndex = parsed.inferred.visitOrderIndex;
    if (parsed.inferred.isBillable) d.isBillable = true;
    state.ambiguousCompanions = parsed.ambiguousCompanions;
    renderGroupSheet();
    showToast('Dictée appliquée aux effectifs');
  };

  s.querySelector('#applyVoiceTextBtn')?.addEventListener('click', () => {
    const val = s.querySelector('#voiceTextInput')?.value || '';
    applyTranscript(val);
  });

  s.querySelector('#voiceTextInput')?.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      applyTranscript(e.target.value);
    }
  });

  s.querySelector('#voiceMicBtn')?.addEventListener('click', () => {
    const SpeechRec = window.SpeechRecognition || window.webkitSpeechRecognition;
    if (!SpeechRec) {
      showToast('Micro Web Speech indisponible ici — saisis la phrase dans le champ');
      s.querySelector('#voiceTextInput')?.focus();
      return;
    }
    const rec = new SpeechRec();
    rec.lang = 'fr-CA';
    rec.interimResults = false;
    rec.maxAlternatives = 1;
    state.voiceListening = true;
    renderGroupSheet();
    rec.onresult = (ev) => {
      state.voiceListening = false;
      const said = ev.results?.[0]?.[0]?.transcript || '';
      applyTranscript(said);
    };
    rec.onerror = () => {
      state.voiceListening = false;
      renderGroupSheet();
      showToast('Dictée interrompue ou micro refusé');
    };
    rec.onend = () => {
      if (state.voiceListening) {
        state.voiceListening = false;
        renderGroupSheet();
      }
    };
    rec.start();
  });

  s.querySelector('#resolveAccompBPBtn')?.addEventListener('click', () => {
    d.formInput.nbAccompagnateursBP = Number(d.formInput.nbAccompagnateursBP || 0) + state.ambiguousCompanions;
    state.ambiguousCompanions = 0;
    renderGroupSheet();
  });

  s.querySelector('#resolveAccompAdultBtn')?.addEventListener('click', () => {
    d.formInput.nbAdultes = Number(d.formInput.nbAdultes || 0) + state.ambiguousCompanions;
    state.ambiguousCompanions = 0;
    renderGroupSheet();
  });

  s.querySelector('#validateBillingBtn')?.addEventListener('click', () => finalizeGroup(GROUP_STATUS.VISITE));
  s.querySelector('#lateBillingBtn')?.addEventListener('click', () => finalizeGroup(GROUP_STATUS.FIN_DE_VISITE));
}

function refreshGalaxyCardOnly() {
  const card = els.groupSheet.querySelector('#galaxyCard');
  if (!card || !state.draft) return;
  const calc = getCurrentCalculation();
  const deltaMaster = state.draft.expectedCount != null ? calc.totalPresent - state.draft.expectedCount : null;
  const temp = document.createElement('div');
  temp.innerHTML = renderGalaxyCard(calc, deltaMaster);
  const newCard = temp.firstElementChild;
  card.replaceWith(newCard);
  newCard.querySelectorAll('[data-cascade-bump]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const cat = btn.dataset.cascadeBump;
      const cur = getCurrentCalculation();
      const next = ((state.manualOverrides[cat] ?? cur.gratuityDistribution[cat] ?? 0) + 1) % (cur.groupGratuities + 1);
      state.manualOverrides = { [cat]: next };
      renderGroupSheet();
    });
  });
  newCard.querySelector('#resetCascadeBtn')?.addEventListener('click', () => {
    state.manualOverrides = {};
    renderGroupSheet();
  });
}

async function finalizeGroup(targetStatus) {
  const d = state.draft;
  if (!d) return;
  const calc = getCurrentCalculation();
  const nowMs = Date.now();

  if (targetStatus === GROUP_STATUS.VISITE) {
    const finished = stopGroupTimer(state.activeTimer, nowMs);
    d.billedAtMs = finished.finishedAtMs;
    d.billingDurationSec = finished.durationSec;
  } else {
    // Facturation fin de visite: enters museum without holding stopwatch
    d.billedAtMs = null;
    d.billingDurationSec = null;
  }

  d.status = targetStatus;
  d.lastCalculation = calc;
  if (!d.groupName) d.groupName = `Groupe imprévu ${formatTimeHHMM(nowMs)}`;

  await state.store.saveGroup(d);
  await state.store.appendEvent(
    targetStatus === GROUP_STATUS.VISITE ? 'group_billed' : 'group_sent_late_billing',
    state.shiftDateISO,
    {
      groupId: d.id,
      museum: d.museum,
      totalPresent: calc.totalPresent,
      netPaying: calc.netPaying,
      groupGratuities: calc.groupGratuities,
      durationSec: d.billingDurationSec
    }
  );

  state.groups = await state.store.listGroupsForDate(state.shiftDateISO);
  closeGroupSheet();
  renderAll();
  showToast(
    targetStatus === GROUP_STATUS.VISITE
      ? `Facturation validée · ${calc.totalPresent} présents enregistrés`
      : `Entré en visite (facturation prévue en fin de visite)`
  );
  if (targetStatus === GROUP_STATUS.VISITE) {
    showGentleEmotionHinge();
  }
}

// ============================================================================
// DRAWER : SETTINGS & BILAN DU QUART
// ============================================================================
function openDrawer(mode) {
  els.drawerOverlay.hidden = false;
  document.body.style.overflow = 'hidden';

  if (mode === 'import_master') {
    renderImportMasterDrawer();
    return;
  }
  if (mode === 'audit_billing') {
    renderAuditBillingDrawer();
    return;
  }

  if (mode === 'historique') {
    renderHistoriqueDrawer();
    return;
  }

  if (mode === 'settings') {
    els.drawerSheet.innerHTML = `
      <div class="sheet-header">
        <div class="sheet-title-wrap">
          <h2 id="drawerTitle" class="sheet-title">Réglages locaux</h2>
          <span class="brand-sub">100 % hors-ligne · zéro donnée personnelle</span>
        </div>
        <button type="button" id="closeDrawerBtn" class="icon-btn" aria-label="Fermer">
          <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><path d="M18 6L6 18M6 6l12 12"/></svg>
        </button>
      </div>
      <div class="sheet-body">
        <div class="stepper-row">
          <div class="stepper-info">
            <span class="stepper-title">Mode poste</span>
            <span class="stepper-hint">Caisse (défaut) ou Scan / Compostage (# de Bac)</span>
          </div>
          <div class="segmented">
            <button type="button" class="seg-btn ${state.settings.stationMode === 'caisse' ? 'is-active' : ''}" data-setting-station="caisse">Caisse</button>
            <button type="button" class="seg-btn ${state.settings.stationMode === 'scan' ? 'is-active' : ''}" data-setting-station="scan">Scan</button>
          </div>
        </div>

        <div class="stepper-row">
          <div class="stepper-info">
            <span class="stepper-title">Chronomètre visible au comptoir</span>
            <span class="stepper-hint">Caché par défaut (tourne en silence pour le bilan privé)</span>
          </div>
          <button type="button" id="toggleShowTimerBtn" class="toggle-pill ${state.settings.showTimer ? 'is-on' : ''}">
            ${state.settings.showTimer ? 'Visible' : 'Caché'}
          </button>
        </div>

        <div class="stepper-row">
          <div class="stepper-info">
            <span class="stepper-title">Ratio CDJ Ville de Montréal</span>
            <span class="stepper-hint">Grille 2025 : seuil 10 payants · gratuité 1/11e</span>
          </div>
          <div class="segmented">
            <button type="button" class="seg-btn ${state.settings.cdjVilleDivisor === 11 ? 'is-active' : ''}" data-cdj-div="11">1/11e</button>
            <button type="button" class="seg-btn ${state.settings.cdjVilleDivisor === 10 ? 'is-active' : ''}" data-cdj-div="10">1/10</button>
          </div>
        </div>

        <div class="card" style="display:flex;flex-direction:column;gap:8px">
          <span class="section-label" style="margin:0">Tests & données du jour</span>
          <button type="button" id="drawerLoadDemoBtn" class="btn btn-secondary btn-sm btn-block">Charger journée démo fictive</button>
          <button type="button" id="drawerClearDayBtn" class="btn btn-ghost btn-sm btn-block" style="color:var(--status-alert)">Vider le registre d’aujourd’hui</button>
        </div>
      </div>
    `;

    els.drawerSheet.querySelector('#closeDrawerBtn')?.addEventListener('click', closeDrawer);
    els.drawerSheet.querySelectorAll('[data-setting-station]').forEach((b) => {
      b.addEventListener('click', async () => {
        state.settings = await state.store.saveSettings({ stationMode: b.dataset.settingStation });
        renderComptoir();
        openDrawer('settings');
      });
    });
    els.drawerSheet.querySelector('#toggleShowTimerBtn')?.addEventListener('click', async () => {
      state.settings = await state.store.saveSettings({ showTimer: !state.settings.showTimer });
      openDrawer('settings');
    });
    els.drawerSheet.querySelectorAll('[data-cdj-div]').forEach((b) => {
      b.addEventListener('click', async () => {
        state.settings = await state.store.saveSettings({ cdjVilleDivisor: Number(b.dataset.cdjDiv) });
        openDrawer('settings');
      });
    });
    els.drawerSheet.querySelector('#drawerLoadDemoBtn')?.addEventListener('click', async () => {
      closeDrawer();
      await loadDemoShift();
    });
    els.drawerSheet.querySelector('#drawerClearDayBtn')?.addEventListener('click', async () => {
      await state.store.clearDateGroups(state.shiftDateISO);
      state.groups = [];
      closeDrawer();
      renderAll();
      showToast('Registre du jour vidé');
    });
  } else {
    renderBilanDrawer();
  }
}

function renderBilanDrawer() {
  const s = computeShiftSummary(state.groups, state.settings.activeMuseum);
  const avg = s.avgBillingSec !== null ? formatDurationMMSS(s.avgBillingSec) : '--:--';
  const emo = computeEmotionSynthesis(state.emotionDrops, []);
  const includePrivate = Boolean(state.bilanIncludePrivate);

  els.drawerSheet.innerHTML = `
    <div class="sheet-header no-print">
      <div class="sheet-title-wrap">
        <h2 id="drawerTitle" class="sheet-title">Bilan du jour</h2>
        <span class="brand-sub">${escapeHtml(museumLabel(state.settings.activeMuseum))} · ${escapeHtml(formatFrenchDate(state.shiftDateISO))}</span>
      </div>
      <button type="button" id="closeDrawerBtn" class="icon-btn" aria-label="Fermer">
        <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><path d="M18 6L6 18M6 6l12 12"/></svg>
      </button>
    </div>
    <div class="sheet-body" id="bilanPrintableArea">
      <div class="print-only-header">
        <strong>Risonatore — Bilan du jour</strong> · ${escapeHtml(museumLabel(state.settings.activeMuseum))} · ${escapeHtml(formatFrenchDate(state.shiftDateISO))}
      </div>

      <!-- VOLET 1 : OPÉRATIONNEL (0 PII, 0 ÉMOTION) -->
      <section class="bilan-section">
        <h3 class="section-label">Volet 1 · Opérationnel (partageable · 0 PII)</h3>
        <div class="kpi-grid-2x2">
          <div class="kpi-card" style="cursor:default">
            <span class="kpi-label">Passés / Prévus</span>
            <span class="kpi-value">${s.visitedCount} / ${s.totalGroups}</span>
            <span class="kpi-sub">${s.walkIns} imprévu(s) · ${s.absentCount} absent(s)</span>
          </div>
          <div class="kpi-card" style="cursor:default">
            <span class="kpi-label">Visiteurs réels</span>
            <span class="kpi-value">${s.totalRealVisitors}</span>
            <span class="kpi-sub">${s.totalNetPaying} payants · ${s.totalGroupGratuities} grat.</span>
          </div>
          <div class="kpi-card" style="cursor:default">
            <span class="kpi-label">Ponctualité</span>
            <span class="kpi-value">${s.punctuality.onTime + s.punctuality.early} à l’h.</span>
            <span class="kpi-sub">${s.punctuality.late} en retard (moy. +${s.punctuality.avgLateMin} min)</span>
          </div>
          <div class="kpi-card" style="cursor:default">
            <span class="kpi-label">Exigeants</span>
            <span class="kpi-value">${s.demandingCount}</span>
            <span class="kpi-sub">interaction(s) signalée(s)</span>
          </div>
        </div>

        ${
          s.lateVisitedGroups.length > 0
            ? `<div class="bilan-list-box">
                <strong>Groupes en retard (${s.lateVisitedGroups.length})</strong>
                <ul>${s.lateVisitedGroups.map((g) => `<li><span class="mono">${escapeHtml(g.reservationId)}</span> ${escapeHtml(g.groupName)} · <strong>+${g.deltaMin} min</strong></li>`).join('')}</ul>
              </div>`
            : ''
        }
        ${
          s.absentGroups.length > 0
            ? `<div class="bilan-list-box">
                <strong>Groupes absents (${s.absentGroups.length})</strong>
                <ul>${s.absentGroups.map((g) => `<li><span class="mono">${escapeHtml(g.reservationId)}</span> ${escapeHtml(g.groupName)}${g.scheduledTime ? ` (${escapeHtml(g.scheduledTime)})` : ''}</li>`).join('')}</ul>
              </div>`
            : ''
        }
        ${
          s.demandingGroups.length > 0
            ? `<div class="bilan-list-box">
                <strong>Groupes exigeants (${s.demandingGroups.length})</strong>
                <ul>${s.demandingGroups.map((g) => `<li><span class="mono">${escapeHtml(g.reservationId)}</span> ${escapeHtml(g.groupName)}${g.demandingNote ? ` — ${escapeHtml(g.demandingNote)}` : ''}</li>`).join('')}</ul>
              </div>`
            : ''
        }
      </section>

      <!-- CHOIX VOLET 2 PRIVÉ -->
      <div class="stepper-row no-print">
        <div class="stepper-info">
          <span class="stepper-title">Inclure le Volet 2 privé</span>
          <span class="stepper-hint">Temps moyen, groupes les plus longs & émotions du quart</span>
        </div>
        <button type="button" id="toggleBilanPrivateBtn" class="toggle-pill ${includePrivate ? 'is-on' : ''}">
          ${includePrivate ? 'Inclus' : 'Masqué'}
        </button>
      </div>

      ${
        includePrivate
          ? `
            <section class="bilan-section">
              <h3 class="section-label">Volet 2 · Privé du préposé (temps & émotions)</h3>
              <div class="kpi-grid-2x2">
                <div class="kpi-card" style="cursor:default">
                  <span class="kpi-label">Moy. / transaction</span>
                  <span class="kpi-value">${avg}</span>
                  <span class="kpi-sub">${s.billedSampleCount} dossier(s) mesurés</span>
                </div>
                <div class="kpi-card" style="cursor:default">
                  <span class="kpi-label">Émotions saisies</span>
                  <span class="kpi-value">${emo.count}</span>
                  <span class="kpi-sub">${emo.dominant ? `Dominante : ${escapeHtml(emo.dominant.label)}` : 'Aucune touche'}</span>
                </div>
              </div>
              ${
                s.longestGroups.length > 0
                  ? `<div class="bilan-list-box">
                      <strong>Transactions les plus longues</strong>
                      <ul>${s.longestGroups.map((g) => `<li><span class="mono">${escapeHtml(g.reservationId)}</span> ${escapeHtml(g.groupName)} · <strong>${formatDurationMMSS(g.durationSec)}</strong>${g.isDemanding ? ' · Exigeant' : ''}</li>`).join('')}</ul>
                    </div>`
                  : ''
              }
              ${
                emo.count > 0
                  ? `<div class="bilan-list-box">
                      <strong>Fluctuations émotionnelles (${emo.openPct} % lumineux / ${emo.heavyPct} % tendu)</strong>
                      <p style="margin:4px 0 0;font-size:13px;color:var(--color-text-secondary)">${escapeHtml(emo.summarySentences.join(' '))}</p>
                    </div>`
                  : ''
              }
            </section>
          `
          : ''
      }

      <div class="no-print" style="display:flex;flex-direction:column;gap:8px;margin-top:4px">
        <button type="button" id="printBilanBtn" class="btn btn-primary btn-block">
          ${includePrivate ? 'Imprimer / PDF (Rapport complet)' : 'Imprimer / PDF (Volet 1 seul)'}
        </button>
        <button type="button" id="exportOpsBtn" class="btn btn-secondary btn-block">
          ${includePrivate ? 'Télécharger JSON complet (avec volet privé)' : 'Télécharger JSON (Volet 1 opérationnel seul)'}
        </button>
      </div>
    </div>
  `;

  els.drawerSheet.querySelector('#closeDrawerBtn')?.addEventListener('click', closeDrawer);
  els.drawerSheet.querySelector('#toggleBilanPrivateBtn')?.addEventListener('click', () => {
    state.bilanIncludePrivate = !state.bilanIncludePrivate;
    renderBilanDrawer();
  });
  els.drawerSheet.querySelector('#printBilanBtn')?.addEventListener('click', () => {
    window.print();
  });
  els.drawerSheet.querySelector('#exportOpsBtn')?.addEventListener('click', async () => {
    const snap = await state.store.exportOperationsSnapshot(state.shiftDateISO);
    const payload = includePrivate
      ? { ...snap, privateReflection: { avgBillingSec: s.avgBillingSec, longestGroups: s.longestGroups, emotions: state.emotionDrops } }
      : snap;
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = includePrivate ? `risonatore-complet-${state.shiftDateISO}.json` : `risonatore-volet1-${state.shiftDateISO}.json`;
    a.click();
    URL.revokeObjectURL(url);
    showToast(includePrivate ? 'JSON complet téléchargé' : 'JSON opérationnel (Volet 1) téléchargé');
  });
}

function renderHistoriqueDrawer() {
  const treated = state.groups
    .filter((g) => g.status === GROUP_STATUS.VISITE || g.status === GROUP_STATUS.FIN_DE_VISITE || g.status === GROUP_STATUS.ABSENT)
    .sort((a, b) => (b.billedAtMs || 0) - (a.billedAtMs || 0));

  els.drawerSheet.innerHTML = `
    <div class="sheet-header">
      <div class="sheet-title-wrap">
        <h2 id="drawerTitle" class="sheet-title">Historique du jour</h2>
        <span class="brand-sub">${treated.length} dossier(s) traité(s) · suivi des passages</span>
      </div>
      <button type="button" id="closeDrawerBtn" class="icon-btn" aria-label="Fermer">
        <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><path d="M18 6L6 18M6 6l12 12"/></svg>
      </button>
    </div>
    <div class="sheet-body">
      ${
        treated.length === 0
          ? `<div class="card empty-card"><h2>Aucun passage enregistré</h2><p>Les groupes validés à la caisse ou marqués absents apparaîtront ici.</p></div>`
          : `<div class="group-list">
              ${treated
                .map((g) => {
                  const dur = Number.isFinite(g.billingDurationSec) ? formatDurationMMSS(g.billingDurationSec) : '--:--';
                  return `
                    <article class="group-card" data-hist-group="${escapeHtml(g.id)}">
                      <div class="group-card-top">
                        <div class="group-id-line">
                          <span class="res-id">${escapeHtml(g.reservationId || 'IMPRÉVU ==')}</span>
                          <span class="group-time">${escapeHtml(museumLabel(g.museum))}</span>
                        </div>
                        <span class="badge ${g.status === GROUP_STATUS.ABSENT ? 'badge-neutral' : 'badge-ok'}">${escapeHtml(getGroupLiveBadge(g).text)}</span>
                      </div>
                      <h3 class="group-name">${escapeHtml(g.groupName || 'Groupe sans nom')}</h3>
                      <div class="group-meta-row">
                        ${g.lastCalculation ? `<span class="badge badge-neutral tabular">${g.lastCalculation.totalPresent} pers. · ${g.lastCalculation.groupGratuities} grat.</span>` : ''}
                        ${g.arrivalPunctuality?.label ? `<span class="badge ${g.arrivalPunctuality.status === 'en_retard' ? 'badge-warn' : 'badge-neutral'}">${escapeHtml(g.arrivalPunctuality.label)}</span>` : ''}
                        <span class="badge badge-neutral mono">Durée ${dur}</span>
                        ${g.isDemanding ? '<span class="badge badge-alert">Exigeant</span>' : ''}
                      </div>
                    </article>
                  `;
                })
                .join('')}
            </div>`
      }
    </div>
  `;

  els.drawerSheet.querySelector('#closeDrawerBtn')?.addEventListener('click', closeDrawer);
  els.drawerSheet.querySelectorAll('[data-hist-group]').forEach((card) => {
    card.addEventListener('click', () => {
      closeDrawer();
      openGroupSheet(card.dataset.histGroup);
    });
  });
}

function closeDrawer() {
  els.drawerOverlay.hidden = true;
  document.body.style.overflow = '';
}

// ============================================================================
// TRANCHE 2 DRAWERS : IMPORT MASTER (PDF + PHOTO PP-OCR) & VÉRIFICATEUR FACTURE
// ============================================================================
function renderImportMasterDrawer() {
  const preview = state.importPreview;
  const previewHtml = preview
    ? `
      <div class="card" style="display:flex;flex-direction:column;gap:10px">
        <div class="group-card-top">
          <strong style="font-size:15px">Aperçu Master · ${escapeHtml(preview.targetDateISO)}</strong>
          <span class="badge badge-ok">PII purgées en RAM</span>
        </div>
        <div class="group-meta-row">
          <span class="badge badge-primary">${preview.groups.length} groupe(s)</span>
          ${preview.filteredOutOtherDayRows > 0 ? `<span class="badge badge-neutral">${preview.filteredOutOtherDayRows} ligne(s) J+1 ignorées</span>` : ''}
          ${preview.internalBlocks.length > 0 ? `<span class="badge badge-neutral">${preview.internalBlocks.length} bloc(s) interne(s) exclu(s)</span>` : ''}
          <span class="badge ${preview.reconciliation.matches ? 'badge-ok' : 'badge-warn'}">
            ${preview.reconciliation.matches ? 'Réconciliation Page 1 OK' : `Écart Page 1 (${preview.reconciliation.mismatches.length})`}
          </span>
        </div>
        ${
          preview.capacityWarnings.length > 0
            ? `<div class="alert-stack">${preview.capacityWarnings.map((w) => `<div class="alert-box is-warn">${escapeHtml(w.message)}</div>`).join('')}</div>`
            : ''
        }
        <button type="button" id="confirmImportMasterBtn" class="btn btn-primary btn-block">
          Charger ces ${preview.groups.length} groupe(s) dans le registre
        </button>
      </div>
    `
    : '';

  els.drawerSheet.innerHTML = `
    <div class="sheet-header">
      <div class="sheet-title-wrap">
        <h2 id="drawerTitle" class="sheet-title">Importer le Master du jour</h2>
        <span class="brand-sub">100 % local · contacts, téléphones, courriels et adresses supprimés en RAM</span>
      </div>
      <button type="button" id="closeDrawerBtn" class="icon-btn" aria-label="Fermer">
        <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><path d="M18 6L6 18M6 6l12 12"/></svg>
      </button>
    </div>
    <div class="sheet-body">
      <div class="file-drop-grid">
        <label class="file-btn">
          <span>Fichier PDF Master</span>
          <span class="file-btn-sub">Instantané (11 pages &lt; 1 s)</span>
          <input type="file" id="masterPdfInput" accept="application/pdf,.pdf" />
        </label>
        <label class="file-btn">
          <span>Photo Master papier</span>
          <span class="file-btn-sub">PP-OCR local sur iPhone</span>
          <input type="file" id="masterPhotoInput" accept="image/*" multiple capture="environment" />
        </label>
      </div>

      ${state.importStatus ? `<div class="status-banner">${escapeHtml(state.importStatus)}</div>` : ''}
      ${previewHtml}

      <details>
        <summary style="font-size:13px;font-weight:600;color:var(--color-secondary);cursor:pointer">Ou coller du texte Master SSRS</summary>
        <div style="display:flex;flex-direction:column;gap:8px;margin-top:8px">
          <textarea id="masterPasteArea" class="paste-area" placeholder="Coller ici le texte extrait du Master…"></textarea>
          <button type="button" id="parseMasterPasteBtn" class="btn btn-secondary btn-sm">Analyser le texte collé</button>
        </div>
      </details>
    </div>
  `;

  els.drawerSheet.querySelector('#closeDrawerBtn')?.addEventListener('click', closeDrawer);

  els.drawerSheet.querySelector('#masterPdfInput')?.addEventListener('change', async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      state.importPreview = null;
      state.importStatus = 'Lecture du PDF Master en local…';
      renderImportMasterDrawer();
      const { pages } = await extractTextPagesFromPdfFile(file, (st) => {
        state.importStatus = st;
        const b = els.drawerSheet.querySelector('.status-banner');
        if (b) b.textContent = st;
      });
      state.importPreview = parseMasterText(pages, state.rules, { fallbackShiftDateISO: state.shiftDateISO });
      state.importStatus = `PDF analysé (${pages.length} page(s)).`;
      renderImportMasterDrawer();
    } catch (err) {
      state.importStatus = `Erreur lecture PDF : ${err.message}`;
      renderImportMasterDrawer();
    }
  });

  els.drawerSheet.querySelector('#masterPhotoInput')?.addEventListener('change', async (e) => {
    const files = [...(e.target.files || [])];
    if (!files.length) return;
    try {
      state.importPreview = null;
      const pages = [];
      for (let i = 0; i < files.length; i++) {
        state.importStatus = `PP-OCR local photo ${i + 1} / ${files.length}…`;
        renderImportMasterDrawer();
        const res = await runLocalPhotoOcr(files[i], {
          screenMode: false,
          autoCropWhiteSheet: true,
          onStatus: (st) => {
            const b = els.drawerSheet.querySelector('.status-banner');
            if (b) b.textContent = `Photo ${i + 1}/${files.length} · ${st}`;
          }
        });
        pages.push(res.text);
      }
      state.importPreview = parseMasterText(pages, state.rules, { fallbackShiftDateISO: state.shiftDateISO });
      state.importStatus = `${files.length} photo(s) analysée(s) localement.`;
      renderImportMasterDrawer();
    } catch (err) {
      state.importStatus = `Erreur PP-OCR : ${err.message}`;
      renderImportMasterDrawer();
    }
  });

  els.drawerSheet.querySelector('#parseMasterPasteBtn')?.addEventListener('click', () => {
    const txt = els.drawerSheet.querySelector('#masterPasteArea')?.value || '';
    if (!txt.trim()) return;
    state.importPreview = parseMasterText(txt, state.rules, { fallbackShiftDateISO: state.shiftDateISO });
    state.importStatus = 'Texte Master analysé.';
    renderImportMasterDrawer();
  });

  els.drawerSheet.querySelector('#confirmImportMasterBtn')?.addEventListener('click', async () => {
    if (!state.importPreview) return;
    const imported = state.importPreview.groups;
    for (const g of imported) {
      // Align imported groups with today's active shift key while preserving Master date metadata
      g.shiftDateISO = state.shiftDateISO;
      await state.store.saveGroup(g);
    }
    await state.store.appendEvent('master_imported', state.shiftDateISO, {
      count: imported.length,
      masterDateISO: state.importPreview.targetDateISO
    });
    state.groups = await state.store.listGroupsForDate(state.shiftDateISO);
    state.importPreview = null;
    state.importStatus = '';
    closeDrawer();
    renderAll();
    showToast(`Master importé : ${imported.length} groupe(s) (0 PII)`);
  });
}

function renderAuditBillingDrawer() {
  const results = state.auditResults;
  const resultsHtml = results
    ? results
        .map((r) => {
          const stClass = r.audit.status === 'ANOMALIE' ? 'is-anomalie' : r.audit.status === 'CONFORME' ? 'is-conforme' : '';
          const badgeClass = r.audit.status === 'ANOMALIE' ? 'badge-alert' : r.audit.status === 'CONFORME' ? 'badge-ok' : 'badge-warn';
          return `
          <div class="audit-card ${stClass}">
            <div class="group-card-top">
              <div class="group-id-line">
                <span class="res-id">${escapeHtml(r.parsed.reservationId || `Page ${r.pageIndex}`)}</span>
                <span class="group-time">${escapeHtml(r.parsed.documentType)}</span>
              </div>
              <span class="badge ${badgeClass}">${escapeHtml(formatAuditStatusLabel(r.audit.status))}</span>
            </div>
            <div class="group-meta-row">
              ${r.masterMatched ? '<span class="badge badge-primary">Croisé avec Master</span>' : '<span class="badge badge-neutral">Hors Master</span>'}
              ${r.audit.museumSummaries.map((m) => `<span class="badge badge-neutral tabular">${escapeHtml(museumLabel(m.museum))} : ${m.netPaying} pay. + ${m.actualGroupGratuities} grat. (att. ${m.expectedGroupGratuities})</span>`).join('')}
            </div>
            ${
              r.audit.findings.length > 0
                ? `<div class="alert-stack">${r.audit.findings
                    .map(
                      (f) =>
                        `<div class="alert-box is-${f.severity === 'error' ? 'alert' : f.severity}">${escapeHtml(f.message)}</div>`
                    )
                    .join('')}</div>`
                : '<div class="alert-box is-info">Aucune anomalie détectée sur cette facturation.</div>'
            }
          </div>
        `;
        })
        .join('')
    : '';

  const uncertainHtml =
    state.auditUncertainLines.length > 0
      ? `
      <div class="alert-box is-warn">
        <strong>Zones OCR incertaines à vérifier à l’œil (${state.auditUncertainLines.length}) :</strong>
        ${state.auditUncertainLines.slice(0, 4).map((u) => `<div>« ${escapeHtml(u.text)} » (${Math.round(u.confidence * 100)} %)</div>`).join('')}
      </div>
    `
      : '';

  els.drawerSheet.innerHTML = `
    <div class="sheet-header">
      <div class="sheet-title-wrap">
        <h2 id="drawerTitle" class="sheet-title">Vérifier une facturation</h2>
        <span class="brand-sub">Contrôle gratuités, XTRA, TP & croisement Master par # résa</span>
      </div>
      <button type="button" id="closeDrawerBtn" class="icon-btn" aria-label="Fermer">
        <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><path d="M18 6L6 18M6 6l12 12"/></svg>
      </button>
    </div>
    <div class="sheet-body">
      <div class="file-drop-grid">
        <label class="file-btn">
          <span>PDF Preuve / Demande</span>
          <span class="file-btn-sub">1 ou plusieurs pages</span>
          <input type="file" id="auditPdfInput" accept="application/pdf,.pdf" />
        </label>
        <label class="file-btn">
          <span>Photo écran / papier</span>
          <span class="file-btn-sub">Anti-moiré · PP-OCR</span>
          <input type="file" id="auditPhotoInput" accept="image/*" capture="environment" />
        </label>
      </div>

      ${state.auditStatus ? `<div class="status-banner">${escapeHtml(state.auditStatus)}</div>` : ''}
      ${uncertainHtml}
      ${resultsHtml}

      <details>
        <summary style="font-size:13px;font-weight:600;color:var(--color-secondary);cursor:pointer">Ou coller le texte d’une facture / écran Galaxy</summary>
        <div style="display:flex;flex-direction:column;gap:8px;margin-top:8px">
          <textarea id="auditPasteArea" class="paste-area" placeholder="Coller ici le contenu d’une Preuve de paiement ou d’un écran Galaxy…"></textarea>
          <button type="button" id="runAuditPasteBtn" class="btn btn-secondary btn-sm">Lancer la vérification</button>
        </div>
      </details>
    </div>
  `;

  els.drawerSheet.querySelector('#closeDrawerBtn')?.addEventListener('click', closeDrawer);

  els.drawerSheet.querySelector('#auditPdfInput')?.addEventListener('change', async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      state.auditResults = null;
      state.auditUncertainLines = [];
      state.auditStatus = 'Lecture PDF de facturation…';
      renderAuditBillingDrawer();
      const { pages } = await extractTextPagesFromPdfFile(file);
      state.auditResults = parseAndAuditBillingDocuments(pages, state.rules, state.groups);
      state.auditStatus = `${pages.length} page(s) vérifiée(s).`;
      renderAuditBillingDrawer();
    } catch (err) {
      state.auditStatus = `Erreur PDF : ${err.message}`;
      renderAuditBillingDrawer();
    }
  });

  els.drawerSheet.querySelector('#auditPhotoInput')?.addEventListener('change', async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      state.auditResults = null;
      state.auditUncertainLines = [];
      state.auditStatus = 'Prétraitement anti-moiré & PP-OCR local…';
      renderAuditBillingDrawer();
      const ocr = await runLocalPhotoOcr(file, {
        screenMode: true,
        autoCropWhiteSheet: true,
        onStatus: (st) => {
          const b = els.drawerSheet.querySelector('.status-banner');
          if (b) b.textContent = st;
        }
      });
      state.auditUncertainLines = ocr.uncertainLines;
      state.auditResults = parseAndAuditBillingDocuments([ocr.text], state.rules, state.groups);
      state.auditStatus = 'Photo analysée localement.';
      renderAuditBillingDrawer();
    } catch (err) {
      state.auditStatus = `Erreur PP-OCR : ${err.message}`;
      renderAuditBillingDrawer();
    }
  });

  els.drawerSheet.querySelector('#runAuditPasteBtn')?.addEventListener('click', () => {
    const txt = els.drawerSheet.querySelector('#auditPasteArea')?.value || '';
    if (!txt.trim()) return;
    state.auditUncertainLines = [];
    state.auditResults = parseAndAuditBillingDocuments([txt], state.rules, state.groups);
    state.auditStatus = 'Vérification terminée.';
    renderAuditBillingDrawer();
  });
}

// ============================================================================
// VIEWS 2 & 3 : BASSIN VIVANT & MIROIR ÉMOTIONNEL (TRANCHE 3)
// ============================================================================
async function handleAddEmotionDrop(drop) {
  const saved = await state.store.addEmotionDrop({ ...drop, shiftDateISO: state.shiftDateISO });
  state.emotionDrops = await state.store.listEmotionDrops(state.shiftDateISO);
  state.lastAddedDropId = saved?.id || null;
  const meta = getEmotionMeta(drop.emotionId);
  renderMiroirPreview();
  showToast(`Trace déposée · ${meta.label}`);
}

function renderBassinPreview() {
  renderBassinView(els.views.bassin, state, {
    onOpenGroup: (groupId) => openGroupSheet(groupId),
    onToggleNightMode: async () => {
      state.settings = await state.store.saveSettings({
        pondNightMode: !state.settings.pondNightMode
      });
      renderBassinPreview();
    }
  });
}

function renderMiroirPreview() {
  renderMiroirView(els.views.miroir, state, {
    onAddDrop: handleAddEmotionDrop,
    onDeleteLast: async () => {
      await state.store.deleteLastEmotionDrop(state.shiftDateISO);
      state.emotionDrops = await state.store.listEmotionDrops(state.shiftDateISO);
      state.lastAddedDropId = null;
      renderMiroirPreview();
      showToast('Dernière trace annulée');
    },
    onClearDrops: async () => {
      await state.store.clearEmotionDrops(state.shiftDateISO);
      state.emotionDrops = [];
      renderMiroirPreview();
      showToast('Toile remise à blanc');
    },
    onLoadDemoDrops: async (demoList) => {
      await state.store.clearEmotionDrops(state.shiftDateISO);
      for (const d of demoList) await state.store.addEmotionDrop(d);
      state.emotionDrops = await state.store.listEmotionDrops(state.shiftDateISO);
      renderMiroirPreview();
      showToast('Journée démo émotionnelle chargée (14 touches)');
    },
    onSaveDrawing: async ({ practiceId, practiceTitle, dataUrl, note = '', moment = null }) => {
      await state.store.addMirrorDrawing({
        practiceId,
        practiceTitle,
        dataUrl,
        note,
        moment,
        shiftDateISO: state.shiftDateISO
      });
      state.mirrorDrawings = await state.store.listMirrorDrawings();
      state.mirrorSubTab = 'galerie';
      renderMiroirPreview();
      showToast('Dessin gardé dans la Galerie');
    },
    onDeleteDrawing: async (id) => {
      await state.store.deleteMirrorDrawing(id);
      state.mirrorDrawings = await state.store.listMirrorDrawings();
      renderMiroirPreview();
      showToast('Dessin supprimé de la Galerie');
    },
    showToast
  });
}

init();
