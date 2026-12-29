# Risonatore — *Résonance des flux* (ex-GroupTicket v2)
**Brief consolidé de conception & architecture — Espace pour la vie Montréal**  
Dernière mise à jour : 2026-12-27

---

## 1. Vision & posture
**Risonatore** est un instrument personnel de terrain (recherche-action d'un préposé accueil/billetterie couvrant les 5 musées d'Espace pour la vie Montréal : Biodôme, Planétarium, Insectarium, Jardin botanique, Biosphère).

En clin d'œil à Hartmut Rosa, il tient ensemble trois réalités sans les mélanger :
1. **Comptoir (100 % objectif, ultra-rapide)** : zéro erreur de gratuités, de catégorie ou d'oubli `XTRA` sous la pression de la file.
2. **Périphérie apaisée (Bassin vivant)** : rendre lisible la « résistance du réel » (retards d'autobus, écarts Master, collisions de vagues) sans alarme anxiogène.
3. **Charnière & après-quart (Miroir Émotionnel)** : capter en < 2 secondes le vécu intérieur du préposé (strictement privé, zéro émoji, zéro KPI moral) et le mettre en regard objectif de la charge réelle du quart.

---

## 2. Cycle de vie réel d'un groupe au comptoir

1. **Début de quart — Import du Master (PDF SSRS ou Photo PP-OCR) :**
   - Extrait l'index du jour pour le musée actif : `# de réservation` (7 chiffres, clé unique), `Nom du groupe`, `Catégorie présumée`, `Heure prévue`, `Itinéraire multi-sites` (détection auto `XTRA`), `Notes clés` (accessibilité, nb classes, dossiers à ne pas confondre, `# de commande`).
   - Statut initial : **`Attendu`** *(bascule automatiquement en `Retard +X min` passé l'heure prévue)*.
2. **Arrivée du responsable à la caisse — Ouverture de la fiche groupe :**
   - Sélection dans la liste du jour (ou bouton `+ Imprévu ==`).
   - Horodatage immédiat de **`t_arrivée`** → calcul objectif **À l'heure / En avance / En retard (+X min)**.
   - **Chronomètre silencieux :** démarre automatiquement en arrière-plan (**caché par défaut**, affichable via un réglage discret, avec Pause et Annulation si mauvaise fiche ouverte).
   - Saisie des effectifs réels selon **3 modes au choix** : **Manuel** (steppers tactiles 1 main), **Audio** (dictée vocale locale), ou **Photo / PDF** (confirmation, aperçu Statement ou écran Galaxy).
3. **Validation finale (après impression des billets et signature client) :**
   - Tap sur **`Valider / Billets émis`** :
     - **Arrête le chronomètre** (`t_fin`, durée de traitement).
     - Fait entrer officiellement le groupe dans le système (`Statut : Passé / En visite`), incrémente le **compteur réel de groupes visités** et lance son banc dans le **Bassin vivant**.
     - *(Optionnel)* Affiche pendant 4 secondes un ruban discret des 8 godets aquarelle (s'efface sans trace si ignoré).
   - *Cas particulier :* bouton **`Facturation fin de visite`** pour les groupes retardataires envoyés directement en visite (entre dans le Bassin sans bloquer le chrono caisse).
4. **Bilan de quart (automatique, 0 saisie en plus) :**
   - Groupes réellement visités vs prévus au Master (+ *no-show*).
   - Ponctualité réelle (à l'heure vs en retard) et **durée moyenne par facturation** (privée, pour feedback personnel).
   - Corrélation avec la courbe de charge du Bassin et la toile du Miroir Émotionnel.

---

## 3. Règles métier EPLV certifiées (zéro calcul de prix en dollars)

> **Principe clé :** Galaxy calcule tous les montants en dollars automatiquement. Risonatore ne maintient aucune grille de prix en dollars et cible **100 % des erreurs humaines caisse**. Tous les seuils, ratios et capacités sont isolés dans `rules/eplv-2025.json` (éditable chaque janvier).

### A. Seuils d'accès au Tarif Groupe (TG)
- **Règle générale :** **≥ 15 personnes payantes** en **un seul paiement** (paiement individuel → tarif régulier).
- **Besoins particuliers** (handicap physique ou déficience intellectuelle) : seuil abaissé à **≥ 10 personnes payantes**.
- **Compte comme « payant » :** tout visiteur payant un droit d'entrée **ou** un frais de service `0–4 ans` (`4,00 $` en 2025, facturé **1 seule fois par réservation**, uniquement si spectacle Planétarium, théâtre d'automne JB, salle de dîner ou vestiaire — jamais en visite libre ; pas de salles de dîner dès le 24 juin).
- **Exclus du décompte payant :** `0–4 ans` en visite libre et toutes les gratuités fonctionnelles.

### B. Gratuités fonctionnelles (toujours retirées AVANT le ratio groupe)
- **Chauffeur(s) d'autobus :** `1 / bus` pour **tous** les types de groupes (y compris CDJ Ville et Besoins particuliers — *correction bug v1*).
- **Scolaire (direct) :** `1 enseignant / classe` (se fier au nombre de classes). **Non applicable** si réservation via un Tour Opérateur (ex. *Promotions Zone*, *WorldStrides*, *EduTravel*).
- **Agences de voyages & Tours opérateurs (TP / FIT) :** `1 guide / bus` (pas de gratuité enseignant).
- **Besoins particuliers / CAL :** `1 accompagnateur / personne en situation de handicap` (ratio **1:1**, la personne handicapée paie).

### C. Ratio de gratuités groupe (appliqué sur les éligibles restants `N`, SANS plafond)
- **Règle commune** (Standard, Scolaire, TP/Tour Opérateur, CDJ non-Ville, **Besoins particuliers** *(correction bug v1)*, **0–4 ans avec frais de service** *(correction bug v1)*) : **chaque 21e personne** = `Math.floor(N / 21)` (`21–41 → 1`, `42–62 → 2`, `63–83 → 3`, sans plafond à 12 *(correction bug v1)*).
- **CDJ Ville (affilié Ville de Montréal) :** ratio **`1 / 11e`** (`Math.floor(N / 11)`) selon `2.1 Liste 2025`, paramétrable en **`1 / 10`** dans `rules/eplv-2025.json` pour couvrir l'écart de formulation dans les *Rappels*.
- **Tarif Préférentiel (TP) :** ne modifie **pas** le ratio du 21e ; déclenche l'alerte **Facture aveugle**.

### D. Cascade d'attribution des gratuités groupe
- **Par défaut (convention d'usage pro-client) :** `1. Adultes` → `2. Aînés (65+)` → `3. Étudiants` → `4. Enfants (5–17)` → `5. 0–4 ans avec frais de service`.
- Comme les textes officiels disent *« peu importe la catégorie tarifaire »* (et *« normalement donnée à un adulte »* pour les 0–4 payants), la répartition calculée doit rester **ajustable en 1 tap**.

### E. Alertes caisse Galaxy critiques (« Carte Galaxy »)
1. **Multi-institutions (`XTRA`) :** dès qu'un groupe visite **≥ 2 institutions** le même jour : 1re institution en `TG` ou `TP`, **à partir de la 2e institution → PLU `XTRA` obligatoires** + alerte pour ne pas oublier de facturer/vérifier l'autre institution.
2. **Documents Galaxy (`Statement / Lettre`) :**
   - Adresse postale dans `Facturé À` → **`Demande de facturation 1.8`** (facturable, pas de paiement sur place).
   - Paiement sur place (`TPV!` / `Espèces`) ou imprévu `client ==` → **`Preuve de paiement`**.
   - Tour opérateur en `TP` (et systématiquement *Promotions Zone*) → **`Facture aveugle 1.8`** en plus.
3. **Billets Uniques (`BU`) :** recommandés dès qu'une ligne a une quantité importante (ex. `≥ 5`).
4. **`# de commande` :** obligatoire si bon de commande client ou référence interne Tour Opérateur (souvent pré-extractible après `·` dans le titre du Master).
5. **Premières Nations :** gratuité totale **au Jardin botanique uniquement** si tous les membres présentent une carte gouvernementale de statut (aucune gratuité sur forfaits groupes dans les 4 autres musées).
6. **Alertes saisonnières / procédures :** pop-up de changement d'année (janv.–juin : choisir la **2e option** *Recalculate*), annulation complète (remettre quantités à **0** pour libérer l'allotement), et micro-rappel clôture (`2 copies · initiales/ligne · signature/page · matricule · avertir compostage`).

---

## 4. Ingestion multi-modes & Vérificateur de facturation (calibrés sur vrais gabarits)

### A. Parseur Master SSRS (PDF natif `pdf.js` + Photo `ppOcr.js` en Web Worker)
Pièges réels identifiés sur les Masters (réel 11 p. + `fixtures/fictif/a-imprimer-FICTIF.pdf`) à traiter impérativement :
1. **Pare-feu PII en RAM (étape 0) :** le nom du contact est sur la **même ligne** que l'organisation (`Organisation***. Nom Prénom. Tél: ...`) → tronquer au séparateur avant le contact, et supprimer `Tél:`, `Fax:`, `Courriel:`, `Adresse:`.
2. **Filtre strict sur la date cible :** les réservations multi-jours font apparaître des lignes `J+1` / `J+2` dans le Master du jour → les ignorer pour le flux du jour (sauf mention informative).
3. **Blocs coupés inter-pages :** ~70 % des pages commencent par un tableau `Date d'activité` orphelin appartenant à la dernière réservation de la page précédente → recoller par contexte courant.
4. **Ne jamais additionner `Nbr. Part.`** entre lignes d'une même réservation (un groupe en rotation répète son effectif sur chaque créneau) → prendre `max` / valeur représentative par segment.
5. **Tri chronologique interne :** les activités d'un bloc ne sont pas toujours triées par heure → trier après extraction.
6. **Clé unique = `# de réservation` (7 chiffres) :** deux réservations distinctes peuvent porter exactement le même nom d'organisation le même jour.
7. **`Durée (min)` ≠ durée de visite :** au Biodôme, `Durée (min)` vaut `30` (plage d'entrée) alors que la visite dure `60–90 min` → utiliser les durées naturelles configurées (et la durée explicite des spectacles Planétarium).
8. **Lignes `Accueil et enregistrement obligatoire | 15 min.` :** ne pas les compter comme une 2e institution `XTRA`.
9. **Blocs internes (`Réservation interne`, `bloqués pour…`) :** exclure automatiquement de l'achalandage visiteurs.
10. **Réconciliation Page 1 :** la somme Page 1 = nombre de couples distincts `(réservation, musée)`, pas le nombre de réservations uniques.

### B. Vérificateur de facturation (PDF *Preuve/Demande* + Photo d'écran)
- **Formats supportés :**
  1. PDF / papier *Preuve de paiement* ou *Demande de facturation* (voir `fixtures/fictif/documents-a-imprimer-FICTIF.pdf`).
  2. Photo iPhone de l'aperçu écran Word/PDF (voir `photo-ecran-P1-FICTIF.jpg` & `photo-ecran-P2-FICTIF.jpg`) : prétraitement niveaux de gris + **normalisation par image intégrale** (inspirée d'Astrolabe `sheetOcr.js`) pour effacer le **moiré arc-en-ciel LCD** + détection automatique du rectangle blanc de la page + tolérance au curseur souris.
  3. Photo iPhone de l'écran *Sommaire* Galaxy (`ecran-A-FICTIF.png`) : **viseur horizontal guidé** recadrant en pleine résolution 12 MP la zone des lignes PLU + auto-rotation EXIF.
- **Contrôles exécutés sur le même moteur `src/rules/` :**
  - Vérification du seuil TG/TP et du nombre exact de gratuités groupe *(ex. sur `DOCUMENT P2`, 70 personnes = 3 gratuités attendues vs 2 facturées → anomalie bloquante !)* ;
  - Cohérence intitulé document (`Preuve de paiement` vs `Paiement : Facturation` → alerte) ;
  - Rappel `TP` / Facture aveugle, `BU`, chauffeur/guide ;
  - **Croisement automatique avec le Master du jour via `# de réservation` :** détection d'une **2e institution oubliée** ou d'un **oubli de PLU `XTRA`**.

### C. Dictée vocale locale (Audio)
- Capture via Web Speech API (français `fr-CA`) + parseur déterministe local (regex + synonymes + inférence de type : « classes » → Scolaire, « guide » → TP) + levée d'ambiguïté en 1 tap sur le mot *« accompagnateur »* (`Handicap 1:1 gratuit` vs `Adulte accompagnateur payant`).

---

## 5. Bassin vivant & Miroir Émotionnel

### A. Bassin vivant (Canvas HTML5 — 30 FPS adaptatif)
- **Flux spatial :** `Approche` (gauche) → `Écosystème` (centre) → `Sortie` (droite).
- **Ombres Master vs Bancs réels :** groupes prévus non encore passés = silhouettes pâles en bordure gauche (dérivent en retard après +15 min) ; dès validation en caisse = banc coloré plein (palette minérale fixe de 8–10 teintes recyclées à la sortie) proportionnel à l'effectif réel.
- **Sortie réaliste :** `t_sortie = min(t_entrée_réelle + durée_naturelle, t_activité_suivante − 15 min)`.
- **Eau & charge :** céladon / jade clair (Fluide) → vert-ardoise (Actif) → ardoise dense (Dense) → ambre trouble (Surchauffe), avec végétation/galets du fond qui s'estompent progressivement.
- **UI corrigée (vs prototype Gemini) :** bandeau KPI en **grille 2×2** sans aucun texte tronqué, pastilles groupes cliquables, **courbe double `Master théorique vs Réel caisse`**, bascule 1 tap `Plein Écran ambiant (Wake Lock résilient) ↔ Analytique`, et tiroir **`Simulation / Démo`** replié.

### B. Miroir Émotionnel (100 % privé local, 0 émoji)
- **8 godets aquarelle** en 2 pôles (*Lumineux / Ouvert* : Sérénité, Fluidité, Chaleur/Joie, Fierté · *Lourd / Tendu* : Fatigue/Lassitude, Stress/Pression, Frustration, Colère) + micro-étiquettes de contexte facultatives (`Écart Master`, `Retard / Rush`, `Interaction difficile`, `Bel échange`, `Fatigue`).
- **Saisie < 2 s sans conflit iOS :** horodatage automatique sur `Maintenant` (option repliée *« Rattraper un moment »*), tap court = touche légère, maintien avec halo radial (`touch-action: none`, `-webkit-touch-callout: none`) ou glisser vers le haut = touche intense.
- **Toile générative Retina (export PNG 1600×1040+) :** lavis aquarelle organiques à bords humides (*bloom*), nappes indigo en bas pour la fatigue, coups de brosse secs pour la tension ; mode *Composition libre* ou *Frise 9h–17h*.
- **Synthèse lucide :** 4 indicateurs (`Équilibre`, `Dominante`, `Moments saisis`, `Volatilité`), courbe horaire superposée à l'aire grise de charge du Bassin, et synthèse textuelle locale en 2 phrases + journal chronologique repliable.

---

## 6. Feuille de route par tranches (testables en quart réel)

- **Tranche 0 — Socle & Moteur de règles certifié :** structure modulaire, `rules/eplv-2025.json`, moteur `src/rules/` pur, ≥ 40 tests unitaires (`node --test`) couvrant tous les cas EPLV + bugs v1 + `9900417` / `9902374` / `9902519`, audit `verification-loop`.
- **Tranche 1 — V1 « Comptoir de combat » (1er quart réel) :** PWA offline-first sur iPhone 15 Pro Max (`DESIGN.md` papier minéral), Calculateur 1 main + **Carte Galaxy**, chronomètre silencieux (caché par défaut) + validation finale, Mode Express `client ==`, Registre du jour avec bascule `Caisse / Scan` (`# de Bac`), IndexedDB `operations`.
- **Tranche 2 — Ingestion Master + Vérificateur de facturation + Audio :** import **PDF SSRS** + **Photo PP-OCR Web Worker** (pare-feu PII RAM, 10 garde-fous Master), **Vérificateur PDF & photo d'écran** (anti-moiré, croisement Master par `# résa`), dictée vocale locale, Delta *Master vs Réel* et alertes capacités 2026.
- **Tranche 3 — Bassin vivant & Miroir Émotionnel :** Canvas Bassin zen unifié (30 FPS, ombres vs bancs, courbe double, Wake Lock, tiroir Simulation) + Miroir aquarelle (8 godets, charnière douce 4 s, toile PNG + corrélation charge/émotions + bilan de fin de quart avec durée moyenne/facturation).
- **Tranche 4 (Optionnelle, après retour terrain) :** partage multi-postes sans serveur (QR/export ou sync léger).
