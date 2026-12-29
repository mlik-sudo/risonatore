// ============================================================================
// RISONATORE — Parseur déterministe local de dictée vocale (fr-CA)
// Convertit une phrase parlée au comptoir en effectifs + type + levée d'ambiguïté
// sur le mot « accompagnateur(s) » (Handicap 1:1 gratuit vs Adulte payant).
// ============================================================================

import { GROUP_TYPES } from '../rules/config.js';

function norm(s) {
  return String(s || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[–—−]/g, '-')
    .toLowerCase();
}

const FR_UNITS = {
  zero: 0, un: 1, une: 1, deux: 2, trois: 3, quatre: 4, cinq: 5,
  six: 6, sept: 7, huit: 8, neuf: 9, dix: 10, onze: 11, douze: 12,
  treize: 13, quatorze: 14, quinze: 15, seize: 16,
  'dix-sept': 17, 'dix-huit': 18, 'dix-neuf': 19
};

const FR_TENS = {
  vingt: 20, trente: 30, quarante: 40, cinquante: 50,
  soixante: 60, 'soixante-dix': 70, 'quatre-vingt': 80, 'quatre-vingts': 80, 'quatre-vingt-dix': 90
};

/**
 * Replaces simple spoken French numbers (0..199) with ASCII digits so regex matching
 * stays deterministic and fast.
 */
export function normalizeSpokenFrenchNumbers(text) {
  let s = norm(text);
  // Compound tens + units first (e.g. "quarante deux", "vingt-cinq", "soixante-quinze")
  s = s.replace(/\bquatre[- ]vingts?[- ]dix[- ]([a-z-]+)\b/g, (_, u) => {
    const v = FR_UNITS[u];
    return v !== undefined ? String(90 + v) : _;
  });
  s = s.replace(/\bquatre[- ]vingts?[- ]([a-z-]+)\b/g, (_, u) => {
    const v = FR_UNITS[u];
    return v !== undefined ? String(80 + v) : _;
  });
  s = s.replace(/\bsoixante[- ](?:et[- ])?(dix|onze|douze|treize|quatorze|quinze|seize|dix-sept|dix-huit|dix-neuf)\b/g, (_, u) => {
    const v = FR_UNITS[u];
    return v !== undefined ? String(60 + v) : _;
  });
  s = s.replace(/\b(vingt|trente|quarante|cinquante|soixante)[- ](?:et[- ])?(un|une|deux|trois|quatre|cinq|six|sept|huit|neuf)\b/g, (_, t, u) => {
    return String(FR_TENS[t] + FR_UNITS[u]);
  });
  s = s.replace(/\b(quatre-vingt-dix|quatre-vingts|quatre-vingt|soixante-dix|vingt|trente|quarante|cinquante|soixante)\b/g, (m) =>
    String(FR_TENS[m])
  );
  s = s.replace(/\b(dix-sept|dix-huit|dix-neuf|zero|un|une|deux|trois|quatre|cinq|six|sept|huit|neuf|dix|onze|douze|treize|quatorze|quinze|seize)\b/g, (m) =>
    String(FR_UNITS[m])
  );
  return s;
}

/**
 * Parses a spoken French counter confirmation sentence into structured form updates.
 * Never guesses silently on "accompagnateur": flags `ambiguousCompanions` for 1-tap disambiguation.
 */
export function parseVoiceTranscript(transcript) {
  const s = normalizeSpokenFrenchNumbers(transcript);
  const fields = {};
  const inferred = {};
  let ambiguousCompanions = 0;

  const extractSum = (regex) => {
    let sum = 0;
    let matched = false;
    for (const m of s.matchAll(regex)) {
      sum += Number(m[1]);
      matched = true;
    }
    return matched ? sum : null;
  };

  // 0-4 years FIRST (before generic "enfants")
  const e04 = extractSum(/\b(\d{1,3})\s+(?:enfants?\s+)?(?:de\s+)?(?:0\s*-\s*4|0\s+a\s+4|bambins?|touts?-petits?|bebes?)\b/g);
  if (e04 !== null) {
    fields.nbEnfants04Total = e04;
    if (/frais\s+de\s+service|diner|spectacle|planetarium/.test(s)) {
      fields.nbEnfants04Payants = e04;
      inferred.groupType = GROUP_TYPES.GROUPE_0_4_PAYANT;
    }
  }

  // Strip matched 0-4 spans so generic "enfants" won't double-count them
  const sNo04 = s.replace(/\b\d{1,3}\s+(?:enfants?\s+)?(?:de\s+)?(?:0\s*-\s*4|0\s+a\s+4|bambins?|touts?-petits?|bebes?)\b/g, ' ');

  const adults = extractSum(/\b(\d{1,3})\s+(?:adultes?|parents?|moniteurs?)\b/g);
  if (adults !== null) fields.nbAdultes = adults;

  const seniors = extractSum(/\b(\d{1,3})\s+(?:aines?|seniors?|65\s*\+|65\s+ans)\b/g);
  if (seniors !== null) fields.nbAines = seniors;

  const students = extractSum(/\b(\d{1,3})\s+(?:etudiants?|cegepiens?|universitaires?)\b/g);
  if (students !== null) fields.nbEtudiants = students;

  const kids = extractSum(/\b(\d{1,3})\s+(?:enfants?|eleves?|jeunes?|ecoliers?)(?:\s+(?:de\s+)?5\s*-\s*17)?\b/g);
  if (kids !== null) {
    // Re-run on sNo04 to avoid 0-4 overlap
    let sum = 0;
    let matched = false;
    for (const m of sNo04.matchAll(/\b(\d{1,3})\s+(?:enfants?|eleves?|jeunes?|ecoliers?)(?:\s+(?:de\s+)?5\s*-\s*17)?\b/g)) {
      sum += Number(m[1]);
      matched = true;
    }
    if (matched) fields.nbEnfants517 = sum;
  }

  const buses = extractSum(/\b(\d{1,2})\s+(?:autobus|bus|autocars?|chauffeurs?)\b/g);
  if (buses !== null) fields.nbBus = buses;

  const classes = extractSum(/\b(\d{1,2})\s+(?:classes?|profs?|professeurs?|enseignants?)\b/g);
  if (classes !== null) {
    fields.nbClasses = classes;
    inferred.groupType = GROUP_TYPES.GROUPE_SCOLAIRE;
  }

  // Guides -> Tour Operator
  const guides = extractSum(/\b(\d{1,2})\s+guides?\b/g);
  if (guides !== null || /tour\s+operateur|promotions?\s+zone|facture\s+aveugle/.test(s)) {
    inferred.groupType = GROUP_TYPES.TOUR_OPERATEUR;
    inferred.viaTourOperator = true;
    if (guides !== null && !fields.nbBus) fields.nbBus = guides;
  }

  // CDJ Ville / Hors Ville
  if (/camp\s+de\s+jour|cdj/.test(s)) {
    if (/hors\s*-?\s*ville|non\s*-?\s*ville/.test(s)) {
      inferred.groupType = GROUP_TYPES.CDJ_HORS_VILLE;
    } else if (/ville/.test(s)) {
      inferred.groupType = GROUP_TYPES.CDJ_VILLE;
    }
  }

  // Special needs
  const isSpecialNeedsContext = /besoins?\s+particuliers?|handicap|fauteuil|cal\b|deficience/.test(s);
  if (isSpecialNeedsContext) {
    inferred.groupType = GROUP_TYPES.BESOINS_PARTICULIERS;
  }

  // Companions ("accompagnateur"): disambiguate ONLY if context is explicit!
  const accomp = extractSum(/\b(\d{1,3})\s+accompagnateurs?\b/g);
  if (accomp !== null) {
    if (isSpecialNeedsContext || /accompagnateurs?\s+(?:handicap|gratuit|cal|bp)/.test(s)) {
      fields.nbAccompagnateursBP = accomp;
    } else if (/accompagnateurs?\s+payants?/.test(s)) {
      fields.nbAdultes = (fields.nbAdultes || 0) + accomp;
    } else {
      ambiguousCompanions = accomp;
    }
  }

  // Multi-site XTRA detection
  if (/\bxtra\b|\bextra\b|2e\s+(?:musee|institution|site|visite)|deuxieme\s+(?:musee|institution|site|visite)/.test(s)) {
    inferred.visitOrderIndex = 2;
  }

  // Billable detection
  if (/facturable|demande\s+de\s+facturation/.test(s)) {
    inferred.isBillable = true;
  }

  return {
    transcript: String(transcript || '').trim(),
    fields,
    inferred,
    ambiguousCompanions,
    hasAnyMatch:
      Object.keys(fields).length > 0 ||
      Object.keys(inferred).length > 0 ||
      ambiguousCompanions > 0
  };
}
