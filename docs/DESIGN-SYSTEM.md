# Design system HomerClips

Un banc de montage de nuit : interface calme, la couleur vient des vidéos. Un seul accent, le jaune. Les valeurs vivent dans `:root` au début de `src/renderer/styles.css`. Ne jamais écrire une couleur de marque en dur dans une page.

**Structure** : un cadre noir (menu et barre du haut) autour d'un seul panneau plus clair, arrondi, qui contient la page.

**Signature** : les deux poignées de découpe du logo. Elles tiennent la bande du Replay et le segment choisi dans l'éditeur, nulle part ailleurs.

## Couleurs

| Variable | Valeur | Usage |
|---|---|---|
| `--bg` | `#080808` | Cadre : menu, barre du haut |
| `--panel` | `#111112` | Panneau de la page |
| `--bg-2` | `#0C0C0D` | Creux : bande du Replay, listes, montage |
| `--card` | `#19191B` | Cartes, recherche |
| `--menu` | `#242427` | Boutons, champs, menus, élément actif |
| `--line` / `--line-2` | blanc à 7 % / 14 % | Filets / contour des éléments flottants |
| `--yellow` | `#FFD400` | Action principale, sélection, progression |
| `--yellow-soft` | jaune à 10 % | Fond d'un choix actif |
| `--text` / `--muted` | `#F4F4F5` / `#A3A3A9` | Texte principal / secondaire |
| `--red` / `--green` | `#EF4444` / `#35C56F` | Erreur et enregistrement / activité |

**Règle du jaune** : un seul bouton jaune par zone, jamais de grand aplat. Le texte posé sur du jaune est toujours `#080808`. Un choix dans un groupe (`Segmented`) est gris clair, pas jaune. Une mesure sans action, comme l'espace disque, est grise (`<Bar calm>`).

**Profondeur** : par les niveaux de gris et un filet, pas par des ombres.

**États** : vert = fonctionne maintenant, jaune = prêt ou en cours, gris = inactif ou non disponible, rouge = erreur ou enregistrement. Un état a toujours un texte, jamais la couleur seule.

## Typographie

Archivo variable, embarquée (aucun chargement en ligne). Titre de page 28 px, titre de l'accueil 38 px, sections 18 px, texte 14 px, secondaire 13 px. Graisses de 400 à 600. Titres légèrement élargis (`font-stretch` 104 à 112 %). Chiffres à largeur fixe partout.

## Espacements et formes

Échelle : 4, 8, 12, 16, 24, 32, 48 px (`--s1` à `--s7`). Rayons : 6 à 8 px (petits éléments), 10 px (boutons, champs), 14 px (miniatures, menus), 16 px (cartes, panneau), 20 px (fenêtres). Ombre réservée à ce qui flotte : menus, fenêtres, notifications.

## Mouvement

140 ms pour un survol, 220 à 320 ms pour une apparition, courbe `--ease`. Uniquement `transform` et `opacity` pour les animations continues. Le réglage Windows « réduire les animations » est respecté.

## Composants (`src/renderer/components/ui.tsx`)

| Composant | Rôle |
|---|---|
| `.btn`, `.btn.primary`, `.btn.danger`, `.icon-btn` | Boutons |
| `Switch`, `Select`, `Slider`, `Segmented`, `Hotkey` | Réglages |
| `Field` | Ligne « titre, explication, contrôle » |
| `Menu`, `Modal`, `Toasts` | Éléments flottants, utilisables au clavier |
| `Status`, `Bar`, `Empty` | État, progression, page vide |
| `ClipCard`, `Player` (`clips.tsx`) | Vidéo en grille ou en liste, lecteur |

### Accueil (`.hero`)

L'image du dernier clip se fond dans la carte, le texte reste sur la partie calme. Sans clip, la carte est unie. Les réglages rapides sont en bas, sur une seule ligne.

### Listes de choix

`Select` utilise la liste native personnalisable de Chromium (`appearance: base-select`). Le texte affiché est dessiné par-dessus pour se terminer par des points s'il est trop long.

### Qualité, sources et pistes

- **Cartes de qualité** (`.presets`) : contour jaune, fond `--yellow-soft` et coche pour le choix actif.
- **Sources audio** (`.sound-row`) : case, icône, nom, volume. Une source non cochée passe en gris, son volume reste réglable.
- **Pistes de l'éditeur** (`.small-sound`) : 24 px de haut, une par source. Une piste coupée tombe à 30 % d'opacité.

### Viseur (`.xh-*`)

Tuiles de 104 px de haut sur fond gris neutre, dessin à taille réelle. Le choix actif a une bordure jaune et une coche. Les couleurs des viseurs sont du contenu, elles ne font pas partie de la palette de l'interface.

### Overlay en jeu (`overlay.css`)

Carte de 384 × 84 px dans le coin choisi. Entrée 320 ms, les deux barres du logo se referment sur le triangle (360 ms), puis la miniature du clip se dévoile. Le trait jaune du bas indique le temps restant (3,6 s). Trait rouge pour une erreur ou un enregistrement. Avec « réduire les animations » dans Windows, la carte apparaît sans mouvement.

## Logo (`brand/`)

Un H : deux poignées de découpe reliées par un triangle de lecture.

| Fichier | Usage |
|---|---|
| `logo.svg` | Logo principal, fond noir |
| `logo-on-yellow.svg` | Fond jaune |
| `symbol.svg` | Version compacte |
| `logo-mono-*.svg`, `symbol-mono-*.svg` | Monochrome |
| `app-icon.svg`, `app-icon-512.png`, `icon.ico` | Icône de l'application |
| `favicon.svg`, `favicon-32.png` | Petites tailles |

Marge minimale autour du logo : la largeur d'un montant du H. Pas de contour, d'ombre ni de dégradé. Tout se régénère avec `npm run brand`.

## Textes

Phrases courtes, vouvoiement, verbe d'action sur les boutons. Une erreur dit ce qui s'est passé et quoi faire. Une fonction absente est marquée « Non disponible » avec la raison.
