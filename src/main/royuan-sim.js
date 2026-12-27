'use strict';
/**
 * Un clavier MonsGeek qui n'existe qu'en mémoire : mode démo et tests.
 * Écrit d'après la description du protocole de monsgeek-akko-linux, pas d'après royuan.js :
 * mêmes octets de contrôle, mêmes tables, et une écriture hors limites est une erreur.
 */
const DB = require('./data/royuan.json');

const POSITIONS = 126;
const bit7 = (f) => 255 - (f.subarray(0, 7).reduce((a, b) => a + b, 0) & 255);
const bit8 = (f) => 255 - (f.subarray(0, 8).reduce((a, b) => a + b, 0) & 255);

class RoyuanSim {
  /** matrix : le plan réel des touches ; fnAt : la position de la touche Fn. */
  constructor({ id = 2306, version = 0x306, precision = 1, matrix = DB.matrices[DB.devices['12625:2306'][1]], fnAt = 89, lag = 0, animate = false } = {}) {
    Object.assign(this, { id, version, precision, lag, animate });
    this.unit = [100, 10, 5][precision];
    const base = () => Array.from({ length: 128 }, (_, i) => (i === fnAt ? [0x0a, 1, 0, 0] : [0, 0, matrix[i] || 0, 0]));
    this.keymatrix = Array.from({ length: 4 }, base);
    this.fn = [0, 1].map(() => [0, 1].map(() => Array.from({ length: 128 }, () => [0, 0, 0, 0])));
    // Couche Fn d'usine : volume + et - sur les flèches du haut, F1 à F9 sur les chiffres.
    for (const sys of this.fn) for (const set of sys) for (let i = 0; i < 9; i++) { const p = matrix.indexOf(30 + i); if (p >= 0) set[p] = [0, 0, 58 + i, 0]; }
    const um = (v) => Array(128).fill(v / this.unit);
    this.mag = { 0: um(2000), 1: um(2000), 2: um(300), 3: um(300), 6: um(0), 7: Array(128).fill(0) };
    this.pic = Buffer.alloc(384, 40);
    this.led = [4, 1, 4, 7, 255, 0, 0];
    this.options = [0, 0, 0, 0, 0];
    this.rate = 3;
    this.profile = 0;
    this.reporting = false;
    this.sent = [];
    this.reply = Buffer.alloc(64);
    this.at = matrix.map((c, i) => (c ? i : -1)).filter((i) => i >= 0);
  }
  onEvent(fn) { this.event = fn; }
  async close() { this.reporting = false; clearInterval(this.timer); this.event = null; }

  /** Une touche enfoncée à `um` micromètres. */
  press(pos, um) {
    if (!this.reporting) return;
    const raw = Math.round(um / this.unit);
    this.event?.(Buffer.from([5, 0x1b, raw & 255, raw >> 8, pos]));
  }

  async send(b) {
    if (b.length !== 65 || b[0] !== 0) throw new Error('longueur');
    const f = Buffer.from(b.subarray(1));
    if (f[0] === 0x07 ? f[8] !== bit8(f) : f[7] !== bit7(f)) throw new Error('contrôle');
    this.sent.push(f);
    const r = this.#handle(f);
    if (!r) return;
    const reply = Buffer.alloc(64);
    Buffer.from(r).copy(reply);
    if (this.lag) this.late = { reply, ready: Date.now() + this.lag }; else this.reply = reply;
  }
  /** `lag` : millisecondes de calcul ; lu trop tôt, le tampon contient encore l'ancienne réponse. */
  async receive() {
    if (this.late && Date.now() >= this.late.ready) { this.reply = this.late.reply; this.late = null; }
    return Buffer.from(this.reply);
  }

  #need(ok) { if (!ok) throw new Error('écriture hors limites'); }
  #handle(f) {
    const key = [...f.subarray(8, 12)];
    switch (f[0]) {
      case 0x8f: { const r = Buffer.alloc(64); r[0] = 0x8f; r.writeUInt32LE(this.id, 1); r.writeUInt16LE(this.version, 7); return r; }
      case 0xe6: return [0xe6, 0xaa, this.precision];
      case 0x84: return [0x84, this.profile];
      case 0x04: this.#need(f[1] < 4); this.profile = f[1]; return null;
      case 0x83: return [0x83, 0, this.rate];
      case 0x03: this.#need(f[2] < 7); this.rate = f[2]; return null;
      case 0x89: return [0x89, ...this.options];
      case 0x87: return [0x87, ...this.led];
      case 0x07: this.#need(f[1] <= 25 && f[2] <= 4 && f[3] <= 4); this.led = [...f.subarray(1, 8)]; return null;
      case 0x8a: return this.keymatrix[f[1]].flat().slice(64 * f[3], 64 * f[3] + 64);
      case 0x0a: this.#need(f[1] < 4 && f[2] < POSITIONS && f[6] === 0); this.keymatrix[f[1]][f[2]] = key; return null;
      case 0x90: return this.fn[f[1]][f[2]].flat().slice(64 * f[4], 64 * f[4] + 64);
      case 0x10: this.#need(f[1] < 2 && f[2] < 2 && f[3] < POSITIONS); this.fn[f[1]][f[2]][f[3]] = key; return null;
      case 0x8c: return this.pic.subarray(64 * f[3], 64 * f[3] + 64);
      case 0x0c: this.#need(f[1] === 0 && f[2] === 255 && f[3] < 7 && 56 * f[3] + f[4] <= 384); f.copy(this.pic, 56 * f[3], 8, 8 + f[4]); return null;
      case 0xe5: {
        this.#need(f[2] === 1);
        const t = this.mag[f[1]];
        const all = f[1] === 7 ? Buffer.from(t) : Buffer.concat(t.map((v) => Buffer.from([v & 255, v >> 8])));
        return all.subarray(64 * f[3], 64 * f[3] + 64);
      }
      case 0x65: this.#need(f[2] === 0 && f[3] < POSITIONS && f[1] !== 1 && this.mag[f[1]]); this.mag[f[1]][f[3]] = f[1] === 7 ? f[8] : f[8] | (f[9] << 8); return null;
      case 0x1b:
        this.reporting = f[1] === 1;
        clearInterval(this.timer);
        if (this.reporting && this.animate) {
          const t0 = Date.now();
          this.timer = setInterval(() => {
            for (const [n, pos] of [2, 8, 9, 14].entries()) this.press(pos, Math.max(0, Math.sin((Date.now() - t0) / 420 + n * 1.4)) * 3400);
          }, 30);
        }
        return null;
      default: throw new Error(`commande inconnue ${f[0]}`);
    }
  }
}
module.exports = { RoyuanSim };
