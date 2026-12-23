# Design system HomerClips

Noir profond, surfaces discrètes, un seul accent : le jaune. Les valeurs vivent dans `:root` au début de `src/renderer/styles.css`. Ne jamais écrire une couleur de marque en dur dans une page.

## Couleurs

| Variable | Valeur | Usage |
|---|---|---|
| `--bg` | `#080808` | Fond de l'application |
| `--bg-2` | `#101010` | Barre latérale, panneaux d'outils |
| `--card` | `#171717` | Cartes, survol dans la navigation |
| `--menu` | `#1D1D1D` | Menus, champs, boutons secondaires, élément actif |
| `--line` | `#292929` | Bordures |
| `--yellow` | `#FFD400` | Action principale, sélection, progression, état actif |
| `--yellow-2` | `#F5C400` | Jaune secondaire |
| `--yellow-hover` | `#FFE34D` | Survol d'un élément jaune |
| `--text` / `--muted` | `#FFFFFF` / `#A0A0A0` | Texte principal / secondaire |
| `--red` / `--green` | `#EF4444` / `#22C55E` | Erreur et enregistrement / succès et activité |

**Règle du jaune** : un seul bouton jaune par zone. Le texte posé sur du jaune est toujours `#080808`. Pas de grand aplat jaune, sauf la bande du Replay, qui représente une donnée réelle.

**États** : vert = fonctionne maintenant, jaune = prêt ou en cours, gris = inactif ou non disponible, rouge = erreur ou enregistrement. Un état a toujours un texte, jamais la couleur seule.

## Typographie

Archivo variable, embarquée (aucun chargement en ligne). Titres légèrement élargis (`font-stretch` 106 à 110 %), texte courant à 14 px, secondaire à 13 px. Chiffres à largeur fixe partout, pour que les durées ne bougent pas.

## Espacements et formes

Échelle : 4, 8, 12, 16, 24, 32, 48 px (`--s1` à `--s7`). Rayons : 6 px (petits éléments), 8 px (boutons, miniatures), 12 px (cartes, menus, modales). Ombre réservée à ce qui flotte : menus, modales, notifications.

## Mouvement

120 ms pour un survol, 200 ms pour une apparition, courbe `--ease`. Uniquement `transform` et `opacity` pour les animations continues. Le réglage Windows « réduire les animations » est respecté.

## Composants (`src/renderer/components/ui.tsx`)

| Composant | Rôle |
|---|---|
| `.btn`, `.btn.primary`, `.btn.danger`, `.icon-btn` | Boutons |
| `Switch`, `Select`, `Slider`, `Segmented`, `Hotkey` | Réglages |
| `Field` | Ligne « titre, explication, contrôle » |
| `Menu`, `Modal`, `Toasts` | Éléments flottants, utilisables au clavier |
| `Status`, `Bar`, `Empty` | État, progression, page vide |
| `ClipCard`, `Player` (`clips.tsx`) | Vidéo en grille ou en liste, lecteur |

### Qualité, sources et pistes

- **Cartes de qualité** (`.presets`) : une bordure jaune et une coche pour le choix actif, jamais un fond jaune.
- **Sources audio** (`.sound-row`) : case, icône, nom, volume. Une source non cochée passe en gris, son volume reste réglable.
- **Pistes de l'éditeur** (`.small-sound`) : 24 px de haut, une par source. Une piste coupée tombe à 30 % d'opacité.

### Viseur (`.xh-*`)

Tuiles de 104 px de haut sur fond gris-bleu neutre, dessin à taille réelle. Le choix actif a une bordure jaune et une coche. Les couleurs des viseurs sont du contenu, elles ne font pas partie de la palette de l'interface.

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
