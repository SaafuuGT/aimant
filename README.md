# Aimant

**by saafuu**

Application Windows pour régler son clavier magnétique, sa souris et sa manette. Clavier : pression touche par touche, Rapid Trigger, couleurs, touches et profils par jeu. Souris : DPI, polling rate, boutons, macros, lumières, veille et batterie. Manette : batterie, extinction automatique, gâchettes PS5 et profils de la DualSense Edge. Sans compte, sans pub, en français et en anglais.

### [Télécharger Aimant pour Windows](https://github.com/SaafuuGT/aimant/releases/latest/download/Aimant-Installation.exe)

Windows affiche un avertissement au premier lancement, car l'installeur n'est pas signé : « Informations complémentaires », puis « Exécuter quand même ». Ensuite, Aimant se met à jour tout seul.

## Claviers

| Clavier | Ce qui se règle | État |
| --- | --- | --- |
| Royal Kludge C61 et claviers SparkLink | tout | essayé sur un C61 français |
| MonsGeek magnétiques, Akko et marques sur puce RY5088 | pression, Rapid Trigger, couleurs, touches, profils | lecture essayée sur un FUN60 MAX, le reste sur clavier simulé |
| Arbiter Studio Polar 75 PRO | pression, Rapid Trigger, couleurs, touches, Super Tap, 3 profils. Il n'envoie pas la profondeur : le direct montre le déclenchement, pas les millimètres | lecture essayée sur un vrai clavier |
| Keychron, ATK, MCHOSE, AULA, SteelSeries (certains modèles) | pression, Rapid Trigger | pas encore essayé |

**MonsGeek reconnus**, branchés en USB : FUN60 (MAX, PRO, Ultra, TMR, ISO, JP), FUN68 et FUN68 ISO, FUN75, FUN87 HE, M1 V5 HE et TMR, M2 V5, M3 V5, Shine68, Verve68 et Verve68T. Pas pris en charge : les modèles sans interrupteurs magnétiques (M1W, M3W, M5W, M7W…), le M1W HE et le MG75S HE, dont la puce est différente.

## Souris

Aimant montre seulement ce que ta souris sait faire :

- DPI : quatre profils, ou plus si la souris en a plus
- polling rate, ripple control, angle snapping, motion sync, hauteur de décrochage, anti-rebond
- Rapid Trigger des clics, sur les souris à clics magnétiques
- boutons et macros, lumières, mise en veille, extinction des LED
- batterie, aussi visible près de l'horloge

Marques reconnues, selon les modèles : Logitech, Razer, ATK, VGN, VXE, Pulsar, SteelSeries, Corsair, Glorious, Lamzu, WLmouse, Attack Shark, Endgame Gear et d'autres. **Aucune n'a encore été essayée sur une vraie souris** : les essais se font sur des souris simulées.

Aimant ne pose aucune question à la souris pendant que tu t'en sers. Pour les récepteurs Attack Shark, il écoute seulement, sauf sur les modèles vérifiés : les interroger provoque des à-coups.

Un appareil te pose problème, ou un autre logiciel s'en occupe ? Décoche-le dans « Réglages » : Aimant ne l'ouvrira plus.

Ferme G HUB, Synapse ou le logiciel du fabricant avant de régler la souris. Certains jeux en ligne interdisent les macros.

## Manettes

- DualSense et DualSense Edge : batterie, extinction automatique en Bluetooth, gâchettes adaptatives (résistance, cran), puissance des vibrations
- DualSense Edge, en USB : nom des profils, course des gâchettes et sensibilité des sticks, enregistrés dans la manette
- DualShock 4 : batterie, extinction automatique
- Xbox : niveau de batterie

**Steam continue de marcher normalement.** Aimant ouvre la manette en partage, ne crée pas de manette virtuelle et ne touche ni aux touches, ni aux lumières. Il n'ouvre jamais les appareils Valve. Il n'écrit à la manette que si tu règles quelque chose.

Les manettes n'ont encore été essayées que sur des modèles simulés. Avant la première modification d'un profil Edge, Aimant garde une copie : « Remettre d'origine ».

## Batteries

Une icône près de l'horloge montre l'appareil le plus bas. Un clic ouvre la liste : casques, écouteurs, enceintes, souris, manettes. Tu peux la trier (plus basse d'abord, par nom, ou à la main en glissant), masquer des appareils, connecter ou déconnecter un appareil Bluetooth d'un clic droit (il reste appairé) et choisir à quel niveau être prévenu.

Pour le Bluetooth, Aimant lit le niveau que Windows connaît déjà, sans contacter l'appareil. Si Windows n'affiche pas de pourcentage dans ses Paramètres, Aimant ne peut pas le montrer non plus.

## Bon à savoir

À la première lecture, Aimant garde une copie de chaque profil du clavier : « Profils », puis « Revenir à la première sauvegarde ». Chaque réglage envoyé est relu.

Ferme le site de réglage du fabricant avant d'utiliser Aimant : les deux se gênent.

Un problème, ou un appareil essayé avec succès ? [Ouvre une issue](https://github.com/SaafuuGT/aimant/issues) avec le modèle et le texte de « Copier le diagnostic ».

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
| `src/main/mouse.js`, `mouse-view.js` | souris : connexion, réglages |
| `src/main/pads.js`, `dualsense.js`, `winpads.js` | manettes |
| `src/main/batteries.js`, `btbattery.js` | toutes les batteries, lecture du Bluetooth par Windows |
| `src/main/btlink.js` | connecter et déconnecter un appareil Bluetooth |
| `src/main/battery-window.js`, `battery-icon.js` | icône près de l'horloge et petite fenêtre |
| `src/main/hidgroup.js` | regroupe les morceaux d'une même souris sous Windows |
| `src/main/usb.js` | liste des appareils branchés, sans les ouvrir |
| `src/main/updater.js` | mises à jour |
| `src/renderer/` | interface |

## Licence

[AGPL-3.0-or-later](LICENSE). Projet non officiel, sans lien avec les fabricants des claviers, des souris et des manettes.

Le protocole des manettes a été recoupé entre [dualsensectl](https://github.com/nowrep/dualsensectl), [DS4Windows](https://github.com/schmaldeo/DS4Windows), [dualsense-tester](https://github.com/daidr/dualsense-tester), [DSEdge-Studio](https://github.com/samaBR85/DSEdge-Studio) et [dualsense-edge-profile-web-application](https://github.com/steffalon/dualsense-edge-profile-web-application).

Aimant s'appuie sur [@openmouse/protocol](https://www.npmjs.com/package/@openmouse/protocol) et [@openmouse/keyboard-protocol](https://github.com/OpenMouse-Project/keyboard-protocol) (AGPL), [monsgeek-akko-linux](https://github.com/echtzeit-solutions/monsgeek-akko-linux) (GPL-3.0), [@sparklinkplayjoy/protocol-keyboard](https://www.npmjs.com/package/@sparklinkplayjoy/protocol-keyboard) (MIT) et la police [Archivo](https://github.com/Omnibus-Type/Archivo) (OFL).
