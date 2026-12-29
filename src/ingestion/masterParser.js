// ============================================================================
// RISONATORE — Parseur pur du rapport Master SSRS (PDF / PP-OCR / Texte)
// - Pare-feu PII en RAM dès l'étape 0 (aucun nom de contact, tél, courriel, adresse)
// - Recolle les blocs coupés inter-pages
// - Filtre strictement la date cible (exclut J+1 / J+2)
// - Ne somme JAMAIS Nbr. Part. entre rotations d'une même réservation
// - Détecte multi-sites (XTRA), TO/TP (*), # commande (·), facturable, interne, capacités
// ============================================================================

import { GROUP_TYPES } from '../rules/config.js';
import { GROUP_STATUS } from '../store/shiftStats.js';

function norm(s) {
  return String(s || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[–—−]/g, '-')
    .toLowerCase();
}

/**
 * Step 0 RAM PII Firewall: strips contact person name (which sits on the SAME line
 * right after the organization name and before `Tél:`), phone, fax, email, and address.
 */
export function sanitizeOrganizationLine(line) {
  let s = String(line || '').trim();
  if (!s) return { orgName: '', hasBillableHint: false, hasStarMarker: false };

  const hasBillableHint = /a\s+present\s+facturable|facturable/i.test(norm(s));
  const hasStarMarker = /\*/.test(s);

  // 1. Cut everything from Tél: / Fax: / Courriel: / Adresse: onward
  s = s.replace(/\b(t[eé]l|fax|courriel|adresse)\s*:.*/i, '').trim();

  // 2. Remove any stray email or phone pattern
  s = s.replace(/[\w.+-]+@[\w.-]+\.[a-z]{2,}/gi, '').trim();
  s = s.replace(/(?:\+?1[-.\s]?)?\(?\d{3}\)?[-.\s]?\d{3}[-.\s]?\d{4}/g, '').trim();

  // 3. Remove trailing contact person segment after the organization period:
  //    e.g. "École du Vieux-Moulin-Vert. Théo Dubrécourt."
  //    or   "TOURS NORDFJORD INC. / Division jeunesse. Maëlle Desrochelles."
  //    or   "Service de garde L'Arc-en-Ciel*. Fatoumata Vaillantcourbe."
  //    Be careful to keep "INC." / "LTÉE." / "ST." / "STE." when part of org name.
  s = s.replace(/\*à présent facturable\*/gi, '').trim();

  // Split on ". " or "* " followed by a capitalized 2-4 word person name (including hyphenated/apostrophe names like "Jean-Rémi Saint-Cirque", "Anaïs O'Brannick")
  const contactSplit = s.match(
    /^(.*?(?:\.|[*]))\s+([A-ZÀ-ÖØ-Þ][A-Za-zÀ-ÖØ-öø-ÿ'’-]+(?:\s+[A-ZÀ-ÖØ-Þ][A-Za-zÀ-ÖØ-öø-ÿ'’-]+){1,3})\.?\s*$/
  );
  if (contactSplit) {
    s = contactSplit[1].trim();
  }

  // Clean trailing punctuation noise (keep trailing * as TP hint, remove stray trailing dots)
  s = s.replace(/[.\s]+$/, '').replace(/\s{2,}/g, ' ').trim();
  return { orgName: s, hasBillableHint, hasStarMarker };
}

/**
 * Checks whether a raw line is a pure PII line that must be dropped immediately in RAM.
 */
export function isPurePiiLine(line) {
  const s = String(line || '').trim();
  if (!s) return true;
  if (/^(courriel|adresse|t[eé]l|fax)\s*:/i.test(s)) return true;
  if (/^\d{3}[-.\s]?\d{3}[-.\s]?\d{4}$/.test(s)) return true; // wrapped fax/phone number
  if (/^[\w.+-]+@[\w.-]+\.[a-z]{2,}$/i.test(s)) return true;
  return false;
}

/**
 * Strips any accidental phone/email from free CCC notes while preserving operational info.
 */
export function sanitizeNoteLine(line) {
  let s = String(line || '').trim();
  if (!s || isPurePiiLine(s)) return '';
  s = s.replace(/[\w.+-]+@[\w.-]+\.[a-z]{2,}/gi, '[courriel retiré]');
  s = s.replace(/(?:\+?1[-.\s]?)?\(?\d{3}\)?[-.\s]?\d{3}[-.\s]?\d{4}/g, '[tél retiré]');
  return s.trim();
}

function detectMuseumFromActivity(activityText, resourceText, config) {
  const combined = norm(`${activityText} ${resourceText}`);
  if (config?.museums) {
    for (const [museumId, spec] of Object.entries(config.museums)) {
      const kws = Array.isArray(spec.masterKeywords) ? spec.masterKeywords : [];
      if (kws.some((kw) => combined.includes(norm(kw)))) {
        return museumId;
      }
    }
  }
  if (combined.includes('biodome') || combined.includes('bio_')) return 'biodome';
  if (combined.includes('planetarium') || combined.includes('voie lactee') || combined.includes('chaos') || combined.includes('pla_')) return 'planetarium';
  if (combined.includes('insectarium') || combined.includes('insecto')) return 'insectarium';
  if (combined.includes('jardin') || combined.includes('serres')) return 'jardin-botanique';
  if (combined.includes('biosphere') || combined.includes('sph_')) return 'biosphere';
  return null;
}

function normalizeMasterDateToISO(dateStr) {
  // Supports both "DD-MM-YYYY" (e.g. 14-01-2027) and "M-DD-YYYY" (e.g. 5-22-2025)
  const m = String(dateStr || '').trim().match(/^(\d{1,2})[-/](\d{1,2})[-/](20\d{2})$/);
  if (!m) return null;
  const a = Number(m[1]);
  const b = Number(m[2]);
  const y = Number(m[3]);
  // Disambiguate DD-MM vs MM-DD: if a > 12 => DD-MM; if b > 12 => MM-DD; default DD-MM (fr-CA)
  let day, month;
  if (a > 12) {
    day = a;
    month = b;
  } else if (b > 12) {
    month = a;
    day = b;
  } else {
    day = a;
    month = b;
  }
  return `${y}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
}

function padTimeHHMM(timeStr) {
  const m = String(timeStr || '').trim().match(/^(\d{1,2}):(\d{2})$/);
  if (!m) return null;
  return `${String(Number(m[1])).padStart(2, '0')}:${m[2]}`;
}

function inferGroupType(orgName, notes, hasStarMarker, activities, config) {
  const nOrg = norm(orgName);
  const nAll = norm(`${orgName} ${notes.join(' ')}`);
  const toKeywords = config?.galaxyAlerts?.alwaysBlindInvoiceKeywords || [];

  const isTourOp =
    toKeywords.some((kw) => nOrg.includes(norm(kw))) ||
    /\btours?\b|\bvoyages?\b|\bautocars?\b|\btravel\b|\bworldstrides\b/.test(nOrg) ||
    hasStarMarker;

  if (/\bcpe\b|centre de la petite enfance|garderie|prescolaire/.test(nOrg)) {
    const hasPaid04Activity = activities.some((a) => a.museum === 'planetarium' || a.isLunchRoom);
    return {
      groupType: hasPaid04Activity ? GROUP_TYPES.GROUPE_0_4_PAYANT : GROUP_TYPES.AUTRES,
      viaTourOperator: false
    };
  }
  if (/\bcdj\b|camp de jour/.test(nAll)) {
    const isVille = /\bville\b/.test(nAll) && !/\b(non|hors)\s*-?\s*ville\b/.test(nAll);
    return {
      groupType: isVille ? GROUP_TYPES.CDJ_VILLE : GROUP_TYPES.CDJ_HORS_VILLE,
      viaTourOperator: false
    };
  }
  if (isTourOp) {
    return { groupType: GROUP_TYPES.TOUR_OPERATEUR, viaTourOperator: true };
  }
  if (/\becole\b|\bschool\b|\bcollege\b|\blycee\b|\bservice de garde\b|\bclasses?\b/.test(nAll)) {
    return { groupType: GROUP_TYPES.GROUPE_SCOLAIRE, viaTourOperator: false };
  }
  return { groupType: GROUP_TYPES.AUTRES, viaTourOperator: false };
}

function extractLunchRoomCode(text) {
  const m = String(text || '').match(/\b(B1|B2|B5|P11|P12|P13|P14|Tiss[eé]\s*Serr[eé]|Salle\s*8)\b/i);
  return m ? m[1].toUpperCase() : null;
}

/**
 * Parses raw text lines (from PDF pages, PP-OCR output, or pasted SSRS text)
 * into clean, PII-free, chronologically sorted Risonatore group objects.
 *
 * @param {string|string[]} pagesOrText - Array of per-page strings OR single concatenated string
 * @param {object} config - Annual EPLV rules JSON
 * @param {object} options - { targetDateISO?: string, fallbackShiftDateISO?: string }
 */
export function parseMasterText(pagesOrText, config, options = {}) {
  const pages = Array.isArray(pagesOrText) ? pagesOrText : [String(pagesOrText || '')];
  const allLines = [];
  for (let pi = 0; pi < pages.length; pi++) {
    const lines = String(pages[pi] || '').split(/\r?\n/);
    for (const raw of lines) {
      const trimmed = raw.trim();
      if (!trimmed) continue;
      // Ignore SSRS boilerplate headers/footers
      if (/^(Master|#Error|DOCUMENT FICTIF|Imprim[eé]\s+le:|page:\s*\d+\s+de\s+\d+|Site\s+(lundi|mardi|mercredi|jeudi|vendredi|samedi|dimanche))/i.test(trimmed)) {
        continue;
      }
      allLines.push({ page: pi + 1, text: trimmed });
    }
  }

  // 1. Extract Page 1 summary table counts (Site -> count)
  const page1Summary = {};
  const summarySites = [
    ['jardin-botanique', /^Jardin\s+botanique\s+(\d+)$/i],
    ['biodome', /^Biod[oô]me\s+(\d+)$/i],
    ['insectarium', /^Insectarium\s+(\d+)$/i],
    ['planetarium', /^Plan[eé]tarium\s+(\d+)$/i],
    ['biosphere', /^Biosph[eè]re\s+(\d+)$/i]
  ];

  const blocks = new Map(); // keyed by 7-digit reservationId
  const blockOrder = [];
  let currentBlock = null;
  let inTable = false;
  let pendingRow = null;

  const flushPendingRow = () => {
    if (pendingRow && currentBlock) {
      currentBlock.rawRows.push(pendingRow);
    }
    pendingRow = null;
  };

  const preCheckinKws = (config?.masterParsing?.preCheckinKeywords || ['accueil et enregistrement obligatoire']).map(norm);
  const internalKws = (config?.masterParsing?.internalBlockKeywords || ['reservation interne', 'bloques pour']).map(norm);

  for (const item of allLines) {
    const line = item.text;

    // Page 1 summary rows (before first reservation block)
    if (item.page === 1 && !currentBlock) {
      let matchedSummary = false;
      for (const [museumId, re] of summarySites) {
        const m = line.match(re);
        if (m) {
          page1Summary[museumId] = Number(m[1]);
          matchedSummary = true;
          break;
        }
      }
      if (matchedSummary) continue;
    }

    // Table header line (may appear at top of continuation page!)
    if (/^Date\s+d['’]activit[eé]/i.test(line)) {
      flushPendingRow();
      inTable = true;
      continue;
    }

    // New 7-digit reservation block anchor
    const resMatch = line.match(/^(\d{7})(?:\s+(.*))?$/);
    if (resMatch) {
      flushPendingRow();
      inTable = false;
      const resId = resMatch[1];
      const trailing = (resMatch[2] || '').trim();

      if (!blocks.has(resId)) {
        const b = {
          reservationId: resId,
          titleExtra: '',
          orderNumber: '',
          orgName: '',
          hasBillableHint: false,
          hasStarMarker: false,
          notes: [],
          rawRows: []
        };
        blocks.set(resId, b);
        blockOrder.push(resId);
      }
      currentBlock = blocks.get(resId);

      if (trailing) {
        // Check for middot reference (e.g. "École X · 25-22024/1")
        const midMatch = trailing.match(/^(.*?)\s*[·•]\s*([A-Za-z0-9/_-]+)\s*$/);
        if (midMatch) {
          currentBlock.titleExtra = midMatch[1].trim();
          currentBlock.orderNumber = midMatch[2].trim();
        } else {
          const cleanNote = sanitizeNoteLine(trailing);
          if (cleanNote) currentBlock.notes.push(cleanNote);
        }
      }
      continue;
    }

    if (!currentBlock) continue;

    // Activity table row starting with Date + Time
    const rowMatch = line.match(/^(\d{1,2}[-/]\d{1,2}[-/]20\d{2})\s+(\d{1,2}:\d{2})(?:\s+(.*))?$/);
    if (rowMatch) {
      flushPendingRow();
      inTable = true;
      pendingRow = {
        dateRaw: rowMatch[1],
        dateISO: normalizeMasterDateToISO(rowMatch[1]),
        time: padTimeHHMM(rowMatch[2]),
        restLines: rowMatch[3] ? [rowMatch[3].trim()] : []
      };
      continue;
    }

    if (inTable && pendingRow) {
      pendingRow.restLines.push(line);
      continue;
    }

    // Header / metadata lines between reservation ID and activity table
    if (isPurePiiLine(line)) continue;

    // Organization + Contact + Tél line (contains Tél: or Fax: or follows notes)
    if (/\bt[eé]l\s*:|\bfax\s*:/i.test(line) || (!currentBlock.orgName && /\.\s+[A-ZÀ-ÖØ-Þ]/.test(line))) {
      const cleaned = sanitizeOrganizationLine(line);
      if (cleaned.orgName && !currentBlock.orgName) {
        currentBlock.orgName = cleaned.orgName;
      }
      if (cleaned.hasBillableHint) currentBlock.hasBillableHint = true;
      if (cleaned.hasStarMarker) currentBlock.hasStarMarker = true;
      continue;
    }

    // Free CCC note line
    const note = sanitizeNoteLine(line);
    if (note) {
      // Extract dossier / order reference if explicitly mentioned in note
      const dossierMatch = note.match(/dossier\s+(\d{5,9})/i);
      if (dossierMatch && !currentBlock.orderNumber) {
        currentBlock.orderNumber = dossierMatch[1];
      }
      currentBlock.notes.push(note);
    }
  }
  flushPendingRow();

  // 2. Determine target shift date (most frequent date across all activity rows)
  const dateCounts = new Map();
  for (const resId of blockOrder) {
    const b = blocks.get(resId);
    for (const r of b.rawRows) {
      if (r.dateISO) dateCounts.set(r.dateISO, (dateCounts.get(r.dateISO) || 0) + 1);
    }
  }
  let targetDateISO = options.targetDateISO || null;
  if (!targetDateISO && dateCounts.size > 0) {
    targetDateISO = [...dateCounts.entries()].sort((a, b) => b[1] - a[1])[0][0];
  }
  if (!targetDateISO) {
    targetDateISO = options.fallbackShiftDateISO || new Date().toISOString().slice(0, 10);
  }

  // 3. Transform each block into clean structured group + activities
  const groups = [];
  const internalBlocks = [];
  const distinctSitePairs = new Set();
  const lunchSchedule = []; // for capacity warning checks
  let filteredOutOtherDayRows = 0;

  for (const resId of blockOrder) {
    const b = blocks.get(resId);
    const fullName = b.titleExtra && b.orgName
      ? `${b.titleExtra} (${b.orgName})`
      : b.titleExtra || b.orgName || `Réservation ${resId}`;

    const blockTextNorm = norm(`${fullName} ${b.notes.join(' ')}`);
    const isInternalBlock = internalKws.some((kw) => blockTextNorm.includes(kw));

    const parsedActivities = [];
    let hasOtherDays = false;

    for (const r of b.rawRows) {
      if (r.dateISO && r.dateISO !== targetDateISO) {
        hasOtherDays = true;
        filteredOutOtherDayRows++;
        continue;
      }

      const joined = r.restLines.join(' ').replace(/\s+/g, ' ').trim();
      // Extract leading participant count (and optional duration)
      // Typical PDF text order: "104 30 Départ de la visite..." OR "41 Dîner au Biodôme ... 30 Bio_Salle_Repas B2"
      let nbrPart = null;
      let durationMin = null;
      let textBody = joined;

      const leadTwoNums = joined.match(/^(\d{1,4})\s+(\d{1,3})\s+(.*)$/);
      const leadOneNum = joined.match(/^(\d{1,4})\s+(.*)$/);
      if (leadTwoNums) {
        nbrPart = Number(leadTwoNums[1]);
        durationMin = Number(leadTwoNums[2]);
        textBody = leadTwoNums[3];
      } else if (leadOneNum) {
        nbrPart = Number(leadOneNum[1]);
        textBody = leadOneNum[2];
      }

      const nBody = norm(textBody);
      const isPreCheckin = preCheckinKws.some((kw) => nBody.includes(kw));
      const isLunchRoom = /\bdiner\b|salle\s+repas|bio_din|pla_diner|sph_diner/.test(nBody);
      const museum = detectMuseumFromActivity(textBody, '', config);

      // Extract explicit visit duration from label (e.g. "| 90 min." or "| 60 min.") because SSRS Durée column is 30 min slot!
      const explicitDurMatch = textBody.match(/(\d{2,3})\s*min/i);
      const visitDurationMin = explicitDurMatch
        ? Number(explicitDurMatch[1])
        : (museum && config?.museums?.[museum]?.defaultVisitDurationMin) || durationMin || 60;

      parsedActivities.push({
        time: r.time || '09:00',
        nbrPart,
        durationColMin: durationMin,
        visitDurationMin,
        museum,
        isPreCheckin,
        isLunchRoom,
        lunchRoomCode: isLunchRoom ? extractLunchRoomCode(textBody) : null,
        summary: textBody.slice(0, 140)
      });
    }

    // Sort activities chronologically (fixes unsorted blocks like 5630206!)
    parsedActivities.sort((a, bAct) => (a.time || '').localeCompare(bAct.time || ''));

    // Track Page 1 reconciliation (distinct (reservationId, museum) across ALL real museum visits)
    const visitedMuseumsOrder = [];
    for (const act of parsedActivities) {
      if (act.museum && !act.isPreCheckin && !act.isLunchRoom) {
        if (!visitedMuseumsOrder.includes(act.museum)) {
          visitedMuseumsOrder.push(act.museum);
        }
        distinctSitePairs.add(`${resId}::${act.museum}`);
      }
      if (act.isLunchRoom && act.lunchRoomCode && act.nbrPart) {
        lunchSchedule.push({
          time: act.time,
          room: act.lunchRoomCode,
          nbrPart: act.nbrPart,
          reservationId: resId,
          groupName: fullName
        });
      }
    }

    if (isInternalBlock) {
      internalBlocks.push({ reservationId: resId, groupName: fullName, activitiesCount: parsedActivities.length });
      continue;
    }

    // Skip reservations that have zero activities on targetDateISO
    if (parsedActivities.length === 0) continue;

    // Never sum Nbr. Part. across rotations -> take max participant count!
    const partNums = parsedActivities.map((a) => a.nbrPart).filter((n) => Number.isFinite(n) && n > 0);
    const expectedCount = partNums.length > 0 ? Math.max(...partNums) : null;

    const firstRealVisit =
      parsedActivities.find((a) => !a.isPreCheckin && !a.isLunchRoom) || parsedActivities[0];
    const primaryMuseum = visitedMuseumsOrder[0] || firstRealVisit?.museum || 'biodome';
    const earliestTime = parsedActivities[0]?.time || null;

    const { groupType, viaTourOperator } = inferGroupType(
      fullName,
      b.notes,
      b.hasStarMarker,
      parsedActivities,
      config
    );

    // Extract helpful hints from notes (nb classes, wheelchair/BP)
    const notesJoined = norm(b.notes.join(' '));
    const classMatch = notesJoined.match(/(\d{1,2})\s*classes?/);
    const nbClasses = classMatch ? Number(classMatch[1]) : 0;
    const wheelchairMatch = notesJoined.match(/(\d{1,2})\s*personnes?\s+en\s+fauteuil|fauteuil\s+roulant/);
    const nbAccompagnateursBP = wheelchairMatch && wheelchairMatch[1] ? Number(wheelchairMatch[1]) : 0;

    // Pre-populate reasonable default formInput without assuming age split except CPE/seniors
    const defaultForm = {
      nbAdultes: 0,
      nbAines: 0,
      nbEtudiants: 0,
      nbEnfants517: 0,
      nbEnfants04Total: 0,
      nbEnfants04Payants: 0,
      nbBus: 0,
      nbClasses,
      nbAccompagnateursBP
    };
    if (expectedCount) {
      if (groupType === GROUP_TYPES.GROUPE_0_4_PAYANT) {
        defaultForm.nbEnfants04Total = expectedCount;
        defaultForm.nbEnfants04Payants = expectedCount;
      } else if (/aines|residence/.test(norm(fullName))) {
        defaultForm.nbAines = expectedCount;
      } else if (groupType === GROUP_TYPES.GROUPE_SCOLAIRE) {
        defaultForm.nbEnfants517 = expectedCount;
      } else {
        defaultForm.nbAdultes = expectedCount;
      }
    }

    groups.push({
      id: resId,
      reservationId: resId,
      source: 'master',
      shiftDateISO: targetDateISO,
      groupName: fullName,
      groupType,
      museum: primaryMuseum,
      visitOrderIndex: 1,
      multiSiteMuseums: visitedMuseumsOrder.length > 0 ? visitedMuseumsOrder : [primaryMuseum],
      scheduledTime: earliestTime,
      expectedCount,
      isBillable: b.hasBillableHint,
      singlePayment: true,
      viaTourOperator,
      isFirstNations: false,
      firstNationsAllCards: false,
      orderNumber: b.orderNumber || '',
      binNumber: '',
      notes: b.notes,
      activities: parsedActivities,
      hasOtherDays,
      status: GROUP_STATUS.ATTENDU,
      scannedAtMs: null,
      arrivedAtMs: null,
      billedAtMs: null,
      billingDurationSec: null,
      arrivalPunctuality: null,
      formInput: defaultForm,
      lastCalculation: null
    });
  }

  // 4. Sort groups chronologically for the register
  groups.sort((a, b) => (a.scheduledTime || '99:99').localeCompare(b.scheduledTime || '99:99'));

  // 5. Reconcile against Page 1 summary per museum
  const actualSiteCounts = {};
  for (const pair of distinctSitePairs) {
    const [, museumId] = pair.split('::');
    actualSiteCounts[museumId] = (actualSiteCounts[museumId] || 0) + 1;
  }

  const reconciliation = {
    page1Summary,
    actualSiteCounts,
    matches: true,
    mismatches: []
  };
  for (const [museumId, expected] of Object.entries(page1Summary)) {
    const actual = actualSiteCounts[museumId] || 0;
    if (actual !== expected) {
      reconciliation.matches = false;
      reconciliation.mismatches.push({ museum: museumId, expected, actual });
    }
  }

  // 6. Lunch-room capacity alerts (using 2026 capacities from config)
  const capacityWarnings = [];
  const lunchBySlot = new Map();
  for (const entry of lunchSchedule) {
    const key = `${entry.room}@@${entry.time}`;
    if (!lunchBySlot.has(key)) lunchBySlot.set(key, { room: entry.room, time: entry.time, total: 0, groups: [] });
    const slot = lunchBySlot.get(key);
    slot.total += entry.nbrPart;
    slot.groups.push(entry.groupName);
  }
  for (const slot of lunchBySlot.values()) {
    const roomCfg = config?.lunchRooms?.[slot.room];
    if (roomCfg && slot.total > roomCfg.capacityConservative) {
      capacityWarnings.push({
        room: slot.room,
        time: slot.time,
        total: slot.total,
        capacity: roomCfg.capacityConservative,
        message: `Salle ${roomCfg.label} à ${slot.time} : ${slot.total} pers. prévues (capacité ${roomCfg.capacityConservative}).`
      });
    }
  }

  return {
    targetDateISO,
    groups,
    internalBlocks,
    filteredOutOtherDayRows,
    reconciliation,
    capacityWarnings,
    piiPurged: true
  };
}
