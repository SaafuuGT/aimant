'use strict';
/**
 * Claviers magnétiques « RongYuan » : MonsGeek, Akko et marques sur la même puce.
 *
 * Commandes en « feature report » de 64 octets : [commande, paramètres…], avec un
 * contrôle à l'octet 7 (8 pour l'éclairage). Les touches sont repérées par leur
 * position dans la matrice (colonne × 6 + rangée).
 * Format documenté par https://github.com/echtzeit-solutions/monsgeek-akko-linux
 * et vérifié en lecture sur un MonsGeek FUN60 MAX (micrologiciel 0x306).
 *
 * Les puces RongYuan plus anciennes (YC…) ont d'autres commandes : leurs modèles
 * ne sont pas dans la table, donc l'application ne leur écrit jamais rien.
 *
 * Même interface que la classe Keyboard de protocol.js, pour que le service et
 * l'interface n'aient rien à savoir de la marque.
 */
const DB = require('./data/royuan.json');
const { KeyboardError, LIGHT_CUSTOM } = require('./protocol');

const VIDS = DB.vids;
const USAGE_PAGE = 0xffff;
const USAGE_CONFIG = 2;
const USAGE_EVENTS = 1;

const CMD = {
  SET_RATE: 0x03, SET_PROFILE: 0x04, SET_LED: 0x07, SET_KEYMATRIX: 0x0a, SET_USERPIC: 0x0c, SET_FN: 0x10,
  SET_REPORTING: 0x1b, SET_MAGNETISM: 0x65, GET_OPTIONS: 0x89,
  GET_RATE: 0x83, GET_PROFILE: 0x84, GET_LED: 0x87, GET_KEYMATRIX: 0x8a, GET_USERPIC: 0x8c, GET_VERSION: 0x8f,
  GET_FN: 0x90, GET_MAGNETISM: 0xe5, GET_FEATURES: 0xe6,
};
/** Tables de réglages par touche. 1 (point de relâchement) n'est jamais modifié. */
const MAG = { PRESS: 0, RT_PRESS: 2, RT_RELEASE: 3, DEAD_BOTTOM: 6, MODE: 7 };
const RAPID = 0x80;
const POSITIONS = 126;
const FN = 61441; // code « Fn » de l'interface
const USER_PICTURE = 13;
const STATIC = 1;
/**
 * Octet d'option : chez MonsGeek et Akko, 7 = arc-en-ciel et 8 = la couleur choisie ; c'est l'inverse
 * sur les autres marques (3e champ de la table). En dessous de 7, une couleur prédéfinie du clavier.
 */
const colorOptions = (model) => (model[2] ? { rainbow: 8, own: 7 } : { rainbow: 7, own: 8 });

/** Codes multimédia de l'interface → codes HID « consumer ». */
const MEDIA = {
  4207: 0x6f, 4208: 0x70, 4277: 0xb5, 4278: 0xb6, 4279: 0xb7, 4301: 0xcd, 4322: 0xe2, 4329: 0xe9, 4330: 0xea,
  4483: 0x183, 4490: 0x18a, 4498: 0x192, 4500: 0x194, 4641: 0x221, 4643: 0x196,
};
const MEDIA_CODE = new Map(Object.entries(MEDIA).map(([code, usage]) => [usage, +code]));
/** Une fonction que l'interface ne sait pas nommer est gardée telle quelle, au-dessus de 2³². */
const OPAQUE = 2 ** 32;

const EFFECTS = [
  [1, 'Couleur fixe', 'Static color'], [13, 'Touche par touche', 'Per key'], [2, 'Respiration', 'Breathing'], [3, 'Néon', 'Neon'],
  [4, 'Vague', 'Wave'], [5, 'Ondulation', 'Ripple'], [6, 'Gouttes de pluie', 'Raindrop'], [7, 'Serpent', 'Snake'], [8, 'Réactif', 'Reactive'],
  [9, 'Convergence', 'Converge'], [10, 'Sinusoïde', 'Sine wave'], [11, 'Kaléidoscope', 'Kaleidoscope'], [12, 'Vague en lignes', 'Line wave'],
  [14, 'Laser', 'Laser'], [15, 'Vague circulaire', 'Circle wave'], [16, 'Arc-en-ciel', 'Rainbow'], [17, 'Pluie', 'Rain down'],
  [18, 'Météores', 'Meteor'], [19, 'Réactif bref', 'Reactive fade'], [23, 'Train', 'Train'], [24, 'Feux d’artifice', 'Fireworks'],
];

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));

function encode(cmd, data = [], checksumAt = 7) {
  if (data.length > 63) throw new Error('trame trop longue');
  const b = Buffer.alloc(65); // numéro de rapport 0, puis 64 octets
  b[1] = cmd;
  Buffer.from(data).copy(b, 2);
  if (checksumAt !== null) {
    let sum = 0;
    for (let i = 0; i < checksumAt; i++) sum += b[1 + i];
    b[1 + checksumAt] = 255 - (sum & 255);
  }
  return b;
}

/** Entrée de 4 octets d'une touche → code de l'interface. */
function decodeKey(e, fn) {
  const [type, a, b, c] = e;
  if (!type && !a && !b && !c) return fn ? 1 : 0;
  if (type === 0 && a === 0 && c === 0 && b >= 4) return b;
  if (type === 0x0a && a === 1 && !b && !c) return FN;
  if (type === 3 && a === 0 && MEDIA_CODE.has(b | (c << 8))) return MEDIA_CODE.get(b | (c << 8));
  return OPAQUE + Buffer.from(e).readUInt32BE(0);
}

function encodeKey(code, fn) {
  if (code === 0 || (fn && code === 1)) return [0, 0, 0, 0];
  if (code === FN) return [0x0a, 1, 0, 0];
  if (MEDIA[code]) return [3, 0, MEDIA[code] & 255, MEDIA[code] >> 8];
  if (code >= 4 && code <= 255) return [0, 0, code, 0];
  if (code >= OPAQUE) { const b = Buffer.alloc(4); b.writeUInt32BE(code - OPAQUE); return [...b]; }
  throw new KeyboardError('type', 'Ce clavier ne propose pas cette fonction.');
}

/**
 * Pour un modèle dont on n'a pas le plan : le plan connu qui ressemble le plus à ce que le clavier
 * annonce. Quelques touches modifiées ne changent pas le résultat. Rien d'assez proche : null.
 */
function closestMatrix(live) {
  let best = null;
  let top = 0.85;
  for (const m of DB.matrices) {
    let same = 0;
    let all = 0;
    for (let i = 0; i < POSITIONS; i++) if (m[i] || live[i]) { all++; if (m[i] === live[i]) same++; }
    if (same / all > top) { top = same / all; best = m; }
  }
  return best;
}

const modelOf = (vid, id) => DB.devices[`${vid}:${id}`];

/**
 * `transport` : { send(Buffer65), receive(): 64 octets, onEvent(fn), close() }
 */
class RoyuanKeyboard {
  constructor(transport, { vid, gap = 15, settle = 250, pace = 30 } = {}) {
    this.t = transport;
    this.vid = vid;
    this.gap = gap;
    this.settle = settle;
    this.pace = pace;
    this.depth = {};
    this.reporting = false;
    transport.onEvent?.((d) => {
      // [rapport 5, 0x1B, profondeur basse, haute, position]
      if (d[0] !== 5 || d[1] !== 0x1b || !this.keyAt) return;
      const k = this.keyAt.get(d[4]);
      if (k) this.depth[k] = (d[2] | (d[3] << 8)) * this.unit;
    });
  }

  async close() { await this.stopLive().catch(() => {}); await this.t.close(); }

  async send(cmd, data, { checksumAt = 7, wait = this.pace } = {}) {
    await this.t.send(encode(cmd, data, checksumAt));
    await sleep(wait);
  }

  /**
   * Demande et réponse. `raw` : un bloc de données, qui ne répète pas la commande ; on reconnaît
   * alors une lecture trop hâtive à ce que la demande est encore dans le tampon du clavier.
   */
  async query(cmd, data = [], raw = cmd === CMD.GET_MAGNETISM) {
    if (this.cancelled?.()) throw new KeyboardError('cancelled', 'Lecture interrompue.');
    for (let n = 0; n < 5; n++) {
      const wait = this.gap * (n + 1);
      await this.send(cmd, data, { wait });
      let d = Buffer.from(await this.t.receive());
      let late = n > 0;
      // Un bloc identique au précédent est peut-être la réponse d'avant, pas encore remplacée : on relit.
      if (raw && this.last?.equals(d)) {
        await sleep(wait);
        const again = Buffer.from(await this.t.receive());
        if (!again.equals(d)) { late = true; d = again; }
      }
      const ok = raw ? !(d[0] === cmd && data.every((v, i) => d[i + 1] === v)) : d[0] === cmd;
      if (!ok) continue;
      if (late) this.gap = Math.min(Math.round(Math.max(wait, this.gap) * 1.5), 100); // clavier plus lent que prévu : on garde son rythme, avec de la marge
      this.last = d;
      return d;
    }
    throw new KeyboardError('timeout', `Le clavier ne répond pas (commande ${cmd}).`);
  }

  async pages(cmd, count, request) {
    const out = [];
    for (let i = 0; i < count; i++) out.push(await this.query(cmd, request(i), true));
    return Buffer.concat(out);
  }

  // ---- lecture ----------------------------------------------------------

  async readState(pid) {
    const v = await this.query(CMD.GET_VERSION);
    const id = v.readUInt32LE(1);
    const version = v.readUInt16LE(7);
    const model = modelOf(this.vid, id);
    if (!model) throw new KeyboardError('unsupported', `Modèle magnétique inconnu (${id}).`);
    const f = await this.query(CMD.GET_FEATURES);
    const precision = f[1] === 0xaa ? f[2] : version >= 1280 ? 2 : version >= 768 ? 1 : 0;
    this.unit = [100, 10, 5][precision] ?? 10; // micromètres par unité du clavier
    this.matrix = DB.matrices[model[1]] || null;
    this.tried = model[0] === 'MonsGeek FUN60 MAX'; // le seul essayé sur un vrai clavier, en lecture
    this.option = colorOptions(model);
    const profile = await this.activeProfile();
    const rate = (await this.query(CMD.GET_RATE))[2];
    const s = {
      family: 'royuan', pid, model: model[0],
      info: { serial: `RY${id}`, firmware: `${version >> 8}.${String(version & 255).padStart(2, '0')}`, protocol: ['RongYuan'], name: model[0] },
      range: { step: 10, min: 100, max: 3400 },
      profile, rate: rate < 7 ? rate : null, os: null,
    };
    return { ...s, ...(await this.readProfile(s)) };
  }

  async readProfile(s) {
    const map = await this.pages(CMD.GET_KEYMATRIX, 8, (i) => [s.profile, 0xff, i, 0]);
    // La couche Fn ne dépend pas du profil mais du système (Windows ou Mac) réglé dans le clavier.
    const options = await this.query(CMD.GET_OPTIONS);
    this.sys = options[1] === 1 ? 1 : 0;
    this.fnSet = options[2] === 1 ? 1 : 0; // deux couches Fn par système ; on modifie celle qui est en service
    const fnMap = await this.readFn();
    const plain = (pos) => { const v = decodeKey(map.subarray(4 * pos, 4 * pos + 4), false); return v >= 4 && v <= 255 ? v : 0; };
    if (!this.matrix) {
      const live = Array.from({ length: POSITIONS }, (_, pos) => plain(pos));
      const near = closestMatrix(live);
      this.matrix = near ? live.map((v, pos) => near[pos] || (near.includes(v) ? 0 : v)) : live;
    }
    const keys = [];
    for (let pos = 0; pos < POSITIONS; pos++) {
      const entry = map.subarray(4 * pos, 4 * pos + 4);
      const normal = decodeKey(entry, false);
      // La table donne la touche gravée ; la touche Fn n'y est pas, on la reconnaît à sa fonction.
      const code = this.matrix[pos] || (normal === FN ? 1 : 0);
      if (!code || keys.some((k) => k.code === code)) continue;
      keys.push({
        code, pos, row: pos % 6, col: Math.floor(pos / 6), rgb: [0, 0, 0], mag: {},
        raw: { 0: code === 1 && normal === FN ? 0xf001 : normal, 1: decodeKey(fnMap.subarray(4 * pos, 4 * pos + 4), true) },
      });
    }
    if (!keys.length) throw new KeyboardError('layout', "Le clavier n'a annoncé aucune touche.");
    this.keyAt = new Map(keys.map((k) => [k.pos, k.code]));
    const p = { keys };
    await this.refreshMagnetism(p);
    await this.readRgb(p);
    return { keys, light: await this.readLight(), global: this.globalOf(keys) };
  }

  /** [système, couche Fn 1 ou 2, 0xFF, bloc] */
  readFn() { return this.pages(CMD.GET_FN, 8, (i) => [this.sys, this.fnSet, 0xff, i]); }

  async readTable(sub) {
    const wide = sub !== MAG.MODE;
    const d = await this.pages(CMD.GET_MAGNETISM, wide ? 4 : 2, (i) => [sub, 1, i]);
    return Array.from({ length: POSITIONS }, (_, i) => (wide ? d.readUInt16LE(2 * i) : d[i]));
  }

  async refreshMagnetism(s, subs = Object.values(MAG)) {
    for (const sub of subs) {
      const table = await this.readTable(sub);
      for (const k of s.keys) k.mag[sub] = table[k.pos];
    }
  }

  globalOf(keys) {
    const count = new Map();
    for (const k of keys) count.set(k.mag[MAG.PRESS], (count.get(k.mag[MAG.PRESS]) || 0) + 1);
    const [raw] = [...count].sort((a, b) => b[1] - a[1])[0];
    return { act: raw * this.unit, deadPress: 0, deadRelease: keys[0].mag[MAG.DEAD_BOTTOM] * this.unit };
  }

  async activeProfile() { return Math.min((await this.query(CMD.GET_PROFILE))[1], 3); }

  async readLight() {
    const d = await this.query(CMD.GET_LED);
    return {
      on: d[1] !== 0, forward: true, mode: d[1], speed: 4 - Math.min(d[2], 4), brightness: Math.min(d[3], 4),
      option: d[4], sleep: 0, index: 0, colors: [[d[5], d[6], d[7]]],
    };
  }

  async readPicture() {
    return (await this.pages(CMD.GET_USERPIC, 6, (i) => [0, 0xff, i])).subarray(0, POSITIONS * 3);
  }

  async readRgb(s) {
    const pic = await this.readPicture();
    for (const k of s.keys) k.rgb = [...pic.subarray(3 * k.pos, 3 * k.pos + 3)];
  }

  // ---- course en direct --------------------------------------------------

  async readTravel(s) {
    if (!this.reporting) {
      await this.send(CMD.SET_REPORTING, [1]);
      this.reporting = true;
    }
    await sleep(8); // les mesures arrivent d'elles-mêmes
    return Object.fromEntries(s.keys.map((k) => [k.code, this.depth[k.code] || 0]));
  }

  async stopLive() {
    if (!this.reporting) return;
    this.reporting = false;
    this.depth = {};
    await this.send(CMD.SET_REPORTING, [0]);
  }

  // ---- écriture : relue après envoi --------------------------------------

  /** writes : [[table, position, valeur]] */
  async writeMagnetism(s, writes) {
    if (!writes.length) return;
    for (let i = 0; i < writes.length; i++) {
      const [sub, pos, v] = writes[i];
      const last = i === writes.length - 1 || writes[i + 1][0] !== sub; // « commit » en fin de table
      const value = sub === MAG.MODE ? [v] : [v & 255, v >> 8];
      await this.send(CMD.SET_MAGNETISM, [sub, 0, pos, last ? 1 : 0, 0, 0, 0, ...value], { wait: last ? this.settle : this.pace });
    }
    await this.refreshMagnetism(s, [...new Set(writes.map((w) => w[0]))]);
    for (const [sub, pos, v] of writes) {
      if (s.keys.find((k) => k.pos === pos).mag[sub] !== v) throw new KeyboardError('kept', "Le clavier n'a pas gardé toutes les valeurs envoyées.");
    }
  }

  /** patch : { mode, act, rtPress, rtRelease, deadRelease } */
  async setTravel(s, codes, patch) {
    const keys = s.keys.filter((k) => codes.includes(k.code));
    const writes = [];
    const units = (um, min, max) => Math.round(clamp(Math.round(um / s.range.step) * s.range.step, min, max) / this.unit);
    const put = (sub, value) => { for (const k of keys) { const v = value(k); if (v !== undefined && v !== k.mag[sub]) writes.push([sub, k.pos, v]); } };
    if (patch.act !== undefined) put(MAG.PRESS, () => units(patch.act, s.range.min, s.range.max));
    const rapid = patch.mode === 'rapid';
    for (const [sub, name] of [[MAG.RT_PRESS, 'rtPress'], [MAG.RT_RELEASE, 'rtRelease']]) {
      if (patch[name] !== undefined) put(sub, () => units(patch[name], s.range.step, s.range.max));
      else if (rapid) put(sub, (k) => (k.mag[sub] ? undefined : units(300, 0, 2000)));
    }
    if (patch.deadRelease !== undefined) put(MAG.DEAD_BOTTOM, () => units(patch.deadRelease, 0, 1000));
    // Le mode change en dernier ; les autres bits (fonction avancée) sont conservés.
    if (patch.mode !== undefined) put(MAG.MODE, (k) => (rapid ? k.mag[MAG.MODE] | RAPID : k.mag[MAG.MODE] & ~RAPID));
    await this.writeMagnetism(s, writes);
    s.global = this.globalOf(s.keys);
  }

  async setGlobal(s, patch) {
    const p = {};
    if (patch.act !== undefined) p.act = patch.act;
    if (patch.deadRelease !== undefined) p.deadRelease = patch.deadRelease;
    await this.setTravel(s, s.keys.map((k) => k.code), p);
  }

  /** values : [[touche, couche (0 = normale, 1 = Fn), fonction]] */
  async writeValues(s, values) {
    const done = [];
    for (const [code, layer, value] of values) {
      const k = s.keys.find((x) => x.code === code);
      if (!k || layer > 1) throw new KeyboardError('key', 'Touche ou couche inconnue.');
      const entry = encodeKey(value === 0xf001 ? FN : value, layer === 1);
      if (layer === 0) await this.send(CMD.SET_KEYMATRIX, [s.profile, k.pos, 0, 0, 1, 0, 0, ...entry], { wait: this.settle });
      else await this.send(CMD.SET_FN, [this.sys, this.fnSet, k.pos, 0, 0, 0, 0, ...entry], { wait: this.settle });
      done.push([k, layer, entry]);
    }
    const map = await this.pages(CMD.GET_KEYMATRIX, 8, (i) => [s.profile, 0xff, i, 0]);
    const fnMap = await this.readFn();
    for (const [k, layer, entry] of done) {
      const now = (layer ? fnMap : map).subarray(4 * k.pos, 4 * k.pos + 4);
      const v = decodeKey(now, layer === 1);
      k.raw[layer] = v === FN ? 0xf001 : v;
      if (!now.equals(Buffer.from(entry))) throw new KeyboardError('kept', "Le clavier n'a pas gardé toutes les valeurs envoyées.");
    }
  }

  /** Fonction d'origine : la touche elle-même ; sur la couche Fn, on ne la connaît pas d'avance. */
  factoryValue(code, layer) {
    if (layer === 0) return code === 1 ? 0xf001 : code;
    return null;
  }

  async setLight(s, patch) {
    const l = { ...s.light, ...patch };
    let mode = 0;
    if (l.on) mode = l.mode || this.lastMode || 1;
    else if (s.light.mode) this.lastMode = s.light.mode;
    const picture = mode === USER_PICTURE;
    if (s.light.mode && s.light.mode !== USER_PICTURE && s.light.mode !== STATIC) this.lastOption = s.light.option;
    // La couleur fixe doit toujours demander la couleur choisie ; les autres effets retrouvent leur option.
    const borrowed = s.light.mode === USER_PICTURE || s.light.mode === STATIC;
    const option = picture ? 0 : patch.option ?? (mode === STATIC ? this.option.own : borrowed ? this.lastOption ?? this.option.rainbow : s.light.option);
    const color = picture ? [0, 200, 200] : l.colors[0];
    await this.send(CMD.SET_LED, [mode, 4 - clamp(l.speed, 0, 4), clamp(l.brightness, 0, 4), option, ...color], { checksumAt: 8, wait: this.settle });
    s.light = await this.readLight();
    if (s.light.mode !== mode) throw new KeyboardError('kept', "Le clavier n'a pas gardé l'éclairage.");
  }

  /** colors : [[code, [r, g, b]], …] */
  async paint(s, colors) {
    const pic = Buffer.from(await this.readPicture());
    for (const [code, rgb] of colors) {
      const k = s.keys.find((x) => x.code === code);
      if (k) Buffer.from(rgb).copy(pic, 3 * k.pos);
    }
    const pages = Math.ceil(pic.length / 56);
    for (let i = 0; i < pages; i++) {
      const part = pic.subarray(56 * i, 56 * (i + 1));
      await this.send(CMD.SET_USERPIC, [0, 0xff, i, part.length, i === pages - 1 ? 1 : 0, 0, 0, ...part]);
    }
    await sleep(this.settle);
    await this.readRgb(s);
    if (s.light.mode !== USER_PICTURE) await this.setLight(s, { on: true, mode: USER_PICTURE });
  }

  async setAdv() { throw new KeyboardError('type', 'Les fonctions avancées ne sont pas encore gérées sur ce clavier.'); }
  async clearAdv() { return this.setAdv(); }
  async setOs() { return this.setAdv(); }
  async calibrate() { return this.setAdv(); }
  async factoryReset() { return this.setAdv(); }

  async save() {} // le clavier enregistre de lui-même

  async selectProfile(n) {
    await this.send(CMD.SET_PROFILE, [n], { wait: this.settle });
    if ((await this.activeProfile()) !== n) throw new KeyboardError('profile', 'Le clavier est resté sur un autre profil.');
  }

  setRate(i) { return this.send(CMD.SET_RATE, [0, i]); }

  async restore(s, saved) {
    const file = () => new KeyboardError('file', 'Cette sauvegarde vient d’un autre clavier.');
    if (saved.info?.serial !== s.info.serial || saved.keys.length !== s.keys.length) throw file();
    const values = [];
    const writes = [];
    for (const old of saved.keys) {
      const now = s.keys.find((k) => k.code === old.code);
      if (!now) throw file();
      for (const layer of [0, 1]) if (old.raw[layer] !== now.raw[layer]) values.push([old.code, layer, old.raw[layer]]);
      for (const sub of Object.values(MAG)) {
        const v = old.mag?.[sub];
        if (Number.isInteger(v) && v >= 0 && v <= (sub === MAG.MODE ? 255 : 2000) && v !== now.mag[sub]) writes.push([sub, now.pos, v]);
      }
    }
    if (values.length) await this.writeValues(s, values);
    writes.sort((a, b) => (a[0] === MAG.MODE) - (b[0] === MAG.MODE) || a[0] - b[0]);
    await this.writeMagnetism(s, writes);
    s.global = this.globalOf(s.keys);
    if (saved.keys.some((o) => o.rgb.join() !== s.keys.find((k) => k.code === o.code).rgb.join())) await this.paint(s, saved.keys.map((k) => [k.code, k.rgb]));
    await this.setLight(s, saved.light);
  }

  /** État simplifié pour l'interface, avec ce que ce clavier sait faire. */
  view(s) {
    return {
      pid: s.pid, model: s.model, info: s.info, range: s.range, profile: s.profile, rate: s.rate, os: null,
      global: s.global, light: { ...s.light, mode: s.light.mode === USER_PICTURE ? LIGHT_CUSTOM : s.light.mode },
      keys: s.keys.map((k) => {
        const um = (sub) => k.mag[sub] * this.unit;
        return {
          code: k.code, row: k.row, col: k.col, rgb: k.rgb, layers: [k.raw[0], k.raw[1], 0, 0],
          mode: k.mag[MAG.MODE] & RAPID ? 'rapid' : 'single', act: um(MAG.PRESS), rtPress: um(MAG.RT_PRESS), rtRelease: um(MAG.RT_RELEASE),
          deadPress: 0, deadRelease: um(MAG.DEAD_BOTTOM), adv: k.mag[MAG.MODE] & 7 ? { type: 'other', id: k.mag[MAG.MODE] & 7 } : null,
        };
      }),
      caps: {
        layers: 2, noGlobal: true, noDeadTop: true, noAdv: true, noCalibrate: true, noFactory: true, noSleep: true, noReverse: true,
        oneColor: true, noMouse: true, untried: !this.tried,
        effects: EFFECTS.map(([id, fr, en]) => [id === USER_PICTURE ? LIGHT_CUSTOM : id, fr, en]),
        fixedMode: 1,
      },
    };
  }
}

/** L'interface parle du mode « 21 » pour le touche par touche. */
const fromViewLight = (patch) => (patch.mode === LIGHT_CUSTOM ? { ...patch, mode: USER_PICTURE } : patch);

module.exports = { RoyuanKeyboard, fromViewLight, encode, decodeKey, encodeKey, modelOf, closestMatrix, VIDS, USAGE_PAGE, USAGE_CONFIG, USAGE_EVENTS, CMD, MAG, DB };
