'use strict';
/**
 * Les manettes : batterie, extinction automatique, gâchettes PS5, profils de la DualSense Edge.
 *
 * Aimant ne remplace pas Steam : pas de manette virtuelle, pas de touches changées, aucun appareil
 * réservé ni caché. Il ouvre la manette en partage, l'écoute par petits moments, et ne lui écrit que
 * sur demande. Les lumières et les vibrations, dont Steam s'occupe, ne sont jamais touchées.
 * Les appareils Valve (Steam Controller, Steam Deck) ne sont jamais ouverts.
 */
const { EventEmitter } = require('node:events');
const fs = require('node:fs');
const path = require('node:path');
const { Usb, Pacer, idOf } = require('./usb');
const ds = require('./dualsense');

const TICK_MS = 1000;
const LISTEN_MS = 400;
const EVERY_MS = 5000; // écoute, si l'extinction automatique est active
const EVERY_SLOW_MS = 60000; // sinon, juste la batterie
const LIVE_MS = 40;

const DEFAULTS = { off: 0, sleepOff: false, full: false, soften: 0, left: { mode: 'off', start: 2, force: 4 }, right: { mode: 'off', start: 2, force: 4 } };
const isSony = (d) => d.vendorId === ds.SONY && !!ds.MODELS[d.productId];
/** Manettes que Windows voit comme des Xbox (chemin en « IG_ »), sauf celles de Valve. */
const isXbox = (d) => d.vendorId !== 0x28de && /&IG_/i.test(d.path || '');
const isPad = (d) => isSony(d) || isXbox(d);
const fail = (code) => Object.assign(new Error(code), { code });

class PadService extends EventEmitter {
  constructor({ usb = null, hid = null, dir = null, prefs = () => ({}), savePrefs = () => {}, disconnect = () => false, xbox = () => [], now = Date.now } = {}) {
    super();
    Object.assign(this, { hid, dir, prefs, savePrefs, disconnect, xbox, now });
    this.usb = usb || new Usb(hid, { paths: () => null });
    this.pacer = new Pacer(this.usb, { base: 6000 });
    this.pads = new Map(); // chemin → manette
    this.others = [];
    this.locked = null;
    this.visible = false;
    this.tail = Promise.resolve();
  }

  get options() { const o = this.prefs().pads || {}; return { ...DEFAULTS, ...o, left: { ...DEFAULTS.left, ...o.left }, right: { ...DEFAULTS.right, ...o.right } }; }

  start() { this.stopped = false; this.pacer.poke(); this.#tick(); }
  async stop() { this.stopped = true; clearTimeout(this.timer); for (const p of [...this.pads.values()]) await this.#close(p); }
  #queue(fn) { const p = this.tail.then(fn, fn); this.tail = p.catch(() => {}); return p; }

  view() {
    return {
      pads: [...this.pads.values()].map((p) => ({
        key: p.key, id: p.id, mac: p.mac, name: p.name, bt: p.bt, battery: p.battery, full: p.full, ds5: !!p.model.ds5,
        edge: p.model.edge ? { usb: !p.bt, slots: p.slots && Object.fromEntries(Object.entries(p.slots).map(([k, v]) => [k, { ...ds.slotView(v), changed: !!p.origin && !ds.sameSlot(v, p.origin[k]) }])), error: p.slotError || null } : null,
      })),
      xbox: this.others, locked: this.locked, options: this.options,
    };
  }
  #publish() { this.emit('state', this.view()); }

  /** Page manette à l'écran : on écoute en continu, pour montrer les gâchettes. */
  setVisible(on) {
    if (this.visible === on) return;
    this.visible = on;
    if (on) { this.pacer.poke(); for (const p of this.pads.values()) p.next = 0; }
    this.#tick();
  }

  async refresh() {
    const off = this.usb.ignored();
    for (const p of [...this.pads.values()]) if (off.includes(p.id)) await this.#close(p);
    this.pacer.poke();
    this.#publish();
  }

  // ---- surveillance -----------------------------------------------------

  #tick() {
    clearTimeout(this.timer);
    if (this.stopped) return;
    this.timer = setTimeout(() => this.#tick(), TICK_MS);
    this.timer.unref?.();
    if (!this.busy) { this.busy = true; this.#round().catch(() => {}).finally(() => { this.busy = false; }); }
  }

  async #round() {
    const here = this.usb.present();
    if (here) for (const p of [...this.pads.values()]) if (!here.has(p.key)) await this.#close(p, true);
    if (this.pacer.due()) await this.#scan();
    const t = this.now();
    for (const p of [...this.pads.values()]) {
      if (this.visible) this.#listen(p);
      else if (p.listening && t >= p.until) this.#deaf(p);
      else if (!p.listening && t >= p.next) { this.#listen(p); p.until = t + LISTEN_MS; p.next = t + (this.options.off && p.bt ? EVERY_MS : EVERY_SLOW_MS); }
      const minutes = this.options.off;
      if (p.bt && minutes && t - p.activeAt >= minutes * 60000) await this.off(p.key).catch(() => { p.activeAt = t; });
    }
    if (this.hasXbox && t >= (this.nextXbox || 0)) {
      this.nextXbox = t + (this.visible ? 20000 : 60000);
      let list = [];
      try { list = this.xbox(); } catch { this.hasXbox = false; }
      if (JSON.stringify(list) !== JSON.stringify(this.others)) { this.others = list; this.#publish(); }
    }
  }

  async #scan() {
    const mark = this.usb.stamp();
    let retry = false;
    const infos = await this.usb.devices(isPad);
    const xbox = infos.some(isXbox);
    if (xbox && !this.hasXbox) this.nextXbox = 0;
    this.hasXbox = xbox;
    if (!xbox && this.others.length) { this.others = []; this.#publish(); }
    let locked = null;
    for (const info of infos.filter((d) => isSony(d) && !isXbox(d) && (d.usagePage === undefined || (d.usagePage === 1 && d.usage === 5)))) {
      if (this.pads.has(info.path) || this.stopped) continue;
      try { await this.#open(info); } catch { retry = true; locked = ds.MODELS[info.productId].name; }
    }
    this.pacer.done(retry, mark);
    if (this.locked !== locked) { this.locked = locked; this.#publish(); }
  }

  async #open(info) {
    const dev = await this.hid.HIDAsync.open(info.path);
    const model = ds.MODELS[info.productId];
    const p = {
      key: info.path, id: idOf(info), name: model.name, model, dev, seq: 0, battery: null, full: null, activeAt: this.now(), next: 0,
      bt: /00001124-0000-1000-8000-00805f9b34fb/i.test(info.path) || info.interface === -1,
      serial: String(info.serialNumber || '').replace(/[^0-9a-f]/gi, '').toLowerCase(),
    };
    dev.on('error', () => this.#close(p, true));
    p.mac = p.serial.length === 12 ? p.serial : p.bt ? null : await this.#address(p);
    this.pads.set(p.key, p);
    p.onData = (d) => this.#heard(p, Buffer.from(d));
    if (p.bt && this.options.full) await this.#fullMode(p);
    if (!p.bt && this.#wanted()) await this.#send(p).catch(() => {});
    if (model.edge && !p.bt) this.#queue(() => this.#readSlots(p)).then(() => this.#publish()).catch(() => {});
    this.#publish();
  }

  /** Par câble, la manette donne son adresse Bluetooth : c'est la même manette, avec ou sans fil. */
  async #address(p) {
    try {
      const b = Buffer.from(await p.dev.getFeatureReport(p.model.ds5 ? 0x09 : 0x12, p.model.ds5 ? 20 : 16));
      const mac = Buffer.from(b.subarray(1, 7)).reverse().toString('hex');
      return b.length >= 7 && !/^0*$/.test(mac) ? mac : null;
    } catch { return null; }
  }

  async #close(p, lost = false) {
    if (this.pads.get(p.key) !== p) return;
    this.pads.delete(p.key);
    p.closed = true;
    try { await p.dev.close(); } catch { /* déjà partie */ }
    if (lost) this.pacer.poke();
    this.#publish();
  }

  #listen(p) { if (!p.listening) { p.listening = true; p.dev.on('data', p.onData); } }
  #deaf(p) { if (p.listening) { p.listening = false; p.dev.removeListener('data', p.onData); } }

  #heard(p, d) {
    if (p.closed || !p.listening) return;
    const s = ds.parse(d, { ds5: p.model.ds5, bt: p.bt });
    if (!s) return;
    if (ds.moved(p.last, s)) p.activeAt = this.now();
    // Au repos, la référence suit la dérive ; en mouvement aussi, mais chaque message compte déjà.
    p.last = s;
    let change = false;
    if (s.full !== p.full) {
      p.full = s.full;
      change = true;
      // Steam ou un jeu a activé le mode complet : les gâchettes choisies peuvent partir sans rien changer pour lui.
      if (s.full && p.bt && this.#wanted()) this.#send(p).catch(() => {});
    }
    if (s.battery && JSON.stringify(s.battery) !== JSON.stringify(p.battery)) {
      p.battery = s.battery;
      change = true;
    }
    if (change) this.#publish();
    if (this.visible && this.now() - (p.shown || 0) >= LIVE_MS) { p.shown = this.now(); this.emit('live', { key: p.key, l2: s.l2, r2: s.r2 }); }
  }

  // ---- réglages ---------------------------------------------------------

  /** Quelque chose à envoyer au branchement ? Rien, si l'utilisateur a tout laissé d'origine. */
  #wanted() { const o = this.options; return o.left.mode !== 'off' || o.right.mode !== 'off' || o.soften > 0; }

  async #send(p, { all = false } = {}) {
    if (!p.model.ds5) return;
    const o = this.options;
    await p.dev.write(ds.output({ bt: p.bt, seq: p.seq++, left: all || o.left.mode !== 'off' ? o.left : undefined, right: all || o.right.mode !== 'off' ? o.right : undefined, soften: all || o.soften ? o.soften : undefined }));
  }

  /** Comme Steam : lire ce rapport passe la manette en mode complet, avec la batterie. */
  async #fullMode(p) { try { await p.dev.getFeatureReport(p.model.ds5 ? 0x05 : 0x02, p.model.ds5 ? 41 : 37); } catch { /* restera en mode simple */ } }

  async set(patch) {
    const o = this.options;
    const next = { ...o };
    for (const [k, v] of Object.entries(patch)) {
      if (k === 'off' && [0, 5, 10, 15, 30, 60].includes(v)) next.off = v;
      else if (['sleepOff', 'full'].includes(k)) next[k] = !!v;
      else if (k === 'soften' && Number.isInteger(v) && v >= 0 && v <= 7) next.soften = v;
      else if (k === 'left' || k === 'right') { const t = { ...o[k], ...v }; if (t.mode === 'click') t.start = Math.min(7, Math.max(2, t.start)); ds.trigger(t); next[k] = { mode: t.mode, start: t.start, force: t.force }; } else throw fail('valeur');
    }
    this.savePrefs({ pads: next });
    if ('off' in patch) for (const p of this.pads.values()) { p.activeAt = this.now(); p.next = 0; }
    if (patch.full) for (const p of this.pads.values()) if (p.bt) await this.#fullMode(p);
    if (['left', 'right', 'soften'].some((k) => k in patch)) for (const p of this.pads.values()) await this.#send(p, { all: true });
    this.#publish();
  }

  /** Éteint une manette Bluetooth. */
  async off(key) {
    const p = this.pads.get(key);
    if (!p || !p.bt) throw fail('padusb');
    let done = false;
    try { done = this.disconnect(p.serial); } catch { /* l'autre méthode prend le relais */ }
    if (!done && p.model.ds5) { await p.dev.sendFeatureReport(ds.powerOff()); done = true; }
    if (!done) throw fail('padoff');
    await this.#close(p);
  }

  /** Le PC se met en veille. */
  suspend() { if (this.options.sleepOff) for (const p of [...this.pads.values()]) if (p.bt) this.off(p.key).catch(() => {}); }

  // ---- profils de l'Edge ------------------------------------------------

  async #readSlots(p) {
    try {
      const out = {};
      for (const [slot, { read }] of Object.entries(ds.SLOTS)) {
        out[slot] = [];
        for (let i = 0; i < 3; i++) {
          const b = Buffer.alloc(64);
          Buffer.from(await p.dev.getFeatureReport(read + i, 64)).copy(b);
          if (b[0] !== read + i) throw new Error('réponse inattendue');
          out[slot].push(b);
        }
      }
      p.slots = out;
      p.slotError = null;
      this.#backup(p);
    } catch (e) { p.slotError = e.message; }
  }

  /** Les profils tels qu'à la toute première lecture : on peut toujours y revenir. */
  #backup(p) {
    if (p.origin) return;
    const copy = (s) => Object.fromEntries(Object.entries(s).map(([k, v]) => [k, v.map((b) => Buffer.from(b))]));
    p.origin = copy(p.slots);
    if (!this.dir) return;
    const file = path.join(this.dir, 'manettes', `${p.serial || 'edge'}.json`);
    try {
      const saved = JSON.parse(fs.readFileSync(file, 'utf8'));
      p.origin = Object.fromEntries(Object.keys(ds.SLOTS).map((k) => [k, saved[k].map((h) => Buffer.from(h, 'hex'))]));
    } catch {
      try {
        fs.mkdirSync(path.dirname(file), { recursive: true });
        fs.writeFileSync(file, JSON.stringify(Object.fromEntries(Object.entries(p.slots).map(([k, v]) => [k, v.map((b) => b.toString('hex'))]))));
      } catch { /* disque plein : la copie en mémoire suffit pour cette fois */ }
    }
  }

  #edge(key, slot) {
    const p = this.pads.get(key);
    if (!p?.model.edge || p.bt || !p.slots) throw fail('edgeusb');
    if (!Object.hasOwn(ds.SLOTS, slot)) throw fail('valeur');
    return p;
  }

  /** Écrit un profil, puis le relit : ce qui s'affiche est ce que la manette a gardé. */
  setSlot({ key, slot, patch }) { return this.#queue(async () => { const p = this.#edge(key, slot); await this.#writeSlot(p, slot, ds.encodeSlot(p.slots[slot], slot, patch, { now: this.now() })); }); }

  restoreSlot({ key, slot }) {
    return this.#queue(async () => {
      const p = this.#edge(key, slot);
      const old = p.origin[slot];
      if (old[0][1] === 16) { await p.dev.sendFeatureReport(ds.clearSlot(slot)); await this.#check(p, () => p.slots[slot][0][1] === 16); } else await this.#writeSlot(p, slot, ds.resend(old, slot));
    });
  }

  async #writeSlot(p, slot, parts) {
    for (const b of parts) await p.dev.sendFeatureReport(b);
    await this.#check(p, () => ds.sameSlot(p.slots[slot], parts));
  }

  async #check(p, ok) {
    for (const wait of [150, 500, 1200]) {
      await new Promise((r) => setTimeout(r, wait));
      await this.#readSlots(p);
      if (!p.slotError && ok()) { this.#publish(); return; }
    }
    this.#publish();
    throw fail('padkept');
  }
}

module.exports = { PadService, isPad, DEFAULTS };
