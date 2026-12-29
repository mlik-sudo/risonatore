// ============================================================================
// RISONATORE — Labels & Helpers UI (zéro émoji, vocabulaire officiel EPLV)
// ============================================================================

import { GROUP_TYPES } from '../rules/config.js';

export const GROUP_TYPE_OPTIONS = [
  { value: GROUP_TYPES.GROUPE_SCOLAIRE, label: 'Groupe scolaire' },
  { value: GROUP_TYPES.TOUR_OPERATEUR, label: 'Tour opérateur / Agence (TP)' },
  { value: GROUP_TYPES.AUTRES, label: 'Autres groupes' },
  { value: GROUP_TYPES.CDJ_VILLE, label: 'Camp de jour — Ville de Montréal' },
  { value: GROUP_TYPES.CDJ_HORS_VILLE, label: 'Camp de jour — Hors Ville' },
  { value: GROUP_TYPES.BESOINS_PARTICULIERS, label: 'Besoins particuliers (seuil 10)' },
  { value: GROUP_TYPES.GROUPE_0_4_PAYANT, label: 'Groupe 0-4 ans avec frais de service' }
];

export const MUSEUM_OPTIONS = [
  { value: 'biodome', label: 'Biodôme' },
  { value: 'planetarium', label: 'Planétarium' },
  { value: 'insectarium', label: 'Insectarium' },
  { value: 'jardin-botanique', label: 'Jardin botanique' },
  { value: 'biosphere', label: 'Biosphère' }
];

export function museumLabel(id) {
  return MUSEUM_OPTIONS.find((m) => m.value === id)?.label || id || 'Musée';
}

export function groupTypeLabel(val) {
  return GROUP_TYPE_OPTIONS.find((o) => o.value === val)?.label || val;
}

export function escapeHtml(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function formatFrenchDate(isoDate) {
  const [y, m, d] = String(isoDate).split('-').map(Number);
  if (!y || !m || !d) return isoDate;
  const dt = new Date(y, m - 1, d);
  return new Intl.DateTimeFormat('fr-CA', {
    weekday: 'long',
    day: 'numeric',
    month: 'long'
  }).format(dt);
}
