# Développement

## Préparer le projet

Il faut Windows 10 ou 11 (64 bits) et Node.js 26.

1. `npm ci`
2. Télécharger FFmpeg 9.1, compilation « release full » de [gyan.dev](https://www.gyan.dev/ffmpeg/builds/), puis placer `ffmpeg.exe`, `ffprobe.exe` et `LICENSE` dans `vendor/ffmpeg/`.
3. `npm run native` compile le programme de capture du son dans `vendor/audio/`.
4. `npm run dev`

FFmpeg n'est pas dans le dépôt : ses fichiers dépassent la limite de 100 Mo de GitHub.

## Commandes

| Commande | Effet |
|---|---|
| `npm run dev` | Lance l'application en développement |
| `npm test` | Tests des règles (détection, Replay, analyse, export, viseurs) |
| `npm run typecheck` | Vérifie les types |
| `npm run brand` | Régénère le logo et les icônes |
| `npm run native` | Compile la capture du son avec le compilateur C# inclus dans Windows |
| `npm run dist` | Crée l'installateur dans `release/` |

La variable `HOMERCLIPS_DATA` place les réglages et les vidéos dans un autre dossier, utile pour les tests.

## Dossiers

| Dossier | Contenu |
|---|---|
| `src/main` | Détection des jeux, capture, bibliothèque, mises à jour |
| `src/renderer` | Interface, overlay et viseur |
| `src/shared` | Types et règles communes |
| `src/preload` | Passerelle entre les deux |
| `native` | Capture du son par application (C#) |
| `brand` | Logo et icônes |
| `tests` | Tests, faux jeu et mesure image/son |

L'apparence est décrite dans [DESIGN-SYSTEM.md](DESIGN-SYSTEM.md).

## Fonctionnement

- **Détection** (`src/main/games.ts`, `game-rules.ts`) : les fenêtres visibles sont comparées toutes les 1,5 s aux jeux Steam, Epic, Riot, GOG, Xbox, à la liste de jeux de Windows, à une liste de jeux connus et aux fichiers des moteurs Unity et Unreal. Lecture seule : aucun accès à la mémoire du jeu, aucune injection.
- **Capture** (`engine.ts`) : un seul FFmpeg filme la fenêtre du jeu et écrit des morceaux d'une seconde. Un Replay assemble les derniers, un enregistrement les garde tous. Rien n'est encodé deux fois.
- **Son** (`native/AudioTap.cs`, `audio-hub.ts`, `audio-mixer.ts`) : un petit programme Windows capte le son de chaque application séparément, la page cachée `audio.ts` capte le micro. Le mixeur cale tout sur l'horloge ; la piste 1 contient le mix complet, les suivantes une source chacune. `tests/av-sync.mjs` mesure l'écart image/son.
- **Image et son dans FFmpeg** : `PICTURE_SHIFT_MS` (`segments.ts`) évite que FFmpeg fige l'image en attendant le son. Ne pas le réduire sans mesurer la fluidité : une marge de 120 ms répétait jusqu’à 3 images sur 4 en 144 images/s. Le son de la fin d’un clip se trouve donc dans le morceau suivant (`soundAfter`).
- **Images de Windows** : `CAPTURE_LIMIT` demande toutes les images de l’écran, puis FFmpeg garde le bon nombre. Une limite proche de la fréquence de l’écran en fait perdre.
- **Couleurs** : NVENC convertit en BT.601, le fichier doit l’annoncer (`colors`).
- **Longs enregistrements** : `.replay/recording.json` note ce qui est filmé. Après un arrêt brutal, les morceaux sont assemblés au lancement suivant.
- **Viseur** (`shared/crosshair.ts`, `main/crosshair.ts`) : modèles, dessin SVG et petite fenêtre centrée sur le jeu. Elle n'existe que si le viseur est activé ; rien n'est écrit dans le jeu.
- **Overlay** (`overlay.ts`) : fenêtre traversée par la souris et exclue des captures. Elle joue aussi le son de confirmation, généré sans fichier.
- **Bibliothèque, exports, analyse** : `library.ts`, `jobs.ts`, `analysis.ts`.

## Mises à jour

`updater.ts` lit les versions publiées dans les Releases du dépôt GitHub indiqué par `publish` dans `electron-builder.yml`. Avec `publish: null`, l'application ne cherche rien.

Publier une version :

1. Augmenter `version` dans `package.json`, puis `npm run dist`.
2. Créer une Release GitHub publique, avec un tag `v` suivi de la version (`v1.4.0`).
3. Y joindre trois fichiers de `release/` : `HomerClips-Setup-<version>.exe`, son `.blockmap` et `latest.yml`. Sans `latest.yml`, la mise à jour n'est pas vue.

Le dépôt doit être public : l'application le lit sans compte. L'installateur n'est pas signé, seul son SHA-512 est vérifié ; protéger le compte GitHub par la double authentification.
