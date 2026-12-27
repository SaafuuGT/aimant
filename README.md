# Aimant

Application Windows non officielle pour régler un clavier magnétique RK C61 (pression, Rapid Trigger, couleurs, touches, profils par jeu).
Sans lien avec Royal Kludge ni SparkLink.

    npm install
    npm run demo   # clavier simulé
    npm start      # vrai clavier
    npm test
    npm run dist   # crée dist/Aimant-Installation.exe

- `src/main/protocol.js` : trames USB. Vérifiées contre le paquet npm officiel `@sparklinkplayjoy/protocol-keyboard` (MIT).
- `src/main/service.js` : connexion, file d'attente, sauvegardes.
- `src/main/foreground.js` : programme au premier plan (nom du .exe seulement).
- `src/renderer/` : interface, sans dépendance.

Le projet https://github.com/outtee15/rk-driver-unofficial (testé par son auteur sur un RK C84) a servi à recouper le comportement du clavier. Aucun de ses fichiers n'est repris.
Police : Archivo (SIL Open Font License).

Réglages et sauvegardes : `%APPDATA%\Aimant`.
