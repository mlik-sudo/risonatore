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
  { id: 'serenite', label: 'Sérénité', pole: 'open', valence: 2.0, color: '#6E98AE', style: 'wash' },
  { id: 'fluidite', label: 'Fluidité', pole: 'open', valence: 2.2, color: '#739B84', style: 'wash' },
  { id: 'chaleur', label: 'Chaleur / Joie', pole: 'open', valence: 2.8, color: '#C69A53', style: 'wash' },
  { id: 'fierte', label: 'Fierté', pole: 'open', valence: 2.6, color: '#BE8478', style: 'wash' },
  { id: 'fatigue', label: 'Fatigue / Lassitude', pole: 'heavy', valence: -1.6, color: '#485577', style: 'pool' },
  { id: 'stress', label: 'Stress / Pression', pole: 'heavy', valence: -2.2, color: '#9F5A38', style: 'brush' },
  { id: 'frustration', label: 'Frustration', pole: 'heavy', valence: -2.6, color: '#6D415A', style: 'brush' },
  { id: 'colere', label: 'Colère', pole: 'heavy', valence: -3.0, color: '#A63D2F', style: 'brush' }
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

/**
 * Computes realistic museum exit minute using the Master itinerary:
 *   t_sortie = min(t_entree + naturalDuration, t_next_activity - 15)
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

  // Cap by next distinct activity minus 15 min buffer
  for (const act of activities) {
    const actMin = parseTimeToMin(act.time);
    if (actMin !== null && actMin > entryMin + 15) {
      const capped = actMin - exitBuffer;
      if (capped > entryMin + 15 && capped < exitMin) {
        exitMin = capped;
      }
      break;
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
  const startMin = 9 * 60;
  const endMin = 17 * 60;
  const stepMin = 10;
  const filtered = (Array.isArray(groups) ? groups : []).filter((g) => groupMatchesMuseum(g, museum));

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
        const realEntry = getGroupRealEntryMin(g) ?? schedMin;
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

    if (isValidated) {
      const entryMin = getGroupRealEntryMin(g) ?? schedMin ?? nowMin;
      const count = Number(g.lastCalculation?.totalPresent ?? expCount) || 15;
      const exitMin = computeGroupExitMin(g, entryMin, targetMuseum, rules);

      if (nowMin >= entryMin && nowMin < exitMin) {
        const progress = Math.max(0, Math.min(1, (nowMin - entryMin) / Math.max(15, exitMin - entryMin)));
        realVisitorsNow += count;
        if (exitMin - nowMin <= 15) exitingSoon++;
        active.push({
          id: g.id,
          name: g.groupName,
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
          count: simCount,
          color,
          delayMin: delay > 0 ? delay : 0,
          etaMin: simEntry - nowMin,
          isGhost: true
        });
      } else if (nowMin >= simExit && nowMin <= simExit + 12) {
        exiting.push({ id: g.id, name: g.groupName, count: simCount, color, progress: (nowMin - simExit) / 12, isGhost: false });
      }
    } else if (schedMin !== null && expCount > 0) {
      // Real shift: Master group not yet checked in -> pale silhouette in Approche!
      const delayMin = nowMin - schedMin;
      if (delayMin >= -45 && delayMin <= 90) {
        if (delayMin <= 15) enteringSoon++;
        approaching.push({
          id: g.id,
          name: g.groupName,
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
