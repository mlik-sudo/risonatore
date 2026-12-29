// ============================================================================
// RISONATORE — Parseur pur de factures Galaxy (Preuve / Demande PDF & Écran)
// Extrait les lignes Produit + Quantité sans persister aucune PII, puis passe
// directement à `auditGalaxyBilling`.
// ============================================================================

import { auditGalaxyBilling } from '../rules/auditor.js';

function norm(s) {
  return String(s || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase();
}

/**
 * Parses one Galaxy billing page (Preuve de paiement, Demande de facturation,
 * or Galaxy Sommaire screen text) into a structured object ready for `auditGalaxyBilling`.
 */
export function parseSingleBillingPage(text) {
  const raw = String(text || '');
  const lines = raw
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);

  // Document type detection (tolerant to stray mouse cursor like "Clie|nt" or OCR glitches)
  let documentType = 'ECRAN_GALAXY';
  if (/preuve\s+de\s+paiement/i.test(raw)) documentType = 'Preuve de paiement';
  else if (/demande\s+de\s+facturation/i.test(raw)) documentType = 'Demande de facturation';
  else if (/facture\s+aveugle/i.test(raw)) documentType = 'Facture aveugle';

  // Reservation ID (7 digits)
  const resMatch = raw.match(/(?:no\s+de\s+r[eé]servation|r[eé]servation)\s*:?\s*(\d{7})/i) || raw.match(/\b(\d{7})\b/);
  const reservationId = resMatch ? resMatch[1] : null;

  // Order number (# de commande)
  const cmdMatch = raw.match(/#\s*de\s+commande\s*:?\s*([A-Za-z0-9/_-]{3,24})/i);
  const orderNumber = cmdMatch ? cmdMatch[1] : null;

  // Payment method (Preuve/Demande)
  const payMatch = raw.match(/paiement\s*:\s*([^\n\r$0-9]+?)(?:\s+\d|$)/i);
  const paymentMethod = payMatch ? payMatch[1].trim() : '';

  // Payments total (Galaxy Sommaire screen)
  const payTotMatch = raw.match(/paiements\s*:?\s*([\d\s]+[.,]\d{2})\s*\$/i);
  const paymentsTotal = payTotMatch
    ? parseFloat(payTotMatch[1].replace(/\s/g, '').replace(',', '.'))
    : null;

  // Billable check ("Facturé à" populated on Galaxy screen; avoid \b after accented "à")
  const isBillable =
    /factur[eé]\s+[àa](?:\s|:|$)/i.test(raw) && !/doit\s+payer\s+sur\s+place/i.test(raw);

  // Group type (Galaxy screen: "Type : Touristique")
  const typeMatch = raw.match(/type\s*:\s*([^\n\r]+)/i);
  const groupType = typeMatch ? typeMatch[1].trim() : '';

  // Extract product/quantity lines
  const parsedLines = [];

  for (let i = 0; i < lines.length; i++) {
    const l = lines[i];

    // Pattern A: Galaxy Sommaire screen table row:
    // "1  28  A99101300000QPU00  Visite du Jardin Adulte TP.BU Jardin botanique Visit 01/14/2027 09:00  16.00  448.00"
    const screenRow = l.match(
      /^\d{1,2}\s+(\d{1,4})\s+([A-Z0-9]{8,20})\s+(.+?)(?:\s+\d+[.,]\d{2}\s+\d+[.,]\d{2})?$/
    );
    if (screenRow) {
      parsedLines.push({
        qty: Number(screenRow[1]),
        plu: screenRow[2],
        description: screenRow[3].trim()
      });
      continue;
    }

    // Pattern B: Statement PDF two-line or single-line item:
    // Line i:   "Visite du Jardin Adulte TP.BU Jardin botanique"
    // Line i+1: "Visit 01/22/2027 10:45 23 16,00 $ 368,00 $"
    if (
      /^(visite|xtra|biod[oô]me|plan[eé]tarium|insectarium|jardin|biosph[eè]re|frais\s+de\s+service|chauffeur|guide|enseignant|accompagnateur|enfant|adulte|a[iî]n[eé]|[eé]tudiant|gratuit[eé])/i.test(
        l
      )
    ) {
      // Check if qty is on the SAME line
      const sameLineQty = l.match(/^(.+?)\s+(\d{1,4})\s+\d[\d\s]*[.,]\d{2}\s*\$?/);
      if (sameLineQty) {
        parsedLines.push({
          qty: Number(sameLineQty[2]),
          description: sameLineQty[1].trim()
        });
        continue;
      }

      // Otherwise check next line ("Visit 01/22/2027 10:45 23 16,00 $ 368,00 $")
      const next = lines[i + 1] || '';
      const nextQty = next.match(
        /^(Visit\s+\d{2}[/-]\d{2}[/-]\d{4}\s+\d{1,2}:\d{2})\s+(\d{1,4})\s+\d[\d\s]*[.,]\d{2}/i
      );
      if (nextQty) {
        parsedLines.push({
          qty: Number(nextQty[2]),
          visitDateTime: nextQty[1].replace(/^Visit\s+/i, '').trim(),
          description: `${l} ${nextQty[1]}`.trim()
        });
        i++; // consume next line
        continue;
      }

      // Fallback OCR where qty appears alone after Visit date without price
      const nextSimple = next.match(/^(Visit\s+\d{2}[/-]\d{2}[/-]\d{4}\s+\d{1,2}:\d{2})\s+(\d{1,4})\b/i);
      if (nextSimple) {
        parsedLines.push({
          qty: Number(nextSimple[2]),
          visitDateTime: nextSimple[1].replace(/^Visit\s+/i, '').trim(),
          description: `${l} ${nextSimple[1]}`.trim()
        });
        i++;
      }
    }
  }

  return {
    documentType,
    reservationId,
    orderNumber,
    paymentMethod,
    paymentsTotal,
    isBillable,
    groupType,
    lines: parsedLines
  };
}

/**
 * Parses and audits 1 or multiple billing pages (e.g. 2-page PDF with P1 & P2),
 * automatically cross-checking each page against `masterGroups` by `# de réservation`.
 */
export function parseAndAuditBillingDocuments(pagesOrText, config, masterGroups = []) {
  const pages = Array.isArray(pagesOrText) ? pagesOrText : [String(pagesOrText || '')];
  const masterMap = new Map();
  for (const g of Array.isArray(masterGroups) ? masterGroups : []) {
    if (g.reservationId) {
      masterMap.set(String(g.reservationId), {
        reservationId: String(g.reservationId),
        museums: Array.isArray(g.multiSiteMuseums) && g.multiSiteMuseums.length ? g.multiSiteMuseums : [g.museum]
      });
    }
  }

  return pages.map((pageText, idx) => {
    const parsed = parseSingleBillingPage(pageText);
    const masterMatch = parsed.reservationId ? masterMap.get(parsed.reservationId) || null : null;
    const audit = auditGalaxyBilling(parsed, config, masterMatch);
    return {
      pageIndex: idx + 1,
      parsed,
      masterMatched: Boolean(masterMatch),
      audit
    };
  });
}
