import test from 'node:test';
import assert from 'node:assert/strict';

import {
  GROUP_TYPES,
  TARIFF_MODES,
  loadDefaultRulesConfig,
  validateRulesConfig,
  calculateGroupTickets,
  parseGalaxyLineDescription,
  auditGalaxyBilling
} from '../src/rules/index.js';

const config = await loadDefaultRulesConfig();

// ============================================================================
// 1. Config & invariants
// ============================================================================
test('01. rules/eplv-2025.json loads cleanly and validates invariants', () => {
  assert.equal(config.rulesYear, 2025);
  assert.equal(config.thresholds.standardGroupMinPaying, 15);
  assert.equal(config.thresholds.specialNeedsMinPaying, 10);
  assert.equal(config.ratios.standardGroupDivisor, 21);
  assert.equal(config.ratios.cdjVilleDivisor, 11);
  assert.equal(config.ratios.maxGroupGratuities, null);
});

test('02. validateRulesConfig rejects missing thresholds and missing functionalGratuities', () => {
  assert.throws(() => validateRulesConfig({}), /Seuil invalide/);
  assert.throws(
    () =>
      validateRulesConfig({
        thresholds: { standardGroupMinPaying: 15, specialNeedsMinPaying: 10 },
        ratios: { standardGroupDivisor: 21, cdjVilleDivisor: 11 },
        defaultCascadeOrder: ['adultes']
      }),
    /functionalGratuities/
  );
});

// ============================================================================
// 2. Seuils TG & Paiement unique
// ============================================================================
test('03. Standard threshold: 14 paying loses TG, 15 paying gets TG (0 gratuity)', () => {
  const r14 = calculateGroupTickets({ groupType: GROUP_TYPES.AUTRES, nbAdultes: 14 }, config);
  assert.equal(r14.isGroupTariffEligible, false);
  assert.equal(r14.tariffMode, TARIFF_MODES.REGULIER);
  assert.equal(r14.groupGratuities, 0);
  assert.ok(r14.alerts.some((a) => a.code === 'LOSS_OF_TG'));

  const r15 = calculateGroupTickets({ groupType: GROUP_TYPES.AUTRES, nbAdultes: 15 }, config);
  assert.equal(r15.isGroupTariffEligible, true);
  assert.equal(r15.tariffMode, TARIFF_MODES.TG);
  assert.equal(r15.groupGratuities, 0);
  assert.equal(r15.netPaying, 15);
});

test('04. Zero participants stays REGULIER with zero gratuities and no false LOSS_OF_TG', () => {
  const r0 = calculateGroupTickets({ groupType: GROUP_TYPES.AUTRES }, config);
  assert.equal(r0.totalPresent, 0);
  assert.equal(r0.isGroupTariffEligible, false);
  assert.equal(r0.alerts.some((a) => a.code === 'LOSS_OF_TG'), false);
});

test('05. Split payment loses TG even when group >= 25 paying', () => {
  const res = calculateGroupTickets(
    { groupType: GROUP_TYPES.AUTRES, nbAdultes: 25, singlePayment: false },
    config
  );
  assert.equal(res.isGroupTariffEligible, false);
  assert.equal(res.tariffMode, TARIFF_MODES.REGULIER);
  assert.equal(res.groupGratuities, 0);
  assert.ok(res.alerts.some((a) => a.code === 'SPLIT_PAYMENT_LOSS_OF_TG'));
});

test('06. Special needs threshold: 9 loses TG, 10 gets TG — AND keeps 1/21 ratio (v1 bug fix)', () => {
  const r9 = calculateGroupTickets(
    { groupType: GROUP_TYPES.BESOINS_PARTICULIERS, nbAdultes: 9, nbAccompagnateursBP: 9 },
    config
  );
  assert.equal(r9.isGroupTariffEligible, false);
  assert.equal(r9.tariffMode, TARIFF_MODES.REGULIER);

  const r10 = calculateGroupTickets(
    { groupType: GROUP_TYPES.BESOINS_PARTICULIERS, nbAdultes: 10, nbAccompagnateursBP: 10, nbBus: 1 },
    config
  );
  assert.equal(r10.isGroupTariffEligible, true);
  assert.equal(r10.tariffMode, TARIFF_MODES.TG);
  assert.equal(r10.divisorUsed, 21);
  assert.equal(r10.groupGratuities, 0);
  assert.equal(r10.functional.accompagnateursBP, 10);
  assert.equal(r10.functional.chauffeurs, 1);
  assert.equal(r10.totalPresent, 21);

  const r21 = calculateGroupTickets(
    { groupType: GROUP_TYPES.BESOINS_PARTICULIERS, nbAdultes: 21, nbAccompagnateursBP: 21 },
    config
  );
  assert.equal(r21.groupGratuities, 1);
  assert.equal(r21.netPaying, 20);
  assert.equal(r21.totalPresent, 42);
});

test('07. Special needs warns if companion ratio exceeds 1:1', () => {
  const res = calculateGroupTickets(
    { groupType: GROUP_TYPES.BESOINS_PARTICULIERS, nbAdultes: 12, nbAccompagnateursBP: 15 },
    config
  );
  assert.ok(res.alerts.some((a) => a.code === 'COMPANION_RATIO_EXCEEDED'));
});

// ============================================================================
// 3. Grille exacte du 21e (SANS plafond — v1 bug fix)
// ============================================================================
test('08. Exact 21st-person brackets across 20..315 without cap at 12', () => {
  const cases = [
    [20, 0, 20],
    [21, 1, 20],
    [41, 1, 40],
    [42, 2, 40],
    [62, 2, 60],
    [63, 3, 60],
    [83, 3, 80],
    [84, 4, 80],
    [104, 4, 100],
    [105, 5, 100],
    [252, 12, 240],
    [272, 12, 260],
    [273, 13, 260],
    [315, 15, 300]
  ];
  for (const [elig, expectedGrat, expectedNet] of cases) {
    const r = calculateGroupTickets({ groupType: GROUP_TYPES.AUTRES, nbEnfants517: elig }, config);
    assert.equal(r.groupGratuities, expectedGrat, `Failed gratuity for N=${elig}`);
    assert.equal(r.netPaying, expectedNet, `Failed netPaying for N=${elig}`);
  }
});

// ============================================================================
// 4. CDJ Ville (1/11e par défaut + override 1/10 + chauffeur inclus)
// ============================================================================
test('09. CDJ Ville defaults to 1/11e, supports 1/10 override, and includes bus driver', () => {
  const r21 = calculateGroupTickets(
    { groupType: GROUP_TYPES.CDJ_VILLE, nbEnfants517: 19, nbAdultes: 2, nbBus: 1 },
    config
  );
  assert.equal(r21.tariffMode, TARIFF_MODES.CDJ_VILLE);
  assert.equal(r21.divisorUsed, 11);
  assert.equal(r21.groupGratuities, 1);
  assert.equal(r21.netPaying, 20);
  assert.equal(r21.functional.chauffeurs, 1);

  const r22 = calculateGroupTickets(
    { groupType: GROUP_TYPES.CDJ_VILLE, nbEnfants517: 20, nbAdultes: 2 },
    config
  );
  assert.equal(r22.groupGratuities, 2);

  const r20Override10 = calculateGroupTickets(
    { groupType: GROUP_TYPES.CDJ_VILLE, nbEnfants517: 18, nbAdultes: 2, cdjVilleDivisorOverride: 10 },
    config
  );
  assert.equal(r20Override10.divisorUsed, 10);
  assert.equal(r20Override10.groupGratuities, 2);
});

test('10. CDJ Hors Ville uses standard 1/21 ratio and includes bus driver', () => {
  const res = calculateGroupTickets(
    { groupType: GROUP_TYPES.CDJ_HORS_VILLE, nbEnfants517: 20, nbAdultes: 2, nbBus: 1 },
    config
  );
  assert.equal(res.tariffMode, TARIFF_MODES.TG);
  assert.equal(res.divisorUsed, 21);
  assert.equal(res.groupGratuities, 1);
  assert.equal(res.functional.chauffeurs, 1);
});

// ============================================================================
// 5. Groupes 0-4 ans (visite libre vs frais de service — v1 bug fix)
// ============================================================================
test('11. 0-4 free visit excluded from paying threshold & ratio', () => {
  const res = calculateGroupTickets(
    { groupType: GROUP_TYPES.AUTRES, nbAdultes: 10, nbEnfants04Total: 25, nbEnfants04Payants: 0 },
    config
  );
  assert.equal(res.eligiblePaying, 10);
  assert.equal(res.isGroupTariffEligible, false);
  assert.equal(res.nbEnfants04Gratuits, 25);
  assert.equal(res.totalPresent, 35);
});

test('12. Explicit nbEnfants04Payants: 0 is respected even on Groupe_0_4_payant', () => {
  const res = calculateGroupTickets(
    {
      groupType: GROUP_TYPES.GROUPE_0_4_PAYANT,
      nbAdultes: 10,
      nbEnfants04Total: 20,
      nbEnfants04Payants: 0
    },
    config
  );
  assert.equal(res.nbEnfants04Payants, 0);
  assert.equal(res.nbEnfants04Gratuits, 20);
  assert.equal(res.eligiblePaying, 10);
});

test('13. 0-4 with service fee counts as paying for threshold & 21st gratuity (assigned to Adult first)', () => {
  const res = calculateGroupTickets(
    {
      groupType: GROUP_TYPES.GROUPE_0_4_PAYANT,
      nbAdultes: 4,
      nbEnfants04Total: 18,
      nbEnfants04Payants: 18,
      nbBus: 1
    },
    config
  );
  assert.equal(res.eligiblePaying, 22);
  assert.equal(res.isGroupTariffEligible, true);
  assert.equal(res.groupGratuities, 1);
  assert.equal(res.gratuityDistribution.adultes, 1);
  assert.equal(res.netPayingByCategory.adultes, 3);
  assert.equal(res.netPayingByCategory.enfants04Payants, 18);
  assert.equal(res.functional.chauffeurs, 1);
  assert.ok(res.alerts.some((a) => a.code === 'SERVICE_FEE_ONCE_ONLY'));
});

test('14. 0-4 service fee acts as last-resort gratuity target when 0 adults/others exist', () => {
  const res = calculateGroupTickets(
    { groupType: GROUP_TYPES.GROUPE_0_4_PAYANT, nbEnfants04Total: 25 },
    config
  );
  assert.equal(res.groupGratuities, 1);
  assert.equal(res.gratuityDistribution.enfants04Payants, 1);
  assert.equal(res.netPayingByCategory.enfants04Payants, 24);
  assert.ok(res.alerts.some((a) => a.code === 'GRATUITY_FALLBACK_ON_0_4_FEE'));
});

test('15. Summer lunch room warning triggers after June 24', () => {
  const res = calculateGroupTickets(
    {
      groupType: GROUP_TYPES.GROUPE_0_4_PAYANT,
      nbAdultes: 5,
      nbEnfants04Payants: 16,
      hasLunchRoomReservation: true,
      visitDateISO: '2026-07-10'
    },
    config
  );
  assert.ok(res.alerts.some((a) => a.code === 'SUMMER_NO_LUNCH_ROOM'));
});

// ============================================================================
// 6. Scolaire direct vs Tour Opérateur / Promotions Zone
// ============================================================================
test('16. Direct school gets 1 teacher/class + 1 driver/bus removed BEFORE ratio', () => {
  const res = calculateGroupTickets(
    {
      groupType: GROUP_TYPES.GROUPE_SCOLAIRE,
      nbAdultes: 3,
      nbEnfants517: 42,
      nbClasses: 2,
      nbBus: 1,
      isBillable: true
    },
    config
  );
  assert.equal(res.tariffMode, TARIFF_MODES.TG);
  assert.equal(res.functional.enseignants, 2);
  assert.equal(res.functional.chauffeurs, 1);
  assert.equal(res.functional.guides, 0);
  assert.equal(res.groupGratuities, 2);
  assert.equal(res.gratuityDistribution.adultes, 2);
  assert.equal(res.netPayingByCategory.adultes, 1);
  assert.equal(res.netPayingByCategory.enfants517, 42);
  assert.equal(res.totalPresent, 48);
  assert.equal(res.galaxyCard.documents[0].code, 'DEMANDE_FACTURATION');
});

test('17. School via Promotions Zone loses teacher gratuity, gets guide + TP + Blind Invoice', () => {
  const res = calculateGroupTickets(
    {
      groupType: GROUP_TYPES.GROUPE_SCOLAIRE,
      groupName: 'École St-Denis / Promotions Zone',
      nbAdultes: 4,
      nbEnfants517: 40,
      nbClasses: 2,
      nbBus: 1
    },
    config
  );
  assert.equal(res.tariffMode, TARIFF_MODES.TP);
  assert.equal(res.functional.enseignants, 0);
  assert.equal(res.functional.guides, 1);
  assert.equal(res.functional.chauffeurs, 1);
  assert.ok(res.alerts.some((a) => a.code === 'TEACHER_EXCLUDED_ON_TO'));
  assert.ok(res.alerts.some((a) => a.code === 'BLIND_INVOICE_REQUIRED'));
  assert.ok(res.galaxyCard.documents.some((d) => d.code === 'FACTURE_AVEUGLE'));
});

test('18. Tour Operator selected directly with nbClasses > 0 warns TEACHER_EXCLUDED_ON_TO and detects WorldStrides', () => {
  const res = calculateGroupTickets(
    {
      groupType: GROUP_TYPES.TOUR_OPERATEUR,
      groupName: 'Éducatours par WorldStrides',
      nbAdultes: 5,
      nbEnfants517: 35,
      nbClasses: 2,
      nbBus: 1
    },
    config
  );
  assert.equal(res.tariffMode, TARIFF_MODES.TP);
  assert.equal(res.functional.enseignants, 0);
  assert.equal(res.functional.guides, 1);
  assert.ok(res.alerts.some((a) => a.code === 'TEACHER_EXCLUDED_ON_TO'));
  assert.ok(res.alerts.some((a) => a.code === 'ORDER_NUMBER_RECOMMENDED'));
});

// ============================================================================
// 7. Cascade tarifaire, partial order & manual overrides
// ============================================================================
test('19. Default cascade allocates Adultes -> Aines -> Etudiants -> Enfants 5-17', () => {
  const res = calculateGroupTickets(
    {
      groupType: GROUP_TYPES.AUTRES,
      nbAdultes: 1,
      nbAines: 1,
      nbEtudiants: 1,
      nbEnfants517: 81
    },
    config
  );
  assert.equal(res.groupGratuities, 4);
  assert.deepEqual(res.gratuityDistribution, {
    adultes: 1,
    aines: 1,
    etudiants: 1,
    enfants517: 1,
    enfants04Payants: 0
  });
  assert.equal(res.netPayingByCategory.enfants517, 80);
});

test('20. Partial custom cascadeOrder auto-completes so sum(distribution) === groupGratuities', () => {
  const res = calculateGroupTickets(
    {
      groupType: GROUP_TYPES.AUTRES,
      nbAdultes: 1,
      nbEnfants517: 41,
      cascadeOrder: ['adultes']
    },
    config
  );
  assert.equal(res.groupGratuities, 2);
  const sumDist = Object.values(res.gratuityDistribution).reduce((a, b) => a + b, 0);
  const sumNet = Object.values(res.netPayingByCategory).reduce((a, b) => a + b, 0);
  assert.equal(sumDist, 2);
  assert.equal(sumNet, 40);
});

test('21. Manual override { adultes: 0 } keeps adultes paying and shifts gratuities to enfants517', () => {
  const res = calculateGroupTickets(
    {
      groupType: GROUP_TYPES.AUTRES,
      nbAdultes: 10,
      nbEnfants517: 35,
      manualGratuityOverrides: { adultes: 0 }
    },
    config
  );
  assert.equal(res.groupGratuities, 2);
  assert.equal(res.gratuityDistribution.adultes, 0);
  assert.equal(res.gratuityDistribution.enfants517, 2);
});

test('22. Over-allocated manual override clamps cleanly with MANUAL_OVERRIDE_CLAMPED notice', () => {
  const res = calculateGroupTickets(
    {
      groupType: GROUP_TYPES.AUTRES,
      nbAdultes: 10,
      nbEnfants517: 15,
      manualGratuityOverrides: { adultes: 5 }
    },
    config
  );
  assert.equal(res.groupGratuities, 1);
  assert.equal(res.gratuityDistribution.adultes, 1);
  assert.ok(res.alerts.some((a) => a.code === 'MANUAL_OVERRIDE_CLAMPED'));
});

// ============================================================================
// 8. Multi-sites XTRA, Premières Nations, BU & Pop-up N-1
// ============================================================================
test('23. Multi-site 2nd institution triggers XTRA_REQUIRED; duplicate same museum does not false-trigger', () => {
  const dup = calculateGroupTickets(
    {
      groupType: GROUP_TYPES.GROUPE_SCOLAIRE,
      museum: 'biodome',
      visitOrderIndex: 1,
      multiSiteMuseums: ['biodome', 'biodome'],
      nbEnfants517: 25
    },
    config
  );
  assert.equal(dup.alerts.some((a) => a.code === 'MULTI_SITE_SECOND_INSTITUTION_REMINDER'), false);

  const r1 = calculateGroupTickets(
    {
      groupType: GROUP_TYPES.GROUPE_SCOLAIRE,
      museum: 'planetarium',
      visitOrderIndex: 1,
      multiSiteMuseums: ['planetarium', 'biodome'],
      nbEnfants517: 25
    },
    config
  );
  assert.equal(r1.isXtraRequired, false);
  assert.equal(r1.galaxyCard.pluPrefix, 'TG');
  assert.ok(r1.alerts.some((a) => a.code === 'MULTI_SITE_SECOND_INSTITUTION_REMINDER'));

  const r2 = calculateGroupTickets(
    {
      groupType: GROUP_TYPES.GROUPE_SCOLAIRE,
      museum: 'biodome',
      visitOrderIndex: 2,
      multiSiteMuseums: ['planetarium', 'biodome'],
      nbEnfants517: 25
    },
    config
  );
  assert.equal(r2.isXtraRequired, true);
  assert.equal(r2.galaxyCard.pluPrefix, 'XTRA TG');
  assert.ok(r2.alerts.some((a) => a.code === 'XTRA_REQUIRED'));
});

test('24. First Nations JB free with all cards -> CONFIRMATION_GRATUITE_PN + multi-site warning if other site', () => {
  const jbOk = calculateGroupTickets(
    {
      groupType: GROUP_TYPES.AUTRES,
      museum: 'jardin-botanique',
      multiSiteMuseums: ['jardin-botanique', 'biodome'],
      nbAdultes: 20,
      isFirstNations: true,
      firstNationsAllCards: true
    },
    config
  );
  assert.equal(jbOk.tariffMode, TARIFF_MODES.PREMIERES_NATIONS_GRATUIT);
  assert.equal(jbOk.netPaying, 0);
  assert.equal(jbOk.groupGratuities, 20);
  assert.equal(jbOk.galaxyCard.documents[0].code, 'CONFIRMATION_GRATUITE_PN');
  assert.ok(jbOk.alerts.some((a) => a.code === 'FIRST_NATIONS_OTHER_SITES_PAYING'));
});

test('25. First Nations JB with incomplete cards warns and charges TG; Biodôme warns not applicable', () => {
  const jbIncomplete = calculateGroupTickets(
    {
      groupType: GROUP_TYPES.AUTRES,
      museum: 'jardin-botanique',
      nbAdultes: 20,
      isFirstNations: true,
      firstNationsAllCards: false
    },
    config
  );
  assert.equal(jbIncomplete.tariffMode, TARIFF_MODES.TG);
  assert.ok(jbIncomplete.alerts.some((a) => a.code === 'FIRST_NATIONS_CARDS_INCOMPLETE'));

  const bio = calculateGroupTickets(
    {
      groupType: GROUP_TYPES.AUTRES,
      museum: 'biodome',
      nbAdultes: 20,
      isFirstNations: true,
      firstNationsAllCards: true
    },
    config
  );
  assert.equal(bio.tariffMode, TARIFF_MODES.TG);
  assert.ok(bio.alerts.some((a) => a.code === 'FIRST_NATIONS_NOT_APPLICABLE'));
});

test('26. Year rollover popup alert fires in spring when reservation created in year N-1', () => {
  const res = calculateGroupTickets(
    {
      groupType: GROUP_TYPES.AUTRES,
      nbAdultes: 20,
      reservationCreatedYear: 2025,
      visitDateISO: '2026-03-14'
    },
    config
  );
  assert.ok(res.alerts.some((a) => a.code === 'YEAR_ROLLOVER_POPUP'));
});

test('27. BU recommended for paying lines >= 5 and NOT for lines < 5', () => {
  const res = calculateGroupTickets(
    { groupType: GROUP_TYPES.AUTRES, nbAdultes: 3, nbEnfants517: 15 },
    config
  );
  const adultLine = res.galaxyCard.payingLines.find((l) => l.category === 'adultes');
  const childLine = res.galaxyCard.payingLines.find((l) => l.category === 'enfants517');
  assert.equal(adultLine.recommendBU, false);
  assert.equal(childLine.recommendBU, true);
});

// ============================================================================
// 9. Parser de lignes Galaxy (tous les pièges P0/P1 audités)
// ============================================================================
test('28. Parser extracts museum, category, TP/XTRA/BU tags from standard Galaxy descriptions', () => {
  const l1 = parseGalaxyLineDescription('Visite du Jardin Adulte TP.BU Jardin botanique Visit 01/14/2027 09:00', config);
  assert.equal(l1.museum, 'jardin-botanique');
  assert.equal(l1.category, 'adultes');
  assert.equal(l1.isTP, true);
  assert.equal(l1.isBU, true);
  assert.equal(l1.isXtra, false);
  assert.equal(l1.visitSlot, '01/14/2027 09:00');

  const l2 = parseGalaxyLineDescription('XTRA Biodôme Enfant Rés.TG BU', config);
  assert.equal(l2.museum, 'biodome');
  assert.equal(l2.category, 'enfants517');
  assert.equal(l2.isXtra, true);
  assert.equal(l2.isTG, true);
  assert.equal(l2.isBU, true);
});

test('29. P0 regression: "Visite guidée" & "Audioguide" are NEVER misclassified as free GUIDE', () => {
  const guided = parseGalaxyLineDescription('Visite guidée Biodôme Adulte TG.BU', config);
  assert.equal(guided.isFunctionalGratuity, false);
  assert.equal(guided.functionalType, null);
  assert.equal(guided.category, 'adultes');

  const audio = parseGalaxyLineDescription('Audioguide Adulte Jardin botanique', config);
  assert.equal(audio.isFunctionalGratuity, false);
  assert.equal(audio.category, 'adultes');

  const realGuide = parseGalaxyLineDescription('Guide touristique gratuit Biodôme', config);
  assert.equal(realGuide.isFunctionalGratuity, true);
  assert.equal(realGuide.functionalType, 'GUIDE');
});

test('30. P0 regression: Unicode en-dash "0–4 ans" is classified as free 0-4, NEVER enfants517', () => {
  const freeEnDash = parseGalaxyLineDescription('Enfant 0–4 ans Biodôme', config);
  assert.equal(freeEnDash.isFree04, true);
  assert.equal(freeEnDash.category, null);

  const feeEnDash = parseGalaxyLineDescription('Frais de service 0–4 ans spectacle Planétarium', config);
  assert.equal(feeEnDash.isServiceFee04, true);
  assert.equal(feeEnDash.category, 'enfants04Payants');
});

test('31. P1 regression: CDJ non-ville (hyphen) is NOT CDJ Ville; "Camp de jour Ville" IS CDJ Ville', () => {
  const nonVille = parseGalaxyLineDescription('Biodôme Enfant CDJ non-ville BU', config);
  assert.equal(nonVille.isCDJVille, false);

  const campVille = parseGalaxyLineDescription('Biodôme Enfant Camp de jour Ville de Montréal BU', config);
  assert.equal(campVille.isCDJVille, true);
});

test('32. P1 regression: "local" does NOT falsely trigger CAL companion gratuity', () => {
  const line = parseGalaxyLineDescription('Accompagnateur local repas Biodôme', config);
  assert.equal(line.isFunctionalGratuity, false);
});

test('33. P2 regression: Group gratuity variants ("Gratuité 21e", "Gratuité - Groupe") recognized', () => {
  assert.equal(parseGalaxyLineDescription('Biodôme Gratuité 21e TG', config).isGroupGratuity, true);
  assert.equal(parseGalaxyLineDescription('Jardin Gratuité - Groupe BU', config).isGroupGratuity, true);
});

// ============================================================================
// 10. Vérificateur de facturation — Fixtures FICTIF + Edge Cases P0/P1
// ============================================================================
test('34. Audit Fixture Écran A (9900417): 38 pers. TP.BU -> ratio OK + Demande facturation + Facture aveugle', () => {
  const audit = auditGalaxyBilling(
    {
      documentType: 'ECRAN_GALAXY',
      reservationId: '9900417',
      orderNumber: '99058213',
      isBillable: true,
      paymentsTotal: 0,
      groupType: 'Touristique',
      lines: [
        { qty: 28, description: 'Visite du Jardin Adulte TP.BU Jardin botanique Visit 01/14/2027 09:00' },
        { qty: 3, description: 'Visite du Jardin Aîné TP.BU Jardin botanique Visit 01/14/2027 09:00' },
        { qty: 6, description: 'Visite du Jardin Enfant TP.BU Jardin botanique Visit 01/14/2027 09:00' },
        { qty: 1, description: 'Visite du Jardin Gratuité Groupe BU TP.BU Jardin botanique Visit 01/14/2027 09:00' }
      ]
    },
    config
  );
  assert.equal(audit.errorCount, 0);
  assert.equal(audit.museumSummaries[0].totalEligible, 38);
  assert.equal(audit.museumSummaries[0].expectedGroupGratuities, 1);
  assert.ok(audit.findings.some((f) => f.code === 'BLIND_INVOICE_REQUIRED'));
  assert.ok(audit.findings.some((f) => f.code === 'ISSUE_BILLING_REQUEST'));
});

test('35. Audit Fixture DOCUMENT P1 (9902374): 39 pers. Crédit -> ratio OK, zero errors', () => {
  const audit = auditGalaxyBilling(
    {
      documentType: 'Preuve de paiement',
      reservationId: '9902374',
      paymentMethod: 'Carte de crédit',
      lines: [
        { qty: 23, description: 'Visite du Jardin Adulte TP.BU Jardin botanique Visit 01/22/2027 10:45' },
        { qty: 12, description: 'Visite du Jardin Aîné TP.BU Jardin botanique Visit 01/22/2027 10:45' },
        { qty: 3, description: 'Visite du Jardin Enfant TP.BU Jardin botanique Visit 01/22/2027 10:45' },
        { qty: 1, description: 'Visite du Jardin Gratuité Groupe BU TP.BU Jardin botanique Visit 01/22/2027 10:45' }
      ]
    },
    config
  );
  assert.equal(audit.errorCount, 0);
  assert.equal(audit.museumSummaries[0].totalEligible, 39);
});

test('36. Audit Fixture DOCUMENT P2 (9902519): 70 pers. catches MISSING_GRATUITY (3 vs 2) AND DOCUMENT_PAYMENT_MISMATCH', () => {
  const audit = auditGalaxyBilling(
    {
      documentType: 'Preuve de paiement',
      reservationId: '9902519',
      paymentMethod: 'Facturation',
      lines: [
        { qty: 43, description: 'Visite du Biodôme Adulte TP.BU Biodôme Visit 01/25/2027 11:30' },
        { qty: 8, description: 'Visite du Biodôme Aîné TP.BU Biodôme Visit 01/25/2027 11:30' },
        { qty: 17, description: 'Visite du Biodôme Enfant TP.BU Biodôme Visit 01/25/2027 11:30' },
        { qty: 2, description: 'Visite du Biodôme Gratuité Groupe BU TP.BU Biodôme Visit 01/25/2027 11:30' }
      ]
    },
    config
  );
  assert.equal(audit.status, 'ANOMALIE');
  assert.equal(audit.errorCount, 1);
  const miss = audit.findings.find((f) => f.code === 'MISSING_GRATUITY');
  assert.ok(miss);
  assert.equal(miss.expected, 3);
  assert.equal(miss.actual, 2);
  assert.ok(audit.findings.some((f) => f.code === 'DOCUMENT_PAYMENT_MISMATCH'));
});

test('37. P0 regression: Non-ticket add-on ("Animation scolaire", "Salle de dîner") does NOT inflate totalEligible', () => {
  const audit = auditGalaxyBilling(
    {
      documentType: 'Demande de facturation',
      lines: [
        { qty: 20, description: 'Biodôme Enfant TG.BU' },
        { qty: 1, description: 'Biodôme Gratuité Groupe TG.BU' },
        { qty: 21, description: 'Animation scolaire Biodôme' },
        { qty: 21, description: 'Salle de dîner Biodôme B1' }
      ]
    },
    config
  );
  assert.equal(audit.errorCount, 0);
  assert.equal(audit.museumSummaries[0].totalEligible, 21);
});

test('38. P0 regression: Illegal Gratuité Groupe under threshold WITHOUT TG/TP tag is caught', () => {
  const audit = auditGalaxyBilling(
    {
      documentType: 'Preuve de paiement',
      paymentMethod: 'Carte de crédit',
      lines: [
        { qty: 10, description: 'Biodôme Adulte BU' },
        { qty: 1, description: 'Biodôme Gratuité Groupe BU' }
      ]
    },
    config
  );
  assert.equal(audit.status, 'ANOMALIE');
  assert.ok(audit.findings.some((f) => f.code === 'BELOW_GROUP_THRESHOLD'));
  assert.ok(audit.findings.some((f) => f.code === 'EXCESS_GRATUITY'));
});

test('39. P0 regression: EXCESS_GRATUITY caught above threshold (41 pers. with 2 gratuities instead of 1)', () => {
  const audit = auditGalaxyBilling(
    {
      documentType: 'Preuve de paiement',
      paymentMethod: 'Carte de crédit',
      lines: [
        { qty: 39, description: 'Biodôme Enfant TG.BU' },
        { qty: 2, description: 'Biodôme Gratuité Groupe TG.BU' }
      ]
    },
    config
  );
  assert.equal(audit.status, 'ANOMALIE');
  const excess = audit.findings.find((f) => f.code === 'EXCESS_GRATUITY');
  assert.ok(excess);
  assert.equal(excess.expected, 1);
  assert.equal(excess.actual, 2);
});

test('40. P0 regression: Leading museum-less Chauffeur line does NOT corrupt Master XTRA lookup', () => {
  const masterRef = { reservationId: '5231462', museums: ['planetarium', 'biodome'] };
  const audit = auditGalaxyBilling(
    {
      documentType: 'Demande de facturation',
      reservationId: '5231462',
      lines: [
        { qty: 1, description: 'Chauffeur autobus gratuit' },
        { qty: 24, description: 'XTRA Biodôme Aîné TG.BU' },
        { qty: 1, description: 'XTRA Biodôme Gratuité Groupe TG.BU' }
      ]
    },
    config,
    masterRef
  );
  assert.equal(audit.findings.some((f) => f.code === 'MISSING_XTRA_PLU'), false);
  assert.ok(audit.findings.some((f) => f.code === 'MISSING_MUSEUM_FROM_MASTER'));
});

test('41. P0 regression: 3-museum Master (8571920) catches missing XTRA on 2nd site even when 3rd site has XTRA', () => {
  const masterRef = {
    reservationId: '8571920',
    museums: ['biodome', 'jardin-botanique', 'insectarium']
  };
  const audit = auditGalaxyBilling(
    {
      documentType: 'Demande de facturation',
      reservationId: '8571920',
      lines: [
        { qty: 20, description: 'Biodôme Enfant TG.BU' },
        { qty: 1, description: 'Biodôme Gratuité Groupe TG.BU' },
        { qty: 20, description: 'Jardin botanique Enfant TG.BU' }, // FORGOT XTRA!
        { qty: 1, description: 'Jardin botanique Gratuité Groupe TG.BU' },
        { qty: 20, description: 'XTRA Insectarium Enfant TG.BU' },
        { qty: 1, description: 'XTRA Insectarium Gratuité Groupe TG.BU' }
      ]
    },
    config,
    masterRef
  );
  assert.equal(audit.status, 'ANOMALIE');
  const xtraErr = audit.findings.find((f) => f.code === 'MISSING_XTRA_PLU');
  assert.ok(xtraErr);
  assert.equal(xtraErr.museum, 'jardin-botanique');
});

test('42. P0 regression: Two separate visits at same museum (10:00 & 11:30) are NOT summed into fake 36-person group', () => {
  const audit = auditGalaxyBilling(
    {
      documentType: 'Demande de facturation',
      lines: [
        { qty: 18, description: 'Planétarium Enfant TG.BU Visit 01/14/2027 10:00' },
        { qty: 18, description: 'Planétarium Enfant TG.BU Visit 01/14/2027 11:30' }
      ]
    },
    config
  );
  assert.equal(audit.errorCount, 0);
  assert.equal(audit.museumSummaries.length, 2);
});

test('43. P1 regression: Partial XTRA on 2nd museum (one line TG, one line XTRA) still triggers MISSING_XTRA_PLU', () => {
  const masterRef = { reservationId: '5231462', museums: ['planetarium', 'biodome'] };
  const audit = auditGalaxyBilling(
    {
      documentType: 'Demande de facturation',
      reservationId: '5231462',
      lines: [
        { qty: 20, description: 'Planétarium Enfant TG.BU' },
        { qty: 1, description: 'Planétarium Gratuité Groupe TG.BU' },
        { qty: 15, description: 'XTRA Biodôme Enfant TG.BU' },
        { qty: 5, description: 'Biodôme Adulte TG.BU' }, // FORGOT XTRA on adults!
        { qty: 1, description: 'XTRA Biodôme Gratuité Groupe TG.BU' }
      ]
    },
    config,
    masterRef
  );
  assert.ok(audit.findings.some((f) => f.code === 'MISSING_XTRA_PLU' && f.museum === 'biodome'));
});

test('44. P1 regression: Cancelled lines (qty: 0) are excluded and never trigger phantom XTRA/TP errors', () => {
  const audit = auditGalaxyBilling(
    {
      documentType: 'Demande de facturation',
      lines: [
        { qty: 20, description: 'Biodôme Enfant TG.BU' },
        { qty: 1, description: 'Biodôme Gratuité Groupe TG.BU' },
        { qty: 0, description: 'Insectarium Enfant TP.BU' } // Cancelled
      ]
    },
    config
  );
  assert.equal(audit.cancelledLineCount, 1);
  assert.equal(audit.errorCount, 0);
  assert.equal(audit.findings.some((f) => f.code === 'BLIND_INVOICE_REQUIRED'), false);
  assert.equal(audit.findings.some((f) => f.code === 'MISSING_XTRA_PLU'), false);
});

test('45. P1 regression: Billable account paying on site by Interac/Card does NOT false-trigger DOCUMENT_PAYMENT_MISMATCH', () => {
  const okOnSite = auditGalaxyBilling(
    {
      documentType: 'Preuve de paiement',
      isBillable: true,
      paymentMethod: 'Carte de crédit',
      lines: [{ qty: 18, description: 'Biodôme Adulte TG.BU' }]
    },
    config
  );
  assert.equal(okOnSite.findings.some((f) => f.code === 'DOCUMENT_PAYMENT_MISMATCH'), false);

  const badDemande = auditGalaxyBilling(
    {
      documentType: 'Demande de facturation',
      paymentMethod: 'Interac / Débit',
      lines: [{ qty: 18, description: 'Biodôme Adulte TG.BU' }]
    },
    config
  );
  assert.ok(badDemande.findings.some((f) => f.code === 'DOCUMENT_PAYMENT_MISMATCH'));
});

test('46. P1 regression: Museum-less "Frais de service 0-4 ans" attaches to sole billed museum for threshold & ratio', () => {
  const audit = auditGalaxyBilling(
    {
      documentType: 'Demande de facturation',
      lines: [
        { qty: 4, description: 'Planétarium Adulte TG.BU' },
        { qty: 17, description: 'Frais de service 0-4 ans' },
        { qty: 1, description: 'Planétarium Gratuité Groupe TG.BU' }
      ]
    },
    config
  );
  assert.equal(audit.errorCount, 0);
  assert.equal(audit.museumSummaries[0].totalEligible, 22);
  assert.equal(audit.museumSummaries[0].expectedGroupGratuities, 1);
});

test('47. P1 regression: groupType "Touristique" with TG lines only does NOT false-trigger TP Blind Invoice', () => {
  const audit = auditGalaxyBilling(
    {
      documentType: 'Preuve de paiement',
      paymentMethod: 'Carte de crédit',
      groupType: 'Touristique',
      lines: [
        { qty: 20, description: 'Biodôme Adulte TG.BU' },
        { qty: 1, description: 'Biodôme Gratuité Groupe TG.BU' }
      ]
    },
    config
  );
  assert.equal(audit.findings.some((f) => f.code === 'BLIND_INVOICE_REQUIRED'), false);
});

test('48. Master cross-check catches forgotten 2nd museum AND missing XTRA on 2nd site (5231462)', () => {
  const masterRef = { reservationId: '5231462', museums: ['planetarium', 'biodome'] };
  const audit = auditGalaxyBilling(
    {
      documentType: 'Demande de facturation',
      reservationId: '5231462',
      isBillable: true,
      lines: [
        { qty: 24, description: 'Visite du Biodôme Aîné TG.BU Biodôme Visit 01/14/2027 14:15' },
        { qty: 1, description: 'Visite du Biodôme Gratuité Groupe TG.BU Biodôme Visit 01/14/2027 14:15' }
      ]
    },
    config,
    masterRef
  );
  assert.equal(audit.status, 'ANOMALIE');
  assert.ok(audit.findings.some((f) => f.code === 'MISSING_MUSEUM_FROM_MASTER'));
  assert.ok(audit.findings.some((f) => f.code === 'MISSING_XTRA_PLU'));
});

test('49. Tour 2 P1 regression: Alphabetical multi-site invoice without Master (XTRA Biodôme before Planétarium) is CONFORME', () => {
  const audit = auditGalaxyBilling(
    {
      documentType: 'Demande de facturation',
      lines: [
        { qty: 20, description: 'XTRA Biodôme Enfant TG.BU Visit 01/14/2027 14:15' },
        { qty: 1, description: 'XTRA Biodôme Gratuité Groupe TG.BU Visit 01/14/2027 14:15' },
        { qty: 20, description: 'Planétarium Enfant TG.BU Visit 01/14/2027 13:00' },
        { qty: 1, description: 'Planétarium Gratuité Groupe TG.BU Visit 01/14/2027 13:00' }
      ]
    },
    config
  );
  assert.equal(audit.errorCount, 0);
  assert.equal(audit.findings.some((f) => f.code === 'MISSING_XTRA_PLU'), false);
});

test('50. Tour 2 P1 regression: Non-ticket line without visitSlot does NOT corrupt XTRA on multi-slot 2nd museum', () => {
  const masterRef = { reservationId: '5231462', museums: ['planetarium', 'biodome'] };
  const audit = auditGalaxyBilling(
    {
      documentType: 'Demande de facturation',
      reservationId: '5231462',
      lines: [
        { qty: 18, description: 'Planétarium Enfant TG.BU Visit 01/14/2027 13:00' },
        { qty: 18, description: 'XTRA Biodôme Enfant TG.BU Visit 01/14/2027 14:00' },
        { qty: 18, description: 'XTRA Biodôme Enfant TG.BU Visit 01/14/2027 15:00' },
        { qty: 1, description: 'Salle de dîner Biodôme B1' }
      ]
    },
    config,
    masterRef
  );
  assert.equal(audit.errorCount, 0);
  assert.equal(audit.findings.some((f) => f.code === 'MISSING_XTRA_PLU'), false);
});

test('51. Tour 2 P2 regression: Flat CDJ Ville PLU without Enfant/Adulte label is classified properly', () => {
  const audit = auditGalaxyBilling(
    {
      documentType: 'Demande de facturation',
      lines: [
        { qty: 20, description: 'Biodôme CDJ Ville BU' },
        { qty: 2, description: 'Biodôme Gratuité Groupe CDJ Ville BU' }
      ]
    },
    config
  );
  assert.equal(audit.errorCount, 0);
  assert.equal(audit.museumSummaries[0].totalEligible, 22);
  assert.equal(audit.museumSummaries[0].expectedGroupGratuities, 2);
});

// ============================================================================
// 11. Field rules precision upgrades (CDJ Ville 10, 0-4 toggle, 14+1, PN mixte, Split XTRA)
// ============================================================================
test('52. CDJ Ville threshold is 10 paying (9 loses TG, 10 gets CDJ_VILLE, 11 gets 1 gratuity)', () => {
  const r9 = calculateGroupTickets({ groupType: GROUP_TYPES.CDJ_VILLE, nbEnfants517: 9 }, config);
  assert.equal(r9.isGroupTariffEligible, false);
  assert.equal(r9.tariffMode, TARIFF_MODES.REGULIER);

  const r10 = calculateGroupTickets({ groupType: GROUP_TYPES.CDJ_VILLE, nbEnfants517: 10 }, config);
  assert.equal(r10.isGroupTariffEligible, true);
  assert.equal(r10.tariffMode, TARIFF_MODES.CDJ_VILLE);
  assert.equal(r10.groupGratuities, 0);

  const r11 = calculateGroupTickets({ groupType: GROUP_TYPES.CDJ_VILLE, nbEnfants517: 11 }, config);
  assert.equal(r11.isGroupTariffEligible, true);
  assert.equal(r11.groupGratuities, 1);
  assert.equal(r11.netPaying, 10);

  // Auditor also respects threshold 10 for CDJ Ville (10 paying + 0 gratuity = CONFORME)
  const audit10 = auditGalaxyBilling(
    {
      documentType: 'Demande de facturation',
      lines: [{ qty: 10, description: 'Biodôme CDJ Ville BU' }]
    },
    config
  );
  assert.equal(audit10.errorCount, 0);
});

test('53. 1-tap hasServiceFee04 toggle: 21 under-5 + 3 adults (OFF -> Regulier, ON -> TG + 1 adult gratuity)', () => {
  const off = calculateGroupTickets(
    { groupType: GROUP_TYPES.AUTRES, nbEnfants04Total: 21, nbAdultes: 3, hasServiceFee04: false },
    config
  );
  assert.equal(off.isGroupTariffEligible, false);
  assert.equal(off.tariffMode, TARIFF_MODES.REGULIER);
  assert.equal(off.eligiblePaying, 3);
  assert.equal(off.groupGratuities, 0);

  const on = calculateGroupTickets(
    { groupType: GROUP_TYPES.AUTRES, nbEnfants04Total: 21, nbAdultes: 3, hasServiceFee04: true },
    config
  );
  assert.equal(on.isGroupTariffEligible, true);
  assert.equal(on.tariffMode, TARIFF_MODES.TG);
  assert.equal(on.eligiblePaying, 24);
  assert.equal(on.groupGratuities, 1);
  assert.equal(on.gratuityDistribution.adultes, 1);
  assert.equal(on.netPayingByCategory.adultes, 2);
  assert.equal(on.netPayingByCategory.enfants04Payants, 21);
});

test('54. 14 students + 1 teacher rescue rule: teacher becomes 1 paying Adult TG -> 15 paying, TG kept without free teacher', () => {
  const rescue = calculateGroupTickets(
    { groupType: GROUP_TYPES.GROUPE_SCOLAIRE, nbEnfants517: 14, nbClasses: 1 },
    config
  );
  assert.equal(rescue.isGroupTariffEligible, true);
  assert.equal(rescue.tariffMode, TARIFF_MODES.TG);
  assert.equal(rescue.eligiblePaying, 15);
  assert.equal(rescue.netPayingByCategory.enfants517, 14);
  assert.equal(rescue.netPayingByCategory.adultes, 1);
  assert.equal(rescue.functional.enseignants, 0);
  assert.equal(rescue.functional.teachersConvertedToPaying, 1);
  assert.ok(rescue.alerts.some((a) => a.code === 'TEACHER_CONVERTED_TO_KEEP_TG'));

  // If even with teacher it stays < 15 (12 + 1 = 13), loses TG and teacher also pays regular
  const tooSmall = calculateGroupTickets(
    { groupType: GROUP_TYPES.GROUPE_SCOLAIRE, nbEnfants517: 12, nbClasses: 1 },
    config
  );
  assert.equal(tooSmall.isGroupTariffEligible, false);
  assert.equal(tooSmall.tariffMode, TARIFF_MODES.REGULIER);
  assert.equal(tooSmall.eligiblePaying, 13);
  assert.equal(tooSmall.functional.enseignants, 0);
});

test('55. Mixed group with First Nations members excludes them from paying count (calculator & auditor)', () => {
  const calc = calculateGroupTickets(
    { groupType: GROUP_TYPES.AUTRES, nbAdultes: 20, nbPremieresNations: 2 },
    config
  );
  assert.equal(calc.eligiblePaying, 20);
  assert.equal(calc.groupGratuities, 0);
  assert.equal(calc.functional.premieresNations, 2);
  assert.equal(calc.totalPresent, 22);
  assert.ok(calc.galaxyCard.gratuityLines.some((l) => l.type === 'PREMIERES_NATIONS' && l.qty === 2));

  const audit = auditGalaxyBilling(
    {
      documentType: 'Demande de facturation',
      lines: [
        { qty: 20, description: 'Biodôme Adulte TG.BU' },
        { qty: 2, description: 'Biodôme Gratuité Premières Nations' }
      ]
    },
    config
  );
  assert.equal(audit.errorCount, 0);
  assert.equal(audit.museumSummaries[0].totalEligible, 20);
  assert.equal(audit.museumSummaries[0].functionalCount, 2);
});

test('56. Split XTRA wave (21 Biodôme -> 10 Planétarium XTRA + 11 Jardin XTRA): CONFORME when 1 XTRA gratuity is given', () => {
  const audit = auditGalaxyBilling(
    {
      documentType: 'Demande de facturation',
      lines: [
        { qty: 20, description: 'Biodôme Enfant TG.BU' },
        { qty: 1, description: 'Biodôme Gratuité Groupe TG.BU' },
        { qty: 2, description: 'Biodôme Enseignant gratuit' },
        { qty: 9, description: 'XTRA Planétarium Enfant TG.BU' },
        { qty: 1, description: 'XTRA Planétarium Gratuité Groupe TG.BU' },
        { qty: 1, description: 'Planétarium Enseignant gratuit' },
        { qty: 11, description: 'XTRA Jardin botanique Enfant TG.BU' },
        { qty: 1, description: 'Jardin botanique Enseignant gratuit' }
      ]
    },
    config
  );
  assert.equal(audit.status, 'CONFORME');
  assert.equal(audit.errorCount, 0);
});

test('57. Split XTRA wave (21 Biodôme -> 10 Planétarium XTRA + 11 Jardin XTRA): catches MISSING_GRATUITY when XTRA gratuity is forgotten', () => {
  const audit = auditGalaxyBilling(
    {
      documentType: 'Demande de facturation',
      lines: [
        { qty: 20, description: 'Biodôme Enfant TG.BU' },
        { qty: 1, description: 'Biodôme Gratuité Groupe TG.BU' },
        { qty: 10, description: 'XTRA Planétarium Enfant TG.BU' },
        { qty: 11, description: 'XTRA Jardin botanique Enfant TG.BU' }
      ]
    },
    config
  );
  assert.equal(audit.status, 'ANOMALIE');
  assert.equal(audit.findings.some((f) => f.code === 'BELOW_GROUP_THRESHOLD'), false);
  const miss = audit.findings.find((f) => f.code === 'MISSING_GRATUITY');
  assert.ok(miss);
  assert.equal(miss.expected, 1);
  assert.equal(miss.actual, 0);
});

test('58. Auditor catches forgotten group gratuity when 0-4 Frais de service pushes group over 21', () => {
  const audit = auditGalaxyBilling(
    {
      documentType: 'Demande de facturation',
      lines: [
        { qty: 21, description: 'Frais de service 0-4 ans' },
        { qty: 3, description: 'Biodôme Adulte TG' }
      ]
    },
    config
  );
  assert.equal(audit.status, 'ANOMALIE');
  const miss = audit.findings.find((f) => f.code === 'MISSING_GRATUITY');
  assert.ok(miss);
  assert.equal(miss.expected, 1);
  assert.equal(miss.actual, 0);
});
