# Aimant

**by saafuu**

Application Windows pour régler un clavier magnétique : pression touche par touche, Rapid Trigger, couleurs, touches et profils par jeu. Sans compte, sans pub, en français et en anglais.

### [Télécharger Aimant pour Windows](https://github.com/SaafuuGT/aimant/releases/latest/download/Aimant-Installation.exe)

Windows affiche un avertissement au premier lancement, car l'installeur n'est pas signé : « Informations complémentaires », puis « Exécuter quand même ». Ensuite, Aimant se met à jour tout seul.

## Claviers

| Clavier | Ce qui se règle | État |
| --- | --- | --- |
| Royal Kludge C61 et claviers SparkLink | tout | essayé sur un C61 français |
| MonsGeek magnétiques, Akko et marques sur puce RY5088 | pression, Rapid Trigger, couleurs, touches, profils | lecture essayée sur un FUN60 MAX, le reste sur clavier simulé |
| Arbiter Studio Polar 75 PRO | pression, Rapid Trigger, couleurs, touches, Super Tap, 3 profils | pas encore essayé sur un vrai clavier |
| Keychron, ATK, MCHOSE, AULA, SteelSeries (certains modèles) | pression, Rapid Trigger | pas encore essayé |

**MonsGeek reconnus**, branchés en USB : FUN60 (MAX, PRO, Ultra, TMR, ISO, JP), FUN68 et FUN68 ISO, FUN75, FUN87 HE, M1 V5 HE et TMR, M2 V5, M3 V5, Shine68, Verve68 et Verve68T. Pas pris en charge : les modèles sans interrupteurs magnétiques (M1W, M3W, M5W, M7W…), le M1W HE et le MG75S HE, dont la puce est différente.

À la première lecture, Aimant garde une copie de chaque profil : « Profils », puis « Revenir à la première sauvegarde ». Chaque réglage envoyé est relu.

Ferme le site de réglage du fabricant avant d'utiliser Aimant : les deux se gênent.

Un problème, ou un clavier essayé avec succès ? [Ouvre une issue](https://github.com/SaafuuGT/aimant/issues) avec le modèle et l'identifiant USB.

## Développer

```
npm install
npm run demo         # C61 simulé
npm run demo:polar   # Polar 75 PRO simulé
npm run demo:monsgeek   # MonsGeek FUN60 MAX simulé
npm start            # vrai clavier
npm test
npm run dist         # dist/Aimant-Installation.exe
```

Chaque push sur `main` lance les tests, fabrique l'installeur et publie une version. Les Aimant installés la reçoivent dans les 4 heures ou à leur prochain démarrage. Si un test échoue, rien n'est publié. Pour passer de 1.4 à 1.5, change `version` dans `package.json`.

| Fichier | Rôle |
| --- | --- |
| `src/main/service.js` | connexion, file d'attente, profils, sauvegardes |
| `src/main/protocol.js` | claviers SparkLink |
| `src/main/royuan.js` | claviers RongYuan |
| `src/main/arbiter.js` | Polar 75 PRO |
| `src/main/brands.js` | autres marques |
| `src/main/updater.js` | mises à jour |
| `src/renderer/` | interface |

## Licence

[AGPL-3.0-or-later](LICENSE). Projet non officiel, sans lien avec les fabricants des claviers.

Aimant s'appuie sur [@openmouse/keyboard-protocol](https://github.com/OpenMouse-Project/keyboard-protocol) (AGPL), [monsgeek-akko-linux](https://github.com/echtzeit-solutions/monsgeek-akko-linux) (GPL-3.0), [@sparklinkplayjoy/protocol-keyboard](https://www.npmjs.com/package/@sparklinkplayjoy/protocol-keyboard) (MIT) et la police [Archivo](https://github.com/Omnibus-Type/Archivo) (OFL).
