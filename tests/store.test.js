import test from 'node:test';
import assert from 'node:assert/strict';

import {
  GROUP_STATUS,
  computePunctuality,
  startGroupTimer,
  pauseGroupTimer,
  stopGroupTimer,
  computeElapsedBillingSec,
  formatDurationMMSS,
  computeShiftSummary
} from '../src/store/shiftStats.js';
import { RisonatoreStore } from '../src/store/db.js';
import { buildFictiveDemoGroups } from '../src/store/demoShift.js';

test('Store 01. Punctuality distinguishes early, on-time (±5 min), late, and walk-in', () => {
  const mkTs = (h, m) => new Date(2027, 0, 14, h, m, 0).getTime();

  const onTime = computePunctuality('10:40', mkTs(10, 44));
  assert.equal(onTime.status, 'a_l_heure');
  assert.equal(onTime.deltaMin, 4);

  const late = computePunctuality('10:40', mkTs(11, 2));
  assert.equal(late.status, 'en_retard');
  assert.equal(late.deltaMin, 22);

  const early = computePunctuality('10:40', mkTs(10, 25));
  assert.equal(early.status, 'en_avance');
  assert.equal(early.deltaMin, -15);

  const walkin = computePunctuality(null, mkTs(10, 40));
  assert.equal(walkin.status, 'imprevu');
});

test('Store 02. Silent stopwatch starts, pauses, resumes, and stops accurately', () => {
  const t0 = 1_000_000;
  let timer = startGroupTimer(null, t0);
  assert.equal(computeElapsedBillingSec(timer, t0 + 45_000), 45);

  // Pause after 45s
  timer = pauseGroupTimer(timer, t0 + 45_000);
  assert.equal(timer.paused, true);
  // 2 minutes pass while paused -> active time stays 45s
  assert.equal(computeElapsedBillingSec(timer, t0 + 165_000), 45);

  // Resume at t0 + 165s, stop 30s later -> total 75s = 01:15
  timer = startGroupTimer(timer, t0 + 165_000);
  const finished = stopGroupTimer(timer, t0 + 195_000);
  assert.equal(finished.durationSec, 75);
  assert.equal(formatDurationMMSS(finished.durationSec), '01:15');
});

test('Store 03. Shift summary computes real visited count, punctuality, and average billing duration', () => {
  const groups = [
    {
      id: '1',
      source: 'master',
      museum: 'biodome',
      scheduledTime: '09:30',
      status: GROUP_STATUS.VISITE,
      billingDurationSec: 60,
      arrivalPunctuality: { status: 'a_l_heure', deltaMin: 0 },
      lastCalculation: { totalPresent: 45, netPaying: 40, groupGratuities: 2 }
    },
    {
      id: '2',
      source: 'master',
      museum: 'biodome',
      scheduledTime: '10:00',
      status: GROUP_STATUS.VISITE,
      billingDurationSec: 120,
      arrivalPunctuality: { status: 'en_retard', deltaMin: 18 },
      lastCalculation: { totalPresent: 30, netPaying: 28, groupGratuities: 1 }
    },
    {
      id: '3',
      source: 'master',
      museum: 'biodome',
      scheduledTime: '14:00',
      status: GROUP_STATUS.ATTENDU,
      lastCalculation: null
    }
  ];

  const summary = computeShiftSummary(groups, 'biodome', new Date(2027, 0, 14, 11, 0).getTime());
  assert.equal(summary.plannedFromMaster, 3);
  assert.equal(summary.visitedCount, 2);
  assert.equal(summary.pendingCount, 1);
  assert.equal(summary.punctuality.onTime, 1);
  assert.equal(summary.punctuality.late, 1);
  assert.equal(summary.punctuality.avgLateMin, 18);
  assert.equal(summary.avgBillingSec, 90);
  assert.equal(summary.totalRealVisitors, 75);
});

test('Store 04. RisonatoreStore isolates operational export (no emotions, no PII) and persists demo groups', async () => {
  const store = new RisonatoreStore();
  await store.init();
  const settings = await store.getSettings();
  assert.equal(settings.showTimer, false); // Hidden by default!
  assert.equal(settings.cdjVilleDivisor, 11);

  const demo = buildFictiveDemoGroups('2027-01-14');
  for (const g of demo) await store.saveGroup(g);
  const loaded = await store.listGroupsForDate('2027-01-14');
  assert.equal(loaded.length, demo.length);

  const snap = await store.exportOperationsSnapshot('2027-01-14');
  assert.equal(snap.exportType, 'operations_only_no_emotions_no_pii');
  assert.equal(snap.groups.length, demo.length);
  assert.equal('emotions' in snap, false);
});

test('Store 05. Shift summary tracks absent groups, demanding groups, and longest billing durations', () => {
  const groups = [
    {
      id: 'g1',
      reservationId: '1000001',
      groupName: 'École Alpha',
      source: 'master',
      museum: 'biodome',
      scheduledTime: '09:30',
      status: GROUP_STATUS.VISITE,
      arrivalPunctuality: { status: 'en_retard', deltaMin: 22 },
      billingDurationSec: 215,
      isDemanding: true,
      demandingNote: 'Écart effectif important',
      lastCalculation: { totalPresent: 42, netPaying: 38, groupGratuities: 2 }
    },
    {
      id: 'g2',
      reservationId: '1000002',
      groupName: 'Collège Bêta',
      source: 'master',
      museum: 'biodome',
      scheduledTime: '10:00',
      status: GROUP_STATUS.VISITE,
      arrivalPunctuality: { status: 'a_l_heure', deltaMin: 0 },
      billingDurationSec: 55,
      isDemanding: false,
      lastCalculation: { totalPresent: 25, netPaying: 24, groupGratuities: 1 }
    },
    {
      id: 'g3',
      reservationId: '1000003',
      groupName: 'Camp Gamma',
      source: 'master',
      museum: 'biodome',
      scheduledTime: '11:00',
      status: GROUP_STATUS.ABSENT,
      lastCalculation: null
    }
  ];

  const summary = computeShiftSummary(groups, 'biodome', new Date(2027, 0, 14, 12, 0).getTime());
  assert.equal(summary.absentCount, 1);
  assert.equal(summary.absentGroups[0].groupName, 'Camp Gamma');
  assert.equal(summary.demandingCount, 1);
  assert.equal(summary.demandingGroups[0].demandingNote, 'Écart effectif important');
  assert.equal(summary.lateVisitedGroups.length, 1);
  assert.equal(summary.lateVisitedGroups[0].deltaMin, 22);
  assert.equal(summary.longestGroups.length, 2);
  assert.equal(summary.longestGroups[0].groupName, 'École Alpha');
  assert.equal(summary.longestGroups[0].durationSec, 215);
});

test('Store 06. Private practice drawings persist locally and stay 100% isolated from operational exports', async () => {
  const store = new RisonatoreStore();
  await store.init();

  const saved = await store.addMirrorDrawing({
    practiceId: 'mandala',
    practiceTitle: 'Mandala de l’instant',
    shiftDateISO: '2027-01-14',
    dataUrl: 'data:image/png;base64,iVBORw0KGgo=',
    note: 'Calme au centre',
    moment: {
      minuteOfDay: 659,
      emotionId: 'chaleur',
      emotionLabel: 'Chaleur',
      intensity: 3,
      intensityLabel: 'Intense'
    }
  });
  assert.ok(saved.id);

  const list = await store.listMirrorDrawings();
  assert.equal(list.length, 1);
  assert.equal(list[0].practiceId, 'mandala');
  assert.equal(list[0].note, 'Calme au centre');
  assert.equal(list[0].moment.emotionLabel, 'Chaleur');

  const snap = await store.exportOperationsSnapshot('2027-01-14');
  assert.equal('drawings' in snap, false);
  assert.equal('mirrorDrawings' in snap, false);
  assert.equal(JSON.stringify(snap).includes('Calme au centre'), false);

  await store.deleteMirrorDrawing(saved.id);
  const afterDelete = await store.listMirrorDrawings();
  assert.equal(afterDelete.length, 0);
});
