// ============================================================================
// RISONATORE — Vérificateur de facturation Galaxy (PDF / Photo écran / Master)
// Pur, déterministe, zéro DOM — partage exactement rules/eplv-*.json
// ============================================================================

import { GROUP_TYPES, validateRulesConfig } from './config.js';

function toNonNegInt(v) {
  const n = Number(v);
  return Number.isFinite(n) && n > 0 ? Math.floor(n) : 0;
}

function norm(s) {
  return String(s || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[–—−]/g, '-')
    .toLowerCase();
}

const NON_TICKET_PATTERNS = [
  /\banimation\b/,
  /\batelier\b/,
  /\bsalle\s+(de\s+)?diner\b/,
  /\bespace\s+(de\s+)?diner\b/,
  /\bdiner\s+(au|biosphere|biodome|planetarium|jardin)\b/,
  /\brepas\b/,
  /\bvestiaire\b/,
  /\bstationnement\b/,
  /\baccueil\s+et\s+enregistrement\b/,
  /\bboite\s+a\s+lunch\b/,
  /\bboutique\b/
];

const ON_SITE_PAYMENT_KEYWORDS = [
  'carte',
  'credit',
  'debit',
  'interac',
  'espece',
  'comptant',
  'tpv',
  'visa',
  'mastercard',
  'amex',
  'cheque'
];

function detectMuseumFromText(normalizedText, config = null) {
  if (config?.museums && typeof config.museums === 'object') {
    for (const [museumId, spec] of Object.entries(config.museums)) {
      const kws = Array.isArray(spec.masterKeywords) ? spec.masterKeywords : [];
      if (kws.some((kw) => normalizedText.includes(norm(kw)))) {
        return museumId;
      }
    }
  }
  if (normalizedText.includes('jardin') || normalizedText.includes('serres')) return 'jardin-botanique';
  if (normalizedText.includes('biodome') || normalizedText.includes('bio_')) return 'biodome';
  if (normalizedText.includes('insectarium') || normalizedText.includes('insecto')) return 'insectarium';
  if (
    normalizedText.includes('planetarium') ||
    normalizedText.includes('voie lactee') ||
    normalizedText.includes('chaos') ||
    normalizedText.includes('pla_')
  ) {
    return 'planetarium';
  }
  if (normalizedText.includes('biosphere') || normalizedText.includes('sph_')) return 'biosphere';
  return null;
}

function extractVisitSlot(rawDescription, explicitDateTime = null) {
  if (explicitDateTime) return String(explicitDateTime).trim();
  const match = String(rawDescription || '').match(
    /(?:visit\s+)?(\d{2}[/-]\d{2}[/-]\d{4}\s+\d{1,2}:\d{2}|\d{1,2}:\d{2})/i
  );
  return match ? match[1].trim() : null;
}

/**
 * Classifies a raw Galaxy PLU description line (from PDF statement or Galaxy screen)
 * into structured tokens used by the auditor.
 */
export function parseGalaxyLineDescription(description, config = null, explicitDateTime = null) {
  const raw = String(description || '');
  const n = norm(raw);

  const museum = detectMuseumFromText(n, config);
  const visitSlot = extractVisitSlot(raw, explicitDateTime);

  // Detect group gratuity variants
  const isGroupGratuity =
    /gratuite?\s*[-–]?\s*groupe\b/.test(n) ||
    /\bgrat\.?\s*groupe\b/.test(n) ||
    /\bgratuite?\s*(21e|tg|tp|cdj)\b/.test(n);

  // Detect functional gratuities carefully (never confuse "Visite guidée" or "local"!)
  const isDriver = /\bchauffeur/.test(n);
  const isGuidedTourOrAudio = /\bvisite\s+guidee?\b|\baudioguide\b|\bauto-?guide\b/.test(n);
  const isGuide = !isGuidedTourOrAudio && /\bguides?\b/.test(n);
  const isTeacher = /\benseignant/.test(n);
  const isCompanionBP =
    /\baccompagnateur/.test(n) && /\b(handicap|bp|cal|grat|gratuite)\b/.test(n);
  const isFirstNationsFree = /\b(premieres?\s+nations?|autochtone|inuit|metis)\b/.test(n);
  const isFunctionalGratuity = isDriver || isGuide || isTeacher || isCompanionBP || isFirstNationsFree;

  // Detect 0-4 years with normalized dashes ("0-4", "0–4", "0 - 4", "0 a 4")
  const has04Range = /\b0\s*-\s*4\b|\b0\s+a\s+4\b/.test(n);
  const isServiceFee04 = n.includes('frais de service') || (has04Range && n.includes('frais'));
  const isFree04 = !isServiceFee04 && has04Range;

  // Detect tariff tags
  const isXtra = /\bxtra\b/.test(n);
  const isTP = /\btp\b|tp\.bu|\btp\./.test(n);
  const isTG = /\btg\b|res\.tg|tg\.bu/.test(n);
  const isCDJ = /\bcdj\b|\bcamp\s+de\s+jour\b/.test(n);
  const isCDJNonVille = /\b(non|hors)\s*-?\s*ville\b/.test(n);
  const isCDJVille = isCDJ && /\bville\b/.test(n) && !isCDJNonVille;
  const isBU = /\bbu\b|\.bu\b/.test(n);

  // Detect paying admission categories
  let category = null;
  if (!isGroupGratuity && !isFunctionalGratuity && !isFree04) {
    if (isServiceFee04) category = 'enfants04Payants';
    else if (/\badulte/.test(n)) category = 'adultes';
    else if (/\baine|\b65\+/.test(n)) category = 'aines';
    else if (/\betudiant/.test(n)) category = 'etudiants';
    else if (/\benfant|\b5\s*-\s*17\b/.test(n)) category = 'enfants517';
    else if (isCDJVille && !NON_TICKET_PATTERNS.some((re) => re.test(n))) category = 'enfants517';
  }

  // Non-ticket add-ons (lunch room, animation, cloakroom, parking, pre-checkin)
  const isNonTicketItem =
    !isGroupGratuity &&
    !isFunctionalGratuity &&
    !isFree04 &&
    category === null &&
    NON_TICKET_PATTERNS.some((re) => re.test(n));

  return {
    raw,
    museum,
    visitSlot,
    category,
    isGroupGratuity,
    isFunctionalGratuity,
    functionalType: isDriver
      ? 'CHAUFFEUR'
      : isGuide
        ? 'GUIDE'
        : isTeacher
          ? 'ENSEIGNANT'
          : isCompanionBP
            ? 'ACCOMPAGNATEUR_BP'
            : isFirstNationsFree
              ? 'PREMIERES_NATIONS'
              : null,
    isServiceFee04,
    isFree04,
    isNonTicketItem,
    isXtra,
    isTP,
    isTG,
    isCDJVille,
    isBU
  };
}

function detectTourOperatorKeyword(groupName, config) {
  const n = norm(groupName);
  if (!n) return false;
  const kws = config.galaxyAlerts?.alwaysBlindInvoiceKeywords || [];
  return kws.some((kw) => n.includes(norm(kw)));
}

/**
 * Audits a Galaxy billing record (Statement PDF, Preuve de paiement, Demande de
 * facturation, or Galaxy Sommaire screen), optionally cross-checked against the
 * matching Master reservation for the day.
 */
export function auditGalaxyBilling(billing, config, masterReservation = null) {
  validateRulesConfig(config);

  const findings = [];
  const rawLines = Array.isArray(billing?.lines) ? billing.lines : [];

  // Filter out cancelled lines (qty === 0) so cancellations never cause phantom errors
  let cancelledLineCount = 0;
  const activeLines = [];
  for (const line of rawLines) {
    const qty = toNonNegInt(line.qty);
    if (qty === 0) {
      cancelledLineCount++;
      continue;
    }
    const parsed = parseGalaxyLineDescription(line.description, config, line.visitDateTime || null);
    activeLines.push({
      qty,
      ...parsed,
      plu: line.plu || null,
      museum: line.museum || parsed.museum,
      visitSlot: line.visitDateTime ? String(line.visitDateTime).trim() : parsed.visitSlot
    });
  }

  // If there is exactly 1 explicit museum on the invoice, attach museum-less global
  // `Frais de service 0-4 ans` lines to that museum so threshold/ratio stays accurate.
  const distinctExplicitMuseums = [...new Set(activeLines.map((l) => l.museum).filter(Boolean))];
  if (distinctExplicitMuseums.length === 1) {
    const soleMuseum = distinctExplicitMuseums[0];
    for (const l of activeLines) {
      if (!l.museum && l.isServiceFee04) {
        l.museum = soleMuseum;
      }
    }
  }

  // Detect unclassified positive-qty lines (never ignore silently)
  for (const l of activeLines) {
    if (
      l.category === null &&
      !l.isGroupGratuity &&
      !l.isFunctionalGratuity &&
      !l.isFree04 &&
      !l.isNonTicketItem
    ) {
      findings.push({
        severity: 'info',
        code: 'UNCLASSIFIED_LINE',
        museum: l.museum || 'inconnu',
        message: `Ligne non classifiée ignorée du décompte payant : « ${l.raw} » (qté ${l.qty}).`
      });
    }
  }

  // Segment lines by visit: `(museum, visitSlot)` when a museum has multiple distinct slots,
  // otherwise by `museum` alone.
  const slotsPerMuseum = new Map();
  for (const l of activeLines) {
    if (!l.museum || !l.visitSlot) continue;
    if (!slotsPerMuseum.has(l.museum)) slotsPerMuseum.set(l.museum, new Set());
    slotsPerMuseum.get(l.museum).add(l.visitSlot);
  }

  const byVisitKey = new Map();
  for (const l of activeLines) {
    const m = l.museum || 'inconnu';
    const hasMultiSlots = (slotsPerMuseum.get(m)?.size || 0) >= 2;
    const key = hasMultiSlots && l.visitSlot ? `${m}@@${l.visitSlot}` : m;
    if (!byVisitKey.has(key)) byVisitKey.set(key, { museum: m, visitSlot: hasMultiSlots ? l.visitSlot : null, lines: [] });
    byVisitKey.get(key).lines.push(l);
  }

  const normGroupType = norm(billing?.groupType);
  const anyTP =
    activeLines.some((l) => l.isTP) ||
    billing?.groupType === GROUP_TYPES.TOUR_OPERATEUR ||
    normGroupType.includes('tour operateur') ||
    detectTourOperatorKeyword(billing?.groupName, config);

  const anyCDJVille =
    activeLines.some((l) => l.isCDJVille) || billing?.groupType === GROUP_TYPES.CDJ_VILLE;
  const isSpecialNeeds = billing?.groupType === GROUP_TYPES.BESOINS_PARTICULIERS;
  const minThreshold = isSpecialNeeds
    ? config.thresholds.specialNeedsMinPaying
    : anyCDJVille
      ? (config.thresholds.cdjVilleMinPaying ?? 10)
      : config.thresholds.standardGroupMinPaying;

  const validCdjOverride =
    billing?.cdjVilleDivisorOverride &&
    config.ratios.cdjVilleDivisorOptions?.includes(billing.cdjVilleDivisorOverride)
      ? billing.cdjVilleDivisorOverride
      : config.ratios.cdjVilleDivisor;

  const divisor = anyCDJVille ? validCdjOverride : config.ratios.standardGroupDivisor;

  const museumSummaries = [];
  const museumSummaryByName = new Map();
  const bucketRecords = [];

  for (const { museum, visitSlot, lines } of byVisitKey.values()) {
    const label = visitSlot ? `${museum} (${visitSlot})` : museum;
    const payingTicketLines = lines.filter((l) => l.category !== null);
    const non04PayingLines = payingTicketLines.filter((l) => !l.isServiceFee04);

    const netPaying = payingTicketLines.reduce((acc, l) => acc + l.qty, 0);
    const actualGroupGratuities = lines
      .filter((l) => l.isGroupGratuity)
      .reduce((acc, l) => acc + l.qty, 0);
    const functionalCount = lines
      .filter((l) => l.isFunctionalGratuity)
      .reduce((acc, l) => acc + l.qty, 0);

    const totalEligible = netPaying + actualGroupGratuities;
    const usesGroupRate = lines.some((l) => l.isTG || l.isTP || l.isCDJVille || l.isXtra);

    let expectedGroupGratuities =
      totalEligible >= minThreshold ? Math.floor(totalEligible / divisor) : 0;
    if (
      Number.isInteger(config.ratios.maxGroupGratuities) &&
      config.ratios.maxGroupGratuities >= 0
    ) {
      expectedGroupGratuities = Math.min(expectedGroupGratuities, config.ratios.maxGroupGratuities);
    }

    const hasXtra = lines.some((l) => l.isXtra);
    const hasNon04PayingLines = non04PayingLines.length > 0;
    const allPayingLinesHaveXtra = hasNon04PayingLines ? non04PayingLines.every((l) => l.isXtra) : null;

    const summary = {
      museum,
      visitSlot,
      netPaying,
      actualGroupGratuities,
      expectedGroupGratuities,
      totalEligible,
      functionalCount,
      hasXtra,
      hasNon04PayingLines,
      allPayingLinesHaveXtra: hasNon04PayingLines ? allPayingLinesHaveXtra : hasXtra,
      hasTP: lines.some((l) => l.isTP)
    };
    museumSummaries.push(summary);
    bucketRecords.push({ museum, visitSlot, label, lines, summary, usesGroupRate });

    // Track per-museum aggregate for Master cross-check (aggregate XTRA strictly across buckets with paying lines)
    if (museum !== 'inconnu') {
      const existing = museumSummaryByName.get(museum);
      if (!existing) {
        museumSummaryByName.set(museum, {
          ...summary,
          allPayingLinesHaveXtra: hasNon04PayingLines ? allPayingLinesHaveXtra : true
        });
      } else {
        existing.netPaying += summary.netPaying;
        existing.actualGroupGratuities += summary.actualGroupGratuities;
        existing.totalEligible += summary.totalEligible;
        existing.hasXtra = existing.hasXtra || summary.hasXtra;
        if (hasNon04PayingLines) {
          existing.allPayingLinesHaveXtra = existing.hasNon04PayingLines
            ? existing.allPayingLinesHaveXtra && allPayingLinesHaveXtra
            : allPayingLinesHaveXtra;
          existing.hasNon04PayingLines = true;
        }
      }
    }
  }

  // Detect split multi-site XTRA wave on the same reservation:
  // e.g. 21 students at Biodôme (non-XTRA), then split into 10 Planetarium (XTRA) + 11 Garden (XTRA).
  // Both sub-groups remain ONE group of 21 -> keep XTRA & 1 group gratuity across the split wave!
  const hasPrimaryGroupBucket = bucketRecords.some(
    (b) => b.museum !== 'inconnu' && !b.summary.hasXtra && b.summary.totalEligible >= minThreshold
  );
  const splitXtraBuckets = hasPrimaryGroupBucket
    ? bucketRecords.filter(
        (b) =>
          b.museum !== 'inconnu' &&
          b.summary.hasXtra &&
          b.summary.totalEligible > 0 &&
          b.summary.totalEligible < minThreshold
      )
    : [];
  const splitXtraTotalEligible = splitXtraBuckets.reduce((acc, b) => acc + b.summary.totalEligible, 0);
  const hasValidSplitXtraWave = splitXtraBuckets.length >= 2 && splitXtraTotalEligible >= minThreshold;
  const splitXtraSet = new Set(hasValidSplitXtraWave ? splitXtraBuckets : []);

  if (hasValidSplitXtraWave) {
    let splitExpected = Math.floor(splitXtraTotalEligible / divisor);
    if (
      Number.isInteger(config.ratios.maxGroupGratuities) &&
      config.ratios.maxGroupGratuities >= 0
    ) {
      splitExpected = Math.min(splitExpected, config.ratios.maxGroupGratuities);
    }
    const splitActual = splitXtraBuckets.reduce((acc, b) => acc + b.summary.actualGroupGratuities, 0);
    const splitLabels = splitXtraBuckets.map((b) => b.label).join(' + ');
    if (splitActual !== splitExpected) {
      const diff = splitExpected - splitActual;
      findings.push({
        severity: 'error',
        code: diff > 0 ? 'MISSING_GRATUITY' : 'EXCESS_GRATUITY',
        museums: splitXtraBuckets.map((b) => b.museum),
        expected: splitExpected,
        actual: splitActual,
        message:
          diff > 0
            ? `Vague XTRA divisée (${splitLabels} = ${splitXtraTotalEligible} pers. au total) : ${diff} gratuité(s) groupe manquante(s) — le groupe reste unique sur la réservation (ratio 1/${divisor}, attendu ${splitExpected}, facturé ${splitActual}).`
            : `Vague XTRA divisée (${splitLabels} = ${splitXtraTotalEligible} pers. au total) : ${Math.abs(diff)} gratuité(s) groupe en trop (ratio 1/${divisor}, attendu ${splitExpected}, facturé ${splitActual}).`
      });
    }
  }

  for (const bucket of bucketRecords) {
    const { museum, visitSlot, label, lines, summary, usesGroupRate } = bucket;
    const { totalEligible, actualGroupGratuities, expectedGroupGratuities } = summary;

    // Skip threshold/gratuity checks for museum-less auxiliary bucket when no ticket lines exist
    if (museum === 'inconnu' && totalEligible === 0) continue;

    // For buckets belonging to a validated split XTRA wave, threshold & gratuity are evaluated on the combined wave above
    if (!splitXtraSet.has(bucket)) {
      // 1. Threshold check (catches BOTH group PLU AND illegal group gratuity under threshold!)
      if (totalEligible > 0 && totalEligible < minThreshold && (usesGroupRate || actualGroupGratuities > 0)) {
        findings.push({
          severity: 'error',
          code: 'BELOW_GROUP_THRESHOLD',
          museum,
          visitSlot,
          message: `${label} : ${totalEligible} personne(s) éligible(s) sous le seuil de ${minThreshold}, mais tarif ou gratuité groupe appliqué.`
        });
      }

      // 2. Group gratuity exact match check (also catches illegal gratuity when totalEligible < minThreshold!)
      if (actualGroupGratuities !== expectedGroupGratuities && (totalEligible >= minThreshold || actualGroupGratuities > 0)) {
        const diff = expectedGroupGratuities - actualGroupGratuities;
        findings.push({
          severity: 'error',
          code: diff > 0 ? 'MISSING_GRATUITY' : 'EXCESS_GRATUITY',
          museum,
          visitSlot,
          expected: expectedGroupGratuities,
          actual: actualGroupGratuities,
          message:
            diff > 0
              ? `${label} : ${diff} gratuité(s) groupe manquante(s) — pour ${totalEligible} pers. (ratio 1/${divisor}), attendu ${expectedGroupGratuities}, facturé ${actualGroupGratuities}.`
              : `${label} : ${Math.abs(diff)} gratuité(s) groupe en trop — pour ${totalEligible} pers. (ratio 1/${divisor}), attendu ${expectedGroupGratuities}, facturé ${actualGroupGratuities}.`
        });
      }
    }

    // 3. BU recommendation check (exclude driver/guide/teacher where BU is not recommended)
    const buMin = config.galaxyAlerts?.recommendUniqueTicketMinQty ?? 5;
    const nonBuLarge = lines.filter(
      (l) =>
        l.qty >= buMin &&
        !l.isBU &&
        !l.isNonTicketItem &&
        !['CHAUFFEUR', 'GUIDE', 'ENSEIGNANT'].includes(l.functionalType)
    );
    if (nonBuLarge.length > 0) {
      findings.push({
        severity: 'info',
        code: 'BU_NOT_USED',
        museum,
        visitSlot,
        message: `${label} : ${nonBuLarge.length} ligne(s) de ${buMin}+ billets sans Billet Unique (BU).`
      });
    }
  }

  // 4. Document type vs payment method coherence (catches DOCUMENT P2 without false positives!)
  const docType = norm(billing?.documentType);
  const payMethod = norm(billing?.paymentMethod);
  const hasBillToAddress = Boolean(billing?.isBillable);
  const hasOnSitePayment = ON_SITE_PAYMENT_KEYWORDS.some((kw) => payMethod.includes(kw));
  const isFacturationMethod = payMethod.includes('facturation');

  if (docType.includes('preuve') && (isFacturationMethod || (hasBillToAddress && !hasOnSitePayment && payMethod === ''))) {
    findings.push({
      severity: 'warn',
      code: 'DOCUMENT_PAYMENT_MISMATCH',
      message:
        'Incohérence document : intitulé « Preuve de paiement » alors que le dossier est en facturation (vérifier s’il faut émettre une Demande de facturation 1.8).'
    });
  }

  if (docType.includes('demande') && hasOnSitePayment) {
    findings.push({
      severity: 'warn',
      code: 'DOCUMENT_PAYMENT_MISMATCH',
      message:
        'Incohérence document : intitulé « Demande de facturation » alors qu’un paiement sur place est indiqué (émettre une Preuve de paiement).'
    });
  }

  if (docType.includes('ecran') && hasBillToAddress && Number(billing?.paymentsTotal ?? 0) === 0) {
    findings.push({
      severity: 'info',
      code: 'ISSUE_BILLING_REQUEST',
      message: 'Dossier facturable (solde dû sans paiement sur place) : imprimer 2 copies de « Demande de facturation 1.8 ».'
    });
  }

  // 5. Tour Operator / TP checks
  if (anyTP) {
    if (config.galaxyAlerts?.requireBlindInvoiceForTP) {
      findings.push({
        severity: 'warn',
        code: 'BLIND_INVOICE_REQUIRED',
        message: 'Tarif Préférentiel (TP) détecté : vérifier l’émission de la Facture aveugle 1.8.'
      });
    }
    const hasDriverOrGuide = activeLines.some(
      (l) => l.functionalType === 'CHAUFFEUR' || l.functionalType === 'GUIDE'
    );
    if (!hasDriverOrGuide) {
      findings.push({
        severity: 'info',
        code: 'TOUR_OPERATOR_FUNCTIONAL_CHECK',
        message: 'Aucune ligne Chauffeur ni Guide présente : vérifier s’il y a un autobus ou un guide gratuit à ajouter.'
      });
    }
    if (!billing?.orderNumber) {
      findings.push({
        severity: 'warn',
        code: 'MISSING_ORDER_NUMBER',
        message: 'Champ « # de commande » absent : penser à saisir la référence interne du tour opérateur.'
      });
    }
  }

  // 6. Multi-site XTRA check (Master-aware when available, otherwise invoice-ordered)
  const billedMuseums = [...museumSummaryByName.keys()];
  const masterMuseums = Array.isArray(masterReservation?.museums)
    ? [...new Set(masterReservation.museums.filter(Boolean))]
    : [];

  if (masterMuseums.length >= 2) {
    const missingMuseums = masterMuseums.filter((m) => !billedMuseums.includes(m));
    if (missingMuseums.length > 0) {
      findings.push({
        severity: 'error',
        code: 'MISSING_MUSEUM_FROM_MASTER',
        missingMuseums,
        message: `Croisement Master (#${masterReservation.reservationId}) : institution(s) prévue(s) absente(s) de cette facturation (${missingMuseums.join(', ')}). Vérifier la 2e réservation et les PLU XTRA.`
      });
    }
    // Check EVERY billed museum at rank >= 2 in Master chronological order
    for (const m of billedMuseums) {
      const idxInMaster = masterMuseums.indexOf(m);
      const summary = museumSummaryByName.get(m);
      if (idxInMaster >= 1 && summary && summary.hasNon04PayingLines && !summary.allPayingLinesHaveXtra) {
        findings.push({
          severity: 'error',
          code: 'MISSING_XTRA_PLU',
          museum: m,
          message: `Croisement Master (#${masterReservation.reservationId}) : ${m} est la ${idxInMaster + 1}e institution de la journée → toutes ses lignes payantes doivent utiliser les PLU XTRA !`
        });
      }
    }
  } else {
    // No Master provided: at most 1 paying museum may be non-XTRA (order-independent, handles alphabetical Galaxy lines)
    const payingMuseums = billedMuseums.filter((m) => museumSummaryByName.get(m)?.hasNon04PayingLines);
    if (payingMuseums.length >= 2) {
      const nonXtraMuseums = payingMuseums.filter((m) => !museumSummaryByName.get(m)?.allPayingLinesHaveXtra);
      if (nonXtraMuseums.length > 1) {
        findings.push({
          severity: 'error',
          code: 'MISSING_XTRA_PLU',
          museums: nonXtraMuseums,
          message: `Facturation multi-sites (${payingMuseums.join(', ')}) : au moins une institution secondaire (${nonXtraMuseums.join(', ')}) comporte des lignes payantes sans PLU XTRA.`
        });
      }
    }
  }

  const errorCount = findings.filter((f) => f.severity === 'error').length;
  const warnCount = findings.filter((f) => f.severity === 'warn').length;

  return {
    reservationId: billing?.reservationId || null,
    status: errorCount > 0 ? 'ANOMALIE' : warnCount > 0 ? 'A_VERIFIER' : 'CONFORME',
    errorCount,
    warnCount,
    cancelledLineCount,
    museumSummaries,
    findings
  };
}
