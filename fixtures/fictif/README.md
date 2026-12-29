# Jeux d'essai synthétiques (100 % FICTIF — zéro donnée réelle)

Ces fichiers servent de banc d'essai automatisé pour le moteur de règles (`src/rules/`), le parseur Master (`src/ingestion/`) et le vérificateur de facturation (PDF + PP-OCR anti-moiré).

## Inventaire & assertions attendues

### 1. `master-FICTIF.pdf` (3 pages, date cible `14-01-2027`)
- **Purge PII stricte :** aucun nom de contact (`Théo Dubrécourt`, `Fatoumata Vaillantcourbe`, etc.), aucun `Tél:`, `Fax:`, `Courriel:` ni `Adresse:` ne doit apparaître dans le JSON de sortie.
- **Résumé Page 1 :** `Jardin botanique: 2`, `Biodôme: 6`, `Insectarium: 2`, `Planétarium: 4`, `Biosphère: 0` (couples uniques réservation × musée).
- **Cas limites intégrés :**
  - `4311443` : note `2 personnes en fauteuil roulant` → badge accessibilité / accompagnateurs 1:1.
  - `8571920` : bloc coupé entre Page 1 et Page 2 + ligne `15-01-2027` à exclure du jour J + multi-sites (`Biodôme` + `Jardin botanique` + `Insectarium` → **`XTRA`**) + `*` sur le nom.
  - `3853667` : note `visite des 2 classes` + `Facturation : dossier 4408215 / ne pas confondre` + Tour Opérateur (`TOURS NORDFJORD INC.`).
  - `3736132` & `5831515` : même nom d'organisation, 2 réservations distinctes (clé = `# de réservation`) ; `5831515` inclut `Accueil et enregistrement obligatoire | 15 min.` (ne pas compter comme 2e site `XTRA`) + ligne `15-01-2027` à filtrer.
  - `5231462` : Planétarium `13:00` + Biodôme `14:15` le même jour → **`XTRA` automatique sur le Biodôme**.
  - `5630206` : `104` répété sur 13 lignes non triées (`9:20`, `10:35`, `9:40`…) → trier chronologiquement et **ne jamais sommer** `Nbr. Part.` (`104`, pas `1352`).

### 2. `ecran-galaxy-A-FICTIF.png` (Écran Galaxy Sommaire — Réservation `9900417`)
- `28` Adultes + `3` Aînés + `6` Enfants + `1` Gratuité Groupe = **38 pers.** (`37` payants + `1` gratuit).
- **Attendu :** Ratio 21e **OK** (`1` gratuité attendue) · `TP` → alerte **Facture aveugle** + vérifier chauffeur/guide · `Facturé à` rempli + `Paiements: 0,00 $` → **Demande de facturation** · `# de commande` présent (`99058213`) · `BU` OK.

### 3. `documents-paiement-FICTIF.pdf`, `photo-ecran-P1-FICTIF.jpg` & `photo-ecran-P2-FICTIF.jpg`
- **Document P1 (`9902374`, Crédit) :** `23 + 12 + 3 + 1 = 39` pers. → Ratio 21e **OK** (`1` gratuité). Tolérance au curseur souris sur `Client` (photo P1).
- **Document P2 (`9902519`, Facturation) :** `43 + 8 + 17 + 2 = 70` pers. → **Anomalie gratuités attendue** (`3` gratuités attendues pour `63–83`, seulement `2` facturées → **1 gratuité manquante**) + **Anomalie intitulé** (*Preuve de paiement* vs `Paiement : Facturation`). Photo P2 teste spécifiquement l'effacement du **moiré arc-en-ciel LCD** par normalisation locale avant PP-OCR.
