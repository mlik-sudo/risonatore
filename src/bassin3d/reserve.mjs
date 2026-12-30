/* Les images et modèles du bassin, gardés sur le téléphone une fois pour toutes, à part de l'app : une mise à jour ne les retélécharge pas. */
export const RESERVE = "risonatore-bassin-3"; // changer le numéro si une pièce change
export const PIECES = {
  "decor/amb.webp": 1209958,
  "decor/sun.webp": 1011254,
  "decor/z.png": 2077414,
  "modeles/clupea-harengus-peau.webp": 77322,
  "modeles/dicentrarchus-labrax-peau.webp": 73054,
  "modeles/etoile.glb": 34972,
  "modeles/gadus-morhua-peau.webp": 48046,
  "modeles/huso-huso-peau.webp": 31026,
  "modeles/raja-clavata-peau.webp": 55386,
  "modeles/raja-clavata.glb": 146212,
  "modeles/salmo-salar-peau.webp": 82998,
  "modeles/salvelinus-alpinus-peau.webp": 53274,
  "modeles/scomber-scombrus-peau.webp": 61500,
  "modeles/sebastes-norvegicus-peau.webp": 64042,
  "modeles/shishamo-peau.webp": 61838
};
const TOTAL = Object.values(PIECES).reduce((s, n) => s + n, 0), ICI = new URL("./", import.meta.url), reserve = async () => { try { return await caches.open(RESERVE); } catch { return null; } }; // navigation privée ou page encadrée : pas de réserve, on lit par le réseau

/** Une pièce, depuis la réserve si elle y est, sinon par le réseau. */
export async function lire(nom) {
  const url = new URL(nom, ICI).href, r = await reserve(), garde = await r?.match(url);
  if (garde) { const b = await garde.arrayBuffer(); if (b.byteLength === PIECES[nom]) return b; await r.delete(url); }
  const rep = await fetch(url).catch(() => null), b = rep?.ok ? await rep.arrayBuffer().catch(() => null) : null;
  if (b?.byteLength !== PIECES[nom]) throw Object.assign(new Error("Le bassin n’est pas encore sur ce téléphone. Ouvre l’app une fois avec internet."), { code: "reseau" });
  await r?.put(url, new Response(b.slice(0))).catch(() => {}); // réserve pleine : on le montre quand même
  return b;
}
export async function pret() { const r = await reserve(); return !!r && (await Promise.all(Object.keys(PIECES).map(f => r.match(new URL(f, ICI).href)))).every(Boolean); }
/** avance(0 à 1). Une pièce à la fois : reprend où c'était rendu. */
export async function preparer(avance = () => {}) {
  for (const k of await caches.keys()) if (k.startsWith("risonatore-bassin-") && k !== RESERVE) await caches.delete(k);
  let n = 0; for (const f of Object.keys(PIECES)) { await lire(f); avance((n += PIECES[f]) / TOTAL); }
}
