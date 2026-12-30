/* LE BASSIN À L'ÉCRAN. Reçoit les groupes présents et les fait nager ; ne sait rien de la caisse ni du Master. */
import * as T from "./lib/three.module.min.js";
import { GLTFLoader } from "./lib/GLTFLoader.js";
import { commun, creerCaustiques, creerRayons, matiereDecor, matierePoisson, matiereAlgue, matiereVivant, creerNeige, NB_OMBRES } from "./eau.mjs";
import { touffe, anemone as fabriquerAnemone } from "./plantes.mjs";
import { fabriquerPoisson, ALLURES } from "./poissons.mjs";
import { ESPECES } from "../viz/fluxEngine.js";
import { lire } from "./reserve.mjs";

export const PANNEAU = .56, MAX = 30; // part de l'écran prise par les détails ; poissons au plus

/* boite : l'élément qui contient la toile ; etiquette : le nom flottant ; toucher(id ou null) ; avance(0 à 1).
   marges() : { droite, dessous } en pixels quand les détails entourent l'eau (grand écran), sinon null.
   Rend { montrer, marche, plein, choisir, fermer }. */
export async function creerBassin({ boite, toile, etiquette, toucher, avance: note, perdu, marges = () => null }) {
  // ---------- Scène ----------
  const RATIO = 1.6, FOV = 46, tan = Math.tan(FOV / 2 * Math.PI / 180);
  const rendu = new T.WebGLRenderer({ canvas: toile, antialias: true, powerPreference: "high-performance" });
  rendu.autoClear = false; rendu.outputColorSpace = T.LinearSRGBColorSpace;
  const scene = new T.Scene(), cam = new T.PerspectiveCamera(FOV, RATIO, .3, 30);
  cam.position.set(0, 1.55, 4.2); cam.rotation.x = -1.5 * Math.PI / 180; cam.updateMatrixWorld();
  const caustiques = creerCaustiques(rendu);
  let decor, neige, choisi = null, pan = .56, panVise = .56, ouvert = 1, ouvertVise = 1, W = 1, H = 1, fw = 1, fh = 1, ox = 0, oy = 0, bas = 1, echelle = Math.min(devicePixelRatio || 1, 2);
  let M = null; const large = () => W >= 900, Wv = () => W - (M ? M.droite * ouvert : 0); // M : place prise par les détails ; Wv : largeur d'eau vraiment visible
  function cadrer() {
    const vis = M ? H - M.dessous * ouvert : H * (1 - PANNEAU * ouvert) + 22 * ouvert; // l’eau continue sous les coins arrondis du panneau
    fh = Math.max(vis, Wv() / RATIO); fw = fh * RATIO; ox = Math.min(fw - Wv(), Math.max(0, pan * fw - Wv() / 2));
    oy = Math.max(0, (fh - vis) * .62); bas = oy + vis; cam.setViewOffset(fw, fh, ox, oy, W, H);
    if (decor) decor.uniforms.cadre.value.set(ox / fw, 1 - (oy + H) / fh, W / fw, H / fh);
  }
  function tailler() { const w = boite.clientWidth, h = boite.clientHeight; if (!w || !h) return; W = w; H = h; M = marges(); rendu.setPixelRatio(echelle); rendu.setSize(W, H, false); if (neige) neige.material.uniforms.haut.value = H * echelle; cadrer(); }
  const centreX = d => ((ox + Wv() / 2) / fw * 2 - 1) * tan * RATIO * d, demiL = d => Wv() / fw * tan * RATIO * d;
  const hautVu = d => cam.position.y + d * (tan * (1 - 2 * oy / fh) - .026), basVu = d => cam.position.y - d * (tan * (2 * (bas - (M ? 0 : 24) * ouvert) / fh - 1) + .026); // l'eau qu'on voit, à la distance d
  const ecran = p => { const v = p.clone().project(cam); return [(v.x + 1) / 2 * W, (1 - v.y) / 2 * H]; };

  // ---------- Nage ----------
  const bosses = [[1.3, -2.2, 1.55, 1.15], [2.6, -2.2, 1.6, 1.1], [-1.7, -3.0, 1.35, 1.1], [-2.8, -3.4, 1.7, 1.1], [.4, -5.6, 1.5, 1.3]];
  const sol = (x, z) => bosses.reduce((m, [a, b, h, r]) => Math.max(m, .42 + h * Math.exp(-((x - a) ** 2 + (z - b) ** 2) / (r * r))), .42);
  const bosseAnemone = (x, z) => 1.28 * Math.exp(-((x - .76) ** 2) / .30) * (z > -2.1 ? Math.exp(-((z + 1.5) ** 2) / 1.1) : 1);   // on passe au-dessus de la première anémone : elle porte le code, elle doit rester visible
  const plancher = (x, z) => Math.max(sol(x, z), bosseAnemone(x, z));
  // Places choisies pour que toutes les étoiles et anémones soient visibles sur un téléphone.
  const ANEMONES = [[0.755,0.816,-1.699,-0.07,0.713,0.698,0.175],[0.378,0.478,-1.237,-0.393,0.917,0.067,0.15],[1.174,1.45,-2.114,0.565,0.481,0.67,0.15],[1.264,0.754,-1.557,0.181,-0.064,0.981,0.13],[0.279,0.3,-1.007,-0.718,0.605,0.344,0.12],[1.526,1.02,-2.035,-0.614,0.404,0.678,0.12],[0.747,0.567,-1.396,-0.296,-0.284,0.912,0.1],[-0.172,0.635,-4.003,0.733,0.626,0.266,0.19]];
  const ETOILES = [[0.886,0.432,-0.355,-0.171,0.943,0.285,0.2],[0.505,0.189,-0.758,-0.464,0.172,0.869,0.18],[-0.366,-0.053,-0.849,0.007,0.999,-0.048,0.27],[0.16,-0.038,-0.6,0.0,0.999,-0.045,0.25]];
  const PLANTES = [[-0.715, 0.411, -3.096, 1.25, 2], [-1.029, 0.964, -2.714, 1.45, 0], [-0.321, 0.446, -3.737, 0.62, 1], [-0.151, 0.405, -3.671, 0.5, 1], [-0.457, 0.479, -3.747, 0.75, 1], [0.0, 0.451, -4.083, 0.42, 1], [2.089, 1.40, -5.267, 1.05, 0], [2.04, 1.627, -2.794, 1.3, 0], [2.288, 1.887, -2.812, 0.95, 2], [2.959, 2.244, -3.064, 1.0, 0], [0.695, 1.659, -2.487, 0.7, 2], [-2.089, -0.006, -1.638, 1.05, 0], [3.058, -0.005, -1.097, 1.15, 0], [1.396, 0.004, -1.067, 0.36, 1], [1.541, -0.001, -1.284, 0.45, 1], [-0.575, -0.053, -1.468, 0.34, 1], [-0.695, -0.042, -1.606, 0.44, 1], [-4.014, 1.962, -8.636, 1.25, 0], [-0.943, 0.973, -3.069, 1.15, 0], [1.698, 0.647, -1.662, 0.3, 2], [2.185, 1.288, -1.331, 0.32, 2], [0.144, 0.717, -4.839, 0.36, 2], [-3.356, 0.142, -2.953, 0.8, 1], [-3.142, 0.117, -2.849, 0.65, 1], [1.397, 1.84, -5.219, 0.85, 0]];   // x, y, z, hauteur, genre
  const semis = [];
  function semer(geo, matiere, places, teintes, cle) {
    const etoile = cle === 'e', g = geo.clone(), m = new T.InstancedMesh(g, matiere, places.length), haut = new T.Vector3(0, 1, 0), M = new T.Matrix4(), P = new T.Vector3(), E = new T.Vector3(), c = new Float32Array(places.length * 3);
    const l = places.map(([x, y, z, a, b, d, t], i) => { c.set(teintes[i % teintes.length], i * 3); const n = new T.Vector3(a, b, d); if (!etoile) n.addScaledVector(haut, .5); n.normalize(); return { p: new T.Vector3(x, y, z), n, t, v: -1, q: new T.Quaternion().setFromUnitVectors(haut, n).multiply(new T.Quaternion().setFromAxisAngle(haut, i * 2.4)) }; });
    g.setAttribute('courbe', new T.InstancedBufferAttribute(new Float32Array(places.map(q => etoile && q[4] < .98 ? .34 : 0)), 1));
    g.setAttribute('teinte', new T.InstancedBufferAttribute(c, 3)); m.instanceMatrix.setUsage(T.DynamicDrawUsage); m.frustumCulled = false; scene.add(m);
    // une étoile sort du sable ou de la roche en se dépliant ; une anémone s'ouvre ou se referme. Environ dix secondes.
    semis.push((n, dt) => { dt *= rythme; let bouge = false; l.forEach((o, i) => { const v = i < n ? 1 : 0, w = o.v < 0 ? v : o.v < v ? Math.min(v, o.v + dt / 10) : Math.max(v, o.v - dt / 10); if (w === o.v) return; o.v = w; bouge = true;
      const k = w * w * (3 - 2 * w); commun.pieds.value[etoile ? i : 4 + i].set(o.p.x, o.p.y, o.p.z, o.t * k * (etoile ? 1 : 1.35)); const s = Math.max(1e-4, o.t * (etoile ? .55 + .45 * k : k)); P.copy(o.p).addScaledVector(o.n, etoile ? o.t * (-.09 + (o.n.y > .98 ? .165 : .125) * k) : -s * .10); E.setScalar(w ? s : 1e-4); m.setMatrixAt(i, M.compose(P, o.q, E)); }); if (bouge) m.instanceMatrix.needsUpdate = true; return l; });
  }
  let naissances = 0; // deux groupes à la même minute : un de chaque côté, jamais l'un sur l'autre
  let rythme = 1; // 1 : temps réel ; plus grand : temps accéléré, on entre, on sort et les étoiles s'ouvrent plus vite
  let foule = 0, taille = 1, graine = 5; const alea = () => (graine = (graine * 48271) % 2147483647) / 2147483647, entre = (a, b) => a + (b - a) * alea();
  const especes = {}, poissons = [], PENCHE = new T.Quaternion().setFromAxisAngle(new T.Vector3(1, 0, 0), .34);
  class Poisson {
    constructor(g, deja) {
      this.g = g; this.raie = g.esp === 'raie'; this.zl = -2; this.c = new T.Vector3(); this.former(especes[g.esp]); this.o.frustumCulled = false; scene.add(this.o);
      this.p = new T.Vector3(); this.but = new T.Vector3(); this.phase = alea() * 9; this.nageoire = alea() * 9; this.effort = .5; this.cadence = entre(.05, .11); this.dec = alea() * 40;
      this.taux = 0; this.pas = 0; this.age = 0; this.voie = 0; while (poissons.some(q => q.voie === this.voie)) this.voie++; this.niveau = (this.voie * .618 + .21) % 1; this.voile = g.encours ? .75 : 1; this.presence = deja ? 1 : 0; this.halo = 0; this.part = false;
      this.viser(); this.p.copy(this.but); if (!deja) this.p.set((alea() < .5 ? -1 : 1) * (Math.abs(centreX(6)) + demiL(6) + .8 + this.L), 1.9, -2);
      if (!deja && rythme > 1) { const z = -.5, d = 4.2 - z; this.presence = .3; const k = naissances++; this.p.set(centreX(d) + (k % 2 ? -1 : 1) * demiL(d) * .8, [1.75, 1.75, 2.15, 2.15, 1.4, 1.4][k % 6], z); } // temps accéléré : il sort de la brume, déjà dans le cadre
      this.viser(); const d = this.but.clone().sub(this.p); this.yaw = Math.atan2(-d.z, d.x); this.v = this.L * .4;
    }
    // quand il y a foule, tout le monde rapetisse ensemble : les proportions entre groupes restent justes
    mesurer(k) { this.L = this.L0 * k; const q = Math.min(1, Math.max(0, (Math.sqrt(this.g.n || 30) - 2.5) / 6)); this.zl = -2 + 1.3 * q; this.zm = Math.min(-.6 + 1.1 * q, 1.35 - this.L * 1.4); /* les grands groupes nagent plus près : la distance ne renverse pas les tailles */ this.dh = this.L * .25; this.sommet = this.L * .28; this.o.scale.setScalar(this.L / this.long); }
    former(e) {
      this.L0 = .29 * Math.sqrt(Math.min(160, Math.max(6, this.g.n || 30)) / 12) * (ESPECES[this.g.esp].k || 1); this.creux = .5; this.long = e.v.bodyInfo[1];
      this.mat = matierePoisson(e.peau, e.v, this.raie, false, 1.25, ESPECES[this.g.esp].robe, e.allure); this.o = new T.Mesh(e.geo, this.mat); this.o.rotation.order = 'YZX'; this.mesurer(taille);
    }
    allure() { return this.L * (.12 + .52 * this.effort) + .035; }
    pres(x, y) { const [a, b] = ecran(this.p), r = Math.hypot(a - x, b - y); return r < Math.max(34, this.L * fh / (2 * tan * (4.2 - this.p.z)) * .5) ? r : 1e9; }
    viser() {
      const pres = 4.2 - this.L * .62 / demiL(1), z = this.raie ? entre(.12, Math.max(.2, Math.min(.75, pres))) : entre(this.zl, Math.max(this.zl + .4, Math.min(this.zm, pres))), d = 4.2 - z, cote = (this.p.x > centreX(d) ? -1 : 1) * (alea() < .85 || Math.abs(this.p.x - centreX(d)) > demiL(d) * .5 ? 1 : -1);
      let x = centreX(d) + cote * entre(.1, .66 - .05 * foule) * Math.max(.3, demiL(d) - this.L * .35); x = Math.max(-3.4, Math.min(3.5, x));
      const bas = plancher(x, z) + this.dh, haut = Math.min(3.35, hautVu(d) - .1 - .03 * d) - (this.petits ? this.dh * .6 + .35 : 0);
      this.but.set(x, this.raie ? Math.max(basVu(d) + .17, .09) + .04 * alea() : bas + (Math.max(bas + .1, haut) - bas) * (.62 * this.niveau + .36 * alea()), z); this.pas = 0;
    }
    partir() { this.part = true; this.age = 0; if (rythme > 1) { const c = Math.sign(Math.cos(this.yaw)) || 1, d = 4.2 - this.p.z; this.elan = Math.min(rythme > 5 ? 8 : 3.2, Math.max(1.3, (demiL(d) - c * (this.p.x - centreX(d))) / (rythme > 5 ? .5 : 1.1))); this.but.set(this.p.x + c * 7, this.p.y + .3, this.p.z); } // plus le bord est loin, plus l'élan est grand
      else this.but.set((this.p.x > centreX(5) ? 1 : -1) * 7, 2.3, -5.5); }
    avance(dt, t) {
      this.mesurer(taille);
      const d = this.but.clone().sub(this.p), dist = d.length(); this.pas += dt; this.age += dt;
      if (!this.part && (dist < Math.max(.35, this.L * .8) || this.pas > 26)) this.viser();
      // chaque groupe doit pouvoir se compter à l'œil : on fait demi-tour avant de quitter le cadre
      const ec = this.p.x - centreX(4.2 - this.p.z), bord = demiL(4.2 - this.p.z); if (!this.part && this.pas > 2 && Math.abs(ec) > Math.max(bord * .45, bord - this.L * .5 - .1) && (this.but.x - centreX(4.2 - this.but.z)) * ec > 0) this.viser();
      for (const q of poissons) if (q !== this) { const e = this.p.clone().sub(q.p), r = (this.L * this.creux + q.L * q.creux) * 1.24 + .12; e.z *= .45 + .55 * foule; e.y *= 1.25; const l = e.length(); if (l < r) { e.z *= 1.2; e.y *= 1.9; d.addScaledVector(e, (r - l) / r * 3.2 * dist / (l + .05)); } }
      d.z *= .36; d.normalize(); const mur = this.part ? 0 : Math.max(0, Math.min(1.6, (Math.abs(ec) - Math.max(.12, bord - this.L * .45) * .20) / (bord * .4))); if (mur) { d.x -= Math.sign(ec) * mur * 1.7; d.normalize(); }   // paroi douce : plus on approche du bord, plus on tourne
      const creux = this.part ? 0 : Math.max(0, Math.min(1, (this.zl + .3 - this.p.z) / .6)), vitre = this.part ? 0 : Math.max(0, Math.min(1, (this.p.z - this.zm) / .4)); if (creux || vitre) { d.z += creux * 1.6 - vitre * 1.2; d.normalize(); } // ni derrière les roches, ni contre la vitre : un groupe compté se voit
      let dy = Math.atan2(-d.z, d.x) - this.yaw; dy = Math.atan2(Math.sin(dy), Math.cos(dy)); if (!creux && Math.abs(dy) > 1.7 && Math.sin(this.yaw + dy / 2) < 0) dy -= Math.sign(dy) * 6.2832;   // on fait demi-tour vers le fond, jamais le nez contre la vitre
      const agile = .46 / (.62 + this.L) * (1 + mur * .5) * (1 + .7 * Math.pow(Math.abs(Math.sin(this.yaw)), 4)), vise = Math.max(-Math.min(.50, agile), Math.min(.50, agile, dy * .6)); this.taux += (vise - this.taux) * Math.min(1, dt * 1.1);
      this.yaw += this.taux * dt;
      const flane = .5 + .5 * Math.sin(t * this.cadence * 6.28 + this.dec) * Math.sin(t * .13 + this.dec * 2.1);        // élan, puis glisse
      const eff = Math.min(1.25, .22 + .72 * flane * flane + Math.abs(this.taux) * .5 + (this.part || this.presence < .9 ? .35 : 0));
      this.effort += (eff - this.effort) * Math.min(1, dt * 1.3);
      const vv = this.allure() * (this.part || this.presence < .9 ? Math.min(2, rythme) : 1 - .66 * Math.min(1, mur)); const fuit = this.part && rythme > 1; this.v += ((fuit ? Math.max(this.elan || 1.3, vv) : vv) - this.v) * Math.min(1, dt * (fuit ? Math.max(3, rythme) : .8)); // temps accéléré : un élan franc vers le bord, qu'on voit partir
      const tang = Math.max(-.22, Math.min(.22, Math.asin(Math.max(-1, Math.min(1, d.y))) * .6)); this.tang = (this.tang || 0) + (tang - (this.tang || 0)) * Math.min(1, dt * .9);
      if (fuit && rythme > 5) { const k = Math.PI * Math.round(this.yaw / Math.PI) - this.yaw; this.yaw += Math.sign(k) * Math.min(Math.abs(k) * Math.min(1, dt * 4), 2.2 * dt * Math.min(1, this.age * 5)); } // il se met franchement de profil pour filer
      const c = Math.cos(this.tang) * this.v * dt; { const v = Math.cos(this.yaw) * c; this.p.x += v * (this.part || v * ec < 0 ? 1 : 1 - Math.max(0, Math.min(1, (Math.abs(ec) / bord - .7) / .25))); } { const v = -Math.sin(this.yaw) * c; this.p.z += v * (v < 0 ? 1 - creux : 1 - vitre); } this.p.y += Math.sin(this.tang) * this.v * dt + Math.sin(t * .7 + this.dec) * .004 * dt;
      if (this.raie) { const s = Math.max(.085, basVu(4.2 - this.p.z) + .15), v = Math.max(s, Math.min(s + .075, this.p.y)); if (v !== this.p.y) this.p.y += (v - this.p.y) * Math.min(1, dt * 2); } else { const b = plancher(this.p.x, this.p.z) - .1; if (this.p.y < b) this.p.y += (b - this.p.y) * Math.min(1, dt * .8); }
      if (!this.part) { const h = hautVu(4.2 - this.p.z) - .12; if (this.p.y > h) this.p.y += (h - this.p.y) * Math.min(1, dt * 1.6); }
      this.phase += dt * 6.283 * (.34 + .95 * this.effort) * Math.pow(.5 / (this.L + .12), .35) * (this.raie ? .55 : 1); this.nageoire += dt * (2.2 + 1.6 * (1 - this.effort));
      const loin = this.part && this.age > (rythme > 5 ? .95 : rythme > 1 ? 3.6 / rythme : 12) || this.part && Math.abs(this.p.x - centreX(4.2 - this.p.z)) > demiL(4.2 - this.p.z) + this.L * .7;
      this.presence += ((loin ? 0 : 1) - this.presence) * Math.min(1, dt * .6 * rythme); this.voile += ((this.g.encours ? .75 : 1) - this.voile) * Math.min(1, dt * rythme); this.halo += ((choisi === this.g.id ? 1 : 0) - this.halo) * Math.min(1, dt * 3);
      const u = this.mat.uniforms; u.presence.value = this.presence * this.voile; // à moitié transparent tant que son nombre n'est pas connu
      u.halo.value = Math.max(this.halo, this.g.encours ? .55 : 0) * (.75 + .25 * Math.sin(t * 2.4)); // une lueur : groupe choisi, ou à la caisse en ce moment
      this.poser(dt, t, u); return !(loin && this.presence < .03);
    }
    poser(dt, t, u) {
      this.c.copy(this.p); this.o.position.copy(this.p); this.o.rotation.set(-this.taux * (this.raie ? .15 : .42), this.yaw, this.raie ? this.tang * .4 : this.tang); if (this.raie) this.o.quaternion.premultiply(PENCHE); // la raie montre un peu son dos : vue par la tranche, elle ne serait qu'un trait
      u.moteur.value.set(this.phase, .48 + .62 * this.effort, Math.max(-.44, Math.min(.44, -this.taux)), this.nageoire);
    }
    retirer() { scene.remove(this.o); this.mat.dispose(); if (this.petits) this.o.geometry.dispose(); }
  }
  // Un banc : un petit poisson par personne. Un guide invisible nage ; chacun refait son chemin un peu plus tard, à sa place, d'où la vague dans les virages.
  class Banc extends Poisson {
    mesurer(k) { this.k = k; this.l = ESPECES[this.g.esp].l * k; this.L = 3.9 * this.r * k; this.dh = .9 * this.r * k + .08; this.sommet = .9 * this.r * k + this.l * .3; }
    former(e) {
      const n = this.g.n, l = this.l = ESPECES[this.g.esp].l, r = Math.cbrt(n * (.80 * l) ** 3 / 7.46);
      this.r = r; this.zm = .75; this.zl = -1.7; this.creux = .30; this.mesurer(taille); this.axe = 0; this.fil = [];
      const g = new T.InstancedBufferGeometry(); g.index = e.geo.index; for (const k in e.geo.attributes) g.setAttribute(k, e.geo.attributes[k]); g.instanceCount = n;
      for (const k of ['aPos', 'aRot', 'aMot']) g.setAttribute(k, this[k] = new T.InstancedBufferAttribute(new Float32Array(n * 4), 4).setUsage(T.DynamicDrawUsage));
      this.mat = matierePoisson(e.peau, e.v, false, true, ESPECES[this.g.esp].vif, ESPECES[this.g.esp].robe, e.allure); this.o = new T.Mesh(g, this.mat); this.petits = [];
      for (let i = 0; i < n; i++) {   // des places bien réparties : on garde, parmi plusieurs essais, la plus éloignée des voisins
        let m, md = -1; for (let k = 0; k < 14; k++) { let a, b, c; do { a = entre(-1, 1); b = entre(-1, 1); c = entre(-1, 1); } while (a * a + b * b + c * c > 1); const q = [a * 2.2 * r - (i < n * .05 ? r * 1.1 : 0), b * .85 * r, c * .95 * r]; let d = 9; for (const o of this.petits) d = Math.min(d, Math.hypot((q[0] - o.q[0]) * .6, q[1] - o.q[1], q[2] - o.q[2])); if (d > md) { md = d; m = q; } }
        this.petits.push({ q: m, a: alea() * 9, b: alea() * 9, f: entre(.8, 1.25), s: entre(.70, 1.24), dv: entre(-.26, .26), dt: entre(-.10, .10), t: entre(.80, 1.14), ph: alea() * 9, w: new T.Vector3(), p: null, yaw: 0, tang: 0, taux: 0, eff: .5 });
      }
      for (const o of this.petits) o.r = .45 * (1 - o.q[0] / (2.2 * r)) + entre(0, .18); this.petits.sort((a, b) => a.r - b.r);
    }
    allure() { return .13 + .26 * this.effort + (this.presence < .9 || this.part ? .12 : 0); }
    pres(x, y) { let m = 1e9; for (const o of this.petits) { const [a, b] = ecran(o.p); m = Math.min(m, Math.hypot(a - x, b - y)); } return m < 30 ? m : 1e9; }
    poser(dt, t) {
      const F = this.fil, l = this.l; if (!F.length) { const c = Math.cos(this.yaw) * this.v, s = Math.sin(this.yaw) * this.v; this.axe = this.yaw; F.push([t, this.p.x, this.p.y, this.p.z], [t - 2, this.p.x - 2 * c, this.p.y, this.p.z + 2 * s]); }
      else F.unshift([t, this.p.x, this.p.y, this.p.z]); while (F.length > 3 && F[F.length - 2][0] < t - 1.5) F.pop();
      let da = this.yaw - this.axe; da = Math.atan(Math.tan(da)); this.axe += Math.max(-.3, Math.min(.3, da * .5)) * dt;   // l'ovale est le même dans les deux sens : inutile de le retourner
      const ca = Math.cos(this.axe), sa = Math.sin(this.axe), gros = poissons.filter(q => !q.petits && q.p.distanceTo(this.p) < this.L + q.L + .5), ouv = this.k * (1 + .10 * Math.sin(t * .21 + this.dec)); let k = 0; this.c.set(0, 0, 0);
      this.petits.forEach((o, i) => {
        const quand = t - o.r; while (k < F.length - 2 && F[k + 1][0] > quand) k++; const A = F[k], B = F[k + 1], h = Math.max(0, Math.min(1, (A[0] - quand) / Math.max(1e-6, A[0] - B[0])));
        const w = l * .30, qx = o.q[0] * ouv + w * 1.3 * Math.sin(t * .31 * o.f + o.a), qy = o.q[1] * ouv + w * Math.sin(t * .43 * o.f + o.b), qz = o.q[2] * ouv + w * Math.sin(t * .37 * o.f + o.a * 2);
        const x = A[1] + (B[1] - A[1]) * h + ca * qx + sa * qz, y = A[2] + (B[2] - A[2]) * h + qy, z = A[3] + (B[3] - A[3]) * h - sa * qx + ca * qz;
        let ex = 0, ey = 0, ez = 0; for (const q of gros) { const a = x - q.p.x, b = (y - q.p.y) * 1.5, c = (z - q.p.z) * 1.2, r = q.L * .55 + .14, d = Math.hypot(a, b, c); if (d < r) { const u = (r - d) / (d + .05); ex += a * u; ey += b * u; ez += c * u; } }   // le banc s'ouvre autour des grands
        const bas = plancher(x, z) - .06 + l * .3; if (y + ey < bas) ey = bas - y; if (y + ey > 3.7) ey = 3.7 - y;
        const s = Math.min(1, dt * 1.6); o.w.x += (ex - o.w.x) * s; o.w.y += (ey - o.w.y) * s; o.w.z += (ez - o.w.z) * s;
        const nx = x + o.w.x, ny = y + o.w.y, nz = z + o.w.z; let vit = this.v;
        if (!o.p) { o.p = new T.Vector3(nx, ny, nz); o.yaw = this.yaw; }
        else if (dt > 0) { const vx = (nx - o.p.x) / dt, vy = (ny - o.p.y) / dt, vz = (nz - o.p.z) / dt; vit = Math.hypot(vx, vy, vz); let d = Math.atan2(-vz, vx) - o.yaw; d = Math.atan2(Math.sin(d), Math.cos(d)); const ta = vit < .04 ? 0 : Math.max(-2.6, Math.min(2.6, d * 4)); o.taux += (ta - o.taux) * Math.min(1, dt * 7); o.yaw += o.taux * dt; o.tang += (Math.max(-.24, Math.min(.24, Math.atan2(vy, Math.hypot(vx, vz)) * .7)) - o.tang) * Math.min(1, dt * 3); o.p.set(nx, ny, nz); }
        const elan = .5 + .5 * Math.sin(t * 1.3 * o.f + o.a * 3); o.eff += (Math.min(1.2, .25 + vit * 1.1 + .35 * elan) - o.eff) * Math.min(1, dt * 3); o.ph += dt * 6.283 * (.7 + 2.1 * o.eff);
        this.aPos.setXYZW(i, nx, ny, nz, o.s * l / especes[this.g.esp].v.bodyInfo[1]); this.aRot.setXYZW(i, o.yaw + o.dv * Math.sin(t * .5 * o.f + o.a), o.tang + o.dt * Math.sin(t * .37 * o.f + o.b), -o.taux * .22, o.ph); this.aMot.setXYZW(i, .2 + .6 * o.eff, Math.max(-1, Math.min(1, -o.taux * .45)), t * 3 * o.f + o.b, o.t); this.c.add(o.p);
      });
      this.c.divideScalar(this.petits.length); this.aPos.needsUpdate = this.aRot.needsUpdate = this.aMot.needsUpdate = true;
    }
  }
  const naitre = (g, deja) => new (ESPECES[g.esp].l ? Banc : Poisson)(g, deja);


  // ---------- Vie du bassin ----------
  let compte = { a: 0, e: 0 }, temps = 0, tourne = false, avant = 0, somme = 0, nb = 0, lisse = 1 / 60, premiereFois = true;
  function avance(dt) {
    const f0 = Math.max(0, Math.min(1, (poissons.length - 10) / 18)); foule += (f0 - foule) * Math.min(1, dt * .5); taille = (W < H * .8 ? .82 : 1) * (1 - foule * (large() ? .22 : .28));
    temps += dt; commun.temps.value = temps;
    for (let i = poissons.length; i--;) if (!poissons[i].avance(dt, temps)) { poissons[i].retirer(); poissons.splice(i, 1); }
    commun.nbOmbres.value = Math.min(NB_OMBRES, poissons.length);
    for (let i = 0; i < NB_OMBRES; i++) { const f = poissons[i], o = commun.ombres.value[i]; if (f) { o.set(f.c.x, f.c.y, f.c.z, f.L * f.presence); const a = f.petits ? f.axe : f.yaw; commun.ombresDir.value[i].set(Math.cos(a), -Math.sin(a), f.petits ? .5 : f.raie ? .95 : .72, f.raie ? .40 : .13); } else o.set(0, -9, 0, 0); }
    semis.forEach((f, i) => f(i ? compte.e : compte.a, dt));
    pan += (panVise - pan) * Math.min(1, dt * 6); ouvert += (ouvertVise - ouvert) * Math.min(1, dt * 5); if (Math.abs(ouvert - ouvertVise) < .001) ouvert = ouvertVise; cadrer();
    const f = ouvertVise && choisi && poissons.find(q => q.g.id === choisi && !q.part); etiquette.hidden = !f;
    if (f) { const [x, y] = ecran(f.c.clone().add(new T.Vector3(0, f.sommet, 0))), l = etiquette.offsetWidth / 2 + 8, dessous = y < 56; if (etiquette.dataset.rich !== '1') etiquette.textContent = f.g.nom || "Groupe sans nom"; etiquette.style.transform = `translate(${Math.max(l, Math.min(Wv() - l, x))}px,${dessous ? ecran(f.c.clone().sub(new T.Vector3(0, f.sommet, 0)))[1] + 12 : y - 12}px) translate(-50%,${dessous ? 0 : -100}%)`; }
  }
  let faisceaux; const rendre = () => { caustiques(); faisceaux(); rendu.clear(); rendu.render(scene, cam); };
  function boucle(t) {
    if (!tourne) return; requestAnimationFrame(boucle);
    const reel = avant ? t - avant : 16; avant = t; const dt = Math.min(.05, reel / 1000); lisse += (dt - lisse) * (Math.abs(dt - lisse) > .03 ? 1 : .15); avance(lisse); rendre(); // un petit retard d'image ne doit pas se voir dans la nage
    // image trop lente : on allège la finesse, jamais le nombre de groupes
    if (reel < 1000) { somme += reel; if (++nb === 45) { if (somme / nb > 18.5 && echelle > 1) { echelle = Math.max(1, echelle * .88); tailler(); rendre(); } somme = nb = 0; } }
  }

  // ---------- Les groupes ----------
  /* L : groupes présents, avec leur espèce ; quoi : étoiles et anémones ; t : maintenant.
     Un groupe entré depuis moins de 3 min arrive à la nage, un groupe parti s'éloigne ; les autres sont déjà là. */
  let vuA = null;
  function montrer(L, quoi, t) {
    const saut = vuA !== null && (t < vuA - 60000 || t - vuA > 1200000); vuA = t; // l'horloge a sauté : on pose tout de suite ce qui est vrai à cette heure-là
    if (saut) for (let i = poissons.length; i--;) if (poissons[i].part) { poissons[i].retirer(); poissons.splice(i, 1); }
    compte = quoi; const voulus = new Map(L.slice(-MAX).map(g => [g.id, g]));
    for (let i = poissons.length; i--;) { const f = poissons[i], g = voulus.get(f.g.id); if (f.part) continue;
      if (!g) { if (t - f.g.sortie > 180000 || t < f.g.entree) { f.retirer(); poissons.splice(i, 1); } else f.partir(); continue; }
      voulus.delete(g.id); if (g.n === f.g.n && g.esp === f.g.esp) { f.g = g; continue; }
      const q = naitre(g, true); q.p.copy(f.p); q.but.copy(f.but); q.yaw = f.yaw; q.presence = f.presence; q.voile = f.voile; f.retirer(); poissons[i] = q; } // le nombre a changé : même place, nouvelle taille
    const N = [...voulus.values()], recent = g => t - g.entree < 180000 && !(saut && t - g.entree >= 60000); for (const g of N) if (!recent(g)) poissons.push(naitre(g, true));
    if (premiereFois) { premiereFois = false; for (let i = 0; i < 240; i++) avance(1 / 24); } // les anciens ont eu le temps de se disperser
    for (const g of N) if (recent(g)) poissons.push(naitre(g, false));
    if (saut) semis.forEach((f, i) => f(i ? compte.e : compte.a, 99));
    if (!poissons.some(f => f.g.id === choisi)) choisi = null;
    toile.dataset.groupes = L.length; toile.dataset.poissons = poissons.filter(f => !f.part).length; toile.dataset.code = `${quoi.a}-${quoi.e}`;
  }

  // ---------- Le doigt : toucher, ou glisser pour regarder à côté ----------
  let doigt = null; const fin = new AbortController(), ecoute = (n, f) => toile.addEventListener(n, f, { signal: fin.signal });
  ecoute("pointerdown", e => { doigt = { x: e.clientX, p: panVise, b: false }; toile.setPointerCapture(e.pointerId); });
  ecoute("pointermove", e => { if (!doigt) return; const d = e.clientX - doigt.x; if (Math.abs(d) > 9) doigt.b = true; if (doigt.b) { const m = Math.min(.5, Wv() / fw / 2); panVise = Math.max(m, Math.min(1 - m, doigt.p - d / fw)); } });
  ecoute("pointercancel", () => { doigt = null; });
  ecoute("pointerup", e => { const d = doigt; doigt = null; if (!d || d.b) return; const r = toile.getBoundingClientRect(); let m = null, md = 1e9; if (ouvertVise) for (const f of poissons) { const k = f.part ? 1e9 : f.pres(e.clientX - r.left, e.clientY - r.top); if (k < md) { md = k; m = f; } } toucher(m ? m.g.id : null); });
  ecoute("webglcontextlost", e => { e.preventDefault(); perdu(); }); // iOS peut reprendre la mémoire graphique

  function fermer() { tourne = false; fin.abort(); taille_.disconnect(); etiquette.hidden = true; rendu.dispose(); rendu.forceContextLoss(); }
  const taille_ = new ResizeObserver(() => { tailler(); if (decor && tourne) rendre(); });

  try {
    const tl = new T.TextureLoader(), gl = new GLTFLoader(), noms = Object.entries(ESPECES), total = 4 + noms.length; let fait = 0; const compter = x => { note(++fait / total); return x; };
    const image = async f => { const u = URL.createObjectURL(new Blob([await lire(f)], { type: f.endsWith("png") ? "image/png" : "image/webp" })); try { const t = await tl.loadAsync(u); t.colorSpace = T.NoColorSpace; return t; } finally { URL.revokeObjectURL(u); } };
    const maille = async f => gl.parseAsync(await lire(f), ""), fixe = f => image(f).then(t => { t.generateMipmaps = false; t.minFilter = T.LinearFilter; return compter(t); });
    const [amb, sun, prof, etoile] = await Promise.all([fixe("decor/amb.webp"), fixe("decor/sun.webp"), fixe("decor/z.png").then(t => { t.minFilter = t.magFilter = T.NearestFilter; return t; }), maille("modeles/etoile.glb").then(compter),
      ...noms.map(async ([k, c]) => { const f = c.f.replace("sebastes-banc", "sebastes-norvegicus"), peau = await image(`modeles/${f}-peau.webp`);
        if (k === "raie") { peau.flipY = false; (await maille(`modeles/${f}.glb`)).scene.traverse(o => { if (o.isMesh) especes[k] = { geo: o.geometry, peau, v: o.material.userData.aqua.values }; }); }
        else especes[k] = { ...fabriquerPoisson(f, !c.l, f === "sebastes-norvegicus" ? .86 : 1), peau, allure: { ...ALLURES[f], ...(c.argent && { argent: c.argent }) } };
        compter(); })]);
    decor = matiereDecor({ amb, sun, prof }); faisceaux = creerRayons(rendu, decor); decor.uniforms.oeil.value.copy(cam.position); decor.uniforms.base.value.copy(cam.matrixWorld); decor.uniforms.demi.value.set(tan * RATIO, tan);
    const fond = new T.Mesh(new T.PlaneGeometry(2, 2), decor); fond.frustumCulled = false; fond.renderOrder = -9; scene.add(fond);
    // laminaires dorées, zostère verte, algue rouge pourpre : chaque touffe est différente
    const V3 = (...a) => new T.Vector3(...a), algues = [matiereAlgue(V3(.055, .028, .006), V3(.300, .138, .014), 0), matiereAlgue(V3(.026, .046, .016), V3(.130, .205, .058), 1), matiereAlgue(V3(.050, .006, .022), V3(.235, .034, .080), 2)];
    PLANTES.forEach(([x, y, z, h, c], i) => { const m = new T.Mesh(touffe(c, i + 3), algues[c]); m.position.set(x, y - .055 * h, z); m.scale.set(h, h, h); m.frustumCulled = false; scene.add(m); });
    semer(fabriquerAnemone().scale(1.35, 1.35, 1.35), matiereVivant(true), ANEMONES, [[.95, .030, .055], [.90, .028, .075], [.96, .045, .045]], 'a'); etoile.scene.traverse(o => o.isMesh && semer(o.geometry, matiereVivant(false), ETOILES, [[.72, .17, .045], [.66, .13, .05]], 'e'));
    neige = creerNeige(); scene.add(neige); tailler();
    for (const [k, e] of Object.entries(especes)) { const m = matierePoisson(e.peau, e.v, k === 'raie', !!ESPECES[k].l); rendu.initTexture(e.peau); const o = new T.Mesh(e.geo, m); scene.add(o); rendu.compile(scene, cam); scene.remove(o); } // tout est prêt avant la première image : aucun à-coup quand une espèce arrive
    taille_.observe(boite);
  } catch (e) { fermer(); throw e; }

  return {
    laisser(s) { for (let i = s * 24; i-- > 0;) avance(1 / 24); }, // le bassin vit s secondes sans être dessiné : sert aux essais
    rythme(k) { rythme = k; },
    montrer, fermer, choisir(id) { choisi = id; },
    marche(v) { if (v === tourne) return; tourne = v; avant = 0; somme = nb = 0; if (v) requestAnimationFrame(boucle); },
    plein(v) { const x = v ? 0 : 1; if (x === ouvertVise) return; ouvertVise = x; for (const f of poissons) if (!f.part) f.pas = 25.2; } // le cadre change : une seconde plus tard, chacun choisit une nouvelle destination, bien en vue
  };
}
