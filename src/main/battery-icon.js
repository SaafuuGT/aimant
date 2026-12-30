'use strict';
/**
 * L'icône de batterie près de l'horloge : le chiffre posé sur la barre des tâches, sans fond, et
 * dessous une jauge aux couleurs d'Aimant (bleu, rouge quand c'est bas). Dessinée au pixel près
 * à la taille que Windows affiche, pour rester nette.
 */
const DIGITS = require('../assets/digits.json');

const SOUTH = [88, 162, 255];
const NORTH = [255, 97, 85];
const LIGHT = [245, 247, 250];
const DARK = [27, 32, 41];

/** Taille dessinée : celle de Windows (16 px × échelle), ou la plus proche au-dessus. */
const sizeFor = (scale) => Object.keys(DIGITS).map(Number).find((s) => s >= Math.round(16 * scale)) || 64;

/** Pixels RGBA. `percent` : null si aucun appareil n'est allumé. `dark` : barre des tâches sombre. */
function draw({ percent, size, dark = true, low = false }) {
  const px = Buffer.alloc(size * size * 4);
  const put = (x, y, [r, g, b], a) => { if (x < 0 || y < 0 || x >= size || y >= size || !a) return; const i = (y * size + x) * 4; px[i] = r; px[i + 1] = g; px[i + 2] = b; px[i + 3] = Math.max(px[i + 3], a); };
  const ink = low ? (dark ? [255, 138, 128] : [196, 43, 28]) : dark ? LIGHT : DARK;
  const f = DIGITS[size];
  const text = percent === null ? '' : String(percent);
  const three = text.length > 2;
  const step = three ? f.w3 : f.w2;
  const x0 = Math.round((size - step * text.length) / 2);
  [...text].forEach((ch, n) => {
    const mask = Buffer.from(f[three ? 'three' : 'two'][+ch], 'base64');
    const w = mask.length / f.h;
    for (let y = 0; y < f.h; y++) for (let x = 0; x < w; x++) put(x0 + n * step + x, y, ink, mask[y * w + x]);
  });
  if (!text) { // rien d'allumé : un simple tiret
    const y = Math.round(f.h / 2);
    for (let x = Math.round(size * 0.3); x < size * 0.7; x++) for (let k = 0; k < Math.max(2, size >> 3); k++) put(x, y + k, ink, 150);
  }
  const bar = Math.max(3, Math.round(size * 0.19));
  const full = percent === null ? 0 : percent === 0 ? 0 : Math.max(1, Math.round((size * percent) / 100));
  for (let y = size - bar; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const corner = (x === 0 || x === size - 1) && (y === size - bar || y === size - 1);
      if (x < full) put(x, y, low ? NORTH : SOUTH, corner ? 110 : 255); else put(x, y, dark ? [255, 255, 255] : [0, 0, 0], corner ? 25 : 70);
    }
  }
  return px;
}

/** Même image au format d'Electron : BGRA, couleurs déjà multipliées par la transparence. */
function toBitmap(rgba) {
  const out = Buffer.alloc(rgba.length);
  for (let i = 0; i < rgba.length; i += 4) {
    const a = rgba[i + 3];
    out[i] = Math.round((rgba[i + 2] * a) / 255); out[i + 1] = Math.round((rgba[i + 1] * a) / 255); out[i + 2] = Math.round((rgba[i] * a) / 255); out[i + 3] = a;
  }
  return out;
}

const WIDTH = 350;
const GAP = 8;

/** Place de la fenêtre : collée à l'icône, toujours entière dans la zone utile de l'écran. */
function place(icon, area, height) {
  const h = Math.min(height, area.height - 2 * GAP);
  const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
  const x = clamp(Math.round(icon.x + icon.width / 2 - WIDTH / 2), area.x + GAP, area.x + area.width - WIDTH - GAP);
  const below = icon.y < area.y + area.height / 2; // barre des tâches en haut
  const y = below ? Math.max(area.y + GAP, icon.y + icon.height > area.y ? icon.y + icon.height + GAP : 0) : Math.min(icon.y - h - GAP, area.y + area.height - h - GAP);
  return { x, y: clamp(y, area.y + GAP, area.y + area.height - h - GAP), width: WIDTH, height: h };
}

module.exports = { draw, toBitmap, sizeFor, place, WIDTH };
