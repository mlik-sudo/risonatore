import test from 'node:test';
import assert from 'node:assert/strict';

import { loadDefaultRulesConfig } from '../src/rules/index.js';
import { GROUP_STATUS } from '../src/store/shiftStats.js';
import { RisonatoreStore } from '../src/store/db.js';
import { computeDihedralPoints, MANDALA_CENTER } from '../src/ui/mandalaEngine.js';
import { buildWatercolorSpine } from '../src/viz/watercolorBrush.js';
import { buildFictiveDemoGroups } from '../src/store/demoShift.js';
import {
  computeGroupExitMin,
  computeShiftLoadCurves,
  computePondState,
  computeEmotionSynthesis,
  buildDemoEmotionDrops
} from '../src/viz/fluxEngine.js';

const config = await loadDefaultRulesConfig();

test('Viz 01. computeGroupExitMin caps exit at t_next_activity - 15 min', () => {
  // Biodôme default 75 min: entry 10:00 (600) -> 11:15 (675), but next activity at 11:00 (660) -> caps at 10:45 (645)
  const g = {
    museum: 'biodome',
    activities: [
      { museum: 'biodome', time: '10:00', visitDurationMin: 90, isPreCheckin: false, isLunchRoom: false },
      { museum: 'planetarium', time: '11:00', visitDurationMin: 60, isPreCheckin: false, isLunchRoom: false }
    ]
  };
  assert.equal(computeGroupExitMin(g, 600, 'biodome', config), 645);

  // Without next activity -> uses activity explicit duration (90 min -> 690)
  const gSingle = {
    museum: 'biodome',
    activities: [{ museum: 'biodome', time: '10:00', visitDurationMin: 90, isPreCheckin: false, isLunchRoom: false }]
  };
  assert.equal(computeGroupExitMin(gSingle, 600, 'biodome', config), 690);
});

test('Viz 02. computePondState separates Master silhouettes (Approche) from validated real schools (Écosystème)', () => {
  const demo = buildFictiveDemoGroups('2027-01-14');
  // Validate group 4311443 at 10:45 with 98 real visitors
  const g1 = demo.find((g) => g.id === '4311443');
  g1.status = GROUP_STATUS.VISITE;
  g1.billedAtMs = new Date(2027, 0, 14, 10, 45).getTime();
  g1.lastCalculation = { totalPresent: 98, netPaying: 92, groupGratuities: 4 };

  // Snapshot at 11:00 (660 min) for Biodôme:
  // 4311443 is active in Écosystème (98 real); 3853667 (11:15) & 8571920 (11:20) are pale silhouettes in Approche
  const state = computePondState(demo, 'biodome', config, 11 * 60);
  assert.equal(state.activeGroupCount, 1);
  assert.equal(state.realVisitorsNow, 98);
  assert.equal(state.approaching.length, 2);
  assert.equal(state.approaching.every((a) => a.isGhost), true);
  assert.equal(state.temperature.key, 'actif');
});

test('Viz 03. Simulation mode projects wave collisions when morning wave is delayed', () => {
  const demo = buildFictiveDemoGroups('2027-01-14');
  const curves = computeShiftLoadCurves(demo, 'biodome', config, {
    enabled: true,
    morningDelayMin: 20,
    headcountDeltaPct: 10
  });
  const peakReal = Math.max(...curves.map((p) => p.real));
  assert.ok(peakReal > 180, `Expected high wave collision peak > 180, got ${peakReal}`);
});

test('Viz 04. Emotion synthesis computes balance, dominant, volatility, and correlates peak load', () => {
  const demoGroups = buildFictiveDemoGroups('2027-01-14');
  const curves = computeShiftLoadCurves(demoGroups, 'biodome', config, {
    enabled: true,
    morningDelayMin: 15,
    headcountDeltaPct: 0
  });
  const drops = buildDemoEmotionDrops('2027-01-14');
  const synth = computeEmotionSynthesis(drops, curves);

  assert.equal(synth.count, 14);
  assert.equal(synth.openPct + synth.heavyPct, 100);
  assert.ok(synth.dominant);
  assert.equal(synth.summarySentences.length, 2);
  assert.ok(synth.summarySentences[0].includes('en phase avec le pic de groupes du musée'));
});

test('Viz 05. Private emotion drops stay 100% isolated from operational JSON export', async () => {
  const store = new RisonatoreStore();
  await store.init();
  await store.addEmotionDrop({
    shiftDateISO: '2027-01-14',
    minuteOfDay: 660,
    emotionId: 'stress',
    intensity: 2,
    tag: 'Retard / Rush'
  });

  const drops = await store.listEmotionDrops('2027-01-14');
  assert.equal(drops.length, 1);

  const opsSnap = await store.exportOperationsSnapshot('2027-01-14');
  const raw = JSON.stringify(opsSnap);
  assert.equal(raw.includes('stress'), false);
  assert.equal(raw.includes('Retard / Rush'), false);
});

test('Viz 06. Mandala dihedral mirror symmetry produces exact 2N radially-invariant points for 6, 8, 12 branches', () => {
  const px = MANDALA_CENTER + 120;
  const py = MANDALA_CENTER - 210;
  const expectedR = Math.hypot(120, -210);
  for (const n of [6, 8, 12]) {
    const pts = computeDihedralPoints(px, py, n);
    assert.equal(pts.length, n * 2);
    for (const pt of pts) {
      const r = Math.hypot(pt.x - MANDALA_CENTER, pt.y - MANDALA_CENTER);
      assert.ok(Math.abs(r - expectedR) < 1e-6);
    }
    // First pair is direct (120, -210) and mirror (-120, -210)
    assert.ok(Math.abs(pts[0].x - (MANDALA_CENTER + 120)) < 1e-6);
    assert.ok(Math.abs(pts[1].x - (MANDALA_CENTER - 120)) < 1e-6);
    assert.ok(Math.abs(pts[1].y - py) < 1e-6);
  }
});

test('Viz 07. Watercolor brush spine tapers at start/end and narrows with faster finger speed', () => {
  const slowPts = Array.from({ length: 12 }, (_, i) => ({ x: 100 + i * 25, y: 200, t: i * 120 }));
  const fastPts = Array.from({ length: 12 }, (_, i) => ({ x: 100 + i * 25, y: 200, t: i * 10 }));

  const slowSpine = buildWatercolorSpine(slowPts, 18);
  const fastSpine = buildWatercolorSpine(fastPts, 18);

  const midSlow = slowSpine.samples[Math.floor(slowSpine.samples.length / 2)].halfW;
  const startSlow = slowSpine.samples[0].halfW;
  const endSlow = slowSpine.samples[slowSpine.samples.length - 1].halfW;
  const midFast = fastSpine.samples[Math.floor(fastSpine.samples.length / 2)].halfW;

  // Tapers cleanly at start & end
  assert.ok(startSlow < midSlow * 0.5);
  assert.ok(endSlow < midSlow * 0.5);
  // Slow stroke is fuller/wider than fast swipe
  assert.ok(midSlow > midFast * 1.25);
});
