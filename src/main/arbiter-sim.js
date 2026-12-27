'use strict';
/** Un Polar 75 PRO qui n'existe qu'en mémoire : mode démo et tests. */
const { CMD, KEYS, FN_FACTORY, checksum } = require('./arbiter');

const newProfile = (travel, effect, { ghostTravel, ghostMap, longUser }) => ({
  travel: Array.from({ length: ghostTravel ? 82 : 81 }, () => [travel, travel]),
  map: [...KEYS.map(([vk]) => [vk, 0]), ...(ghostMap ? [[0, 0]] : []), ...KEYS.map(([vk]) => [FN_FACTORY[vk] ?? vk, 0]), ...(ghostMap ? [[0, 0]] : [])],
  light: [1, effect, 9, 1, 3, 255, 255, 255, 255, 0, 0, 0, 255, 0, 0, 0, 255, 255, 255, 0, 255, 0, 255, 0, 255, 255],
  user: longUser ? [0, 7, 9, 1, 0, 0, 42, 44, 0, 0] : [0, 1, 0, 0, 42, 44],
});

class ArbiterSim {
  /** Par défaut, comme un vrai Polar 75 PRO : pas de case vide en fin de table. */
  constructor(o = {}) {
    this.profiles = [newProfile(10, 2, o), newProfile(5, 1, o), newProfile(1, 4, o)];
    this.active = 2; // le vrai clavier garde le dernier profil utilisé
    this.sent = [];
    this.drop = 0;
  }
  onReport(fn) { this.fn = fn; }
  async close() { this.fn = null; }
  /** Fn + Alt + n, tapé sur le clavier. */
  press(n) { this.active = n; const r = Buffer.alloc(64); r[0] = 4; r[1] = 0xc9; r[3] = n; this.fn?.(r); }
  async write(f) {
    if (f.length !== 64 || f[63] !== checksum(f)) throw new Error('trame invalide');
    this.sent.push(Buffer.from(f));
    if (this.drop-- > 0) return;
    const cmd = f[1] & 0x3f;
    const [status, data] = this.#handle(cmd, f.subarray(4, 4 + f[3]));
    const r = Buffer.alloc(64);
    r[1] = f[1]; r[2] = status; r[3] = data.length;
    Buffer.from(data).copy(r, 4);
    r[63] = checksum(r);
    setImmediate(() => this.fn?.(r));
  }
  #table(d, table, write) {
    const index = d[0] & 15;
    if (d[0] >> 4 !== Math.ceil(table.length / 29)) return [6, []];
    if (!write) return [0, [d[0], ...table.slice(index * 29, index * 29 + 29).flat()]];
    for (let i = 1; i < d.length; i += 2) table[index * 29 + (i - 1) / 2] = [d[i], d[i + 1]];
    return [0, [1, 0, 0, 0]];
  }
  #handle(cmd, d) {
    const p = this.profiles[this.active];
    switch (cmd) {
      case CMD.GET_VERSION: return [0, [8, 0, 0, 0, 0, 0, 0, 2]];
      case CMD.GET_SERIAL: return [0, [1, 0xde, 0x40, 0x75, 0x01]];
      case CMD.GET_TRAVEL: return this.#table(d, p.travel, false);
      case CMD.SET_TRAVEL: return this.#table(d, p.travel, true);
      case CMD.GET_KEYS: return this.#table(d, p.map, false);
      case CMD.SET_KEYS: return this.#table(d, p.map, true);
      case CMD.GET_LIGHT: return [0, p.light];
      case CMD.SET_LIGHT: p.light = [...d]; return [0, [1, 0, 0, 0]];
      case CMD.GET_USER: return [0, p.user];
      case CMD.SET_USER: p.user = [...d]; return [0, []];
      case CMD.SET_PROFILE: if (d[0] > 2) return [6, []]; this.active = d[0]; return [0, []];
      default: return [3, []];
    }
  }
}
module.exports = { ArbiterSim };
