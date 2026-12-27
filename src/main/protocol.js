'use strict';
/**
 * Protocole USB des claviers magnétiques « SparkLink » (RK C61 et cousins).
 *
 * Une trame = un rapport HID de 64 octets :
 *   [0x5C, longueur, commande, contrôle, données…]
 * La réponse reprend la commande avec le bit 7 levé, puis un octet d'état.
 * Source : paquet npm officiel @sparklinkplayjoy/protocol-keyboard (licence MIT).
 * Toutes les distances sont en micromètres.
 */
const REPORT = 64;
const HEAD = 0x5c;
const VID = 0x1ca2;
const USAGE_PAGE = 0xffa0;
const USAGE = 1;
const MODELS = { 5641: 'RK C61', 5655: 'RK C61 (ES)', 5658: 'RK C61 (FR)' };

const CMD = {
  ORDER: 0x00, SYNC: 0x01, MATRIX: 0x12, LIGHT: 0x18, KEY: 0x23, MT: 0x24, TGL: 0x25,
  DKS: 0x26, END: 0x28, TRAVEL: 0x29, KEY_RGB: 0x2a, DEF_KEY: 0x2b, SOCD: 0x2c,
};
const ORDER = {
  PROTO: 1, SAVE: 2, CALIB_ON: 12, CALIB_OFF: 13, FACTORY: 17, IS_WIN: 33, RANGE: 37,
  NAME: 38, TO_WIN: 48, TO_MAC: 49, RATE: 80, PROFILE: 112,
};
const SLOT = {
  FN0: 0, ACT: 4, DB1: 5, DB2: 6, DB3: 7, MODE: 8, DKS1: 9, TRPS1: 13, DELAY: 19,
  RT_PRESS: 20, RT_RELEASE: 21, DEAD_PRESS: 22, DEAD_RELEASE: 23,
};
/** Valeurs lues pour chaque touche. */
const BASE_SLOTS = [0, 1, 2, 3, 4, 8, 20, 21, 22, 23];
/** Lues seulement si la touche a une fonction avancée : deux fois moins d'échanges. */
const ADV_SLOTS = [5, 6, 7, 9, 10, 11, 12, 13, 14, 15, 16, 19];
const READ_SLOTS = [...BASE_SLOTS, ...ADV_SLOTS];
const UNSET = 0xffff;
const MODES = ['global', 'single', 'rapid'];
const ADV = { dks: 1, mpt: 2, mt: 3, tgl: 4, end: 5, macro: 6, socd: 8, rs: 9 };
const ADV_NAME = Object.fromEntries(Object.entries(ADV).map(([k, v]) => [v, k]));
const PER_PACKET = 14;
const LIGHT_CUSTOM = 21;

const STATUS = {
  1: 'adresse mémoire refusée', 2: 'taille refusée', 3: 'trop de données', 4: 'valeur refusée',
  10: 'clavier occupé', 11: 'déjà enregistré', 12: 'état incorrect', 13: 'erreur de contrôle',
};

class KeyboardError extends Error {
  constructor(code, message) { super(message); this.code = code; }
}

const lo = (v) => v & 0xff;
const hi = (v) => (v >> 8) & 0xff;
const word = (d, i) => d[i] | (d[i + 1] << 8);
const chunks = (a, n) => Array.from({ length: Math.ceil(a.length / n) }, (_, i) => a.slice(i * n, i * n + n));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));

/** Le contrôle ne couvre que l'en-tête et le dernier octet utile. */
function checksum(len, cmd, last) {
  return (0x35 + HEAD + len + cmd + (len ? last : 0)) & 0xff;
}

function encode(cmd, payload) {
  if (payload.length > REPORT - 4) throw new Error('trame trop longue');
  const r = Buffer.alloc(REPORT);
  r[0] = HEAD; r[1] = payload.length; r[2] = cmd;
  r[3] = checksum(payload.length, cmd, payload[payload.length - 1]);
  Buffer.from(payload).copy(r, 4);
  return r;
}

/** Vérifie qu'une réponse correspond bien à NOTRE demande : Windows distribue
 *  chaque réponse à tous les programmes qui ont ouvert le clavier.
 *  0 = non, 1 = peut-être (des valeurs manquent), 2 = oui. */
function matches(cmd, p, d) {
  if (cmd === CMD.ORDER || cmd === CMD.MATRIX) return d[1] === p[0] ? 2 : 0;
  if (cmd === CMD.DEF_KEY) return d[1] === p[1] ? 2 : 0;
  if (cmd === CMD.KEY || cmd === CMD.KEY_RGB) {
    let blank = false;
    for (let i = 1; i + 3 < p.length; i += 4) {
      if (p[i] === 0xff) { if (d[i] !== 0xff) return 0; continue; }
      if (d[i] === 0xff || d[i] === 0) { blank = true; continue; }
      if (d[i] !== p[i]) return 0;
      if (cmd === CMD.KEY && d[i + 1] !== p[i + 1]) return 0;
    }
    return blank ? 1 : 2;
  }
  return 2;
}

/**
 * `transport` : { write(Buffer64): Promise, onReport(fn), close(): Promise }
 */
class Keyboard {
  constructor(transport, { timeout = 400, tries = 3 } = {}) {
    this.t = transport;
    this.timeout = timeout;
    this.tries = tries;
    this.waiting = null;
    transport.onReport((r) => this.waiting?.(r));
  }

  close() { return this.t.close(); }

  /** Envoie une commande et attend sa réponse. d[0] = état, puis les données. */
  async request(cmd, payload, frames = 1) {
    if (this.cancelled?.()) throw new KeyboardError('cancelled', 'Lecture interrompue.');
    const packet = encode(cmd, payload);
    for (let n = 0; n < this.tries; n++) {
      const reply = this.#listen(cmd, payload, frames);
      try { await this.t.write(packet); } catch (e) { this.waiting = null; reply.catch(() => {}); throw e; }
      const d = await reply;
      if (d === 'busy') { await sleep(60); continue; }
      if (d) return d;
    }
    throw new KeyboardError('timeout', `Le clavier ne répond pas (commande ${cmd}).`);
  }

  #listen(cmd, payload, frames) {
    return new Promise((resolve, reject) => {
      const parts = [];
      let maybe;
      const end = (fn, v) => { clearTimeout(timer); clearTimeout(maybe); this.waiting = null; fn(v); };
      const timer = setTimeout(() => end(resolve, null), this.timeout);
      this.waiting = (r) => {
        if (parts.length) {
          parts.push(r);
        } else {
          if (r[0] !== HEAD) return;
          if (r[2] === 0xff && r[5] === cmd) return end(reject, new KeyboardError('refused', `Commande ${cmd} refusée par le clavier.`));
          if (r[2] !== (cmd | 0x80)) return;
          if (r[4] === 10) return end(resolve, 'busy');
          if (r[4] !== 0) return end(reject, new KeyboardError('status', `Le clavier a refusé : ${STATUS[r[4]] || 'commande inconnue'}.`));
          const d = r.subarray(4);
          const fit = matches(cmd, payload, d);
          if (!fit) return;
          if (fit === 1) { // on laisse une chance à une réponse complète d'arriver
            clearTimeout(maybe);
            maybe = setTimeout(() => end(resolve, d), 40);
            return;
          }
          parts.push(d);
        }
        if (parts.length === frames) end(resolve, Buffer.concat(parts));
      };
    });
  }

  async order(order, arg = 0xff) {
    return (await this.request(CMD.ORDER, [order, arg, 0xff, 0xff])).subarray(2);
  }

  // ---- lecture ----------------------------------------------------------

  async info() {
    const d = await this.request(CMD.SYNC, [1, 2, 3, 4, 0xff, 0xff]);
    const text = (a, b) => [...d.subarray(a, b)].filter((c) => c >= 0x20 && c < 0x7f).map((c) => String.fromCharCode(c)).join('').trim();
    const info = { serial: text(9, 25), firmware: text(26, 36), bootloader: d[7] !== 0, protocol: [0, 0, 0], name: '' };
    if (info.bootloader) return info;
    const v = await this.order(ORDER.PROTO);
    info.protocol = [v[1] & 15, v[0] >> 4, v[0] & 15];
    const n = await this.order(ORDER.NAME);
    const end = n.indexOf(0);
    info.name = n.subarray(0, end < 0 ? undefined : end).toString('utf8').replace(/[^\x20-\x7e]/g, '').trim();
    return info;
  }

  async readState(pid) {
    const info = await this.info();
    if (info.bootloader) throw new KeyboardError('bootloader', 'Le clavier est en mode mise à jour. Débranche-le puis rebranche-le.');
    const t = await this.order(ORDER.RANGE);
    const range = { step: t[0] || 10, min: word(t, 1), max: word(t, 3) };
    if (!(range.max > range.min)) throw new KeyboardError('range', 'Le clavier annonce une course invalide.');
    const profile = await this.activeProfile();
    const rate = (await this.order(ORDER.RATE, 7))[0];
    const win = await this.order(ORDER.IS_WIN);
    const keys = [];
    for (const row of [0, 2, 4]) {
      const d = await this.request(CMD.DEF_KEY, [0, row, row + 1]);
      for (const [r, first] of [[row, 2], [row + 1, 24]]) {
        for (let col = 0; col < 21; col++) {
          const code = d[first + col];
          if (!code || code === 0xff) continue;
          const twin = keys.find((k) => k.code === code);
          // Le C61 français déclare la touche * deux fois (une seule existe).
          if (twin) { twin.also = [twin.row, twin.col]; twin.row = r; twin.col = col; } else keys.push({ code, row: r, col, raw: {}, rgb: [0, 0, 0] });
        }
      }
    }
    if (!keys.length) throw new KeyboardError('layout', "Le clavier n'a annoncé aucune touche.");
    const s = {
      pid, info, range, profile, rate: rate < 7 ? rate : null,
      os: win[0] === 0xff ? null : win[0] === 1 ? 'win' : 'mac', keys,
    };
    return { ...s, ...(await this.readProfile(s)) };
  }

  /** Tout ce qui change d'un profil à l'autre, dans des objets neufs. */
  async readProfile(s) {
    const p = {
      info: s.info, global: await this.readGlobal(), light: await this.readLight(s.info),
      keys: s.keys.map(({ code, row, col, also }) => ({ code, row, col, ...(also ? { also } : {}), raw: {}, rgb: [0, 0, 0] })),
    };
    await this.refreshKeys(p, p.keys.map((k) => k.code));
    await this.readRgb(p);
    if (p.keys.every((k) => !k.rgb.some(Boolean))) {
      // Table des couleurs vide tant que le profil n'a pas été sélectionné une fois.
      await this.order(ORDER.PROFILE, s.profile);
      await this.readRgb(p);
    }
    return { global: p.global, light: p.light, keys: p.keys };
  }

  async activeProfile() { return Math.min((await this.order(ORDER.PROFILE, 4))[0], 3); }

  async readGlobal() {
    const d = await this.request(CMD.TRAVEL, new Array(15).fill(0));
    return { act: word(d, 3), deadPress: word(d, 5), deadRelease: word(d, 7) };
  }

  #lightLen(info) {
    const [a, b, c] = info.protocol;
    return a * 10000 + b * 100 + c >= 10009 ? 44 : 43;
  }

  async #lightRaw(info) {
    const n = this.#lightLen(info);
    return Buffer.from((await this.request(CMD.LIGHT, new Array(n).fill(0))).subarray(0, n));
  }

  async readLight(info) {
    const d = await this.#lightRaw(info);
    return {
      on: !!(d[37] & 1), forward: !!(d[37] & 2), brightness: Math.min(d[38], 4), mode: d[39],
      speed: Math.min(d[40], 4), sleep: d[41], index: Math.min(d[42], 6),
      colors: Array.from({ length: 7 }, (_, i) => [d[7 + 4 * i], d[6 + 4 * i], d[5 + 4 * i]]),
    };
  }

  async readValues(wanted) {
    const out = [];
    for (const part of chunks(wanted, PER_PACKET)) {
      const p = new Array(57).fill(0xff);
      p[0] = 0;
      part.forEach(([code, slot], i) => p.splice(1 + 4 * i, 4, code, slot, 0, 0));
      const d = await this.request(CMD.KEY, p);
      for (let i = 1; i < 57; i += 4) if (d[i] && d[i] !== 0xff) out.push([d[i], d[i + 1], word(d, i + 2)]);
    }
    return out;
  }

  async refreshKeys(s, codes) {
    const keys = s.keys.filter((k) => codes.includes(k.code));
    for (const k of keys) k.raw = {};
    const read = async (list, slots) => {
      for (const [c, slot, v] of await this.readValues(slots.flatMap((slot) => list.map((k) => [k.code, slot])))) {
        const k = keys.find((x) => x.code === c);
        if (k) k.raw[slot] = v;
      }
    };
    await read(keys, BASE_SLOTS);
    await read(keys.filter(advType), ADV_SLOTS);
  }

  async readRgb(s) {
    for (const part of chunks(s.keys, PER_PACKET)) {
      const p = new Array(57).fill(0xff);
      p[0] = 0;
      part.forEach((k, i) => p.splice(1 + 4 * i, 4, k.code, 0, 0, 0));
      const d = await this.request(CMD.KEY_RGB, p);
      for (let i = 1; i < 57; i += 4) {
        const k = s.keys.find((x) => x.code === d[i]);
        if (k) k.rgb = [d[i + 1], d[i + 2], d[i + 3]];
      }
    }
  }

  /** Enfoncement actuel de chaque touche. */
  async readTravel(s) {
    const table = [];
    for (const page of [1, 2]) {
      const d = await this.request(CMD.MATRIX, [2, page, 0xff, 0xff], 3);
      for (let i = 0; i < 63; i++) table.push(word(d, 2 + 2 * i));
    }
    const out = {};
    for (const k of s.keys) {
      out[k.code] = Math.max(table[k.row * 21 + k.col], k.also ? table[k.also[0] * 21 + k.also[1]] : 0);
    }
    return out;
  }

  // ---- écriture : chaque valeur est relue après avoir été envoyée -------

  async writeValues(s, values) {
    for (const part of chunks(values, PER_PACKET)) {
      const p = new Array(57).fill(0xff);
      p[0] = 1;
      part.forEach(([c, slot, v], i) => p.splice(1 + 4 * i, 4, c, slot, lo(v), hi(v)));
      await this.request(CMD.KEY, p);
    }
    for (const [c, slot, v] of await this.readValues(values)) {
      const k = s.keys.find((x) => x.code === c);
      if (k) k.raw[slot] = v;
    }
    const last = new Map(values.map(([c, slot, v]) => [`${c}/${slot}`, v]));
    for (const [id, v] of last) {
      const [c, slot] = id.split('/').map(Number);
      const now = s.keys.find((k) => k.code === c)?.raw[slot];
      if (now !== v) throw new KeyboardError('kept', "Le clavier n'a pas gardé toutes les valeurs envoyées.");
    }
  }

  /** patch : { mode, act, rtPress, rtRelease, deadPress, deadRelease } */
  async setTravel(s, codes, patch) {
    const snap = (v, min, max) => clamp(Math.round(v / s.range.step) * s.range.step, min, max);
    const dist = (v) => snap(v, Math.max(s.range.min, s.range.step), s.range.max);
    const missing = (v) => v === undefined || v === 0 || v === UNSET;
    const values = [];
    for (const k of s.keys.filter((x) => codes.includes(x.code))) {
      const put = (slot, v) => values.push([k.code, slot, v]);
      const mode = patch.mode ?? touchMode(k);
      if (patch.act !== undefined) put(SLOT.ACT, dist(patch.act));
      else if (mode !== 'global' && missing(k.raw[SLOT.ACT])) put(SLOT.ACT, dist(s.global.act || 2000));
      if (patch.rtPress !== undefined) put(SLOT.RT_PRESS, dist(patch.rtPress));
      else if (mode === 'rapid' && missing(k.raw[SLOT.RT_PRESS])) put(SLOT.RT_PRESS, 300);
      if (patch.rtRelease !== undefined) put(SLOT.RT_RELEASE, dist(patch.rtRelease));
      else if (mode === 'rapid' && missing(k.raw[SLOT.RT_RELEASE])) put(SLOT.RT_RELEASE, 300);
      if (patch.deadPress !== undefined) put(SLOT.DEAD_PRESS, snap(patch.deadPress, 0, 1000));
      if (patch.deadRelease !== undefined) put(SLOT.DEAD_RELEASE, snap(patch.deadRelease, 0, 1000));
      // Le mode change en dernier : les distances sont déjà bonnes à cet instant.
      if (patch.mode !== undefined) put(SLOT.MODE, (MODES.indexOf(mode) << 4) | advType(k));
    }
    if (values.length) await this.writeValues(s, values);
  }

  async setGlobal(s, patch) {
    const g = { ...s.global, ...patch };
    g.act = clamp(Math.round(g.act / s.range.step) * s.range.step, Math.max(s.range.min, s.range.step), s.range.max);
    const p = new Array(15).fill(0);
    p[0] = 1;
    [g.act, g.deadPress, g.deadRelease].forEach((v, i) => { p[3 + 2 * i] = lo(v); p[4 + 2 * i] = hi(v); });
    await this.request(CMD.TRAVEL, p);
    s.global = await this.readGlobal();
    if (s.global.act !== g.act) throw new KeyboardError('kept', "Le clavier n'a pas gardé le réglage global.");
  }

  /** Repart de l'état brut lu sur le clavier pour ne rien écraser d'inconnu. */
  async setLight(s, patch) {
    const l = { ...s.light, ...patch };
    const p = await this.#lightRaw(s.info);
    p[0] = 1;
    l.colors.forEach(([r, g, b], i) => { p[5 + 4 * i] = b; p[6 + 4 * i] = g; p[7 + 4 * i] = r; p[8 + 4 * i] = 0xff; });
    p[37] = (p[37] & ~3) | (l.on ? 1 : 0) | (l.forward ? 2 : 0);
    p[38] = clamp(l.brightness, 0, 4);
    p[39] = l.mode;
    p[40] = clamp(l.speed, 0, 4);
    p[41] = clamp(l.sleep, 0, 255);
    p[42] = clamp(l.index, 0, 6);
    await this.request(CMD.LIGHT, [...p]);
    s.light = await this.readLight(s.info);
    if (s.light.mode !== l.mode || s.light.on !== l.on) throw new KeyboardError('kept', "Le clavier n'a pas gardé l'éclairage.");
  }

  /** colors : [[code, [r, g, b]], …] */
  async paint(s, colors) {
    for (const part of chunks(colors, PER_PACKET)) {
      const p = new Array(57).fill(0xff);
      p[0] = 1;
      part.forEach(([c, rgb], i) => p.splice(1 + 4 * i, 4, c, ...rgb));
      await this.request(CMD.KEY_RGB, p);
    }
    await this.readRgb(s);
    if (!s.light.on || s.light.mode !== LIGHT_CUSTOM) await this.setLight(s, { on: true, mode: LIGHT_CUSTOM });
  }

  async setAdv(s, code, a) {
    const k = s.keys.find((x) => x.code === code);
    if (!k) throw new KeyboardError('key', 'Touche inconnue.');
    const old = advanced(s, code);
    if (old) await this.clearAdv(s, code);
    const w = (v) => [lo(v), hi(v)];
    let p;
    let touched = [code];
    if (a.type === 'socd') {
      if (a.keys[0] === a.keys[1]) throw new KeyboardError('socd', 'Choisis deux touches différentes.');
      if (advanced(s, a.keys[1])) await this.clearAdv(s, a.keys[1]);
      const out = a.keys.map((c) => s.keys.find((x) => x.code === c).raw[SLOT.FN0]);
      p = [1, a.keys[0], a.keys[1], ...w(out[0]), ...w(out[1]), 0, a.mode];
      touched = [...a.keys];
    } else if (a.type === 'mt') p = [1, code, ...w(a.hold), ...w(a.tap), clamp(Math.round(a.delay / 10), 1, 255)];
    else if (a.type === 'tgl') p = [1, code, ...w(a.key), clamp(Math.round(a.delay / 10), 1, 255)];
    else if (a.type === 'end') p = [1, code, ...w(a.key)];
    else if (a.type === 'dks') p = [1, code, ...a.keys.flatMap(w), ...a.marks, ...a.travel.flatMap(w)];
    else throw new KeyboardError('type', 'Fonction inconnue.');
    while (p.length < 15) p.push(0);
    await this.request(CMD[a.type.toUpperCase()], p);
    if (a.type === 'dks') await this.writeValues(s, [[code, SLOT.DB1, a.travel[0]], [code, SLOT.DB2, a.travel[1]]]);
    await this.refreshKeys(s, touched);
    if (advType(k) !== ADV[a.type]) {
      // Certains micrologiciels laissent au pilote le soin de poser le type.
      await this.writeValues(s, [[code, SLOT.MODE, (MODES.indexOf(touchMode(k)) << 4) | ADV[a.type]]]);
      await this.refreshKeys(s, touched);
    }
  }

  async clearAdv(s, code) {
    const a = advanced(s, code);
    const codes = a?.type === 'socd' ? [...new Set([code, ...a.keys])].filter((c) => s.keys.some((k) => k.code === c)) : [code];
    await this.writeValues(s, codes.map((c) => [c, SLOT.MODE, MODES.indexOf(touchMode(s.keys.find((k) => k.code === c))) << 4]));
    await this.refreshKeys(s, codes);
  }

  save() { return this.order(ORDER.SAVE); }

  /** Change de profil, sans rien relire d'autre. */
  async selectProfile(n) {
    await this.order(ORDER.PROFILE, n);
    if ((await this.activeProfile()) !== n) throw new KeyboardError('profile', 'Le clavier est resté sur un autre profil.');
  }

  async setOs(s, os) { await this.save(); await this.order(os === 'mac' ? ORDER.TO_MAC : ORDER.TO_WIN, 0); s.os = os; }
  calibrate(on) { return this.order(on ? ORDER.CALIB_ON : ORDER.CALIB_OFF); }
  /** Le clavier redémarre : pas de réponse garantie pour ces deux-là. */
  setRate(i) { return this.t.write(encode(CMD.ORDER, [ORDER.RATE, i, 0xff, 0xff])); }
  factoryReset() { return this.t.write(encode(CMD.ORDER, [ORDER.FACTORY, 0xff, 0xff, 0xff])); }

  /** Remet une sauvegarde dans le profil actif. */
  async restore(s, saved) {
    if (saved.info?.name && saved.keys.length !== s.keys.length) throw new KeyboardError('file', 'Cette sauvegarde vient d’un autre clavier.');
    const values = [];
    for (const old of saved.keys) {
      const now = s.keys.find((k) => k.code === old.code);
      if (!now) throw new KeyboardError('file', 'Cette sauvegarde vient d’un autre clavier.');
      for (const [slot, v] of Object.entries(old.raw)) {
        if (v !== UNSET && v !== now.raw[slot] && READ_SLOTS.includes(+slot)) values.push([old.code, +slot, v]);
      }
    }
    values.sort((a, b) => (a[1] === SLOT.MODE) - (b[1] === SLOT.MODE));
    if (values.length) await this.writeValues(s, values);
    await this.setGlobal(s, saved.global);
    if (saved.keys.some((o) => o.rgb.join() !== s.keys.find((k) => k.code === o.code).rgb.join())) await this.paint(s, saved.keys.map((k) => [k.code, k.rgb]));
    await this.setLight(s, saved.light);
    await this.save();
  }
}

const touchMode = (k) => {
  const m = k.raw[SLOT.MODE];
  return m === undefined || m === UNSET ? 'global' : MODES[(m >> 4) & 15] || 'global';
};
const advType = (k) => {
  const m = k.raw[SLOT.MODE];
  return m === undefined || m === UNSET ? 0 : m & 15;
};

/** Fonction avancée posée sur une touche, ou null. */
function advanced(s, code) {
  const k = s.keys.find((x) => x.code === code);
  const type = k && advType(k);
  if (!type || type === 15) return null;
  const g = (i) => k.raw[i] ?? 0;
  switch (ADV_NAME[type]) {
    case 'dks': return { type: 'dks', keys: [9, 10, 11, 12].map(g), marks: [13, 14, 15, 16].map((i) => g(i) & 0xff), travel: [g(SLOT.DB1), g(SLOT.DB2)] };
    case 'mt': return { type: 'mt', hold: g(9), tap: g(10), delay: g(SLOT.DELAY) * 10 };
    case 'tgl': return { type: 'tgl', key: g(9), delay: g(SLOT.DELAY) * 10 };
    case 'end': return { type: 'end', key: g(9) };
    case 'socd': {
      const at = (b) => s.keys.find((x) => (x.row === (b >> 5 & 7) && x.col === (b & 31)) || (x.also && x.also[0] === (b >> 5 & 7) && x.also[1] === (b & 31)))?.code ?? 0;
      return { type: 'socd', keys: [at(g(9) >> 8), at(g(9) & 0xff)], mode: g(12) & 0xff };
    }
    default: return { type: 'other', id: type };
  }
}

/** État simplifié pour l'interface. */
function view(s) {
  return {
    pid: s.pid, model: MODELS[s.pid] || s.info.name, info: s.info, range: s.range, profile: s.profile, rate: s.rate, os: s.os,
    global: s.global, light: s.light,
    keys: s.keys.map((k) => ({
      code: k.code, row: k.row, col: k.col, rgb: k.rgb, layers: [0, 1, 2, 3].map((i) => k.raw[i] ?? 0),
      mode: touchMode(k), act: k.raw[SLOT.ACT], rtPress: k.raw[SLOT.RT_PRESS], rtRelease: k.raw[SLOT.RT_RELEASE],
      deadPress: k.raw[SLOT.DEAD_PRESS], deadRelease: k.raw[SLOT.DEAD_RELEASE], adv: advanced(s, k.code),
    })),
  };
}

/** F24 : touche absente des vrais claviers, réservée au changement de profil. */
const SWAP_KEY = 115;

module.exports = { SWAP_KEY, Keyboard, KeyboardError, encode, checksum, view, advanced, touchMode, CMD, ORDER, SLOT, MODELS, VID, USAGE_PAGE, USAGE, UNSET, LIGHT_CUSTOM };
