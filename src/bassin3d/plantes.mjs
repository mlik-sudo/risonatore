// Plantes et anémones fabriquées par le code : chaque lame, chaque tentacule a sa place, sa courbe et sa longueur.
import * as T from './lib/three.module.min.js';
const hasard = s => () => (s = (s * 16807) % 2147483647) / 2147483647;

// genre : 0 laminaire (larges lames gaufrées), 1 zostère (herbe fine), 2 algue rouge (éventail court)
export function touffe(genre, graine) {
  const r = hasard(graine * 7919 + 13), P = [], F = [], U = [], X = [];
  const [nb, seg, trav] = [[15, 34, 4], [54, 14, 1], [22, 32, 4]][genre];
  for (let i = 0; i < nb; i++) {
    const a = i / nb * 6.283 + r() * 1.2, ray = [.035, .13, .05][genre] * Math.sqrt(r() + .15), L = [.38 + .72 * Math.pow(r(), .8), .42 + .6 * r(), .34 + .5 * r()][genre], l = [.030 + .030 * r(), .0075 + .004 * r(), .024 + .028 * r()][genre];
    const pen = [.03 + .30 * r() * r(), .04 + .20 * r(), .22 + .42 * r()][genre], courbe = [1.05, .55, .8][genre] * (r() - .22), tour = a + (r() - .5) * 2.2, vrille = (r() - .5) * [.95, 1.2, .8][genre], f1 = genre === 2 ? 2.2 + r() * 1.8 : 4 + r() * 3, ph = r() * 6.28, ton = r(), base = P.length / 3;
    let x = Math.cos(a) * ray, y = -.03, z = Math.sin(a) * ray, inc = pen;
    for (let j = 0; j <= seg; j++) {
      const v = j / seg, pas = L / seg; if (j) { inc += courbe / seg; x += Math.cos(a) * Math.sin(inc) * pas; z += Math.sin(a) * Math.sin(inc) * pas; y += Math.cos(inc) * pas; }
      const t = tour + vrille * v, cx = Math.cos(t), cz = Math.sin(t);
      const w = l * [Math.min(1, .10 + Math.max(0, (v - .10) / .20)) * Math.pow(Math.max(0, 1 - Math.pow(v, 5)), .6), Math.pow(1 - v * v * v, .7), Math.pow(v, .75) * 1.25 * Math.pow(Math.max(0, 1 - Math.pow(v, 9)), .5) + .08][genre];
      for (let k = 0; k <= trav; k++) {
        const u = k / trav * 2 - 1, gauf = genre === 1 ? 0 : w * (genre ? .55 : .34) * u * u * Math.sin(v * f1 * 6.28 + ph + (u > 0 ? 1.9 : 0)) + w * .34 * (1 - u * u);
        P.push(x + cx * w * u - cz * gauf, y + (genre === 2 ? w * .5 * Math.abs(u) * Math.sin(v * 9 + ph) * v : 0), z + cz * w * u + cx * gauf); U.push(u, v); X.push(v * L, ton);
      }
      if (j) for (let k = 0; k < trav; k++) { const n = trav + 1, q = base + (j - 1) * n + k; F.push(q, q + 1, q + n + 1, q, q + n + 1, q + n); }
    }
  }
  const g = new T.BufferGeometry(); g.setIndex(F); g.setAttribute('position', new T.Float32BufferAttribute(P, 3)); g.setAttribute('uv', new T.Float32BufferAttribute(U, 2)); g.setAttribute('_flex', new T.Float32BufferAttribute(X, 2)); g.computeVertexNormals(); return g;
}

// Anémone rouge du nord : colonne trapue, disque, couronnes de tentacules effilés qui retombent.
export function anemone() {
  const r = hasard(4711), P = [], F = [], C = [], X = [], pt = (x, y, z, l, s) => { P.push(x, y, z); C.push(l, l, l, 1); X.push(s, 0); };
  const N = 22, prof = [[.40, -.12], [.37, .06], [.40, .22], [.47, .33], [.44, .38], [.30, .37], [.10, .33], [0, .32]];
  prof.forEach(([a, y], j) => { for (let i = 0; i < N; i++) { const t = i / N * 6.283; pt(Math.cos(t) * a, y, Math.sin(t) * a, j < 3 ? .30 + .12 * Math.sin(t * 5 + j) : .55, 0); if (j) { const q = (j - 1) * N, i2 = (i + 1) % N; F.push(q + i, q + N + i, q + N + i2, q + i, q + N + i2, q + i2); } } });
  const cour = [[.17, 14, .30, .15], [.25, 22, .38, .42], [.33, 30, .45, .78], [.40, 38, .47, 1.12], [.45, 44, .44, 1.45]], S = 6, K = 5;
  for (const [ray, nb, lg, inc0] of cour) for (let i = 0; i < nb; i++) {
    const a = (i + r() * .7) / nb * 6.283, L = lg * (.82 + .36 * r()), e = .031 + .008 * r(), lum = .62 + .38 * r(), cl = (r() - .5) * .9, b = P.length / 3; let x = Math.cos(a) * ray, z = Math.sin(a) * ray, y = .36, inc = inc0 + (r() - .5) * .3;
    for (let j = 0; j <= S; j++) {
      const v = j / S, w = e * (1 - .16 * v) * (j === S ? .30 : j === S - 1 ? .82 : 1); if (j) { inc += .11 + (inc0 > 1 ? -.20 : .02); const aa = a + cl * v; x += Math.cos(aa) * Math.sin(inc) * L / S; z += Math.sin(aa) * Math.sin(inc) * L / S; y += Math.cos(inc) * L / S; }
      const ca = Math.cos(a), sa = Math.sin(a), ci = Math.cos(inc), si = Math.sin(inc);
      for (let k = 0; k < K; k++) { const t = k / K * 6.283, p = Math.cos(t) * w, q = Math.sin(t) * w; pt(x + ca * ci * p - sa * q, y - si * p, z + sa * ci * p + ca * q, lum * (.72 + .5 * v + (j === 3 ? .22 : 0)), .15 + .85 * v); if (j) { const c = b + (j - 1) * K, k2 = (k + 1) % K; F.push(c + k, c + K + k, c + K + k2, c + k, c + K + k2, c + k2); } }
    }
  }
  const g = new T.BufferGeometry(); g.setIndex(F); g.setAttribute('position', new T.Float32BufferAttribute(P, 3)); g.setAttribute('color', new T.Float32BufferAttribute(C, 4)); g.setAttribute('_flex', new T.Float32BufferAttribute(X, 2)); g.computeVertexNormals(); return g;
}
