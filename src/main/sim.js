'use strict';
/** Un C61 français qui n'existe qu'en mémoire : mode démo et tests. */
const { encode, checksum, CMD, ORDER } = require('./protocol');

const MATRIX = [
  [],
  [41, 30, 31, 32, 33, 34, 35, 36, 37, 38, 39, 45, 46, 42],
  [43, 20, 26, 8, 21, 23, 28, 24, 12, 18, 19, 47, 48, 49],
  [57, 4, 22, 7, 9, 10, 11, 13, 14, 15, 51, 52, 49, 40],
  [225, 100, 29, 27, 6, 25, 5, 17, 16, 54, 55, 56, 0, 229],
  [224, 227, 226, 0, 0, 0, 44, 0, 0, 230, 101, 228, 1],
].map((r) => Object.assign(new Array(21).fill(0), r));

function newProfile(FACTORY) {
  const keys = {};
  for (const code of MATRIX.flat().filter(Boolean)) {
    const v = new Array(28).fill(0);
    for (const blank of [17, 18, 24, 26, 27]) v[blank] = 0xffff;
    v[0] = code === 1 ? 0xf001 : code;
    v[1] = v[2] = v[3] = 1;
    v[4] = 2000; v[8] = 0; v[20] = 300; v[21] = 300; v[22] = 200; v[23] = 200;
    for (const [c, layer, f] of FACTORY) if (c === code) v[layer] = f;
    keys[code] = { v, rgb: [0, 90, 255] };
  }
  const light = Buffer.alloc(44);
  [[255, 0, 0], [0, 255, 0], [127, 127, 0], [0, 0, 255], [127, 0, 127], [0, 127, 127], [127, 127, 127]]
    .forEach(([r, g, b], i) => Buffer.from([b, g, r, 255]).copy(light, 5 + 4 * i));
  Buffer.from([19, 3, 1, 3, 2, 0]).copy(light, 37);
  const travel = Buffer.alloc(15);
  travel.writeUInt16LE(2000, 3);
  return { keys, light, travel };
}

class SimTransport {
  constructor({ drop = 0, animate = false, protocol = [1, 0, 7] } = {}) {
    this.factory = require('./factory');
    this.profiles = [0, 1, 2, 3].map(() => newProfile(this.factory));
    Object.assign(this, { active: 0, rate: 0, mac: false, drop, animate, protocol, sent: [], t0: Date.now() });
  }
  onReport(fn) { this.fn = fn; }
  async close() { this.fn = null; }
  async write(r) {
    const len = r[1];
    if (r.length !== 64 || r[0] !== 0x5c || r[3] !== checksum(len, r[2], r[3 + len])) throw new Error('trame invalide');
    this.sent.push(Buffer.from(r));
    const [status, body] = this.#handle(r[2], r.subarray(4));
    if (this.drop-- > 0) return;
    const full = Buffer.concat([Buffer.from([0x5c, Math.min(body.length + 1, 255), r[2] | 0x80, 0, status]), Buffer.from(body)]);
    const out = Buffer.alloc(r[2] === CMD.MATRIX ? 192 : 64);
    full.copy(out);
    setImmediate(() => { for (let i = 0; i < out.length; i += 64) this.fn?.(out.subarray(i, i + 64)); });
  }
  #pos(code) {
    for (let r = 5; r >= 0; r--) { const c = MATRIX[r].indexOf(code); if (c >= 0) return (r << 5) | c; }
    return 0;
  }
  #travel(code, col, row) {
    if (!this.animate || !code) return 0;
    // Une main gauche qui joue : Z tenu, Q et D en alternance.
    const t = (Date.now() - this.t0) / 1000;
    const wave = (hz, ph, w = 1) => Math.max(0, Math.sin((t * hz + ph) * 2 * Math.PI) * w);
    if (code === 26) return Math.round(3300 * Math.min(1, wave(0.13, 0, 2.5)) * (0.86 + 0.14 * Math.sin(t * 9)));
    if (code === 4) return Math.round(3400 * Math.min(1, wave(0.7, 0, 1.6)));
    if (code === 7) return Math.round(3400 * Math.min(1, wave(0.7, 0.5, 1.6)));
    if (code === 44) return Math.round(3500 * Math.min(1, wave(0.22, 0.4, 1.4)) * (Math.sin(t * 1.4) > 0.6 ? 1 : 0));
    return 0;
  }
  #handle(cmd, p) {
    const prof = this.profiles[this.active];
    const w = (i) => p.readUInt16LE(i);
    let body = Buffer.from(p.subarray(1));
    switch (cmd) {
      case CMD.ORDER: {
        const [o, a] = p;
        const reply = {
          [ORDER.PROTO]: () => [(this.protocol[1] << 4) | this.protocol[2], this.protocol[0]],
          [ORDER.SAVE]: () => [0],
          [ORDER.NAME]: () => [...Buffer.from('RK-C61 FR')],
          [ORDER.RANGE]: () => [10, 10, 0, 0xac, 0x0d],
          [ORDER.PROFILE]: () => { if (a < 4) this.active = a; return [this.active]; },
          [ORDER.RATE]: () => { if (a < 7) this.rate = a; return [this.rate]; },
          [ORDER.IS_WIN]: () => [this.mac ? 0 : 1],
          [ORDER.TO_MAC]: () => { this.mac = true; return [0]; },
          [ORDER.TO_WIN]: () => { this.mac = false; return [0]; },
          [ORDER.CALIB_ON]: () => [0],
          [ORDER.CALIB_OFF]: () => [0],
          [ORDER.FACTORY]: () => { this.profiles = [0, 1, 2, 3].map(() => newProfile(this.factory)); this.active = 0; return [0]; },
        }[o];
        return reply ? [0, [o, ...reply()]] : [4, []];
      }
      case CMD.SYNC:
        body = Buffer.alloc(53);
        body.write('DEMO-C61-0000001', 8); body.write('App V0.0.7', 25);
        return [0, body];
      case CMD.TRAVEL:
        if (p[0]) { if (w(3) > 3500) return [4, []]; p.copy(prof.travel, 0, 0, 15); }
        return [0, prof.travel.subarray(1)];
      case CMD.LIGHT:
        if (p[0]) p.copy(prof.light, 0, 0, 44);
        return [0, prof.light.subarray(1)];
      case CMD.DEF_KEY:
        return [0, [p[1], ...MATRIX[p[1]], p[2], ...MATRIX[p[2]]]];
      case CMD.KEY:
        for (let i = 0; i < 56; i += 4) {
          const v = prof.keys[body[i]]?.v;
          if (!v || body[i + 1] >= v.length) continue;
          if (p[0]) v[body[i + 1]] = body.readUInt16LE(i + 2);
          if (v[body[i + 1]] === 0xffff) body.fill(0xff, i, i + 4); else body.writeUInt16LE(v[body[i + 1]], i + 2);
        }
        return [0, body.subarray(0, 56)];
      case CMD.KEY_RGB:
        for (let i = 0; i < 56; i += 4) {
          const k = prof.keys[body[i]];
          if (!k) continue;
          if (p[0]) k.rgb = [...body.subarray(i + 1, i + 4)];
          Buffer.from(k.rgb).copy(body, i + 1);
        }
        return [0, body.subarray(0, 56)];
      case CMD.MT: case CMD.TGL: case CMD.DKS: case CMD.END: {
        const v = prof.keys[p[1]].v;
        const [type, n] = { [CMD.DKS]: [1, 4], [CMD.MT]: [3, 2], [CMD.TGL]: [4, 1], [CMD.END]: [5, 1] }[cmd];
        v[8] = (v[8] & 0xf0) | type;
        for (let i = 0; i < n; i++) v[9 + i] = w(2 + 2 * i);
        if (cmd === CMD.DKS) { for (let i = 0; i < 4; i++) v[13 + i] = p[10 + i]; v[5] = 1400; v[6] = 3000; }
        if (cmd === CMD.MT) v[19] = p[6];
        if (cmd === CMD.TGL) v[19] = p[4];
        return [0, body];
      }
      case CMD.SOCD:
        for (const c of [p[1], p[2]]) {
          const v = prof.keys[c].v;
          v[8] = (v[8] & 0xf0) | 8;
          v[9] = (this.#pos(p[1]) << 8) | this.#pos(p[2]);
          v[10] = w(3); v[11] = w(5); v[12] = (p[7] << 8) | p[8];
        }
        return [0, body];
      case CMD.MATRIX: {
        const out = [p[0]];
        for (let r = 3 * (p[1] - 1); r < 3 * p[1]; r++) {
          for (let c = 0; c < 21; c++) { const v = this.#travel(MATRIX[r][c]); out.push(v & 255, v >> 8); }
        }
        return [0, out];
      }
      default: return [255, []];
    }
  }
}
module.exports = { SimTransport, MATRIX };
