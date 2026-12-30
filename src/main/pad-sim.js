'use strict';
/** Manettes simulées (démo et tests) : même forme d'appels que node-hid. */
const { EventEmitter } = require('node:events');
const { encodeSlot, SLOTS } = require('./dualsense');

const PATHS = {
  edge: '\\\\?\\HID#VID_054C&PID_0DF2&MI_03#9&1&0&0000#{4d1e55b2}',
  ds5: '\\\\?\\HID#{00001124-0000-1000-8000-00805f9b34fb}_VID&0002054c_PID&0ce6#9&2&0&0000#{4d1e55b2}',
  ds4: '\\\\?\\HID#{00001124-0000-1000-8000-00805f9b34fb}_VID&0002054c_PID&09cc#9&3&0&0000#{4d1e55b2}',
};
const PIDS = { edge: 0x0df2, ds5: 0x0ce6, ds4: 0x09cc };

function simPads(kinds = ['edge', 'ds5'], { animate = false, full = true, rate = 20 } = {}) {
  const sim = { wrote: [], features: [], opened: [], gone: new Set(), battery: { edge: 0x07, ds5: 0x04, ds4: 0x06 }, sticks: [128, 128, 128, 128], hat: 8, l2: 0, r2: 0, full, reads: 0 };
  const empty = () => [0, 1, 2].map(() => { const b = Buffer.alloc(64); b[1] = 16; return b; });
  sim.slots = { square: empty(), cross: empty(), circle: empty() };
  sim.slots.square = encodeSlot(empty(), 'square', { name: 'FPS', l2: [0, 90], r2: [0, 90], right: { type: 2, level: 7 } }, { now: 1.7e12 });
  sim.slots.cross = encodeSlot(empty(), 'cross', { name: 'Course', l2: [10, 255], r2: [10, 255] }, { now: 1.7e12 });
  const pending = {};
  class Handle extends EventEmitter {
    constructor(kind) {
      super();
      this.kind = kind;
      this.on('newListener', (e) => { if (e === 'data' && !this.timer) this.timer = setInterval(() => this.emit('data', sim.report(kind)), rate); });
      this.on('removeListener', () => { if (!this.listenerCount('data')) { clearInterval(this.timer); this.timer = null; } });
    }
    async write(b) { sim.wrote.push({ kind: this.kind, b: Buffer.from(b) }); if (this.kind !== 'edge') sim.full = true; return b.length; }
    async getFeatureReport(id, n) {
      sim.reads++;
      if (id === 9 || id === 0x12) return Buffer.concat([Buffer.from([id, 6, 5, 4, 3, 2, 1]), Buffer.alloc(n - 7)]);
      if (id === 5 || id === 2) { sim.full = true; return Buffer.alloc(n); }
      const slot = Object.keys(SLOTS).find((k) => id >= SLOTS[k].read && id < SLOTS[k].read + 3);
      const b = Buffer.from(sim.slots[slot][id - SLOTS[slot].read]);
      b[0] = id;
      return b;
    }
    async sendFeatureReport(b) {
      const f = Buffer.from(b);
      sim.features.push({ kind: this.kind, b: f });
      const slot = Object.keys(SLOTS).find((k) => SLOTS[k].write === f[0]);
      if (slot && !sim.stubborn) { (pending[slot] ||= [])[f[1]] = f; if (f[1] === 2) { sim.slots[slot] = pending[slot]; delete pending[slot]; } }
      if (f[0] === 0x68) sim.slots[['square', 'cross', 'circle'][f[1] - 2]] = empty();
      return b.length;
    }
    async close() { clearInterval(this.timer); this.timer = null; this.removeAllListeners(); }
  }
  sim.report = (kind) => {
    if (animate) { const t = Date.now() / 900; sim.l2 = Math.max(0, Math.round(Math.sin(t) * 255)); sim.r2 = Math.max(0, Math.round(Math.cos(t * 0.8) * 255)); }
    const usb = kind === 'edge';
    if (!usb && !sim.full) return Buffer.concat([Buffer.from([1, ...sim.sticks, sim.hat, 0, 0, sim.l2, sim.r2]), Buffer.alloc(68)]);
    const d = Buffer.alloc(usb ? 64 : 78);
    const head = kind === 'ds4' ? 2 : usb ? 0 : 1;
    d[0] = usb ? 1 : kind === 'ds4' ? 0x11 : 0x31;
    d.set(sim.sticks, head + 1);
    if (kind === 'ds4') { d.set([sim.hat, 0, 0, sim.l2, sim.r2], head + 5); d[head + 30] = sim.battery.ds4; d[head + 35] = 128; d[head + 39] = 128; } else { d.set([sim.l2, sim.r2, 0, sim.hat], head + 5); d[head + 33] = 128; d[head + 37] = 128; d[head + 53] = sim.battery[kind]; }
    return d;
  };
  sim.hid = {
    devicesAsync: async () => kinds.filter((k) => !sim.gone.has(k)).map((k) => ({ vendorId: 0x054c, productId: PIDS[k], usagePage: 1, usage: 5, path: PATHS[k], product: 'Wireless Controller', serialNumber: k === 'edge' ? '' : 'a0b1c2d3e4f5', interface: k === 'edge' ? 3 : -1 })),
    HIDAsync: { open: async (p) => { if (sim.locked) throw new Error('refusé'); const h = new Handle(Object.keys(PATHS).find((k) => PATHS[k] === p)); sim.opened.push(h); return h; } },
  };
  sim.unplug = (kind) => { sim.gone.add(kind); sim.opened.filter((h) => h.kind === kind).forEach((h) => h.emit('error', new Error('débranchée'))); };
  return sim;
}

module.exports = { simPads, PATHS };
