'use strict';
/** Une Logitech à récepteur Lightspeed, découpée comme sous Windows : demandes courtes sur Col01, réponses longues sur Col02. */
const { EventEmitter } = require('node:events');

const desc = (page, usage, id, count) => Buffer.from([0x06, page & 255, page >> 8, 0x09, usage, 0xa1, 0x01, 0x85, id, 0x75, 8, 0x95, count, 0x15, 0, 0x26, 255, 0, 0x09, usage, 0x81, 0, 0x09, usage, 0x91, 0, 0xc0]);

async function fakeLogitech({ pid = 0xc54d, format = 4, name = 'PRO X Wireless', rate = 1 } = {}) {
  const lib = await import('@openmouse/protocol/drivers/logitech/onboard-profiles');
  const size = 255;
  const dir = new Uint8Array(size).fill(0xff); dir.set([0, 1, 1, 0]);
  let profile = new Uint8Array(size).fill(0xff);
  const layout = lib.layoutForFormat(format);
  if (layout.reportRateWireless !== null) profile[layout.reportRateWireless] = rate;
  if (layout.reportRateWired !== null) profile[layout.reportRateWired] = rate;
  profile = lib.encodeDpiStages(profile, format, { stages: [400, 800, 1600].map((x) => ({ x, y: x, lod: 0 })), defaultIndex: 1 });
  for (const [i, a] of ['Left click', 'Right click', 'Middle click', 'Back', 'Forward'].entries()) profile = lib.encodeButtonAssignment(profile, format, 'primary', i, a);
  const mouse = {
    dpi: 800, rate, battery: 64, mode: 1, sectors: new Map([[0, lib.applyCrc(dir)], [1, lib.applyCrc(profile)]]), sent: [], asleep: false, writing: null,
    profile: () => lib.decodeOnboardProfile(mouse.sectors.get(1), format, { sector: 1, enabled: true }, true),
  };
  const FEATURES = [0x0000, 0x0003, 0x0005, 0x1004, 0x2201, 0x8060, 0x8100];
  const answer = (feat, fn, p) => {
    switch (feat) {
      case 0x0000: return fn === 0 ? [Math.max(0, FEATURES.indexOf((p[0] << 8) | p[1])), 0, 1] : [4, 5, p[2]];
      case 0x0003: return fn === 0 ? [1, 1, 2, 3, 4, 0, 0x0c, 0x40, 0x93, 0xc0, 0x94, 0, 0, 0] : [0, 0x4d, 0x50, 0x4d, 0x25, 0x01, 0, 0x18];
      case 0x0005: return fn === 0 ? [name.length] : [...Buffer.from(name.slice(p[0], p[0] + 16))];
      case 0x1004: return fn === 1 ? [mouse.battery, 8, 0] : [15, 2];
      case 0x2201:
        if (fn === 0) return [1];
        if (fn === 1) return [0, 0, 100, 0xe0, 50, 0x64, 0, 0, 0];
        if (fn === 3) mouse.dpi = (p[1] << 8) | p[2];
        return [0, mouse.dpi >> 8, mouse.dpi & 255, 3, 0x20];
      case 0x8060:
        if (fn === 0) return [0b10001011];
        if (fn === 2) mouse.rate = p[0];
        return [mouse.rate];
      case 0x8100:
        if (fn === 0) return [1, format, 1, 5, 1, 5, 16, size >> 8, size & 255, 10, 0];
        if (fn === 1) { mouse.mode = p[0]; return []; }
        if (fn === 2) return [mouse.mode];
        if (fn === 3) return [];
        if (fn === 4) return [0, 1];
        if (fn === 5) { const at = (p[2] << 8) | p[3]; return [...(mouse.sectors.get((p[0] << 8) | p[1]) || new Uint8Array(size).fill(0xff)).subarray(at, at + 16)]; }
        if (fn === 6) { mouse.writing = { sector: (p[0] << 8) | p[1], at: 0, bytes: new Uint8Array(size) }; return []; }
        if (fn === 7) { const w = mouse.writing; w.bytes.set(p.slice(0, Math.min(16, size - w.at)), w.at); w.at += 16; return []; }
        if (fn === 8) {
          const w = mouse.writing;
          if (lib.profileCrc(w.bytes) !== lib.storedCrc(w.bytes)) throw new Error('CRC');
          mouse.sectors.set(w.sector, w.bytes);
          return [];
        }
        return [0, 0];
      default: return null;
    }
  };
  const base = (col, usagePage, usage) => ({ vendorId: 0x046d, productId: pid, product: 'USB Receiver', usagePage, usage, interface: 2, path: `\\\\?\\HID#VID_046D&PID_${pid.toString(16).toUpperCase()}&MI_02&Col0${col}#8&1a2b3c&0&000${col - 1}#{4d1e55b2}` });
  const infos = [base(1, 0xff00, 1), base(2, 0xff00, 2)];
  const open = new Map();
  class Handle extends EventEmitter {
    constructor(path) { super(); this.path = path; this.id = path.includes('Col01') ? 0x10 : 0x11; }
    getReportDescriptor() { return this.id === 0x10 ? desc(0xff00, 1, 0x10, 6) : desc(0xff00, 2, 0x11, 19); }
    async write(buf) {
      const b = Buffer.from(buf);
      if (b[0] !== this.id || b.length !== (this.id === 0x10 ? 7 : 20)) throw new Error('rapport refusé par cette collection');
      if (mouse.gone) throw new Error('débranchée');
      mouse.sent.push(b);
      const [, index, feature, address] = b;
      if (mouse.asleep) return b.length;
      const reply = (id, bytes) => { const f = Buffer.alloc(id === 0x10 ? 7 : 20); Buffer.from([id, ...bytes]).copy(f); setImmediate(() => open.get(id)?.emit('data', f)); };
      if (index !== 1) { reply(0x10, [index, 0x8f, feature, address, 9]); return b.length; } // rien sur cet emplacement
      const data = answer(FEATURES[feature], address >> 4, [...b.subarray(4)]);
      if (data === null || data === undefined) reply(0x11, [index, 0xff, feature, address, 2]); else reply(0x11, [index, feature, address, ...data]);
      return b.length;
    }
    async close() { if (open.get(this.id) === this) open.delete(this.id); }
  }
  const hid = {
    devicesAsync: async () => (mouse.gone ? [] : infos),
    HID: class { constructor(p) { this.h = new Handle(p); } getReportDescriptor() { return this.h.getReportDescriptor(); } close() {} },
    HIDAsync: { open: async (p) => { const h = new Handle(p); open.set(h.id, h); return h; } },
  };
  mouse.unplug = () => { mouse.gone = true; for (const h of [...open.values()]) h.emit('error', new Error('débranchée')); };
  return { hid, mouse, infos, lib };
}

module.exports = { fakeLogitech };
