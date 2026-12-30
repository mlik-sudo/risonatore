// ============================================================================
// RISONATORE — Moteur pur de flux (Bassin vivant) & synthèse émotionnelle
// 100 % déterministe, zéro DOM, testé sous Node & utilisé dans le navigateur
// ============================================================================

import { GROUP_STATUS, parseTimeToMin } from '../store/shiftStats.js';

export const POND_PALETTE = Object.freeze([
  '#2F5D7C', // Indigo minéral
  '#B8863B', // Ocre doré
  '#B44B39', // Vermillon terre
  '#3E7666', // Céladon profond
  '#6E4B68', // Prune sourde
  '#5A7F5E', // Sauge boréale
  '#A9644B', // Terracotta
  '#4F5D73', // Ardoise bleue
  '#8F7448'  // Cuivre mat
]);

export const EMOTION_PIGMENTS = Object.freeze([
  { id: 'serenite', label: 'Sérénité', pole: 'open', valence: 2.0, color: '#3E8FAE', style: 'wash' },
  { id: 'fluidite', label: 'Fluidité', pole: 'open', valence: 2.2, color: '#4EA06E', style: 'wash' },
  { id: 'chaleur', label: 'Chaleur / Joie', pole: 'open', valence: 2.8, color: '#E59B28', style: 'wash' },
  { id: 'fierte', label: 'Fierté', pole: 'open', valence: 2.6, color: '#EC66A8', style: 'wash' },
  { id: 'fatigue', label: 'Fatigue / Lassitude', pole: 'heavy', valence: -1.6, color: '#4F6598', style: 'pool' },
  { id: 'stress', label: 'Stress / Pression', pole: 'heavy', valence: -2.2, color: '#CC6A1E', style: 'brush' },
  { id: 'frustration', label: 'Frustration', pole: 'heavy', valence: -2.6, color: '#75346A', style: 'brush' },
  { id: 'colere', label: 'Colère', pole: 'heavy', valence: -3.0, color: '#D63F2B', style: 'brush' }
]);

export const EMOTION_TAGS = Object.freeze([
  'Écart Master',
  'Retard / Rush',
  'Interaction difficile',
  'Bel échange',
  'Fatigue'
]);

export function getEmotionMeta(id) {
  return EMOTION_PIGMENTS.find((p) => p.id === id) || EMOTION_PIGMENTS[0];
}

export const ESPECES = Object.freeze({
  saumon: { f: 'salmo-salar', nom: 'saumon atlantique' },
  morue: { f: 'gadus-morhua', nom: 'morue franche' },
  sebaste: { f: 'sebastes-norvegicus', nom: 'sébaste' },
  omble: { f: 'salvelinus-alpinus', nom: 'omble chevalier' },
  raie: { f: 'raja-clavata', nom: 'raie épineuse', robe: [1.05, 0.97, 0.84] },
  bar: { f: 'dicentrarchus-labrax', nom: 'bar rayé' },
  esturgeon: { f: 'huso-huso', nom: 'esturgeon noir', k: 1.45, robe: [1.0, 0.84, 0.6] },
  harengs: { f: 'clupea-harengus', nom: 'banc de harengs', l: 0.17, vif: 1.35, robe: [1.8, 1.2, 0.74], argent: 0.5 },
  maquereaux: { f: 'scomber-scombrus', nom: 'banc de maquereaux', l: 0.2, vif: 1.7 },
  capelans: { f: 'shishamo', nom: 'banc de capelans', l: 0.135, vif: 1.5 },
  sebastes: { f: 'sebastes-banc', nom: 'banc de sébastes', l: 0.125, vif: 1.0, robe: [0.92, 1.05, 0.92] }
});

const SPECIES_BY_GROUP_TYPE = Object.freeze({
  GroupeScolaire: ['harengs', 'saumon'],
  TourOperateur: ['sebastes', 'esturgeon', 'sebaste'],
  Autres: ['maquereaux', 'morue'],
  CDJ_HorsVille: ['capelans', 'omble'],
  CDJ_Ville: ['raie', 'omble'],
  BesoinsParticuliers: ['bar', 'esturgeon'],
  Groupe_0_4_payant: ['capelans', 'omble']
});

/**
 * Maps active pondState groups into the exact 3D Three.js Aquarium species records.
 * Avoids duplicate schools simultaneously so every active group stays visually distinct.
 */
export function mapPondStateTo3D(pondState, shiftDateISO) {
  const baseDayMs = new Date(`${shiftDateISO}T00:00:00`).getTime();
  const usedSchools = new Set();
  const list = [];

  for (const g of pondState.active || []) {
    const candidates = SPECIES_BY_GROUP_TYPE[g.groupType] || SPECIES_BY_GROUP_TYPE.Autres;
    const schoolOpt = candidates.find((k) => Boolean(ESPECES[k]?.l));
    const soloOpts = candidates.filter((k) => !ESPECES[k]?.l);
    let esp = soloOpts[0] || 'morue';
    if (schoolOpt && !usedSchools.has(schoolOpt) && g.count >= 8 && g.count <= 90) {
      esp = schoolOpt;
      usedSchools.add(schoolOpt);
    }
    list.push({
      id: g.id,
      nom: g.name || 'Groupe',
      n: Math.max(1, Number(g.count || 15)),
      esp,
      encours: false,
      entree: baseDayMs + (g.entryMin || 0) * 60000,
      sortie: baseDayMs + (g.exitMin || (g.entryMin || 0) + 75) * 60000
    });
  }

  // Discreet seabed code: 1 starfish = 50 visitors, 1 red anemone = 250 visitors
  const total = Number(pondState.realVisitorsNow || 0);
  const u = total > 0 ? Math.max(1, Math.round(total / 50)) : 0;
  const a = Math.min(3, Math.floor(u / 5));
  const e = Math.min(4, u % 5);
  return { list, code: { a, e } };
}

export const ST_LAWRENCE_SPECIES = Object.freeze({
  GroupeScolaire: {
    id: 'hareng',
    name: 'Hareng atlantique',
    role: 'Scolaire',
    bodyTop: '#2B5B78',
    bodyMid: '#9CC4D8',
    belly: '#E8F3F8',
    fin: 'rgba(180, 218, 236, 0.72)',
    accent: '#4F8EA8',
    speed: 1.05,
    scale: 0.92
  },
  TourOperateur: {
    id: 'saumon',
    name: 'Saumon atlantique',
    role: 'Tour Opérateur',
    bodyTop: '#244A63',
    bodyMid: '#7BA8BE',
    belly: '#DCE9EE',
    fin: 'rgba(145, 190, 210, 0.72)',
    accent: '#D8A464',
    speed: 1.15,
    scale: 1.18
  },
  CDJ_Ville: {
    id: 'sebaste',
    name: 'Sébaste du golfe',
    role: 'CDJ Ville',
    bodyTop: '#A83A2B',
    bodyMid: '#E26E4B',
    belly: '#F6B898',
    fin: 'rgba(242, 132, 92, 0.76)',
    accent: '#F59B6C',
    speed: 1.0,
    scale: 1.02
  },
  CDJ_HorsVille: {
    id: 'sebaste_dore',
    name: 'Sébaste doré',
    role: 'Camp de jour',
    bodyTop: '#A85C28',
    bodyMid: '#DE9249',
    belly: '#F8D4A4',
    fin: 'rgba(235, 165, 92, 0.74)',
    accent: '#F0B66B',
    speed: 1.0,
    scale: 1.0
  },
  BesoinsParticuliers: {
    id: 'esturgeon',
    name: 'Esturgeon noir',
    role: 'Besoins particuliers',
    bodyTop: '#4A5449',
    bodyMid: '#8C9B84',
    belly: '#D8DFCE',
    fin: 'rgba(170, 185, 162, 0.72)',
    accent: '#B5C4A8',
    speed: 0.72,
    scale: 1.32
  },
  Groupe_0_4_payant: {
    id: 'eperlan',
    name: 'Éperlan nacré',
    role: '0–4 ans',
    bodyTop: '#4B8280',
    bodyMid: '#A6D8CE',
    belly: '#ECFAF7',
    fin: 'rgba(195, 240, 232, 0.74)',
    accent: '#7EC4B8',
    speed: 1.12,
    scale: 0.76
  },
  Autres: {
    id: 'morue',
    name: 'Morue du Saint-Laurent',
    role: 'Standard',
    bodyTop: '#485F47',
    bodyMid: '#98A886',
    belly: '#E3E6D8',
    fin: 'rgba(182, 196, 164, 0.72)',
    accent: '#C4AF6A',
    speed: 0.9,
    scale: 1.1
  }
});

export function getSpeciesForGroupType(groupType) {
  return ST_LAWRENCE_SPECIES[groupType] || ST_LAWRENCE_SPECIES.Autres;
}

/**
 * Computes realistic museum exit minute using the Master itinerary:
 *   - Advance arrival waits for scheduled visit start: effectiveStart = max(entryMin, schedMin)
 *   - On-site lunch room keeps 0 travel buffer; another museum subtracts 15 min travel buffer
 *   - Ignores activities > 150 min away; enforces minimum 15 min stay
 */
export function computeGroupExitMin(group, entryMin, museum, rules) {
  const mCfg = rules?.museums?.[museum] || {};
  const exitBuffer = rules?.masterParsing?.nextActivityExitBufferMin ?? 15;

  // Prefer explicit activity duration for Planétarium shows or matching activity
  let naturalDur = mCfg.defaultVisitDurationMin || 60;
  const activities = Array.isArray(group?.activities) ? group.activities : [];
  const matchingAct = activities.find((a) => a.museum === museum && !a.isPreCheckin && !a.isLunchRoom);
  if (matchingAct && Number.isFinite(matchingAct.visitDurationMin) && matchingAct.visitDurationMin >= 30) {
    naturalDur = matchingAct.visitDurationMin;
  }

  let exitMin = entryMin + naturalDur;

  // Cap by next distinct activity (on-site lunch = 0 travel buffer, other museum = -15 min)
  const sortedNext = activities
    .map((act) => ({ act, actMin: parseTimeToMin(act.time) }))
    .filter(({ actMin }) => actMin !== null && actMin > entryMin + 15 && actMin - entryMin <= 150)
    .sort((a, b) => a.actMin - b.actMin);

  if (sortedNext.length > 0) {
    const { act, actMin } = sortedNext[0];
    const onSiteMeal = Boolean(act.isLunchRoom) && (!act.museum || act.museum === museum);
    const buffer = onSiteMeal ? 0 : exitBuffer;
    const capped = Math.max(actMin - buffer, entryMin + 15);
    if (capped < exitMin) {
      exitMin = capped;
    }
  }

  return exitMin;
}

function groupMatchesMuseum(g, museum) {
  if (!museum || museum === 'all') return true;
  return g.museum === museum || (Array.isArray(g.multiSiteMuseums) && g.multiSiteMuseums.includes(museum));
}

function getGroupScheduledMinForMuseum(g, museum) {
  const acts = Array.isArray(g.activities) ? g.activities : [];
  const match = acts.find((a) => (museum === 'all' || a.museum === museum) && !a.isPreCheckin && !a.isLunchRoom);
  if (match && match.time) {
    const m = parseTimeToMin(match.time);
    if (m !== null) return m;
  }
  return parseTimeToMin(g.scheduledTime);
}

function getGroupRealEntryMin(g) {
  const ts = g.billedAtMs || g.arrivedAtMs;
  if (!Number.isFinite(ts)) return null;
  const d = new Date(ts);
  return d.getHours() * 60 + d.getMinutes();
}

/**
 * Computes 5-minute load curves from 09:00 (540) to 17:00 (1020):
 *   - master: theoretical load from Master schedule & expected counts
 *   - real: confirmed load from validated/late-billing groups (or simulated shift)
 */
export function computeShiftLoadCurves(groups, museum, rules, simOptions = null) {
  let startMin = 9 * 60;
  let endMin = 17 * 60;
  const stepMin = 10;
  const filtered = (Array.isArray(groups) ? groups : []).filter((g) => groupMatchesMuseum(g, museum));

  // Auto-extend timeline if real groups were billed outside 9h-17h (e.g. evening tests or late events)
  for (const g of filtered) {
    const isValidated = g.status === GROUP_STATUS.VISITE || g.status === GROUP_STATUS.FIN_DE_VISITE;
    if (!isValidated) continue;
    const realEntry = getGroupRealEntryMin(g);
    if (realEntry !== null) {
      if (realEntry < startMin) startMin = Math.floor(realEntry / 60) * 60;
      const targetMuseum = museum === 'all' ? g.museum : museum;
      const realExit = computeGroupExitMin(g, realEntry, targetMuseum, rules);
      if (realExit > endMin) endMin = Math.min(24 * 60, Math.ceil(realExit / 60) * 60);
    }
  }

  const simActive = Boolean(simOptions?.enabled);
  const simMorningDelay = Number(simOptions?.morningDelayMin || 0);
  const simDeltaPct = Number(simOptions?.headcountDeltaPct || 0);

  const points = [];
  for (let t = startMin; t <= endMin; t += stepMin) {
    let masterLoad = 0;
    let realLoad = 0;

    for (const g of filtered) {
      const targetMuseum = museum === 'all' ? g.museum : museum;
      const schedMin = getGroupScheduledMinForMuseum(g, museum);
      const expCount = Number(g.expectedCount || 0);

      if (schedMin !== null && expCount > 0) {
        const expExit = computeGroupExitMin(g, schedMin, targetMuseum, rules);
        if (t >= schedMin && t < expExit) {
          masterLoad += expCount;
        }
      }

      const isValidated = g.status === GROUP_STATUS.VISITE || g.status === GROUP_STATUS.FIN_DE_VISITE;
      if (isValidated) {
        const rawEntry = getGroupRealEntryMin(g) ?? schedMin;
        const realEntry = rawEntry !== null && schedMin !== null ? Math.max(rawEntry, schedMin) : rawEntry;
        const realCount = Number(g.lastCalculation?.totalPresent ?? expCount);
        if (realEntry !== null && realCount > 0) {
          const realExit = computeGroupExitMin(g, realEntry, targetMuseum, rules);
          if (t >= realEntry && t < realExit) {
            realLoad += realCount;
          }
        }
      } else if (simActive && schedMin !== null && expCount > 0) {
        // In Simulation mode, project Master groups with delay & headcount delta
        const delay = schedMin >= 540 && schedMin <= 660 ? simMorningDelay : 0;
        const simEntry = schedMin + delay;
        const simExit = computeGroupExitMin(g, simEntry, targetMuseum, rules);
        const simCount = Math.max(1, Math.round(expCount * (1 + simDeltaPct / 100)));
        if (t >= simEntry && t < simExit) {
          realLoad += simCount;
        }
      }
    }

    points.push({ min: t, master: masterLoad, real: realLoad });
  }

  return points;
}

/**
 * Computes the live spatial snapshot for the Bassin vivant Canvas at minute `nowMin`.
 */
export function computePondState(groups, museum, rules, nowMin, simOptions = null) {
  const filtered = (Array.isArray(groups) ? groups : []).filter((g) => groupMatchesMuseum(g, museum));
  const simActive = Boolean(simOptions?.enabled);
  const simMorningDelay = Number(simOptions?.morningDelayMin || 0);
  const simDeltaPct = Number(simOptions?.headcountDeltaPct || 0);

  const approaching = []; // Master silhouettes (not yet entered)
  const active = [];      // Real colored koi schools inside ecosystem
  const exiting = [];     // Leaving right edge

  let masterVisitorsNow = 0;
  let realVisitorsNow = 0;
  let enteringSoon = 0;
  let exitingSoon = 0;

  // Deterministic palette assignment recycled by index
  filtered.forEach((g, idx) => {
    const color = POND_PALETTE[idx % POND_PALETTE.length];
    const targetMuseum = museum === 'all' ? g.museum : museum;
    const schedMin = getGroupScheduledMinForMuseum(g, museum);
    const expCount = Number(g.expectedCount || 0);

    if (schedMin !== null && expCount > 0) {
      const expExit = computeGroupExitMin(g, schedMin, targetMuseum, rules);
      if (nowMin >= schedMin && nowMin < expExit) {
        masterVisitorsNow += expCount;
      }
    }

    const isValidated = g.status === GROUP_STATUS.VISITE || g.status === GROUP_STATUS.FIN_DE_VISITE;

    const species = getSpeciesForGroupType(g.groupType);

    if (isValidated) {
      const rawEntry = getGroupRealEntryMin(g) ?? schedMin ?? nowMin;
      const entryMin = schedMin !== null ? Math.max(rawEntry, schedMin) : rawEntry;
      const count = Number(g.lastCalculation?.totalPresent ?? expCount) || 15;
      const exitMin = computeGroupExitMin(g, entryMin, targetMuseum, rules);

      if (nowMin >= entryMin && nowMin < exitMin) {
        const progress = Math.max(0, Math.min(1, (nowMin - entryMin) / Math.max(15, exitMin - entryMin)));
        realVisitorsNow += count;
        if (exitMin - nowMin <= 15) exitingSoon++;
        active.push({
          id: g.id,
          name: g.groupName,
          groupType: g.groupType,
          species,
          count,
          expectedCount: expCount || null,
          color,
          progress,
          entryMin,
          exitMin,
          isGhost: false,
          isSimulated: false
        });
      } else if (nowMin >= exitMin && nowMin <= exitMin + 12) {
        exiting.push({
          id: g.id,
          name: g.groupName,
          groupType: g.groupType,
          species,
          count,
          color,
          progress: (nowMin - exitMin) / 12,
          isGhost: false
        });
      }
    } else if (simActive && schedMin !== null && expCount > 0) {
      const delay = schedMin >= 540 && schedMin <= 660 ? simMorningDelay : 0;
      const simEntry = schedMin + delay;
      const simExit = computeGroupExitMin(g, simEntry, targetMuseum, rules);
      const simCount = Math.max(1, Math.round(expCount * (1 + simDeltaPct / 100)));

      if (nowMin >= simEntry && nowMin < simExit) {
        const progress = Math.max(0, Math.min(1, (nowMin - simEntry) / Math.max(15, simExit - simEntry)));
        realVisitorsNow += simCount;
        if (simExit - nowMin <= 15) exitingSoon++;
        active.push({
          id: g.id,
          name: g.groupName,
          groupType: g.groupType,
          species,
          count: simCount,
          expectedCount: expCount,
          color,
          progress,
          entryMin: simEntry,
          exitMin: simExit,
          isGhost: false,
          isSimulated: true
        });
      } else if (nowMin >= simEntry - 45 && nowMin < simEntry) {
        enteringSoon++;
        approaching.push({
          id: g.id,
          name: g.groupName,
          groupType: g.groupType,
          species,
          count: simCount,
          color,
          delayMin: delay > 0 ? delay : 0,
          etaMin: simEntry - nowMin,
          isGhost: true
        });
      } else if (nowMin >= simExit && nowMin <= simExit + 12) {
        exiting.push({
          id: g.id,
          name: g.groupName,
          groupType: g.groupType,
          species,
          count: simCount,
          color,
          progress: (nowMin - simExit) / 12,
          isGhost: false
        });
      }
    } else if (g.status !== GROUP_STATUS.ABSENT && schedMin !== null && expCount > 0) {
      // Real shift: Master group not yet checked in -> pale silhouette in Approche!
      const delayMin = nowMin - schedMin;
      if (delayMin >= -45 && delayMin <= 90) {
        if (delayMin <= 15) enteringSoon++;
        approaching.push({
          id: g.id,
          name: g.groupName,
          groupType: g.groupType,
          species,
          count: expCount,
          color,
          delayMin: delayMin > 5 ? Math.round(delayMin) : 0,
          etaMin: delayMin < 0 ? Math.round(-delayMin) : 0,
          isGhost: true
        });
      }
    }
  });

  const capacityRef =
    museum === 'all'
      ? 360
      : rules?.museums?.[museum]?.waveCapacityWarning || 150;
  const loadRatio = capacityRef > 0 ? realVisitorsNow / capacityRef : 0;

  let temperature = { key: 'fluide', label: 'Fluide', tone: 'ok', clarity: 0.95 };
  if (loadRatio >= 1.0) {
    temperature = { key: 'surchauffe', label: 'Surchauffe', tone: 'alert', clarity: 0.25 };
  } else if (loadRatio >= 0.72) {
    temperature = { key: 'dense', label: 'Dense', tone: 'warn', clarity: 0.5 };
  } else if (loadRatio >= 0.38) {
    temperature = { key: 'actif', label: 'Actif', tone: 'primary', clarity: 0.76 };
  }

  return {
    nowMin,
    capacityRef,
    loadRatio,
    temperature,
    activeGroupCount: active.length,
    realVisitorsNow,
    masterVisitorsNow,
    enteringSoon,
    exitingSoon,
    approaching,
    active,
    exiting
  };
}

/**
 * Computes calm, factual statistical synthesis for the Miroir Émotionnel.
 */
export function computeEmotionSynthesis(drops, loadCurve = []) {
  const sorted = [...(Array.isArray(drops) ? drops : [])].sort((a, b) => a.minuteOfDay - b.minuteOfDay);
  if (sorted.length === 0) {
    return {
      count: 0,
      openPct: 0,
      heavyPct: 0,
      dominant: null,
      dominantCount: 0,
      volatilityLabel: '—',
      avgAmplitude: 0,
      timeSpanLabel: 'Aucune touche',
      summarySentences: [
        'Dépose une première goutte de pigment à ton rythme au fil du quart.',
        'La synthèse corrélée à la charge du musée apparaîtra ici automatiquement.'
      ]
    };
  }

  let openWeight = 0;
  let heavyWeight = 0;
  const countsById = new Map();
  const valences = [];

  for (const d of sorted) {
    const meta = getEmotionMeta(d.emotionId);
    const intensity = Number(d.intensity || 1);
    if (meta.pole === 'open') openWeight += intensity;
    else heavyWeight += intensity;
    countsById.set(meta.id, (countsById.get(meta.id) || 0) + 1);
    valences.push(meta.valence * (0.7 + intensity * 0.25));
  }

  const totalW = openWeight + heavyWeight || 1;
  const openPct = Math.round((openWeight / totalW) * 100);
  const heavyPct = 100 - openPct;

  const [domId, domCnt] = [...countsById.entries()].sort((a, b) => b[1] - a[1])[0];
  const dominant = getEmotionMeta(domId);

  let diffSum = 0;
  for (let i = 1; i < valences.length; i++) {
    diffSum += Math.abs(valences[i] - valences[i - 1]);
  }
  const avgAmplitude = valences.length > 1 ? Number((diffSum / (valences.length - 1)).toFixed(1)) : 0;
  const volatilityLabel = avgAmplitude < 0.9 ? 'Stable' : avgAmplitude < 1.9 ? 'Nuancé' : 'Contrasté';

  const fmtMin = (m) => `${Math.floor(m / 60)} h ${String(m % 60).padStart(2, '0')}`;
  const timeSpanLabel = `${fmtMin(sorted[0].minuteOfDay)} – ${fmtMin(sorted[sorted.length - 1].minuteOfDay)}`;

  // Detect tension cluster & correlate with museum peak load
  const heavyDrops = sorted.filter((d) => getEmotionMeta(d.emotionId).pole === 'heavy');
  let sentence1 = `Le quart reste majoritairement sur le pôle ouvert (${openPct} %), porté par « ${dominant.label} ».`;

  if (heavyDrops.length > 0) {
    const hStart = fmtMin(heavyDrops[0].minuteOfDay);
    const hEnd = fmtMin(heavyDrops[heavyDrops.length - 1].minuteOfDay);
    const tagCounts = new Map();
    for (const h of heavyDrops) {
      if (h.tag) tagCounts.set(h.tag, (tagCounts.get(h.tag) || 0) + 1);
    }
    const topTag = [...tagCounts.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] || null;

    // Check if museum load peaked near the tension window
    const peakPt = (loadCurve || []).reduce(
      (best, pt) => (Math.max(pt.real, pt.master) > Math.max(best.real, best.master) ? pt : best),
      { min: 0, real: 0, master: 0 }
    );
    const peakNearHeavy =
      Math.max(peakPt.real, peakPt.master) > 0 &&
      heavyDrops.some((h) => Math.abs(h.minuteOfDay - peakPt.min) <= 45);

    sentence1 = `Les moments de tension se sont concentrés entre ${hStart} et ${hEnd}${peakNearHeavy ? ', en phase avec le pic de groupes du musée' : ''}${topTag ? `, principalement liés à « ${topTag} »` : ''}.`;
  }

  const lastMeta = getEmotionMeta(sorted[sorted.length - 1].emotionId);
  const sentence2 =
    lastMeta.pole === 'open'
      ? `La fin de période retrouve un bel équilibre vers le pôle ouvert (« ${lastMeta.label} »).`
      : `La fin de période reste plus chargée (« ${lastMeta.label} ») — un moment de pause calme est bienvenu.`;

  return {
    count: sorted.length,
    openPct,
    heavyPct,
    dominant,
    dominantCount: domCnt,
    volatilityLabel,
    avgAmplitude,
    timeSpanLabel,
    summarySentences: [sentence1, sentence2]
  };
}

/**
 * Generates a realistic 12-drop fictive demo shift for the Miroir Émotionnel.
 */
export function buildDemoEmotionDrops(shiftDateISO) {
  const raw = [
    [9 * 60 + 10, 'serenite', 1, 'Bel échange'],
    [9 * 60 + 35, 'fluidite', 2, null],
    [10 * 60 + 5, 'chaleur', 2, 'Bel échange'],
    [10 * 60 + 48, 'stress', 2, 'Retard / Rush'],
    [11 * 60 + 8, 'frustration', 3, 'Écart Master'],
    [11 * 60 + 22, 'colere', 2, 'Interaction difficile'],
    [11 * 60 + 42, 'stress', 2, 'Retard / Rush'],
    [12 * 60 + 15, 'fatigue', 2, 'Fatigue'],
    [12 * 60 + 55, 'serenite', 1, null],
    [13 * 60 + 35, 'fatigue', 2, 'Fatigue'],
    [14 * 60 + 40, 'fluidite', 2, null],
    [15 * 60 + 20, 'chaleur', 3, 'Bel échange'],
    [16 * 60 + 5, 'fierte', 2, null],
    [16 * 60 + 30, 'serenite', 2, null]
  ];
  return raw.map(([minuteOfDay, emotionId, intensity, tag], idx) => ({
    id: `demo-drop-${idx}`,
    shiftDateISO,
    minuteOfDay,
    tsMs: Date.now() - (raw.length - idx) * 60_000,
    emotionId,
    intensity,
    tag
  }));
}
