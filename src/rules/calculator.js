// ============================================================================
// RISONATORE — Moteur pur de calcul de gratuités & Carte Galaxy (0 DOM, 0 $)
// ============================================================================

import {
  GROUP_TYPES,
  TARIFF_MODES,
  PAYING_CATEGORIES,
  CATEGORY_LABELS,
  validateRulesConfig
} from './config.js';

function toNonNegInt(value) {
  const n = Number(value);
  if (!Number.isFinite(n) || n <= 0) return 0;
  return Math.floor(n);
}

function normalizeText(value) {
  return String(value || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase();
}

function isSummerNoLunchDate(visitDateISO, cutoffMMDD, endMMDD = '09-07') {
  if (!visitDateISO || !cutoffMMDD) return false;
  const match = String(visitDateISO).match(/^\d{4}-(\d{2}-\d{2})/);
  if (!match) return false;
  const mmdd = match[1];
  return mmdd >= cutoffMMDD && mmdd <= endMMDD;
}

function detectBlindInvoiceKeyword(groupName, config) {
  const norm = normalizeText(groupName);
  if (!norm) return false;
  const keywords = config.galaxyAlerts?.alwaysBlindInvoiceKeywords || [];
  return keywords.some((kw) => norm.includes(normalizeText(kw)));
}

function buildCompleteCascadeOrder(customOrder, defaultOrder) {
  const seen = new Set();
  const full = [];
  for (const list of [customOrder, defaultOrder, PAYING_CATEGORIES]) {
    if (!Array.isArray(list)) continue;
    for (const cat of list) {
      if (PAYING_CATEGORIES.includes(cat) && !seen.has(cat)) {
        seen.add(cat);
        full.push(cat);
      }
    }
  }
  return full;
}

/**
 * Distributes `totalGratuities` across eligible paying categories according to
 * `cascadeOrder`, with optional `manualOverrides` (e.g. when a cashier or
 * supervisor adjusts allocation in 1 tap).
 *
 * Guarantees invariant:
 *   sum(distribution) === min(totalGratuities, sum(counts))
 *   sum(netPayingByCategory) === sum(counts) - sum(distribution)
 */
export function distributeGroupGratuities(
  counts,
  totalGratuities,
  cascadeOrder,
  manualOverrides = null,
  defaultOrder = PAYING_CATEGORIES
) {
  const fullOrder = buildCompleteCascadeOrder(cascadeOrder, defaultOrder);
  const distribution = {
    adultes: 0,
    aines: 0,
    etudiants: 0,
    enfants517: 0,
    enfants04Payants: 0
  };
  let remaining = toNonNegInt(totalGratuities);
  const lockedExplicit = new Set();
  let overrideClamped = false;

  if (manualOverrides && typeof manualOverrides === 'object') {
    for (const cat of PAYING_CATEGORIES) {
      if (!Object.prototype.hasOwnProperty.call(manualOverrides, cat)) continue;
      if (manualOverrides[cat] === undefined || manualOverrides[cat] === null) continue;
      lockedExplicit.add(cat);
      const requested = toNonNegInt(manualOverrides[cat]);
      const available = toNonNegInt(counts[cat]);
      const assigned = Math.min(requested, available, remaining);
      if (assigned < requested) overrideClamped = true;
      distribution[cat] = assigned;
      remaining -= assigned;
    }
  }

  // Pass 1: auto-cascade into categories NOT explicitly locked by manualOverrides
  for (const cat of fullOrder) {
    if (remaining <= 0) break;
    if (lockedExplicit.has(cat)) continue;
    const available = Math.max(0, toNonNegInt(counts[cat]) - distribution[cat]);
    const assigned = Math.min(available, remaining);
    distribution[cat] += assigned;
    remaining -= assigned;
  }

  // Pass 2: if gratuities still remain (because unlocked categories were exhausted),
  // spill into locked categories so total distributed ALWAYS equals groupGratuities
  if (remaining > 0) {
    for (const cat of fullOrder) {
      if (remaining <= 0) break;
      const available = Math.max(0, toNonNegInt(counts[cat]) - distribution[cat]);
      const assigned = Math.min(available, remaining);
      if (assigned > 0) {
        distribution[cat] += assigned;
        remaining -= assigned;
        overrideClamped = true;
      }
    }
  }

  const netPayingByCategory = {};
  for (const cat of PAYING_CATEGORIES) {
    netPayingByCategory[cat] = Math.max(0, toNonNegInt(counts[cat]) - distribution[cat]);
  }

  return { distribution, netPayingByCategory, unallocated: remaining, overrideClamped };
}

/**
 * Pure EPLV group calculation engine.
 *
 * @param {object} input - Raw counter input for a group
 * @param {object} config - Annual EPLV rules JSON (e.g. rules/eplv-2025.json)
 * @returns {object} Deterministic calculation result + Galaxy Card + alerts
 */
export function calculateGroupTickets(input, config) {
  validateRulesConfig(config);

  const groupType = Object.values(GROUP_TYPES).includes(input?.groupType)
    ? input.groupType
    : GROUP_TYPES.AUTRES;

  const museum = input?.museum || 'biodome';
  const groupName = String(input?.groupName || '').trim();
  const reservationId = input?.reservationId ? String(input.reservationId).trim() : null;
  const orderNumber = input?.orderNumber ? String(input.orderNumber).trim() : null;
  const singlePayment = input?.singlePayment !== false;
  const isBillable = Boolean(input?.isBillable);
  const viaTourOperator =
    Boolean(input?.viaTourOperator) ||
    groupType === GROUP_TYPES.TOUR_OPERATEUR ||
    detectBlindInvoiceKeyword(groupName, config);
  const isFirstNations = Boolean(input?.isFirstNations);
  const firstNationsAllCards = Boolean(input?.firstNationsAllCards);
  const visitOrderIndex = Math.max(1, toNonNegInt(input?.visitOrderIndex || 1));
  const multiSiteMuseums = Array.isArray(input?.multiSiteMuseums)
    ? [...new Set(input.multiSiteMuseums.filter(Boolean))]
    : [];
  const hasLunchRoomReservation = Boolean(input?.hasLunchRoomReservation);
  const visitDateISO = input?.visitDateISO || null;
  const reservationCreatedYear = input?.reservationCreatedYear
    ? toNonNegInt(input.reservationCreatedYear)
    : null;
  const visitYear = visitDateISO ? toNonNegInt(String(visitDateISO).slice(0, 4)) : null;

  // Raw participant counts
  const counts = {
    adultes: toNonNegInt(input?.nbAdultes),
    aines: toNonNegInt(input?.nbAines),
    etudiants: toNonNegInt(input?.nbEtudiants),
    enfants517: toNonNegInt(input?.nbEnfants517),
    enfants04Payants: 0
  };

  // Preserve explicit `nbEnfants04Payants`; otherwise support 1-tap `hasServiceFee04` toggle
  const nbEnfants04TotalInput = toNonNegInt(input?.nbEnfants04Total ?? input?.nbEnfants04);
  const hasExplicit04Payants =
    input?.nbEnfants04Payants !== undefined && input?.nbEnfants04Payants !== null;
  const hasExplicitServiceFeeToggle = typeof input?.hasServiceFee04 === 'boolean';
  let nbEnfants04Payants = 0;
  if (hasExplicit04Payants) {
    nbEnfants04Payants = toNonNegInt(input.nbEnfants04Payants);
  } else if (hasExplicitServiceFeeToggle) {
    nbEnfants04Payants = input.hasServiceFee04 ? nbEnfants04TotalInput : 0;
  } else if (groupType === GROUP_TYPES.GROUPE_0_4_PAYANT && nbEnfants04TotalInput > 0) {
    nbEnfants04Payants = nbEnfants04TotalInput;
  }
  const nbEnfants04Total = Math.max(nbEnfants04TotalInput, nbEnfants04Payants);
  const nbEnfants04Gratuits = Math.max(0, nbEnfants04Total - nbEnfants04Payants);
  counts.enfants04Payants = nbEnfants04Payants;

  const nbBus = toNonNegInt(input?.nbBus);
  const nbClasses = toNonNegInt(input?.nbClasses);
  const nbAccompagnateursBP = toNonNegInt(input?.nbAccompagnateursBP);
  const nbPremieresNations = toNonNegInt(input?.nbPremieresNations);
  const nbPersonnesHandicapees =
    input?.nbPersonnesHandicapees !== undefined && input?.nbPersonnesHandicapees !== null
      ? toNonNegInt(input.nbPersonnesHandicapees)
      : null;

  const alerts = [];

  // --------------------------------------------------------------------------
  // 1. Functional gratuities (ALWAYS removed BEFORE group ratio)
  // --------------------------------------------------------------------------
  const fg = config.functionalGratuities;
  const busEligible = fg.busDriverEligibleGroupTypes.includes(groupType);
  const chauffeurs = busEligible ? nbBus * fg.busDriverPerBus : 0;

  const guides =
    groupType === GROUP_TYPES.TOUR_OPERATEUR || viaTourOperator
      ? nbBus * fg.guidePerBusForTourOperator
      : 0;

  let enseignants = 0;
  if (groupType === GROUP_TYPES.GROUPE_SCOLAIRE) {
    if (viaTourOperator && fg.teacherExcludedForTourOperator) {
      enseignants = 0;
      if (nbClasses > 0) {
        alerts.push({
          severity: 'warn',
          code: 'TEACHER_EXCLUDED_ON_TO',
          message:
            'École via Tour Opérateur / Promotions Zone : la gratuité enseignant par classe ne s’applique pas (remplacée par 1 guide/bus).'
        });
      }
    } else {
      enseignants = nbClasses * fg.teacherPerClassForDirectSchool;
    }
  } else if (viaTourOperator && fg.teacherExcludedForTourOperator && nbClasses > 0) {
    alerts.push({
      severity: 'warn',
      code: 'TEACHER_EXCLUDED_ON_TO',
      message:
        'Réservation Tour Opérateur : la gratuité enseignant par classe ne s’applique pas (1 guide/bus à la place).'
    });
  }

  const accompagnateursBP = nbAccompagnateursBP;
  const premieresNations = nbPremieresNations;
  let totalFunctionalGratuities = chauffeurs + guides + enseignants + accompagnateursBP + premieresNations;

  let eligiblePaying =
    counts.adultes +
    counts.aines +
    counts.etudiants +
    counts.enfants517 +
    counts.enfants04Payants;

  const totalPresent = eligiblePaying + nbEnfants04Gratuits + totalFunctionalGratuities;

  // Companion 1:1 sanity check
  if (accompagnateursBP > 0) {
    const maxDisabledReference =
      nbPersonnesHandicapees !== null ? nbPersonnesHandicapees : eligiblePaying;
    if (accompagnateursBP > maxDisabledReference * fg.specialNeedsCompanionRatio) {
      alerts.push({
        severity: 'warn',
        code: 'COMPANION_RATIO_EXCEEDED',
        message: `Ratio accompagnateur handicap 1:1 dépassé (${accompagnateursBP} accompagnateurs pour ${maxDisabledReference} personne(s) payante(s) concernée(s)).`
      });
    }
  }

  // Shared year-rollover check (applies to all reservation types including FN)
  const pushYearRolloverIfNeeded = () => {
    if (visitDateISO && reservationCreatedYear && visitYear && reservationCreatedYear < visitYear) {
      const visitMonth = toNonNegInt(String(visitDateISO).slice(5, 7));
      if ((config.galaxyAlerts?.yearRolloverPopupMonths || []).includes(visitMonth)) {
        alerts.push({
          severity: 'warn',
          code: 'YEAR_ROLLOVER_POPUP',
          message: `Réservation créée en ${reservationCreatedYear} pour ${visitYear} : au pop-up Galaxy, cliquer sur la 2e option (Recalculate) pour actualiser les PLU.`
        });
      }
    }
  };

  // --------------------------------------------------------------------------
  // 2. First Nations special rule (Jardin botanique ONLY if cards verified)
  // --------------------------------------------------------------------------
  const firstNationsFreeMuseums = config.galaxyAlerts?.firstNationsFreeMuseumsOnly || ['jardin-botanique'];
  const requiresAllCards = config.galaxyAlerts?.firstNationsRequiresAllStatusCards !== false;

  if (isFirstNations) {
    if (firstNationsFreeMuseums.includes(museum) && (!requiresAllCards || firstNationsAllCards)) {
      alerts.push({
        severity: 'info',
        code: 'FIRST_NATIONS_JB_FREE',
        message:
          'Premières Nations au Jardin botanique : gratuité totale (vérifier la carte gouvernementale de statut pour chaque membre).'
      });
      const otherSites = multiSiteMuseums.filter((m) => m !== museum);
      if (otherSites.length > 0) {
        alerts.push({
          severity: 'warn',
          code: 'FIRST_NATIONS_OTHER_SITES_PAYING',
          message: `Attention multi-sites (${otherSites.join(', ')}) : la gratuité Premières Nations ne s’applique qu’au Jardin botanique.`
        });
      }
      pushYearRolloverIfNeeded();

      return buildResult({
        config,
        groupType,
        museum,
        reservationId,
        groupName,
        orderNumber,
        isBillable,
        viaTourOperator,
        visitOrderIndex,
        multiSiteMuseums,
        tariffMode: TARIFF_MODES.PREMIERES_NATIONS_GRATUIT,
        isGroupTariffEligible: true,
        isXtraRequired: false,
        minThreshold: 0,
        divisorUsed: null,
        eligiblePaying,
        netPaying: 0,
        groupGratuities: eligiblePaying,
        gratuityDistribution: { ...counts },
        netPayingByCategory: {
          adultes: 0,
          aines: 0,
          etudiants: 0,
          enfants517: 0,
          enfants04Payants: 0
        },
        nbEnfants04Gratuits,
        nbEnfants04Payants,
        functional: {
          chauffeurs,
          guides,
          enseignants,
          accompagnateursBP,
          premieresNations,
          total: totalFunctionalGratuities
        },
        totalPresent,
        alerts
      });
    }

    if (firstNationsFreeMuseums.includes(museum) && requiresAllCards && !firstNationsAllCards) {
      alerts.push({
        severity: 'warn',
        code: 'FIRST_NATIONS_CARDS_INCOMPLETE',
        message:
          'Jardin botanique — Premières Nations : la gratuité groupe exige que TOUS les membres présentent une carte gouvernementale de statut.'
      });
    } else {
      alerts.push({
        severity: 'warn',
        code: 'FIRST_NATIONS_NOT_APPLICABLE',
        message:
          'Premières Nations : aucune gratuité ni exemption de taxes sur les forfaits groupes hors Jardin botanique.'
      });
    }
  }

  // --------------------------------------------------------------------------
  // 3. Threshold & Single Payment check (+ 14+1 teacher-to-adult TG rescue)
  // --------------------------------------------------------------------------
  const minThreshold =
    groupType === GROUP_TYPES.BESOINS_PARTICULIERS
      ? config.thresholds.specialNeedsMinPaying
      : groupType === GROUP_TYPES.CDJ_VILLE
        ? (config.thresholds.cdjVilleMinPaying ?? 10)
        : config.thresholds.standardGroupMinPaying;
  const singlePaymentRequired = config.thresholds.singlePaymentRequired !== false;
  const reservationTotalPaying = toNonNegInt(input?.reservationTotalPaying);
  let teachersConvertedToPaying = 0;

  // Field rule: if a direct school group drops just below 15 (e.g. 14 students + 1 teacher),
  // losing TG also removes the free-teacher privilege, so the teacher becomes a paying adult:
  // 14 + 1 = 15 paying -> Group Tariff is recovered without the free teacher!
  if (
    (!singlePaymentRequired || singlePayment) &&
    groupType === GROUP_TYPES.GROUPE_SCOLAIRE &&
    !viaTourOperator &&
    eligiblePaying > 0 &&
    eligiblePaying < minThreshold &&
    enseignants > 0 &&
    eligiblePaying + enseignants >= minThreshold
  ) {
    teachersConvertedToPaying = minThreshold - eligiblePaying;
    enseignants -= teachersConvertedToPaying;
    counts.adultes += teachersConvertedToPaying;
    eligiblePaying += teachersConvertedToPaying;
    totalFunctionalGratuities -= teachersConvertedToPaying;
    alerts.push({
      severity: 'info',
      code: 'TEACHER_CONVERTED_TO_KEEP_TG',
      message: `Seuil de ${minThreshold} atteint en comptant ${teachersConvertedToPaying} enseignant(s) comme Adulte payant TG (sans gratuité enseignant) → Tarif Groupe maintenu.`
    });
  }

  // Split multi-site XTRA sub-group (e.g. 10 Planetarium + 11 Garden from same 21-person reservation)
  const effectiveThresholdCount =
    (visitOrderIndex >= (config.galaxyAlerts?.enableMultiSiteXtraFromSiteIndex || 2) || Boolean(input?.forceXtra)) &&
    reservationTotalPaying >= minThreshold
      ? Math.max(eligiblePaying, reservationTotalPaying)
      : eligiblePaying;

  let isGroupTariffEligible =
    effectiveThresholdCount >= minThreshold && (!singlePaymentRequired || singlePayment);
  let tariffMode = TARIFF_MODES.TG;

  if (singlePaymentRequired && !singlePayment) {
    tariffMode = TARIFF_MODES.REGULIER;
    isGroupTariffEligible = false;
    alerts.push({
      severity: 'alert',
      code: 'SPLIT_PAYMENT_LOSS_OF_TG',
      message:
        'Paiement individuel demandé : perte du Tarif Groupe (un seul paiement est obligatoire pour le TG).'
    });
  } else if (eligiblePaying > 0 && effectiveThresholdCount < minThreshold) {
    tariffMode = TARIFF_MODES.REGULIER;
    // Without TG status, direct school teachers also lose their free-teacher privilege
    if (groupType === GROUP_TYPES.GROUPE_SCOLAIRE && !viaTourOperator && enseignants > 0) {
      teachersConvertedToPaying = enseignants;
      counts.adultes += enseignants;
      eligiblePaying += enseignants;
      totalFunctionalGratuities -= enseignants;
      enseignants = 0;
    }
    alerts.push({
      severity: 'alert',
      code: 'LOSS_OF_TG',
      message: `Effectif payant (${eligiblePaying}) sous le seuil de ${minThreshold} personnes : basculer en tarif régulier (0 gratuité groupe${teachersConvertedToPaying > 0 ? ', enseignant payant au régulier' : ''}).`
    });
  } else if (eligiblePaying === 0) {
    tariffMode = TARIFF_MODES.REGULIER;
    isGroupTariffEligible = false;
  } else if (viaTourOperator) {
    tariffMode = TARIFF_MODES.TP;
  } else if (groupType === GROUP_TYPES.CDJ_VILLE) {
    tariffMode = TARIFF_MODES.CDJ_VILLE;
  } else {
    tariffMode = TARIFF_MODES.TG;
  }

  // --------------------------------------------------------------------------
  // 4. Group gratuities ratio (NO cap!)
  // --------------------------------------------------------------------------
  const cdjDivisor =
    input?.cdjVilleDivisorOverride && config.ratios.cdjVilleDivisorOptions?.includes(input.cdjVilleDivisorOverride)
      ? input.cdjVilleDivisorOverride
      : config.ratios.cdjVilleDivisor;

  const divisorUsed =
    groupType === GROUP_TYPES.CDJ_VILLE ? cdjDivisor : config.ratios.standardGroupDivisor;

  let groupGratuities = 0;
  if (isGroupTariffEligible) {
    groupGratuities = Math.floor(eligiblePaying / divisorUsed);
    if (
      Number.isInteger(config.ratios.maxGroupGratuities) &&
      config.ratios.maxGroupGratuities >= 0
    ) {
      groupGratuities = Math.min(groupGratuities, config.ratios.maxGroupGratuities);
    }
    groupGratuities = Math.min(groupGratuities, eligiblePaying);
  }

  const netPaying = eligiblePaying - groupGratuities;

  // --------------------------------------------------------------------------
  // 5. Cascade distribution (adjustable, always preserves sum invariants)
  // --------------------------------------------------------------------------
  const cascadeOrder =
    Array.isArray(input?.cascadeOrder) && input.cascadeOrder.length > 0
      ? input.cascadeOrder
      : config.defaultCascadeOrder;

  const { distribution, netPayingByCategory, overrideClamped } = distributeGroupGratuities(
    counts,
    groupGratuities,
    cascadeOrder,
    input?.manualGratuityOverrides || null,
    config.defaultCascadeOrder
  );

  if (overrideClamped) {
    alerts.push({
      severity: 'info',
      code: 'MANUAL_OVERRIDE_CLAMPED',
      message:
        'La répartition manuelle des gratuités a été ajustée automatiquement pour respecter le total exact des gratuités et les effectifs disponibles.'
    });
  }

  if (distribution.enfants04Payants > 0) {
    alerts.push({
      severity: 'info',
      code: 'GRATUITY_FALLBACK_ON_0_4_FEE',
      message: `${distribution.enfants04Payants} gratuité(s) groupe appliquée(s) sur les frais de service 0-4 ans faute d’adultes/autres billets payants suffisants.`
    });
  }

  // --------------------------------------------------------------------------
  // 6. Operational Galaxy alerts (XTRA, TP / Facture aveugle, 0-4, BU, etc.)
  // --------------------------------------------------------------------------
  const isXtraRequired =
    isGroupTariffEligible &&
    (visitOrderIndex >= (config.galaxyAlerts?.enableMultiSiteXtraFromSiteIndex || 2) ||
      Boolean(input?.forceXtra));

  if (isXtraRequired) {
    alerts.push({
      severity: 'alert',
      code: 'XTRA_REQUIRED',
      message: `Visite multi-sites (${visitOrderIndex}e institution du jour) : utiliser les PLU XTRA dans Galaxy.`
    });
  } else if (isGroupTariffEligible && multiSiteMuseums.length >= 2 && visitOrderIndex === 1) {
    const others = multiSiteMuseums.filter((m) => m !== museum);
    if (others.length > 0) {
      alerts.push({
        severity: 'warn',
        code: 'MULTI_SITE_SECOND_INSTITUTION_REMINDER',
        message: `Itinéraire multi-sites détecté (${others.join(', ')}) : 1re institution en ${tariffMode}, puis appliquer les PLU XTRA pour la suite.`
      });
    }
  }

  if (tariffMode === TARIFF_MODES.TP && config.galaxyAlerts?.requireBlindInvoiceForTP) {
    alerts.push({
      severity: 'alert',
      code: 'BLIND_INVOICE_REQUIRED',
      message:
        'Tarif Préférentiel (TP) / Tour Opérateur : émettre une Facture aveugle 1.8 en plus pour masquer le montant total.'
    });
  }

  if (viaTourOperator && !orderNumber) {
    alerts.push({
      severity: 'warn',
      code: 'ORDER_NUMBER_RECOMMENDED',
      message:
        'Tour Opérateur / Bon de commande : saisir le numéro de référence interne dans le champ « # de commande » de Galaxy.'
    });
  }

  if (nbEnfants04Payants > 0) {
    alerts.push({
      severity: 'info',
      code: 'SERVICE_FEE_ONCE_ONLY',
      message: `Frais de service 0-4 ans (${nbEnfants04Payants} enfant(s)) : facturer 1 seule fois par réservation (menu ITEM tout en bas).`
    });
    if (
      hasLunchRoomReservation &&
      isSummerNoLunchDate(
        visitDateISO,
        config.serviceFee04?.summerNoLunchRoomsFromMMDD,
        config.serviceFee04?.summerNoLunchRoomsUntilMMDD || '09-07'
      )
    ) {
      alerts.push({
        severity: 'warn',
        code: 'SUMMER_NO_LUNCH_ROOM',
        message:
          'Période estivale (dès le 24 juin) : aucun espace de dîner réservable offert. Vérifier si les frais de service 0-4 ans sont bien requis.'
      });
    }
  } else if (nbEnfants04Gratuits > 0 && hasLunchRoomReservation) {
    alerts.push({
      severity: 'warn',
      code: 'CHECK_0_4_SERVICE_FEE',
      message: `Salle réservée détectée + ${nbEnfants04Gratuits} enfant(s) moins de 5 ans (0-4) : vérifier s’il y a un Frais de service (0-4 ans) qui les rend payants.`
    });
  }

  pushYearRolloverIfNeeded();

  return buildResult({
    config,
    groupType,
    museum,
    reservationId,
    groupName,
    orderNumber,
    isBillable,
    viaTourOperator,
    visitOrderIndex,
    multiSiteMuseums,
    tariffMode,
    isGroupTariffEligible,
    isXtraRequired,
    minThreshold,
    divisorUsed,
    eligiblePaying,
    netPaying,
    groupGratuities,
    gratuityDistribution: distribution,
    netPayingByCategory,
    nbEnfants04Gratuits,
    nbEnfants04Payants,
    functional: {
      chauffeurs,
      guides,
      enseignants,
      accompagnateursBP,
      premieresNations,
      teachersConvertedToPaying,
      total: totalFunctionalGratuities
    },
    totalPresent,
    alerts
  });
}

function buildResult({
  config,
  groupType,
  museum,
  reservationId,
  groupName,
  orderNumber,
  isBillable,
  viaTourOperator,
  visitOrderIndex,
  multiSiteMuseums,
  tariffMode,
  isGroupTariffEligible,
  isXtraRequired = false,
  minThreshold,
  divisorUsed,
  eligiblePaying,
  netPaying,
  groupGratuities,
  gratuityDistribution,
  netPayingByCategory,
  nbEnfants04Gratuits,
  nbEnfants04Payants,
  functional,
  totalPresent,
  alerts
}) {
  const buMinQty = config.galaxyAlerts?.recommendUniqueTicketMinQty ?? 5;
  const pluPrefix = isXtraRequired ? `XTRA ${tariffMode}` : tariffMode;

  const payingLines = [];
  for (const cat of PAYING_CATEGORIES) {
    const qty = netPayingByCategory[cat] || 0;
    if (qty > 0) {
      payingLines.push({
        category: cat,
        label: CATEGORY_LABELS[cat],
        qty,
        pluTag: cat === 'enfants04Payants' ? 'FRAIS_SERVICE_0_4' : pluPrefix,
        recommendBU: qty >= buMinQty
      });
    }
  }

  const gratuityLines = [];
  if (groupGratuities > 0) {
    gratuityLines.push({
      type: 'GROUPE',
      label:
        tariffMode === TARIFF_MODES.PREMIERES_NATIONS_GRATUIT
          ? 'Gratuité Premières Nations (JB)'
          : `Gratuité Groupe (${pluPrefix})`,
      qty: groupGratuities,
      recommendBU: groupGratuities >= buMinQty,
      breakdown: { ...gratuityDistribution }
    });
  }
  if (functional.chauffeurs > 0) {
    gratuityLines.push({ type: 'CHAUFFEUR', label: 'Chauffeur d’autobus', qty: functional.chauffeurs, recommendBU: false });
  }
  if (functional.guides > 0) {
    gratuityLines.push({ type: 'GUIDE', label: 'Guide (Tour Opérateur)', qty: functional.guides, recommendBU: false });
  }
  if (functional.enseignants > 0) {
    gratuityLines.push({ type: 'ENSEIGNANT', label: 'Enseignant (1/classe)', qty: functional.enseignants, recommendBU: false });
  }
  if (functional.accompagnateursBP > 0) {
    gratuityLines.push({
      type: 'ACCOMPAGNATEUR_BP',
      label: 'Accompagnateur besoins particuliers (1:1)',
      qty: functional.accompagnateursBP,
      recommendBU: functional.accompagnateursBP >= buMinQty
    });
  }
  if (functional.premieresNations > 0) {
    gratuityLines.push({
      type: 'PREMIERES_NATIONS',
      label: 'Premières Nations (gratuité automatique)',
      qty: functional.premieresNations,
      recommendBU: functional.premieresNations >= buMinQty
    });
  }
  if (nbEnfants04Gratuits > 0) {
    gratuityLines.push({
      type: 'ENFANT_0_4_LIBRE',
      label: CATEGORY_LABELS.enfants04Gratuits,
      qty: nbEnfants04Gratuits,
      recommendBU: nbEnfants04Gratuits >= buMinQty
    });
  }

  const documents = [];
  if (tariffMode === TARIFF_MODES.PREMIERES_NATIONS_GRATUIT) {
    documents.push({ code: 'CONFIRMATION_GRATUITE_PN', label: 'Confirmation gratuité Premières Nations (JB)', copies: 2 });
  } else if (isBillable) {
    documents.push({ code: 'DEMANDE_FACTURATION', label: 'Demande de facturation 1.8', copies: 2 });
  } else {
    documents.push({ code: 'PREUVE_PAIEMENT', label: 'Preuve de paiement (TPV! / Espèces)', copies: 2 });
  }
  if (tariffMode === TARIFF_MODES.TP && config.galaxyAlerts?.requireBlindInvoiceForTP) {
    documents.push({ code: 'FACTURE_AVEUGLE', label: 'Facture aveugle 1.8 (sans montant)', copies: 1 });
  }

  return {
    meta: {
      rulesYear: config.rulesYear,
      groupType,
      museum,
      reservationId,
      groupName,
      orderNumber,
      isBillable,
      viaTourOperator,
      visitOrderIndex,
      multiSiteMuseums
    },
    tariffMode,
    isGroupTariffEligible,
    isXtraRequired,
    minThreshold,
    divisorUsed,
    eligiblePaying,
    netPaying,
    groupGratuities,
    gratuityDistribution,
    netPayingByCategory,
    nbEnfants04Gratuits,
    nbEnfants04Payants,
    functional,
    totalPresent,
    alerts,
    galaxyCard: {
      pluPrefix,
      payingLines,
      gratuityLines,
      documents,
      closingChecklist: [
        '2 copies imprimées',
        'Initiales client par ligne de quantité',
        'Signature client sur chaque page',
        'Matricule et nom complet sur copie EPLV',
        'Avertir le compostage (et l’éducation si animation)'
      ]
    }
  };
}
