# HomerClips

Capture tes meilleurs moments de jeu sur Windows. HomerClips reconnaît le jeu que tu lances et garde les dernières secondes en mémoire : une touche, et le clip est sauvegardé.

![Accueil de HomerClips](docs/images/accueil.png)

**[Télécharger la dernière version](../../releases/latest)** · Windows 10 ou 11, 64 bits

## Ce que fait HomerClips

- **Détection automatique** des jeux Steam, Epic, Riot, GOG, Xbox et de beaucoup d'autres.
- **Instant Replay** : les 15 dernières secondes, ou jusqu'à 20 minutes.
- **Longs enregistrements** : une partie entière ou le bureau, sans limite de durée. La vidéo est récupérée si le PC s'arrête brutalement.
- **Pistes audio séparées** : jeu, micro, Discord et autres applications, réglables après coup.
- **Auto Clipping** : un clip se crée quand le son du jeu s'emballe.
- **Éditeur vidéo** : coupe, vitesse, texte, formats carré et vertical.
- **Viseur** : 48 modèles, ou le tien, dessiné case par case.
- **Overlay et son de confirmation**, absents des vidéos.

## Viseur

![Éditeur de viseur](docs/images/viseur.png)

![Modèles de viseurs](docs/images/viseurs.png)

## Qualité

De 360p à la 4K, jusqu'à 144 images par seconde, en H.264 ou H.265, avec la carte graphique ou le processeur.

![Réglages de qualité](docs/images/qualite.png)

## Installation

1. Télécharge `HomerClips-Setup` dans [la dernière version](../../releases/latest).
2. Lance le fichier. Windows peut afficher un avertissement, car l'application n'est pas signée.
3. Ensuite, HomerClips te prévient à l'ouverture quand une mise à jour existe et l'installe pour toi.

## Raccourcis

| Touche | Action |
|---|---|
| `F8` | Sauvegarder le Replay |
| `F9` | Démarrer ou arrêter l'enregistrement |
| `F7` | Activer ou couper le micro |
| `Alt+F8` | Filmer le jeu ou le bureau |
| `Alt+F7` | Afficher ou masquer le viseur |

Ils se changent dans Paramètres → Raccourcis.

## Vie privée et jeux en ligne

- Tes vidéos restent sur ton PC. HomerClips contacte seulement GitHub, pour chercher les mises à jour. Tu peux le désactiver.
- HomerClips n'écrit rien dans les jeux et ne lit pas leur mémoire.
- Certains jeux ou tournois interdisent les viseurs ajoutés : vérifie leur règlement.

## Limites actuelles

- L'overlay et le viseur ne s'affichent pas en plein écran exclusif : choisis « fenêtré sans bordure ».
- Testé sur Windows 11 avec une carte NVIDIA. AMD et Intel sont prévus, mais pas encore testés.
- Pas de cloud, de sous-titres automatiques ni de détection des éliminations.

## Pour les développeurs

Voir [docs/DEVELOPPEMENT.md](docs/DEVELOPPEMENT.md). Les logiciels tiers sont listés dans [THIRD-PARTY.md](THIRD-PARTY.md).
