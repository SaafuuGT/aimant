'use strict';
/* Noms des touches et dispositions physiques. */

const LEGENDS = (() => {
  const row = (codes, list) => Object.fromEntries(codes.map((c, i) => [c, list[i].split(' ')]));
  const digits = [30, 31, 32, 33, 34, 35, 36, 37, 38, 39];
  const qwerty = {
    ...row(digits, ['1 !', '2 @', '3 #', '4 $', '5 %', '6 ^', '7 &', '8 *', '9 (', '0 )']),
    45: ['-', '_'], 46: ['=', '+'], 47: ['[', '{'], 48: [']', '}'], 49: ['\\', '|'], 50: ['#', '~'], 51: [';', ':'], 52: ["'", '"'],
    53: ['`', '~'], 54: [',', '<'], 55: ['.', '>'], 56: ['/', '?'], 100: ['\\', '|'],
  };
  return {
    azerty: {
      ...row(digits, ['& 1', 'é 2 ~', '" 3 #', "' 4 {", '( 5 [', '- 6 |', 'è 7 `', '_ 8 \\', 'ç 9 ^', 'à 0 @']),
      45: [')', '°', ']'], 46: ['=', '+', '}'], 47: ['^', '¨'], 48: ['$', '£', '¤'], 49: ['*', 'µ'], 50: ['*', 'µ'],
      4: ['Q'], 20: ['A'], 26: ['Z'], 29: ['W'], 51: ['M'], 16: [',', '?'], 52: ['ù', '%'], 53: ['²'], 54: [';', '.'], 55: [':', '/'], 56: ['!', '§'], 100: ['<', '>'],
    },
    qwerty,
    qwertz: {
      ...row(digits, ['1 !', '2 "', '3 §', '4 $', '5 %', '6 &', '7 /', '8 (', '9 )', '0 =']),
      28: ['Z'], 29: ['Y'], 45: ['ß', '?'], 46: ['´', '`'], 47: ['Ü'], 48: ['+', '*'], 49: ['#', "'"], 50: ['#', "'"], 51: ['Ö'], 52: ['Ä'], 53: ['^', '°'],
      54: [',', ';'], 55: ['.', ':'], 56: ['-', '_'], 100: ['<', '>'],
    },
    es: {
      ...row(digits, ['1 !', '2 "', '3 ·', '4 $', '5 %', '6 &', '7 /', '8 (', '9 )', '0 =']),
      45: ["'", '?'], 46: ['¡', '¿'], 47: ['`', '^'], 48: ['+', '*'], 49: ['ç', '}'], 50: ['ç', '}'], 51: ['Ñ'], 52: ['´', '¨'], 53: ['º', 'ª'],
      54: [',', ';'], 55: ['.', ':'], 56: ['-', '_'], 100: ['<', '>'],
    },
  };
})();

/* [français, anglais] */
const NAMES = {
  0: ['Rien', 'Nothing'], 1: ['Comme la couche normale', 'Same as normal layer'],
  40: ['Entrée', 'Enter'], 41: ['Échap', 'Esc'], 42: ['Retour', 'Backspace'], 43: ['Tab', 'Tab'], 44: ['Espace', 'Space'], 57: ['Verr. maj', 'Caps Lock'],
  70: ['Impr. écran', 'Print Screen'], 71: ['Arrêt défil', 'Scroll Lock'], 72: ['Pause', 'Pause'], 73: ['Inser', 'Insert'], 74: ['Début', 'Home'], 75: ['Page préc.', 'Page Up'],
  76: ['Suppr', 'Delete'], 77: ['Fin', 'End'], 78: ['Page suiv.', 'Page Down'], 79: ['→', '→'], 80: ['←', '←'], 81: ['↓', '↓'], 82: ['↑', '↑'],
  83: ['Verr. num', 'Num Lock'], 84: ['Pavé /', 'Num /'], 85: ['Pavé *', 'Num *'], 86: ['Pavé -', 'Num -'], 87: ['Pavé +', 'Num +'], 88: ['Pavé Entrée', 'Num Enter'], 98: ['Pavé 0', 'Num 0'], 99: ['Pavé .', 'Num .'],
  101: ['Menu', 'Menu'],
  224: ['Ctrl', 'Ctrl'], 225: ['Maj', 'Shift'], 226: ['Alt', 'Alt'], 227: ['Win', 'Win'], 228: ['Ctrl droit', 'Right Ctrl'], 229: ['Maj droite', 'Right Shift'], 230: ['Alt Gr', 'Right Alt'], 231: ['Win droit', 'Right Win'],
  4207: ['Écran plus clair', 'Screen brighter'], 4208: ['Écran plus sombre', 'Screen dimmer'], 4277: ['Piste suivante', 'Next track'], 4278: ['Piste précédente', 'Previous track'],
  4279: ['Stop', 'Stop'], 4301: ['Lecture / pause', 'Play / pause'], 4322: ['Muet', 'Mute'], 4329: ['Volume +', 'Volume +'], 4330: ['Volume -', 'Volume -'],
  4483: ['Lecteur média', 'Media player'], 4490: ['E-mail', 'Email'], 4498: ['Calculatrice', 'Calculator'], 4500: ['Mon PC', 'My PC'], 4641: ['Recherche', 'Search'], 4643: ['Navigateur', 'Browser'], 4767: ['Bureau', 'Desktop'],
  29441: ['Clic gauche', 'Left click'], 29442: ['Clic droit', 'Right click'], 29443: ['Clic molette', 'Middle click'], 29444: ['Souris ←', 'Mouse ←'], 29445: ['Souris →', 'Mouse →'],
  29446: ['Souris ↑', 'Mouse ↑'], 29447: ['Souris ↓', 'Mouse ↓'], 29448: ['Molette ↑', 'Wheel ↑'], 29449: ['Molette ↓', 'Wheel ↓'],
  61441: ['Fn', 'Fn'], 61442: ['Fn2', 'Fn2'], 61443: ['Fn3', 'Fn3'], 61696: ['Réinitialiser (maintenir)', 'Reset (hold)'], 61697: ['Mode Windows', 'Windows mode'], 61698: ['Mode Mac', 'Mac mode'], 61699: ['Calibrage', 'Calibration'],
  61704: ['Profil 1 (maintenir 5 s)', 'Profile 1 (hold 5 s)'], 61705: ['Profil 2 (maintenir 5 s)', 'Profile 2 (hold 5 s)'], 61706: ['Profil 3 (maintenir 5 s)', 'Profile 3 (hold 5 s)'], 61708: ['Profil 4 (maintenir 5 s)', 'Profile 4 (hold 5 s)'], 61707: ['WASD ↔ flèches', 'WASD ↔ arrows'],
  62217: ['Bloquer Win', 'Lock Win'], 62224: ['Effet suivant', 'Next effect'], 62255: ['Effet précédent', 'Previous effect'], 62225: ["Sens de l'effet", 'Effect direction'], 62226: ['Lumière +', 'Light +'], 62227: ['Lumière -', 'Light -'],
  62228: ['Effet plus rapide', 'Effect faster'], 62229: ['Effet plus lent', 'Effect slower'], 62231: ['Lumière on/off', 'Light on/off'], 62262: ["Couleur de l'effet", 'Effect color'], 62265: ['Snap Tap', 'Snap Tap'],
};
/* Versions courtes pour les petites touches. */
const SHORT = { 61704: ['Prof. 1', 'Prof. 1'], 61705: ['Prof. 2', 'Prof. 2'], 61706: ['Prof. 3', 'Prof. 3'], 61708: ['Prof. 4', 'Prof. 4'], 42: ['Retour', 'Back'], 57: ['Verr. maj', 'Caps'], 228: ['Ctrl', 'Ctrl'], 229: ['Maj', 'Shift'], 230: ['Alt Gr', 'Alt'], 61441: ['Fn', 'Fn'], 70: ['Impr.', 'PrtSc'], 71: ['Défil', 'ScrLk'], 73: ['Inser', 'Ins'], 75: ['Pg ↑', 'PgUp'], 78: ['Pg ↓', 'PgDn'], 76: ['Suppr', 'Del'], 4301: ['Lect.', 'Play'], 4277: ['Suiv.', 'Next'], 4278: ['Préc.', 'Prev'], 4322: ['Muet', 'Mute'], 4329: ['Vol +', 'Vol +'], 4330: ['Vol -', 'Vol -'], 4483: ['Média', 'Media'], 4490: ['Mail', 'Mail'], 4498: ['Calc', 'Calc'], 4643: ['Web', 'Web'], 61696: ['Réinit.', 'Reset'], 61698: ['Mac', 'Mac'], 61697: ['Win', 'Win'], 62217: ['Bloq. Win', 'Lock'], 62224: ['Effet', 'Effect'], 62226: ['Lum. +', 'Lgt +'], 62227: ['Lum. -', 'Lgt -'], 62228: ['Vit. +', 'Spd +'], 62229: ['Vit. -', 'Spd -'], 62262: ['Coul.', 'Color'] };

const range = (a, b) => Array.from({ length: b - a + 1 }, (_, i) => a + i);
const PALETTE = [
  { id: 'letters', name: ['Lettres et chiffres', 'Letters and digits'], codes: [...range(4, 29), ...range(30, 39)] },
  { id: 'symbols', name: ['Symboles', 'Symbols'], codes: [16, 45, 46, 47, 48, 50, 51, 52, 53, 54, 55, 56, 100] },
  { id: 'system', name: ['Système et navigation', 'System and navigation'], codes: [0, 41, 43, 57, 42, 40, 44, 225, 229, 224, 228, 226, 230, 227, 101, 80, 82, 81, 79, 73, 76, 74, 77, 75, 78, 70, 71, 72, 61441, 61442, 61443] },
  { id: 'f', name: ['Fonctions F', 'F keys'], codes: [...range(58, 69), ...range(104, 114)] },
  { id: 'pad', name: ['Pavé numérique', 'Number pad'], codes: [...range(89, 97), 98, 99, 84, 85, 86, 87, 88, 83] },
  { id: 'media', name: ['Multimédia', 'Media'], codes: [4301, 4278, 4277, 4279, 4322, 4330, 4329, 4483, 4643, 4490, 4498, 4500, 4641, 4767, 4207, 4208] },
  { id: 'mouse', name: ['Souris', 'Mouse'], codes: range(29441, 29449) },
  { id: 'board', name: ['Clavier', 'Keyboard'], codes: [61704, 61705, 61706, 61708, 62231, 62224, 62255, 62225, 62226, 62227, 62228, 62229, 62262, 62217, 61707, 61697, 61698, 61699, 61696] },
];

/** Noms gravés : [principal, avec Maj, avec Alt Gr] */
function legend(code, layout) {
  const l = LEGENDS[layout] || LEGENDS.azerty;
  if (l[code]) return l[code];
  if (code >= 4 && code <= 29) return [String.fromCharCode(61 + code)];
  return null;
}

function keyName(code, lang, layout, short = false) {
  const i = lang === 'fr' ? 0 : 1;
  const l = legend(code, layout);
  if (l) return /^\d$/.test(l[1] || '') && !short ? `${l[0]} ${l[1]}` : l[0];
  if (short && SHORT[code]) return SHORT[code][i];
  if (NAMES[code]) return NAMES[code][i];
  if (code >= 58 && code <= 69) return `F${code - 57}`;
  if (code >= 104 && code <= 115) return `F${code - 91}`;
  if (code >= 89 && code <= 97) return `${i ? 'Num' : 'Pavé'} ${code - 88}`;
  // Fonctions internes du clavier dont le fabricant ne documente pas le nom.
  if (code >= 2 ** 32) return short ? '★' : i ? 'Built-in function' : 'Fonction du clavier';
  return short ? '★' : `${i ? 'Built-in function' : 'Fonction interne'} 0x${code.toString(16).toUpperCase()}`;
}

/** Claviers avec rangée F, flèches ou pavé : position de chaque code sur un clavier complet. */
function fullLayout(keys) {
  const at = new Map();
  const line = (y, x, items) => { for (const [code, w = 1] of items) { if (code !== null) at.set(code, { code, x, y, w, h: 1 }); x += w; } };
  const has = (c) => keys.some((k) => k.code === c);
  const iso = has(100);
  line(0, 0, [[41], ...[58, 59, 60, 61, 62, 63, 64, 65, 66, 67, 68, 69].map((c) => [c])]);
  line(0, 15.25, [[70], [71], [72]]);
  line(1, 0, [[53], ...[30, 31, 32, 33, 34, 35, 36, 37, 38, 39, 45, 46].map((c) => [c]), [42, 2]]);
  // Sans touche ² à gauche du 1, Échap prend sa place (65 %).
  if (!has(53) && has(30)) at.set(41, { code: 41, x: 0, y: 1, w: 1, h: 1 });
  line(2, 0, [[43, 1.5], ...[20, 26, 8, 21, 23, 28, 24, 12, 18, 19, 47, 48].map((c) => [c]), [iso ? null : 49, 1.5]]);
  line(3, 0, [[57, 1.75], ...[4, 22, 7, 9, 10, 11, 13, 14, 15, 51, 52].map((c) => [c]), ...(iso ? [[50], [null]] : [[40, 2.25]])]);
  if (iso) { if (!has(50)) at.set(49, { code: 49, x: 12.75, y: 3, w: 1, h: 1 }); at.set(40, { code: 40, x: 13.5, y: 2, w: 1.5, h: 2, iso: true }); }
  line(4, 0, [...(iso ? [[225, 1.25], [100]] : [[225, 2.25]]), ...[29, 27, 6, 25, 5, 17, 16, 54, 55, 56].map((c) => [c]), [229, 2.75]]);
  line(5, 0, [[224, 1.25], [227, 1.25], [226, 1.25], [44, 6.25], [230, 1.25], [1, 1.25], [101, 1.25], [228, 1.25]]);
  line(1, 15.25, [[73], [74], [75]]);
  line(2, 15.25, [[76], [77], [78]]);
  line(5, 15.25, [[80], [81], [79]]);
  at.set(82, { code: 82, x: 16.25, y: 4, w: 1, h: 1 });
  line(1, 18.5, [[83], [84], [85], [86]]);
  line(2, 18.5, [[95], [96], [97]]);
  line(3, 18.5, [[92], [93], [94]]);
  line(4, 18.5, [[89], [90], [91]]);
  line(5, 18.5, [[98, 2], [99]]);
  at.set(87, { code: 87, x: 21.5, y: 2, w: 1, h: 2 });
  at.set(88, { code: 88, x: 21.5, y: 4, w: 1, h: 2 });
  const out = keys.map((k) => at.get(k.code)).filter(Boolean);
  // Touches hors disposition connue : sur une rangée en dessous.
  keys.filter((k) => !at.has(k.code)).forEach((k, i) => out.push({ code: k.code, x: i % 15, y: 6 + Math.floor(i / 15), w: 1, h: 1 }));
  if (!has(58)) for (const p of out) p.y -= 1; // pas de rangée F
  return out;
}

/** Position de chaque touche, en largeurs de touche (15 × 5 sur un 60 %). */
function layoutOf(keys) {
  if (keys.length && keys.every((k) => k.at)) return keys.map((k) => ({ code: k.code, ...k.at })); // position donnée par le pilote
  if (keys.some((k) => (k.code >= 58 && k.code <= 99) && k.code !== 73)) return fullLayout(keys);
  const has = (c) => keys.some((k) => k.code === c);
  const iso = has(100);
  const out = [];
  const line = (y, items) => { let x = 0; for (const [code, w = 1] of items) { if (has(code)) out.push({ code, x, y, w, h: 1 }); x += w; } };
  line(0, [[41], ...[30, 31, 32, 33, 34, 35, 36, 37, 38, 39, 45, 46].map((c) => [c]), [42, 2]]);
  line(1, [[43, 1.5], ...[20, 26, 8, 21, 23, 28, 24, 12, 18, 19, 47, 48].map((c) => [c]), ...(iso ? [] : [[49, 1.5]])]);
  line(2, [[57, 1.75], ...[4, 22, 7, 9, 10, 11, 13, 14, 15, 51, 52].map((c) => [c]), ...(iso ? [[49]] : [[40, 2.25]])]);
  if (iso) out.push({ code: 40, x: 13.5, y: 1, w: 1.5, h: 2, iso: true });
  line(3, [...(iso ? [[225, 1.25], [100]] : [[225, 2.25]]), ...[29, 27, 6, 25, 5, 17, 16, 54, 55, 56].map((c) => [c]), [229, 2.75]]);
  // La droite de la barre d'espace change d'un modèle à l'autre : on suit l'ordre des colonnes du clavier.
  const col = (c) => keys.find((k) => k.code === c)?.col ?? 99;
  line(4, [[224, 1.25], [227, 1.25], [226, 1.25], [44, 6.25], ...[230, 101, 228, 1].sort((a, b) => col(a) - col(b)).map((c) => [c, 1.25])]);
  return out;
}

const GROUPS = {
  move: [26, 4, 22, 7],
  letters: range(4, 29).concat(51),
  digits: range(30, 39),
};
const EFFECTS = [
  ['Couleur fixe', 'Static color'], ['Vague ondulante', 'Wave ripple'], ['Marée', 'Tide'], ['Ondes lumineuses', 'Ripple light'], ['Tempête tournante', 'Rotating storm'],
  ['Arc-en-ciel', 'Lucky rainbow'], ['Arc-en-ciel brillant', 'Shining rainbow'], ['Grand éclat', 'Brilliant shine'], ['Fenêtre mobile', 'Moving window'], ['Vague changeante', 'Wave transform'],
  ['Formes changeantes', 'Shape shift'], ['Sinusoïde', 'Sine curve'], ['Nuages', 'Flowing clouds'], ['Floraison', 'Flowers bloom'], ['Mosaïque colorée', 'Colorful mosaic'], ['Pluie', 'Rain'],
  ['Rebonds', 'Leaping'], ['Traces dans la neige', 'Snow tracks'], ['Fleurs de prunier', 'Plum blossom'], ['Laser dans les nuages', 'Laser through clouds'], ["Ondulation d'eau", 'Water ripple'], ['Touche par touche', 'Per key'],
];
const RATES = [8000, 4000, 2000, 1000, 500, 250, 125];
if (typeof module !== 'undefined') module.exports = { layoutOf, keyName, legend, PALETTE, NAMES, LEGENDS };
