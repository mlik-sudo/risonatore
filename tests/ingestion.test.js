import test from 'node:test';
import assert from 'node:assert/strict';

import { loadDefaultRulesConfig, GROUP_TYPES } from '../src/rules/index.js';
import { parseMasterText, sanitizeOrganizationLine } from '../src/ingestion/masterParser.js';
import { parseAndAuditBillingDocuments } from '../src/ingestion/billingParser.js';
import { parseVoiceTranscript, normalizeSpokenFrenchNumbers } from '../src/ingestion/voiceParser.js';

const config = await loadDefaultRulesConfig();

// Exact 3-page text extracted from fixtures/fictif/master-FICTIF.pdf (100% synthetic)
const MASTER_FICTIF_PAGES = [
  `Master
DOCUMENT FICTIF - essai de lecture
#Error Imprimé le: 2027/1/13
page: 1 de 3
Site jeudi
Jardin botanique 2
Biodôme 6
Insectarium 2
Planétarium 4
Biosphère 0
4311443 2 personnes en fauteuil roulant
École du Vieux-Moulin-Vert. Théo Dubrécourt. Tél: 5145550143 Fax: 4505550186
Courriel: contact431@exemple.org
Adresse: 1443, rue Inventée Montréal QC H 0H0H0
Date d'activité Nbr. Part. Nom de l'activité Durée (min) Ressource
14-01-2027 10:40 104 30 Départ de la visite / Start of visit | 90 min. (Public) Biodôme Plage
horaire
8571920 confirmée 2
Service de garde L'Arc-en-Ciel*. Fatoumata Vaillantcourbe. Tél: 5145550120 Fax: 4505550140
Courriel: contact857@exemple.org
Adresse: 1920, rue Inventée Montréal QC H 0H0H0
Date d'activité Nbr. Part. Nom de l'activité Durée (min) Ressource
14-01-2027 11:20 41 30 Départ de la visite / Start of visit | 90 min. (Public) Biodôme Plage
horaire
14-01-2027 11:40 41 60 À la découverte des serres | 3e, 4e année + 1
accomp. | groupe 2 | 60 min.
Jardin botanique | Salle
4
14-01-2027 12:00 41 Dîner au Biodôme | Salle Repas B2 | 30 min. 30 Bio_Salle_Repas B2
14-01-2027 12:20 41 30 Départ de la visite / Start of visit | 60 min. (Public) Insectarium
Plage horaire`,

  `Master
DOCUMENT FICTIF - essai de lecture
#Error Imprimé le: 2027/1/13
page: 2 de 3
Date d'activité Nbr. Part. Nom de l'activité Durée (min) Ressource
14-01-2027 15:20 41 30 Départ de la visite / Start of visit | 60 min. (Public) Insectarium
Plage horaire
15-01-2027 11:20 41 30 Départ de la visite / Start of visit | 90 min. (Public) Biodôme Plage
horaire
3853667 visite des 2 classes
Départ de l'autobus à 13:15 précises
Arrivée retardée possible, voir courriel du 12 janvier, 11:45
Facturation : dossier 4408215 / ne pas confondre
TOURS NORDFJORD INC. / Division jeunesse. Maëlle Desrochelles. Tél: 5145550167 Fax:
4505550134
Courriel: contact385@exemple.org
Adresse: 3667, rue Inventée Montréal QC H 0H0H0
Date d'activité Nbr. Part. Nom de l'activité Durée (min) Ressource
14-01-2027 11:15 68 30 Départ de la visite / Start of visit | 90 min. (Public) Biodôme Plage
horaire
3736132
Résidence Les Jardins d'Automne. Zoé Fauvelin. Tél: 5145550132 Fax: 4505550164
Courriel: contact373@exemple.org
Adresse: 6132, rue Inventée Montréal QC H 0H0H0
Date d'activité Nbr. Part. Nom de l'activité Durée (min) Ressource
14-01-2027 9:15 50 60 Starry Voyage + Winter Sky (ENGLISH) | 9 years
and up | 60 min.
(Public) Théâtre de la
Voie lactée
5831515
Résidence Les Jardins d'Automne. Maëlle Fauvelin. Tél: 5145550115 Fax: 4505550130
Courriel: contact583@exemple.org
Adresse: 1515, rue Inventée Montréal QC H 0H0H0
Date d'activité Nbr. Part. Nom de l'activité Durée (min) Ressource
14-01-2027 10:40 30 15 Accueil et enregistrement obligatoire | Biodôme | 15
min.
accueil
Biodôme|Groupes
14-01-2027 10:55 30 30 Départ de la visite / Start of visit | 90 min. (Public) Biodôme Plage
horaire
15-01-2027 10:40 30 30 Départ de la visite / Start of visit | 90 min. (Public) Biodôme Plage
horaire
5231462
Association des aînés de Sainte-Brume. Anaïs O'Brannick. Tél: 5145550162 Fax: 4505550124
Courriel: contact523@exemple.org
Adresse: 1462, rue Inventée Montréal QC H 0H0H0
Date d'activité Nbr. Part. Nom de l'activité Durée (min) Ressource
14-01-2027 13:00 25 60 Starry Voyage + Winter Sky (ENGLISH) | 9 years
and up | 60 min.
(Public) Théâtre de la
Voie lactée
14-01-2027 14:15 25 30 Départ de la visite / Start of visit | 90 min. (Public) Biodôme Plage
horaire`,

  `Master
DOCUMENT FICTIF - essai de lecture
#Error Imprimé le: 2027/1/13
page: 3 de 3
5630206
Northlake Middle School. Jean-Rémi Dubrécourt. Tél: 5145550106 Fax: 4505550112
Courriel: contact563@exemple.org
Adresse: 0206, rue Inventée Montréal QC H 0H0H0
Date d'activité Nbr. Part. Nom de l'activité Durée (min) Ressource
14-01-2027 9:20 104 60 À la découverte des serres | 3e, 4e année + 1
accomp. | groupe 2 | 60 min.
Jardin botanique | Salle
4
14-01-2027 10:35 104 30 Départ de la visite / Start of visit | 60 min. (Public) Insectarium
Plage horaire
14-01-2027 9:40 104 60 À la découverte des serres | 3e, 4e année + 1
accomp. | groupe 2 | 60 min.
Jardin botanique | Salle
4
14-01-2027 10:00 104 Dîner au Biodôme | Salle Repas B2 | 30 min. 30 Bio_Salle_Repas B2
3240392 Facturation : dossier 4408215 / ne pas confondre
Programme Plein Air 12-17. Jean-Rémi Saint-Cirque. Tél: 5145550192 Fax: 4505550184
Courriel: contact324@exemple.org
Adresse: 0392, rue Inventée Montréal QC H 0H0H0
Date d'activité Nbr. Part. Nom de l'activité Durée (min) Ressource
14-01-2027 12:00 24 60 Aurores imaginaires + Le ciel d'hiver (FRANÇAIS) |
12 ans et plus | 60 min.
(Public) Théâtre de la
Voie lactée
15-01-2027 12:00 24 30 Départ de la visite / Start of visit | 90 min. (Public) Biodôme Plage
horaire
4684409 Facturation : dossier 4408215 / ne pas confondre
Centre de la petite enfance Saint-Éloi-des-Brumes. Océane Desrochelles. Tél: 5145550109 Fax:
4505550118
Courriel: contact468@exemple.org
Adresse: 4409, rue Inventée Montréal QC H 0H0H0
Date d'activité Nbr. Part. Nom de l'activité Durée (min) Ressource
14-01-2027 10:10 41 60 Aurores imaginaires + Le ciel d'hiver (FRANÇAIS) |
12 ans et plus | 60 min.
(Public) Théâtre de la
Voie lactée
15-01-2027 10:10 41 30 Départ de la visite / Start of visit | 90 min. (Public) Biodôme Plage
horaire`
];

const BILLING_P1_TEXT = `FICTIF – TEST · DOCUMENT P1
Preuve de paiement
No de réservation : 9902374
Date de visite : 01/22/2027
Client
Autocars Modèle inc.
Produit Quantité Prix Total
Visite du Jardin Adulte TP.BU Jardin botanique
Visit 01/22/2027 10:45 23 16,00 $ 368,00 $
Visite du Jardin Aîné TP.BU Jardin botanique
Visit 01/22/2027 10:45 12 14,75 $ 177,00 $
Visite du Jardin Enfant TP.BU Jardin botanique
Visit 01/22/2027 10:45 3 8,00 $ 24,00 $
Visite du Jardin Gratuité Groupe BU TP.BU Jardin botanique
Visit 01/22/2027 10:45 1 0,00 $ 0,00 $
Paiement : Carte de crédit 569,00 $`;

const BILLING_P2_TEXT = `FICTIF – TEST · DOCUMENT P2
Preuve de paiement
No de réservation : 9902519
Date de visite : 01/25/2027
Client
Voyages Exemple Deux
Produit Quantité Prix Total
Visite du Biodôme Adulte TP.BU Biodôme
Visit 01/25/2027 11:30 43 16,50 $ 709,50 $
Visite du Biodôme Aîné TP.BU Biodôme
Visit 01/25/2027 11:30 8 15,25 $ 122,00 $
Visite du Biodôme Enfant TP.BU Biodôme
Visit 01/25/2027 11:30 17 8,25 $ 140,25 $
Visite du Biodôme Gratuité Groupe BU TP.BU Biodôme
Visit 01/25/2027 11:30 2 0,00 $ 0,00 $
Paiement : Facturation 971,75 $`;

const SCREEN_A_TEXT = `Sommaire
Réservation : 9900417 Statut : Confirmée # de commande : 99058213 Date de visite : 01/14/2027
Facturé à
Voyages Exemple Un
Groupe
Groupe Tournesol fictif
Type : Touristique
Ligne Quantité PLU Description Prix unitaire Total
1 28 A99101300000QPU00 Visite du Jardin Adulte TP.BU Jardin botanique Visit 01/14/2027 09:00 16.00 448.00
2 3 A99102300000QPU00 Visite du Jardin Aîné TP.BU Jardin botanique Visit 01/14/2027 09:00 14.75 44.25
3 6 A99104300000QPU00 Visite du Jardin Enfant TP.BU Jardin botanique Visit 01/14/2027 09:00 8.00 48.00
4 1 A99101300000QRU02 Visite du Jardin Gratuité Groupe BU TP.BU Jardin botanique Visit 01/14/2027 09:00 0.00 0.00
Paiements 0.00 $`;

// ============================================================================
// 1. Master SSRS Parser & RAM PII Firewall
// ============================================================================
test('Ingest 01. sanitizeOrganizationLine strips contact person, phone, fax, and detects billable/stars', () => {
  const r1 = sanitizeOrganizationLine('École du Vieux-Moulin-Vert. Théo Dubrécourt. Tél: 5145550143 Fax: 4505550186');
  assert.equal(r1.orgName, 'École du Vieux-Moulin-Vert');

  const r2 = sanitizeOrganizationLine('Voyages Nordfjord inc. *à présent facturable*. Camille Rochefort. Tél: 514-555-0100');
  assert.equal(r2.orgName, 'Voyages Nordfjord inc');
  assert.equal(r2.hasBillableHint, true);
  assert.equal(r2.hasStarMarker, true);
});

test('Ingest 02. Master FICTIF (3 pages) purges 100% of PII in RAM', () => {
  const parsed = parseMasterText(MASTER_FICTIF_PAGES, config);
  const serialized = JSON.stringify(parsed);

  const forbiddenPii = [
    'Théo', 'Dubrécourt', 'Fatoumata', 'Vaillantcourbe', 'Maëlle', 'Desrochelles',
    'Zoé', 'Fauvelin', 'Anaïs', "O'Brannick", 'Jean-Rémi', 'Saint-Cirque', 'Océane',
    '514555', '450555', '@exemple.org', 'rue Inventée', 'H0H0H0'
  ];
  for (const token of forbiddenPii) {
    assert.equal(serialized.includes(token), false, `PII leaked into parsed Master: ${token}`);
  }
  assert.equal(parsed.piiPurged, true);
});

test('Ingest 03. Master FICTIF handles target date, J+1 bleed-over, split pages, rotations & distinct IDs', () => {
  const parsed = parseMasterText(MASTER_FICTIF_PAGES, config);
  assert.equal(parsed.targetDateISO, '2027-01-14');
  assert.equal(parsed.groups.length, 9);
  assert.equal(parsed.filteredOutOtherDayRows, 4); // 8571920, 5831515, 3240392, 4684409 all had 15-01-2027 rows!

  // 8571920 stitched across Page 1 & Page 2 + multi-site 3 museums
  const g857 = parsed.groups.find((g) => g.reservationId === '8571920');
  assert.ok(g857);
  assert.deepEqual(g857.multiSiteMuseums, ['biodome', 'jardin-botanique', 'insectarium']);
  assert.equal(g857.hasOtherDays, true);
  assert.equal(g857.expectedCount, 41);

  // 5630206: NEVER sum 104 across rotations + sorted chronologically (09:20, 09:40, 10:00, 10:35)
  const g563 = parsed.groups.find((g) => g.reservationId === '5630206');
  assert.equal(g563.expectedCount, 104);
  assert.deepEqual(
    g563.activities.map((a) => a.time),
    ['09:20', '09:40', '10:00', '10:35']
  );

  // 3736132 & 5831515: same organization name, kept as 2 distinct reservations
  const g373 = parsed.groups.find((g) => g.reservationId === '3736132');
  const g583 = parsed.groups.find((g) => g.reservationId === '5831515');
  assert.ok(g373 && g583);
  assert.equal(g373.museum, 'planetarium');
  assert.deepEqual(g583.multiSiteMuseums, ['biodome']); // pre-checkin NOT counted as 2nd site!

  // 5231462: Planétarium -> Biodôme multi-site XTRA
  const g523 = parsed.groups.find((g) => g.reservationId === '5231462');
  assert.deepEqual(g523.multiSiteMuseums, ['planetarium', 'biodome']);

  // 3853667: Tour Operator, 2 classes, dossier 4408215 extracted
  const g385 = parsed.groups.find((g) => g.reservationId === '3853667');
  assert.equal(g385.groupType, GROUP_TYPES.TOUR_OPERATEUR);
  assert.equal(g385.orderNumber, '4408215');

  // 4311443: 2 wheelchair companions hinted
  const g431 = parsed.groups.find((g) => g.reservationId === '4311443');
  assert.equal(g431.formInput.nbAccompagnateursBP, 2);

  // 4684409: CPE with Planétarium -> Groupe_0_4_payant
  const g468 = parsed.groups.find((g) => g.reservationId === '4684409');
  assert.equal(g468.groupType, GROUP_TYPES.GROUPE_0_4_PAYANT);
});

// ============================================================================
// 2. Billing Parser & Auditor on FICTIF Documents P1, P2 & Screen A
// ============================================================================
test('Ingest 04. Billing parser audits 2-page PDF (P1 OK, P2 catches MISSING_GRATUITY + MISMATCH)', () => {
  const results = parseAndAuditBillingDocuments([BILLING_P1_TEXT, BILLING_P2_TEXT], config);
  assert.equal(results.length, 2);

  // Page 1 (9902374): 39 pers -> 1 gratuity -> 0 errors
  assert.equal(results[0].parsed.reservationId, '9902374');
  assert.equal(results[0].audit.errorCount, 0);
  assert.equal(results[0].audit.museumSummaries[0].totalEligible, 39);

  // Page 2 (9902519): 70 pers -> 3 expected vs 2 billed -> ANOMALIE + DOCUMENT_PAYMENT_MISMATCH
  assert.equal(results[1].parsed.reservationId, '9902519');
  assert.equal(results[1].audit.status, 'ANOMALIE');
  const miss = results[1].audit.findings.find((f) => f.code === 'MISSING_GRATUITY');
  assert.ok(miss);
  assert.equal(miss.expected, 3);
  assert.equal(miss.actual, 2);
  assert.ok(results[1].audit.findings.some((f) => f.code === 'DOCUMENT_PAYMENT_MISMATCH'));
});

test('Ingest 05. Billing parser handles Galaxy Sommaire screen (9900417) with PLU & # de commande', () => {
  const [res] = parseAndAuditBillingDocuments([SCREEN_A_TEXT], config);
  assert.equal(res.parsed.reservationId, '9900417');
  assert.equal(res.parsed.orderNumber, '99058213');
  assert.equal(res.audit.errorCount, 0);
  assert.equal(res.audit.museumSummaries[0].totalEligible, 38);
  assert.ok(res.audit.findings.some((f) => f.code === 'BLIND_INVOICE_REQUIRED'));
  assert.ok(res.audit.findings.some((f) => f.code === 'ISSUE_BILLING_REQUEST'));
});

test('Ingest 06. Billing parser cross-checks against parsed Master FICTIF to catch missing 2nd site + XTRA', () => {
  const master = parseMasterText(MASTER_FICTIF_PAGES, config);
  const badBiodomeOnly = `Demande de facturation
No de réservation : 5231462
Visite du Biodôme Aîné TG.BU Biodôme
Visit 01/14/2027 14:15 24 14,75 $ 354,00 $
Visite du Biodôme Gratuité Groupe TG.BU Biodôme
Visit 01/14/2027 14:15 1 0,00 $ 0,00 $`;

  const [res] = parseAndAuditBillingDocuments([badBiodomeOnly], config, master.groups);
  assert.equal(res.masterMatched, true);
  assert.equal(res.audit.status, 'ANOMALIE');
  assert.ok(res.audit.findings.some((f) => f.code === 'MISSING_MUSEUM_FROM_MASTER'));
  assert.ok(res.audit.findings.some((f) => f.code === 'MISSING_XTRA_PLU'));
});

// ============================================================================
// 3. Local French Voice Dictation Parser
// ============================================================================
test('Ingest 07. Voice parser converts spoken French numbers and infers School + XTRA', () => {
  assert.equal(normalizeSpokenFrenchNumbers('quarante-deux élèves et deux classes'), '42 eleves et 2 classes');
  const res = parseVoiceTranscript('Quarante-deux élèves, deux classes, quatre adultes, un bus, deuxième institution extra');
  assert.equal(res.fields.nbEnfants517, 42);
  assert.equal(res.fields.nbClasses, 2);
  assert.equal(res.fields.nbAdultes, 4);
  assert.equal(res.fields.nbBus, 1);
  assert.equal(res.inferred.groupType, GROUP_TYPES.GROUPE_SCOLAIRE);
  assert.equal(res.inferred.visitOrderIndex, 2);
  assert.equal(res.ambiguousCompanions, 0);
});

test('Ingest 08. Voice parser flags ambiguous "accompagnateurs" for 1-tap disambiguation instead of guessing', () => {
  const ambig = parseVoiceTranscript('30 élèves et 4 accompagnateurs');
  assert.equal(ambig.fields.nbEnfants517, 30);
  assert.equal(ambig.ambiguousCompanions, 4);
  assert.equal(ambig.fields.nbAccompagnateursBP, undefined);

  const explicitBP = parseVoiceTranscript('12 adultes besoins particuliers et 6 accompagnateurs handicap');
  assert.equal(explicitBP.ambiguousCompanions, 0);
  assert.equal(explicitBP.fields.nbAccompagnateursBP, 6);
  assert.equal(explicitBP.inferred.groupType, GROUP_TYPES.BESOINS_PARTICULIERS);
});

test('Ingest 09. Voice parser distinguishes 0-4 service fee and Tour Operator guides', () => {
  const cpe = parseVoiceTranscript('22 enfants 0-4 ans frais de service dîner et 5 adultes');
  assert.equal(cpe.fields.nbEnfants04Total, 22);
  assert.equal(cpe.fields.nbEnfants04Payants, 22);
  assert.equal(cpe.fields.nbAdultes, 5);
  assert.equal(cpe.inferred.groupType, GROUP_TYPES.GROUPE_0_4_PAYANT);

  const to = parseVoiceTranscript('35 adultes, un guide, Promotions Zone');
  assert.equal(to.fields.nbAdultes, 35);
  assert.equal(to.fields.nbBus, 1);
  assert.equal(to.inferred.groupType, GROUP_TYPES.TOUR_OPERATEUR);
  assert.equal(to.inferred.viaTourOperator, true);
});
