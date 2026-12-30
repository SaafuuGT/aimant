'use strict';
/**
 * Dessine les chiffres de l'icône de batterie à chaque taille d'icône de Windows.
 * À relancer seulement si le dessin change : npx electron tools/digits.js
 */
const { app, BrowserWindow } = require('electron');
const fs = require('node:fs');
const path = require('node:path');
const SIZES = [16, 20, 24, 28, 32, 40, 48, 64];
const root = path.join(__dirname, '..');
app.whenReady().then(async () => {
  const w = new BrowserWindow({ show: false, webPreferences: { offscreen: true } });
  await w.loadFile(path.join(root, 'src/renderer/index.html')).catch(() => {});
  const out = await w.webContents.executeJavaScript(`(async () => {
    const sizes = ${JSON.stringify(SIZES)};
    await document.fonts.load('700 20px Archivo');
    const c = document.createElement('canvas'); const g = c.getContext('2d', { willReadFrequently: true });
    const mask = (ch, w, h, px, stretch, weight) => {
      c.width = w; c.height = h;
      g.font = weight + ' ' + px + 'px Archivo'; g.fontStretch = stretch; g.fontVariantNumeric = 'tabular-nums'; g.fillStyle = '#fff'; g.textAlign = 'center'; g.textBaseline = 'alphabetic';
      const m = g.measureText(ch);
      g.save(); g.translate(w / 2, h); g.scale(Math.min(1, w / (m.actualBoundingBoxLeft + m.actualBoundingBoxRight)), h / 1); g.scale(1, 1 / h);
      g.fillText(ch, 0, 0); g.restore();
      const d = g.getImageData(0, 0, w, h).data; let s = '';
      for (let i = 3; i < d.length; i += 4) s += String.fromCharCode(d[i]);
      return btoa(s);
    };
    // Hauteur exacte d'un chiffre pour 1 px de police
    g.font = '700 200px Archivo'; const cap = g.measureText('0').actualBoundingBoxAscent / 200;
    const res = {};
    for (const s of sizes) {
      const h = Math.round(s * 0.69), px = h / cap;
      const w2 = Math.floor(s / 2), w3 = Math.floor(s / 3);
      res[s] = { h, w2, w3, two: [], three: [] };
      for (let n = 0; n < 10; n++) { res[s].two.push(mask(String(n), w2 - (s >= 24 ? 1 : 0), h, px, 'semi-condensed', 700)); res[s].three.push(mask(String(n), w3, h, px, 'extra-condensed', 700)); }
    }
    return res;
  })()`);
  fs.writeFileSync(path.join(root, 'src/assets/digits.json'), JSON.stringify(out));
  console.log('ok', fs.statSync(path.join(root, 'src/assets/digits.json')).size);
  app.exit(0);
});
