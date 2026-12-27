'use strict';
/**
 * Arbiter Studio Polar 75 PRO (371C:A001).
 *
 * Trames de 64 octets, sans numéro de rapport :
 *   [0, commande | type, état, taille, données…, contrôle]
 * La somme des 64 octets vaut 85. Une table (course, touches) part et revient en
 * entier, par paquets de 29 touches : [numéro | total << 4, a, b, a, b…].
 * Format lu dans l'app web du fabricant (app.arbiterstudio.com) et recoupé avec
 * https://github.com/OpenMouse-Project/keyboard-protocol. Chaque écriture est relue.
 *
 * Même interface que la classe Keyboard de protocol.js.
 */
const { KeyboardError } = require('./protocol');

const VID = 0x371c;
const PIDS = [0xa001];
const USAGE_PAGE = 0xff02;
const USAGE = 1;
const PROFILES = 3;
const PER_PACKET = 29;
const MAP_KEYS = 81;
/**
 * Le plan du fabricant finit par une case vide. Selon le micrologiciel, elle est envoyée ou non :
 * un vrai Polar 75 PRO donne 81 courses, alors que l'app web en attend 82. Elle est toujours
 * la dernière, donc la position des vraies touches ne change pas.
 */
const TRAVEL_SIZES = [81, 82];
const MAP_SIZES = [162, 164];

const CMD = {
  SET_TRAVEL: 0, GET_TRAVEL: 1, GET_VERSION: 2, GET_SERIAL: 13, SET_LIGHT: 24, GET_LIGHT: 25,
  SET_KEYS: 26, GET_KEYS: 27, SET_PROFILE: 38, SET_USER: 52, GET_USER: 53,
};
const LONG = 0x40;
const STATUS = { 2: 'erreur interne', 3: 'fonction absente', 6: 'données refusées', 9: 'mémoire pleine', 10: 'mise à jour en cours' };
/** Le fabricant n'a pas de bouton « sans Rapid Trigger » : le couper remet 1,0 mm. */
const RT_OFF = 10;
const FN = 61441;
const SUPER_TAP = 62265;
const OPAQUE = 2 ** 32;

/** Codes de touches Windows (ceux du clavier) → codes HID (ceux de l'interface). */
const VK = {
  27: 41, 8: 42, 9: 43, 32: 44, 13: 40, 20: 57, 48: 39, 189: 45, 187: 46, 219: 47, 221: 48, 220: 49, 186: 51, 222: 52, 192: 53, 188: 54, 190: 55,
  191: 56, 226: 100, 42: 70, 145: 71, 19: 72, 45: 73, 36: 74, 33: 75, 46: 76, 35: 77, 34: 78, 39: 79, 37: 80, 40: 81, 38: 82, 144: 83,
  111: 84, 106: 85, 109: 86, 107: 87, 96: 98, 110: 99, 93: 101, 162: 224, 160: 225, 164: 226, 91: 227, 163: 228, 161: 229, 165: 230, 92: 231,
  176: 4277, 177: 4278, 178: 4279, 179: 4301, 173: 4322, 175: 4329, 174: 4330, 245: FN, 249: SUPER_TAP,
};
for (let i = 0; i < 26; i++) VK[65 + i] = 4 + i;
for (let i = 0; i < 9; i++) VK[49 + i] = 30 + i;
for (let i = 0; i < 9; i++) VK[97 + i] = 89 + i;
for (let i = 0; i < 12; i++) { VK[112 + i] = 58 + i; VK[124 + i] = 104 + i; }
const TO_VK = new Map(Object.entries(VK).map(([vk, code]) => [code, +vk]));

/** Les 81 touches, dans l'ordre du clavier : [code Windows, x, y, largeur]. */
const KEYS = (() => {
  const row = (y, x, items) => items.map(([vk, w = 1]) => { const k = [vk, x, y, w]; x += w; return k; });
  const plain = (...list) => list.map((v) => [v]);
  return [
    ...row(0, 0, [[27]]), ...row(0, 1.25, plain(112, 113, 114, 115)), ...row(0, 5.5, plain(116, 117, 118, 119)), ...row(0, 9.75, plain(120, 121, 122, 123)),
    ...row(1, 0, [...plain(192, 49, 50, 51, 52, 53, 54, 55, 56, 57, 48, 189, 187), [8, 2]]),
    ...row(2, 0, [[9, 1.5], ...plain(81, 87, 69, 82, 84, 89, 85, 73, 79, 80, 219, 221), [220, 1.5]]),
    ...row(3, 0, [[20, 1.75], ...plain(65, 83, 68, 70, 71, 72, 74, 75, 76, 186, 222), [13, 2.25]]),
    ...row(4, 0, [[160, 2.25], ...plain(90, 88, 67, 86, 66, 78, 77, 188, 190, 191), [161, 1.75], [38]]),
    ...row(5, 0, [[162, 1.25], [91, 1.25], [164, 1.25], [32, 6.25], ...plain(165, 245, 163, 37, 40, 39)]),
    [34, 15, 4, 1], [33, 15, 3, 1], [46, 15, 2, 1], [36, 15, 1, 1],
  ];
})();
/** Couche Fn d'usine, là où elle diffère de la couche normale. */
const FN_FACTORY = { 120: 177, 121: 179, 122: 176, 123: 42, 192: 45, 160: 249, 165: 242, 36: 35 };

const EFFECTS = [
  [1, 'Couleur fixe', 'Static color'], [0, 'Cycle de couleurs', 'Color cycle'], [2, 'Vague de couleurs', 'Color wave'], [3, 'Respiration', 'Breath'],
  [4, 'Serpent', 'Snake'], [5, 'Magnétique', 'Magnetic'], [6, 'Moulin', 'Pinwheel'], [7, 'Surf', 'Surf'], [8, 'Vague vers l’extérieur', 'Outward wave'],
  [9, 'Laser', 'Laser'], [10, 'Surf croisé', 'Cross surf'], [11, 'Circulation', 'Traffic'], [12, 'Ondulation', 'Ripple'], [13, 'Fiesta', 'Fiesta'],
  [14, 'Ondulations au hasard', 'Random ripple'], [15, 'Cœur', 'Love'],
];
/** Effets qui suivent la couleur choisie. */
const COLORED = [1, 3, 5, 9, 12];

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const chunks = (a, n) => Array.from({ length: Math.ceil(a.length / n) }, (_, i) => a.slice(i * n, i * n + n));

function checksum(frame) {
  let sum = 0;
  for (let i = 0; i < 63; i++) sum += frame[i];
  return (85 - sum) & 0xff;
}

function encode(cmd, data = []) {
  if (data.length > 59) throw new Error('trame trop longue');
  const f = Buffer.alloc(64);
  const long = cmd === CMD.SET_TRAVEL || cmd === CMD.GET_TRAVEL || cmd === CMD.SET_KEYS || cmd === CMD.GET_KEYS;
  f[1] = cmd | (long ? LONG : 0);
  f[3] = data.length;
  Buffer.from(data).copy(f, 4);
  f[63] = checksum(f);
  return f;
}

/** Code Windows + paramètre → code de l'interface. `own` : touche de la couche normale d'usine. */
function decodeKey(vk, param, layer, own) {
  if (layer === 1 && vk === own && !param) return 1;
  if (!vk && !param) return 0;
  return !param && VK[vk] ? VK[vk] : OPAQUE + vk * 256 + param;
}

function encodeKey(code, layer, own) {
  if (layer === 1 && code === 1) return [own, 0];
  if (code === 0) return [0, 0];
  if (code === 0xf001) return [245, 0];
  if (code === 50) return [220, 0]; // « * » d'un AZERTY : même touche que « \ »
  if (code >= OPAQUE) return [(code - OPAQUE) >> 8, (code - OPAQUE) & 255];
  if (TO_VK.has(code)) return [TO_VK.get(code), 0];
  throw new KeyboardError('type', 'Ce clavier ne propose pas cette fonction.');
}

/** `transport` : { write(Buffer64), onReport(fn), close() } */
class ArbiterKeyboard {
  /** `start` : profil à retrouver au branchement (le clavier ne sait pas dire lequel est actif). */
  constructor(transport, { start = 0, onProfile = () => {}, timeout = 500, tries = 3 } = {}) {
    this.t = transport;
    this.start = clamp(start, 0, PROFILES - 1);
    this.timeout = timeout;
    this.tries = tries;
    this.waiting = null;
    this.trace = []; // dernières réponses, pour le diagnostic (sans le numéro de série)
    transport.onReport((r) => {
      if ((r[1] & 0x3f) !== CMD.GET_SERIAL) {
        this.trace.push(Buffer.from(r).toString('hex').replace(/(00)+$/, ''));
        if (this.trace.length > 16) this.trace.shift();
      }
      // Profil changé depuis le clavier (Fn + Alt + 1, 2 ou 3).
      if (r[0] === 4 && r[1] === 0xc9) { if (r[3] < PROFILES) onProfile(r[3]); return; }
      this.waiting?.(r);
    });
  }

  close() { return this.t.close(); }

  async request(cmd, data = []) {
    if (this.cancelled?.()) throw new KeyboardError('cancelled', 'Lecture interrompue.');
    const frame = encode(cmd, data);
    for (let n = 0; n < this.tries; n++) {
      const reply = this.#listen(cmd, data);
      try { await this.t.write(frame); } catch (e) { this.waiting = null; reply.catch(() => {}); throw e; }
      const d = await reply;
      if (d === 'busy') { await sleep(80); continue; }
      if (d) return d;
    }
    throw new KeyboardError('timeout', `Le clavier ne répond pas (commande ${cmd}).`);
  }

  #listen(cmd, data) {
    return new Promise((resolve, reject) => {
      const end = (fn, v) => { clearTimeout(timer); this.waiting = null; fn(v); };
      const timer = setTimeout(() => end(resolve, null), this.timeout);
      this.waiting = (r) => {
        if (r.length !== 64 || r[0] !== 0 || (r[1] & 0x3f) !== cmd) return;
        // L'app du fabricant ne vérifie pas le contrôle de cette réponse-là.
        if (cmd !== CMD.GET_USER && r[63] !== checksum(r)) return;
        if (r[2] === 1) return end(resolve, 'busy');
        if (r[2] !== 0) return end(reject, new KeyboardError('status', `Le clavier a refusé : ${STATUS[r[2]] || `état ${r[2]}`}.`));
        const size = r[3] === 0xff ? 0 : Math.min(r[3], 59);
        const d = Buffer.from(r.subarray(4, 4 + size));
        if ((cmd === CMD.GET_TRAVEL || cmd === CMD.GET_KEYS) && d[0] !== data[0]) return; // autre paquet
        end(resolve, d);
      };
    });
  }

  /** Lit une table entière : [[a, b], …]. Une taille inattendue bloque tout, y compris l'écriture. */
  async readTable(cmd, sizes) {
    const total = Math.ceil(Math.max(...sizes) / PER_PACKET);
    const out = [];
    const got = [];
    for (let i = 0; i < total; i++) {
      const d = await this.request(cmd, [i | (total << 4)]);
      const n = Math.floor((d.length - 1) / 2);
      for (let j = 0; j < n; j++) out.push([d[1 + 2 * j], d[2 + 2 * j]]);
      got.push(n);
    }
    // Un paquet incomplet au milieu décalerait toutes les touches suivantes.
    if (!sizes.includes(out.length) || got.slice(0, -1).some((n) => n !== PER_PACKET)) {
      throw new KeyboardError('layout', `Table ${cmd} inattendue : ${got.join(' + ')} touches.`);
    }
    return out;
  }

  async writeTable(cmd, table) {
    const parts = chunks(table, PER_PACKET);
    for (let i = 0; i < parts.length; i++) await this.request(cmd, [i | (parts.length << 4), ...parts[i].flat()]);
  }

  // ---- lecture ----------------------------------------------------------

  async readState(pid) {
    const v = await this.request(CMD.GET_VERSION);
    const sn = await this.request(CMD.GET_SERIAL);
    const hex = (b) => (b ?? 0).toString(16).padStart(2, '0');
    await this.selectProfile(this.start);
    const s = {
      family: 'arbiter', pid, model: 'Polar 75 PRO',
      info: { serial: `PL${sn.subarray(1).toString('hex') || '75PRO'}`, firmware: `V${hex(v[7])}${hex(v[0])}`, protocol: ['Arbiter'], name: 'Polar 75 PRO' },
      range: { step: 100, min: 100, max: 3800 }, profile: this.start, rate: null, os: null,
    };
    return { ...s, ...(await this.readProfile(s)) };
  }

  async readProfile() {
    const travel = await this.readTable(CMD.GET_TRAVEL, TRAVEL_SIZES);
    const map = await this.readTable(CMD.GET_KEYS, MAP_SIZES);
    const same = KEYS.filter(([vk], pos) => map[pos][0] === vk).length;
    if (same < MAP_KEYS / 2) throw new KeyboardError('layout', `Ordre des touches inattendu (${same} sur ${MAP_KEYS}).`);
    const keys = KEYS.map(([vk, x, y, w], pos) => ({
      code: vk === 245 ? 1 : VK[vk], pos, row: y, col: Math.round(x), at: { x, y, w, h: 1 }, rgb: [0, 0, 0],
      make: travel[pos][0], brk: travel[pos][1], raw: {},
    }));
    const p = { keys };
    this.#readMap(p, map);
    return { ...p, light: await this.readLight(), pair: await this.readPair(), global: this.globalOf(keys) };
  }

  #readMap(s, map) {
    for (const k of s.keys) {
      const own = KEYS[k.pos][0];
      const v = decodeKey(...map[k.pos], 0, own);
      k.raw = { 0: k.code === 1 && v === FN ? 0xf001 : v, 1: decodeKey(...map[map.length / 2 + k.pos], 1, own) };
    }
  }

  globalOf(keys) {
    const count = new Map();
    for (const k of keys) count.set(k.make, (count.get(k.make) || 0) + 1);
    return { act: [...count].sort((a, b) => b[1] - a[1])[0][0] * 100, deadPress: 0, deadRelease: 0 };
  }

  async readLight() {
    const d = await this.request(CMD.GET_LIGHT);
    if (d.length < 26) throw new KeyboardError('layout', `Réponse d’éclairage illisible (${d.length} octets).`);
    this.lightTail = [...d.subarray(26)];
    return {
      on: d[0] > 0, mode: d[1], brightness: Math.min(d[2], 9), speed: 3 - Math.min(d[3], 3), index: Math.min(d[4], 6), forward: true, sleep: 0,
      colors: Array.from({ length: 7 }, (_, i) => [...d.subarray(5 + 3 * i, 8 + 3 * i)]),
    };
  }

  /** Super Tap : les deux touches opposées, ou null. Les claviers récents ajoutent deux octets devant. */
  async readPair() {
    const d = await this.request(CMD.GET_USER);
    this.user = [...d];
    const at = d.length >= 8 ? 4 : 2; // position de l'interrupteur ; les deux touches suivent, deux octets plus loin
    if (d.length < 6 || !d[at] || !KEYS[d[at + 2]] || !KEYS[d[at + 3]]) return null;
    return [d[at + 2], d[at + 3]];
  }

  // ---- écriture : relue après envoi --------------------------------------

  /** changes : Map position → { make, brk }. Part de la table du clavier, jamais d'une copie. */
  async writeTravel(s, changes) {
    if (!changes.size) return;
    const table = await this.readTable(CMD.GET_TRAVEL, TRAVEL_SIZES);
    for (const [pos, c] of changes) table[pos] = [c.make ?? table[pos][0], c.brk ?? table[pos][1]];
    await this.writeTable(CMD.SET_TRAVEL, table);
    const now = await this.readTable(CMD.GET_TRAVEL, TRAVEL_SIZES);
    for (const k of s.keys) [k.make, k.brk] = now[k.pos];
    s.global = this.globalOf(s.keys);
    if (now.some((v, i) => v.join() !== table[i].join())) throw new KeyboardError('kept', "Le clavier n'a pas gardé toutes les valeurs envoyées.");
  }

  /** patch : { mode, act, rtPress, rtRelease }. Une seule distance sert à l'appui et au relâchement. */
  setTravel(s, codes, patch) {
    const tenths = (um, max) => clamp(Math.round(um / 100), 1, max);
    const rt = patch.rtRelease ?? patch.rtPress;
    const changes = new Map();
    for (const k of s.keys.filter((x) => codes.includes(x.code))) {
      const c = {};
      if (patch.act !== undefined) c.make = tenths(patch.act, 38);
      if (patch.mode !== undefined && patch.mode !== 'rapid') c.brk = RT_OFF;
      else if (rt !== undefined) c.brk = tenths(rt, 24);
      else if (patch.mode === 'rapid' && k.brk === RT_OFF) c.brk = 3;
      changes.set(k.pos, c);
    }
    return this.writeTravel(s, changes);
  }

  setGlobal(s, patch) { return patch.act === undefined ? Promise.resolve() : this.setTravel(s, s.keys.map((k) => k.code), { act: patch.act }); }

  /** values : [[touche, couche (0 = normale, 1 = Fn), fonction]] */
  async writeValues(s, values) {
    const table = await this.readTable(CMD.GET_KEYS, MAP_SIZES);
    for (const [code, layer, value] of values) {
      const k = s.keys.find((x) => x.code === code);
      if (!k || layer > 1) throw new KeyboardError('key', 'Touche ou couche inconnue.');
      table[(layer * table.length) / 2 + k.pos] = encodeKey(value, layer, KEYS[k.pos][0]);
    }
    await this.writeTable(CMD.SET_KEYS, table);
    const now = await this.readTable(CMD.GET_KEYS, MAP_SIZES);
    this.#readMap(s, now);
    if (now.some((v, i) => v.join() !== table[i].join())) throw new KeyboardError('kept', "Le clavier n'a pas gardé toutes les valeurs envoyées.");
  }

  factoryValue(code, layer) {
    const key = KEYS.find(([vk]) => (vk === 245 ? 1 : VK[vk]) === code);
    if (!key) return null;
    if (layer === 0) return code === 1 ? 0xf001 : code;
    return decodeKey(FN_FACTORY[key[0]] ?? key[0], 0, 1, key[0]);
  }

  async setLight(s, patch) {
    const l = { ...s.light, ...patch };
    const data = [
      l.on ? 1 : 0, l.mode, clamp(l.brightness, 0, 9), 3 - clamp(l.speed, 0, 3), clamp(l.index, 0, 6), ...l.colors.flat(),
    ];
    if (!EFFECTS.some(([id]) => id === l.mode) || data.length !== 26) throw new KeyboardError('type', 'Ce clavier ne propose pas cet effet.');
    await this.request(CMD.SET_LIGHT, [...data, ...this.lightTail]);
    s.light = await this.readLight();
    const same = ['on', 'mode', 'brightness', 'speed', 'index'].every((f) => s.light[f] === l[f]) && s.light.colors.join() === l.colors.join();
    if (!same) throw new KeyboardError('kept', "Le clavier n'a pas gardé l'éclairage.");
  }

  async writePair(s, pair) {
    const [a, b] = pair || (await this.readPair()) || [KEYS.findIndex(([vk]) => vk === 65), KEYS.findIndex(([vk]) => vk === 68)];
    if (this.user.length < 6) throw new KeyboardError('type', 'Ce clavier ne propose pas cette fonction.');
    const head = [1, pair ? 1 : 0, 0, a, b];
    await this.request(CMD.SET_USER, this.user.length >= 8 ? [this.user[0], this.user[1], this.user[2], ...head, ...this.user.slice(8)] : [0, ...head]);
    s.pair = await this.readPair();
    if (String(s.pair) !== String(pair)) throw new KeyboardError('kept', "Le clavier n'a pas gardé ce réglage.");
  }

  /** Une seule paire par profil : une nouvelle remplace l'ancienne. */
  setAdv(s, code, a) {
    if (a.type !== 'socd') return Promise.reject(new KeyboardError('type', 'Ce clavier ne propose pas cette fonction.'));
    const pair = a.keys.map((c) => s.keys.find((k) => k.code === c)?.pos);
    if (pair[0] === pair[1] || pair.includes(undefined)) return Promise.reject(new KeyboardError('socd', 'Choisis deux touches différentes.'));
    return this.writePair(s, pair);
  }

  clearAdv(s) { return this.writePair(s, null); }

  async selectProfile(n) {
    if (!(n >= 0 && n < PROFILES)) throw new KeyboardError('profile', 'Ce clavier a trois profils.');
    await this.request(CMD.SET_PROFILE, [n]);
  }

  async save() {} // le clavier enregistre de lui-même

  async restore(s, saved) {
    const file = () => new KeyboardError('file', 'Cette sauvegarde vient d’un autre clavier.');
    if (saved.family !== 'arbiter' || saved.keys.length !== s.keys.length) throw file();
    const byte = (v) => Number.isInteger(v) && v >= 0 && v <= 255;
    const travel = new Map();
    const values = [];
    for (const old of saved.keys) {
      const now = s.keys.find((k) => k.code === old.code);
      if (!now || !byte(old.make) || !byte(old.brk) || !old.raw) throw file();
      if (old.make !== now.make || old.brk !== now.brk) travel.set(now.pos, { make: old.make, brk: old.brk });
      for (const layer of [0, 1]) if (old.raw[layer] !== now.raw[layer]) values.push([old.code, layer, old.raw[layer]]);
    }
    await this.writeTravel(s, travel);
    if (values.length) await this.writeValues(s, values);
    await this.setLight(s, saved.light);
    if (String(saved.pair ?? null) !== String(s.pair)) await this.writePair(s, saved.pair ?? null);
  }

  view(s) {
    const pair = s.pair && s.pair.map((pos) => s.keys.find((k) => k.pos === pos).code);
    return {
      pid: s.pid, model: s.model, info: s.info, range: s.range, profile: s.profile, rate: null, os: null, global: s.global, light: s.light,
      keys: s.keys.map((k) => ({
        code: k.code, row: k.row, col: k.col, at: k.at, rgb: k.rgb, layers: [k.raw[0], k.raw[1], 0, 0],
        mode: k.brk === RT_OFF ? 'single' : 'rapid', act: k.make * 100, rtPress: k.brk * 100, rtRelease: k.brk * 100, deadPress: 0, deadRelease: 0,
        adv: pair?.includes(k.code) ? { type: 'socd', keys: pair, mode: 0 } : null,
      })),
      caps: {
        layers: 2, profiles: PROFILES, noGlobal: true, noDeadTop: true, noDeadBottom: true, oneRt: 2400, noCalibrate: true, noFactory: true,
        noSleep: true, noReverse: true, noMouse: true, noLive: true, adv: ['socd'], socdLast: true, untried: true,
        effects: EFFECTS, fixedMode: 1, colored: COLORED, brightMax: 9, speedMax: 3,
      },
    };
  }

  #none() { return Promise.reject(new KeyboardError('type', 'Ce clavier ne propose pas ce réglage.')); }
  paint() { return this.#none(); }
  setOs() { return this.#none(); }
  setRate() { return this.#none(); }
  calibrate() { return this.#none(); }
  factoryReset() { return this.#none(); }
  async readTravel() { return null; }
}

module.exports = { ArbiterKeyboard, encode, checksum, decodeKey, encodeKey, KEYS, VK, FN_FACTORY, CMD, VID, PIDS, USAGE_PAGE, USAGE, PROFILES, MAP_KEYS };
