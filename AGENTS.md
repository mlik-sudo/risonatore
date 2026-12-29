# AGENTS.md — Risonatore (Résonance des flux · Espace pour la vie Montréal)

## Rôle & contexte
Tu travailles dans le workspace dédié de **Risonatore**, une PWA 100 % Local-First destinée à un préposé accueil/billetterie d'**Espace pour la vie Montréal** (Biodôme, Planétarium, Insectarium, Jardin botanique, Biosphère).

Avant toute modification de code ou d'interface, lis impérativement :
1. `BRIEF_RISONATORE.md` (spécification métier, workflow comptoir, gabarits Master/Galaxy et feuille de route).
2. `DESIGN.md` (identité visuelle unifiée papier minéral / vert botanique / aquarelle, tokens YAML normatifs).
3. `rules/eplv-2025.json` (source unique des paramètres métier annuels éditables).

## Invariants absolus (non négociables)
1. **100 % Local-First & hors-ligne :** aucun backend requis, aucune clé API obligatoire, aucun CDN externe en production (assets/fonts/modèles mis en cache en local via Service Worker / CacheStorage).
2. **Zéro donnée personnelle (PII) persistée ou transmise :** toute extraction Master ou facture purge **en RAM dès l'étape 0** les noms de contacts (y compris en milieu de ligne avant `Tél:`), téléphones, fax, courriels et adresses postales. Aucune photo ne quitte l'appareil.
3. **Émotions strictement cloisonnées :** la base IndexedDB des émotions (`risonatore_emotions_private`) est physiquement séparée des opérations (`risonatore_operations`) et **jamais** incluse dans un export ou futur partage.
4. **Zéro calcul de prix en dollars :** Galaxy calcule déjà les montants automatiquement. L'application se concentre à 100 % sur les vraies sources d'erreurs humaines (gratuités, catégorie de groupe/tarifaire, seuils, multi-institutions & PLU `XTRA`, `TP` / Facture aveugle, `BU`, Premières Nations JB).
5. **Posture *Risonatore* (technologie calme) :** pas d'émojis dans l'interface, pas de gamification, pas de KPI culpabilisant. Le chronomètre de facturation est **caché par défaut** (affichable en option) et sert uniquement de repère privé de fin de quart.
6. **Cible matérielle :** pensé d'abord pour **iPhone 15 Pro Max en portrait à une main** (zone du pouce, cibles tactiles ≥ 44×44 pt, zéro `<input type="number">` pénible), avec adaptation propre sur ordinateur en mode ambiant. Développement léger sur MacBook Air M2 8 Go RAM (pas de Docker, pas de Xcode complet).

## Architecture en 4 couches strictement séparées
- `src/rules/` — Moteur métier **100 % pur** (zéro dépendance DOM/Navigateur), piloté par `rules/eplv-*.json`, testé par `node --test` (utilisé à la fois par le Calculateur **et** par le Vérificateur de facturation).
- `src/ingestion/` — Adaptateurs **PDF (`pdf.js` local)** + **Photo (`ppOcr.js` en Web Worker)** + **Audio (dictée vocale locale)** convergeant vers un parseur géométrique X/Y unique avec pare-feu PII en étape 0.
- `src/store/` — Persistance IndexedDB en journal d'événements horodatés (`operations` vs `emotions_private`), prête pour un futur partage multi-postes sans réécrire le métier.
- `src/ui/` — 3 onglets bas (`Comptoir` · `Bassin` · `Miroir`) + en-tête compact (`Musée actif`, bascule `Caisse / Scan`, import Master).

## Qualité, tests & hygiène
- Toute modification de `src/rules/` ou `src/ingestion/` doit passer la suite de tests automatisés (`node --test`) contre les cas limites officiels EPLV et les fixtures synthétiques de `fixtures/fictif/`.
- Pour les tranches critiques (calculateur de gratuités, parseur Master, vérificateur de facturation), appliquer le skill `verification-loop` (audit indépendant lecture seule) avant de déclarer une tranche terminée.
- Tester le rendu mobile réel avec Playwright **WebKit** (viewport iPhone 15 Pro Max `430×932`).
- Ne jamais commiter de vrai Master, de vraie facture, ni de photo prise au comptoir contenant des données ou identifiants internes (seules les données `FICTIF` de `fixtures/fictif/` sont autorisées dans le dépôt).
- Consigner toute évolution structurante validée (skill, outil, architecture, friction harness) dans `HARNESS_NOTES.md` conformément au plugin global `harness-sync`.
