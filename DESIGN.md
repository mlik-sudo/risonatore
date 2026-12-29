---
omitted: []
---

# DESIGN.md — Risonatore (*Résonance des flux*)

## Overview
**Risonatore** réunit sous une seule direction artistique **« Papier minéral, Encre botanique & Aquarelle »** trois registres complémentaires : l'efficacité cristalline du comptoir billetterie (Espace pour la vie Montréal), la contemplation calme du **Bassin vivant**, et la finesse sensible du **Miroir Émotionnel**.

- **Esthétique directrice :** carnet d'observation naturaliste contemporain & étang zen japonais — surfaces papier chaudes, encres profondes à fort contraste WCAG AA, pigments minéraux retenus, **zéro émoji**, zéro dégradé néon.
- **Cible prioritaire :** iPhone 15 Pro Max (portrait `430×932`, usage à une main dans le tiers inférieur), avec déclinaison fluide sur ordinateur en mode ambiant.
- **Mode alternatif :** thème **Encre nuit OLED** optionnel uniquement pour la veille prolongée du Bassin au comptoir.

## Colors

```yaml
colors:
  primary: "#1F4E3D"
  primary-hover: "#163B2E"
  primary-soft: "#E7F0EC"
  secondary: "#4D6B68"
  background: "#F4F1EA"
  surface: "#FBF9F4"
  surface-muted: "#EAE4D7"
  border: "#DDD5C6"
  text-primary: "#1F2421"
  text-secondary: "#525A55"
  text-on-primary: "#FBF9F4"
  status-ok: "#26634B"
  status-ok-bg: "#E6F2EC"
  status-warn: "#9A5B13"
  status-warn-bg: "#FBF0DE"
  status-alert: "#9E3329"
  status-alert-bg: "#FCEAE8"
  pond-fluid: "#DCE6DF"
  pond-active: "#C8D5CE"
  pond-dense: "#B8B5A8"
  pond-surge: "#B79B82"
  pond-night-bg: "#121715"
  pigment-serenite: "#6E98AE"
  pigment-fluidite: "#739B84"
  pigment-chaleur: "#C69A53"
  pigment-fierte: "#BE8478"
  pigment-fatigue: "#485577"
  pigment-stress: "#9F5A38"
  pigment-frustration: "#6D415A"
  pigment-colere: "#A63D2F"
```

- **Papier & Encre :** `background` (`#F4F1EA`) et `surface` (`#FBF9F4`) éliminent l'éblouissement blanc pur sous les néons de la billetterie tout en préservant un contraste > 12:1 avec `text-primary` (`#1F2421`).
- **Vert botanique EPLV (`primary` `#1F4E3D`) :** ancre institutionnelle discrète réservée à l'action principale (ex. `Valider / Billets émis`), à l'onglet actif et aux repères clés.
- **Alertes caisse (`XTRA`, `TP`, `Perte TG`) :** fond pastel minéral (`status-warn-bg`, `status-alert-bg`) + texte foncé haute lisibilité (WCAG AA ≥ 4.5:1), jamais de rouge criard clignotant.
- **Eau du Bassin :** glissement progressif de céladon pâle (`pond-fluid`) vers ardoise (`pond-dense`) puis ambre trouble (`pond-surge`), en parfaite continuité chromatique avec les 8 godets aquarelle du Miroir.

## Typography

```yaml
typography:
  font-serif: "Newsreader, Georgia, 'Iowan Old Style', serif"
  font-sans: "Inter, -apple-system, BlinkMacSystemFont, 'SF Pro Text', sans-serif"
  font-mono: "'JetBrains Mono', ui-monospace, 'SF Mono', monospace"
  title-page:
    fontFamily: "{typography.font-serif}"
    fontSize: "24px"
    fontWeight: 500
    lineHeight: "1.2"
  title-section:
    fontFamily: "{typography.font-serif}"
    fontSize: "19px"
    fontWeight: 500
    lineHeight: "1.25"
  label-caps:
    fontFamily: "{typography.font-sans}"
    fontSize: "11px"
    fontWeight: 600
    letterSpacing: "0.08em"
  body:
    fontFamily: "{typography.font-sans}"
    fontSize: "15px"
    fontWeight: 400
    lineHeight: "1.45"
  metric-large:
    fontFamily: "{typography.font-sans}"
    fontSize: "28px"
    fontWeight: 700
    lineHeight: "1.1"
  code-id:
    fontFamily: "{typography.font-mono}"
    fontSize: "14px"
    fontWeight: 600
    lineHeight: "1.2"
```

- **Serif éditorial (`Newsreader` / `Iowan Old Style`)** pour les titres d'écran (*Comptoir*, *Biodôme · Bassin vivant*, *Miroir Émotionnel*), apportant calme et dignité.
- **Sans-serif tabulaire (`font-variant-numeric: tabular-nums`)** obligatoire sur tous les compteurs, effectifs, horaires, deltas (`+/−`) et durées afin qu'aucun chiffre ne saute lors des ajustements.
- **Monospace (`code-id`)** pour les `# de réservation` (7 chiffres), `# de commande` et codes `PLU` (`XTRA`, `TP.BU`).

## Layout

```yaml
spacing:
  xs: "4px"
  sm: "8px"
  md: "12px"
  lg: "16px"
  xl: "24px"
  2xl: "32px"
  touch-min: "44px"
  page-max-mobile: "460px"
  page-max-desktop: "1080px"
  tabbar-height: "64px"
```

- **Mobile-first à une main (iPhone 15 Pro Max) :**
  - **En-tête fin (52 px)** : sélecteur de musée actif, bascule compacte `Caisse / Scan`, bouton `Importer Master`.
  - **Navigation basse fixe (64 px + `env(safe-area-inset-bottom)`)** : 3 onglets dans la zone du pouce (`Comptoir` · `Bassin` · `Miroir`).
  - **KPIs du Bassin en grille `2×2`** (jamais 4 colonnes serrées sur mobile) afin qu'aucun libellé ni chiffre ne soit tronqué.
  - **Registre du jour en cartes empilées** sur mobile (jamais de tableau HTML à 9 colonnes sur 430 px).
  - **Boutons et steppers tactiles** d'une hauteur minimale de `44px` (`touch-min`) avec espacement ≥ `8px` entre cibles voisines.

## Elevation & Depth

```yaml
elevation:
  none: "none"
  card: "0 1px 2px rgba(31, 36, 33, 0.05), 0 4px 12px rgba(31, 36, 33, 0.03)"
  sheet: "0 -8px 28px rgba(31, 36, 33, 0.12)"
  well: "inset 0 2px 6px rgba(31, 36, 33, 0.18)"
```

- Hiérarchie sobre par contraste de surfaces (`background` → `surface` + bordure `1px solid #DDD5C6`) et ombres quasi imperceptibles.
- Les **godets de pigments** du Miroir utilisent `elevation.well` pour évoquer de vrais godets de porcelaine creusés.

## Shapes

```yaml
rounded:
  sm: "8px"
  md: "14px"
  lg: "20px"
  pill: "9999px"
```

- Cartes principales en `rounded.lg` (`20px`), contrôles/steppers et alertes en `rounded.md` (`14px`), pastilles de groupes, badges `XTRA`/`TP`/`BU` et godets en `rounded.pill`.

## Motion & Micro-interaction

```yaml
motion:
  fast: "140ms cubic-bezier(0.22, 1, 0.36, 1)"
  normal: "240ms cubic-bezier(0.22, 1, 0.36, 1)"
  calm: "480ms cubic-bezier(0.25, 0.8, 0.25, 1)"
  pond-fps-cap: "30"
```

- Animations exclusivement sur `transform` et `opacity` (zéro reflow), respect strict de `prefers-reduced-motion`.
- **Bassin vivant :** mouvement organique lent plafonné à `30 FPS` avec pause automatique lorsque l'onglet est masqué (`document.hidden`).
- **Miroir Émotionnel :** halo aquarelle progressif sous le doigt (`touch-action: none`, `-webkit-touch-callout: none`) pour exprimer l'intensité sans déclencher de menu iOS.
- **Charnière post-facturation :** glissement discret d'un ruban de 4 s en bas d'écran qui s'évanouit seul sans bloquer le prochain client.

## Voice & Content Strategy
- **Français québécois professionnel et sobre** (vocabulaire exact du comptoir EPLV : *Tarif groupe (TG)*, *Tarif préférentiel (TP)*, *Facture aveugle*, *Billet unique (BU)*, *Demande de facturation*, *Preuve de paiement*, *Compostage*, *Master*).
- **Zéro émoji** dans toute l'application : remplacer les émojis par des icônes vectorielles fines (`stroke-width: 1.6`) et des pastilles pigmentaires.
- **Ton non-jugeant :** aucun message culpabilisant sur le chronomètre ou le Miroir Émotionnel. Les écarts et synthèses restent factuels, calmes et utiles.

## Components

```yaml
components:
  button-primary:
    backgroundColor: "{colors.primary}"
    textColor: "{colors.text-on-primary}"
    rounded: "{rounded.md}"
    height: "48px"
    padding: "0 20px"
  button-primary-hover:
    backgroundColor: "{colors.primary-hover}"
    textColor: "{colors.text-on-primary}"
  button-secondary:
    backgroundColor: "{colors.surface-muted}"
    textColor: "{colors.text-primary}"
    rounded: "{rounded.md}"
    height: "44px"
    padding: "0 16px"
  card-surface:
    backgroundColor: "{colors.surface}"
    textColor: "{colors.text-primary}"
    rounded: "{rounded.lg}"
    padding: "16px"
  badge-alert:
    backgroundColor: "{colors.status-alert-bg}"
    textColor: "{colors.status-alert}"
    rounded: "{rounded.pill}"
    padding: "4px 10px"
  badge-warn:
    backgroundColor: "{colors.status-warn-bg}"
    textColor: "{colors.status-warn}"
    rounded: "{rounded.pill}"
    padding: "4px 10px"
  badge-ok:
    backgroundColor: "{colors.status-ok-bg}"
    textColor: "{colors.status-ok}"
    rounded: "{rounded.pill}"
    padding: "4px 10px"
  stepper-control:
    backgroundColor: "{colors.surface}"
    textColor: "{colors.text-primary}"
    rounded: "{rounded.md}"
    height: "48px"
  pigment-well:
    backgroundColor: "{colors.surface}"
    textColor: "{colors.text-primary}"
    rounded: "{rounded.pill}"
    size: "56px"
```

- **Carte Galaxy (sortie du calculateur) :** présente les lignes dans l'ordre exact de saisie dans Galaxy (`Payants + BU` → `Gratuités fonctionnelles` → `Gratuités groupe en cascade ajustable` → `Alertes XTRA / TP / Facturable / # commande` → `Micro-rappel 2 copies & signatures`).
- **Témoin chronomètre :** masqué par défaut ; lorsqu'activé en réglage, s'affiche en pastille neutre (`surface-muted` + `text-secondary`, jamais rouge) avec bouton Pause.

## Do's and Don'ts
- **DO :** garder un contraste ≥ 4.5:1 sur chaque badge, ligne Galaxy et étiquette de pigment ; utiliser `tabular-nums` partout ; tester chaque écran sur `430×932` avant desktop.
- **DO :** afficher explicitement les champs incertains d'OCR en `status-warn-bg` pour validation humaine en 1 tap — jamais de devinette silencieuse.
- **DON'T :** utiliser d'émojis, de dégradés flashy, de tableaux multi-colonnes horizontaux sur mobile, ou de petits `<input type="number">` avec flèches natives microscopiques.
- **DON'T :** afficher de montant en dollars comme vérité comptable (Galaxy fait foi) ni de chronomètre rouge/anxiogène au comptoir.
