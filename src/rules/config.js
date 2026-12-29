// ============================================================================
// RISONATORE — Configuration annuelle des règles EPLV (pure ESM, Node & Browser)
// ============================================================================

export const GROUP_TYPES = Object.freeze({
  GROUPE_SCOLAIRE: 'GroupeScolaire',
  TOUR_OPERATEUR: 'TourOperateur',
  AUTRES: 'Autres',
  CDJ_VILLE: 'CDJ_Ville',
  CDJ_HORS_VILLE: 'CDJ_HorsVille',
  BESOINS_PARTICULIERS: 'BesoinsParticuliers',
  GROUPE_0_4_PAYANT: 'Groupe_0_4_payant'
});

export const TARIFF_MODES = Object.freeze({
  TG: 'TG',
  TP: 'TP',
  CDJ_VILLE: 'CDJ_VILLE',
  REGULIER: 'REGULIER',
  PREMIERES_NATIONS_GRATUIT: 'PREMIERES_NATIONS_GRATUIT'
});

export const PAYING_CATEGORIES = Object.freeze([
  'adultes',
  'aines',
  'etudiants',
  'enfants517',
  'enfants04Payants'
]);

export const CATEGORY_LABELS = Object.freeze({
  adultes: 'Adultes (18-64)',
  aines: 'Aînés (65+)',
  etudiants: 'Étudiants (18-25)',
  enfants517: 'Enfants (5-17)',
  enfants04Payants: 'Enfants (0-4) frais de service',
  enfants04Gratuits: 'Enfants (0-4) visite libre'
});

/**
 * Validates that a rules configuration object contains all required invariants.
 * Pure function: throws descriptive Error if invalid.
 */
export function validateRulesConfig(config) {
  if (!config || typeof config !== 'object') {
    throw new Error('Configuration de règles invalide ou absente.');
  }
  const reqThresholds = ['standardGroupMinPaying', 'specialNeedsMinPaying'];
  for (const key of reqThresholds) {
    if (!Number.isInteger(config.thresholds?.[key]) || config.thresholds[key] < 1) {
      throw new Error(`Seuil invalide dans config.thresholds.${key}`);
    }
  }
  if (!Number.isInteger(config.ratios?.standardGroupDivisor) || config.ratios.standardGroupDivisor < 2) {
    throw new Error('Diviseur standardGroupDivisor invalide.');
  }
  if (!Number.isInteger(config.ratios?.cdjVilleDivisor) || config.ratios.cdjVilleDivisor < 2) {
    throw new Error('Diviseur cdjVilleDivisor invalide.');
  }
  if (!Array.isArray(config.defaultCascadeOrder) || config.defaultCascadeOrder.length === 0) {
    throw new Error('defaultCascadeOrder doit être un tableau non vide.');
  }
  const fg = config.functionalGratuities;
  if (!fg || typeof fg !== 'object' || !Array.isArray(fg.busDriverEligibleGroupTypes)) {
    throw new Error('Section functionalGratuities invalide ou absente.');
  }
  for (const k of [
    'busDriverPerBus',
    'teacherPerClassForDirectSchool',
    'guidePerBusForTourOperator',
    'specialNeedsCompanionRatio'
  ]) {
    if (!Number.isFinite(fg[k]) || fg[k] < 0) {
      throw new Error(`Paramètre invalide dans config.functionalGratuities.${k}`);
    }
  }
  return config;
}

/**
 * Loads the default rules JSON in Node.js (or via fetch in browser environments).
 */
export async function loadDefaultRulesConfig() {
  const url = new URL('../../rules/eplv-2025.json', import.meta.url);
  if (typeof window === 'undefined' && typeof process !== 'undefined') {
    const { readFile } = await import('node:fs/promises');
    const raw = await readFile(url, 'utf-8');
    return validateRulesConfig(JSON.parse(raw));
  }
  const res = await fetch(url);
  if (!res.ok) {
    throw new Error(`Impossible de charger rules/eplv-2025.json (HTTP ${res.status})`);
  }
  return validateRulesConfig(await res.json());
}
