# Risonatore — *Résonance des flux*

PWA 100 % Local-First (iPhone 15 Pro Max portrait & Desktop) pour les préposés à l'accueil et à la billetterie d'**Espace pour la vie Montréal** (Biodôme, Planétarium, Insectarium, Jardin botanique, Biosphère).

## Documents de référence
- [`AGENTS.md`](./AGENTS.md) — Règles du projet, invariants vie privée et architecture 4 couches.
- [`BRIEF_RISONATORE.md`](./BRIEF_RISONATORE.md) — Spécification complète du workflow comptoir, règles métier EPLV, parseurs, Bassin vivant et Miroir Émotionnel.
- [`DESIGN.md`](./DESIGN.md) — Système de design unifié (*Papier minéral, Encre botanique & Aquarelle*).
- [`rules/eplv-2025.json`](./rules/eplv-2025.json) — Configuration métier annuelle éditable.
- [`fixtures/fictif/`](./fixtures/fictif/README.md) — Jeux d'essai 100 % fictifs (Master, Preuves de paiement, Écran Galaxy, photos d'écran) pour calibrer les tests unitaires et PP-OCR sans aucune donnée réelle.

## Statut
- **Phase actuelle :** **V1 complète livrée et vérifiée** (Tranches 0 à 3 : moteur certifié `PASS`, Comptoir 1 main + Carte Galaxy + chronomètre silencieux, Import Master PDF/PP-OCR avec pare-feu PII RAM, Vérificateur de facturation anti-moiré, Dictée vocale locale, Bassin vivant 30 FPS + Veille OLED, Miroir Émotionnel aquarelle + charnière douce 4 s — **69/69 tests unitaires + E2E mobile `430×932` verts**).

## Lancer en local
```bash
npm test
python3 -m http.server 4173
```
Puis ouvrir `http://localhost:4173` (ou déployer tel quel sur GitHub Pages — zéro build, zéro serveur).
