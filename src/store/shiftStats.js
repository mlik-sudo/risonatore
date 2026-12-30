// ============================================================================
// RISONATORE — Cycle de vie des groupes, chronomètre silencieux & bilan de quart
// 100 % pur (Node & Browser, zéro DOM)
// ============================================================================

export const GROUP_STATUS = Object.freeze({
  ATTENDU: 'attendu',
  EN_CAISSE: 'en_caisse',
  VISITE: 'visite',
  FIN_DE_VISITE: 'fin_de_visite',
  ABSENT: 'absent'
});

/**
 * Parses an "HH:MM" string into minutes since midnight. Returns null if invalid.
 */
export function parseTimeToMin(hhmm) {
  if (!hhmm || typeof hhmm !== 'string') return null;
  const m = hhmm.trim().match(/^(\d{1,2})[:h](\d{2})$/i);
  if (!m) return null;
  const h = Number(m[1]);
  const min = Number(m[2]);
  if (h < 0 || h > 23 || min < 0 || min > 59) return null;
  return h * 60 + min;
}

/**
 * Formats a timestamp (ms) into local "HH:MM".
 */
export function formatTimeHHMM(tsMs) {
  if (!Number.isFinite(tsMs)) return '--:--';
  const d = new Date(tsMs);
  const h = String(d.getHours()).padStart(2, '0');
  const m = String(d.getMinutes()).padStart(2, '0');
  return `${h}:${m}`;
}

/**
 * Formats seconds into calm "mm:ss" (no tenths of seconds).
 */
export function formatDurationMMSS(totalSec) {
  if (!Number.isFinite(totalSec) || totalSec < 0) return '--:--';
  const s = Math.round(totalSec);
  const mins = Math.floor(s / 60);
  const secs = s % 60;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

/**
 * Computes punctuality delta in minutes:
 *   > +5 min  => 'en_retard'
 *   < -5 min  => 'en_avance'
 *   [-5, +5]  => 'a_l_heure'
 * Returns null if no scheduled time is known (e.g. walk-in `client ==`).
 */
export function computePunctuality(scheduledHHMM, referenceTsMs) {
  const schedMin = parseTimeToMin(scheduledHHMM);
  if (schedMin === null || !Number.isFinite(referenceTsMs)) {
    return { status: 'imprevu', deltaMin: null, label: 'Imprévu' };
  }
  const ref = new Date(referenceTsMs);
  const actualMin = ref.getHours() * 60 + ref.getMinutes();
  const deltaMin = actualMin - schedMin;

  if (deltaMin > 5) {
    return { status: 'en_retard', deltaMin, label: `Retard +${deltaMin} min` };
  }
  if (deltaMin < -5) {
    return { status: 'en_avance', deltaMin, label: `Avance ${Math.abs(deltaMin)} min` };
  }
  return { status: 'a_l_heure', deltaMin, label: 'À l’heure' };
}

/**
 * Computes elapsed active stopwatch seconds for a group currently in progress,
 * accounting for pauses.
 */
export function computeElapsedBillingSec(timerState, nowMs = Date.now()) {
  if (!timerState) return 0;
  const accumulated = Number(timerState.accumulatedMs || 0);
  if (timerState.paused || !Number.isFinite(timerState.startedAtMs)) {
    return Math.max(0, Math.round(accumulated / 1000));
  }
  return Math.max(0, Math.round((accumulated + Math.max(0, nowMs - timerState.startedAtMs)) / 1000));
}

/**
 * Starts or resumes the silent stopwatch when a group is opened at the counter.
 */
export function startGroupTimer(existingTimer = null, nowMs = Date.now()) {
  if (existingTimer && !existingTimer.paused && Number.isFinite(existingTimer.startedAtMs)) {
    return existingTimer;
  }
  return {
    firstOpenedAtMs: existingTimer?.firstOpenedAtMs ?? nowMs,
    startedAtMs: nowMs,
    accumulatedMs: Number(existingTimer?.accumulatedMs || 0),
    paused: false
  };
}

/**
 * Pauses the silent stopwatch (e.g. leader went back to recount students).
 */
export function pauseGroupTimer(timerState, nowMs = Date.now()) {
  if (!timerState || timerState.paused) return timerState;
  const delta = Number.isFinite(timerState.startedAtMs) ? Math.max(0, nowMs - timerState.startedAtMs) : 0;
  return {
    ...timerState,
    startedAtMs: null,
    accumulatedMs: Number(timerState.accumulatedMs || 0) + delta,
    paused: true
  };
}

/**
 * Stops the silent stopwatch upon final billing confirmation (tickets printed & signed).
 */
export function stopGroupTimer(timerState, nowMs = Date.now()) {
  const durationSec = computeElapsedBillingSec(timerState, nowMs);
  return {
    firstOpenedAtMs: timerState?.firstOpenedAtMs ?? nowMs,
    finishedAtMs: nowMs,
    durationSec
  };
}

/**
 * Derives live punctuality / late-expected state for a group card in the register.
 */
export function getGroupLiveBadge(group, nowMs = Date.now()) {
  if (group.status === GROUP_STATUS.VISITE) {
    const fin = formatTimeHHMM(group.billedAtMs);
    return { kind: 'ok', text: `Passé · ${fin}` };
  }
  if (group.status === GROUP_STATUS.FIN_DE_VISITE) {
    return { kind: 'warn', text: 'Facturation fin de visite' };
  }
  if (group.status === GROUP_STATUS.ABSENT) {
    return { kind: 'muted', text: 'Non présenté' };
  }
  if (group.status === GROUP_STATUS.EN_CAISSE) {
    return { kind: 'active', text: 'À la caisse' };
  }
  // ATTENDU: check if already late compared to Master scheduled time
  const p = computePunctuality(group.scheduledTime, nowMs);
  if (p.status === 'en_retard' && p.deltaMin > 5) {
    return { kind: 'warn', text: `Retard +${p.deltaMin} min` };
  }
  return { kind: 'neutral', text: group.scheduledTime ? `Prévu ${group.scheduledTime}` : 'Attendu' };
}

/**
 * Computes end-of-shift private summary statistics from the day's groups.
 * Strictly operational — zero emotional data mixed in.
 */
export function computeShiftSummary(groups, museumFilter = null, nowMs = Date.now()) {
  const list = (Array.isArray(groups) ? groups : []).filter((g) => {
    if (!museumFilter || museumFilter === 'all') return true;
    return g.museum === museumFilter || (Array.isArray(g.multiSiteMuseums) && g.multiSiteMuseums.includes(museumFilter));
  });

  const plannedFromMaster = list.filter((g) => g.source === 'master').length;
  const walkIns = list.filter((g) => g.source === 'walkin').length;
  const visitedGroups = list.filter(
    (g) => g.status === GROUP_STATUS.VISITE || g.status === GROUP_STATUS.FIN_DE_VISITE
  );
  const pendingGroups = list.filter(
    (g) => g.status === GROUP_STATUS.ATTENDU || g.status === GROUP_STATUS.EN_CAISSE
  );
  const absentGroups = list.filter((g) => g.status === GROUP_STATUS.ABSENT);
  const demandingGroups = list.filter((g) => Boolean(g.isDemanding));
  const latePending = pendingGroups.filter((g) => {
    const p = computePunctuality(g.scheduledTime, nowMs);
    return p.status === 'en_retard';
  }).length;

  let onTimeCount = 0;
  let earlyCount = 0;
  let lateArrivedCount = 0;
  let totalLateMinutes = 0;
  let totalRealVisitors = 0;
  let totalNetPaying = 0;
  let totalGroupGratuities = 0;
  const billingDurationsSec = [];
  const lateVisitedGroups = [];

  for (const g of visitedGroups) {
    totalRealVisitors += Number(g.lastCalculation?.totalPresent || 0);
    totalNetPaying += Number(g.lastCalculation?.netPaying || 0);
    totalGroupGratuities += Number(g.lastCalculation?.groupGratuities || 0);

    if (Number.isFinite(g.billingDurationSec) && g.billingDurationSec >= 0) {
      billingDurationsSec.push(g.billingDurationSec);
    }

    const punct = g.arrivalPunctuality;
    if (punct?.status === 'a_l_heure') onTimeCount++;
    else if (punct?.status === 'en_avance') earlyCount++;
    else if (punct?.status === 'en_retard') {
      lateArrivedCount++;
      totalLateMinutes += Number(punct.deltaMin || 0);
      lateVisitedGroups.push({
        id: g.id,
        reservationId: g.reservationId || 'IMPRÉVU ==',
        groupName: g.groupName || 'Groupe sans nom',
        deltaMin: Number(punct.deltaMin || 0),
        scheduledTime: g.scheduledTime || null
      });
    }
  }

  const longestGroups = visitedGroups
    .filter((g) => Number.isFinite(g.billingDurationSec) && g.billingDurationSec > 0)
    .sort((a, b) => b.billingDurationSec - a.billingDurationSec)
    .slice(0, 5)
    .map((g) => ({
      id: g.id,
      reservationId: g.reservationId || 'IMPRÉVU ==',
      groupName: g.groupName || 'Groupe sans nom',
      durationSec: g.billingDurationSec,
      isDemanding: Boolean(g.isDemanding)
    }));

  const avgBillingSec =
    billingDurationsSec.length > 0
      ? Math.round(billingDurationsSec.reduce((a, b) => a + b, 0) / billingDurationsSec.length)
      : null;

  const avgLateMin =
    lateArrivedCount > 0 ? Math.round(totalLateMinutes / lateArrivedCount) : 0;

  return {
    totalGroups: list.length,
    plannedFromMaster,
    walkIns,
    visitedCount: visitedGroups.length,
    pendingCount: pendingGroups.length,
    absentCount: absentGroups.length,
    demandingCount: demandingGroups.length,
    latePendingCount: latePending,
    noShowCandidateCount: list.filter((g) => g.source === 'master' && (g.status === GROUP_STATUS.ATTENDU || g.status === GROUP_STATUS.ABSENT)).length,
    punctuality: {
      onTime: onTimeCount,
      early: earlyCount,
      late: lateArrivedCount,
      avgLateMin
    },
    lateVisitedGroups: lateVisitedGroups.sort((a, b) => b.deltaMin - a.deltaMin),
    absentGroups: absentGroups.map((g) => ({
      id: g.id,
      reservationId: g.reservationId || 'IMPRÉVU ==',
      groupName: g.groupName || 'Groupe sans nom',
      scheduledTime: g.scheduledTime || null
    })),
    demandingGroups: demandingGroups.map((g) => ({
      id: g.id,
      reservationId: g.reservationId || 'IMPRÉVU ==',
      groupName: g.groupName || 'Groupe sans nom',
      demandingNote: g.demandingNote || ''
    })),
    longestGroups,
    avgBillingSec,
    billedSampleCount: billingDurationsSec.length,
    totalRealVisitors,
    totalNetPaying,
    totalGroupGratuities
  };
}
