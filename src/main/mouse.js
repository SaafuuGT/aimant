'use strict';
/**
 * Les souris : détection, lecture, réglages, batterie.
 *
 * Les pilotes viennent de @openmouse/protocol (AGPL-3.0-or-later). Aimant n'ouvre que les
 * appareils que cette bibliothèque reconnaît par leur identifiant USB, n'écrit que sur
 * demande, et relit la souris après chaque réglage.
 *
 * Rien n'est demandé à la souris pendant qu'on s'en sert : une question envoyée à un
 * récepteur sans fil en plein mouvement peut le bloquer un instant (à-coups).
 */
const { EventEmitter } = require('node:events');
const fs = require('node:fs');
const path = require('node:path');
const { HidInterface, groupInterfaces } = require('./hidgroup');
const { Usb, Pacer, idOf } = require('./usb');
const { macOf } = require('./btbattery');
const { view, readExtra, OPS, DEFAULT_STAGES, NOT_MICE } = require('./mouse-view');

const TICK_MS = 2000;
const POLL_MS = 30000;
const POLL_HIDDEN_MS = 600000;
const STILL = 2; // secondes sans toucher au PC avant de relire, fenêtre ouverte
const STILL_HIDDEN = 10; // même chose, fenêtre fermée
/** Récepteurs Attack Shark : seuls ces modèles acceptent des questions sans se figer (X11, Delux M600 Pro, X3, IGNIX F3 Pro). */
const SHARK = 0x1d57;
const SHARK_SAFE = new Set([0x55, 0x20, 0x4d, 0xbc]);
const ASLEEP_AFTER = 2; // lectures manquées de suite avant de dire que la souris dort

/** Récepteurs qui se taisent si on écoute aussi leurs autres collections. */
const ONLY_PAGE = [{ brand: 'Scyrox', page: 0xff02 }, { brand: 'Lamzu', vid: 0x3554, page: 0xff02 }];
/** Claviers qui partagent la marque d'une souris : c'est l'autre moitié d'Aimant qui s'en occupe. */
const KEYBOARD_VIDS = [0x1ca2, 0x371c];

let library = null;
/** Les pilotes ont été écrits pour un navigateur : deux objets à leur fournir. */
function loadLibrary(dir) {
  library ??= (async () => {
    globalThis.window ??= globalThis;
    if (!Object.getOwnPropertyDescriptor(globalThis, 'localStorage')?.value) {
      Object.defineProperty(globalThis, 'localStorage', { value: fileStorage(dir), configurable: true, writable: true });
    }
    return import('@openmouse/protocol/drivers');
  })();
  return library;
}

/** Certaines souris ne savent pas relire leurs réglages : leur pilote garde ici ce qu'il a envoyé. */
function fileStorage(dir) {
  const file = dir && path.join(dir, 'souris.json');
  let data = {};
  try { data = JSON.parse(fs.readFileSync(file, 'utf8')); } catch { /* premier usage */ }
  const save = () => { if (file) { try { fs.mkdirSync(dir, { recursive: true }); fs.writeFileSync(file, JSON.stringify(data)); } catch { /* disque plein : sans gravité */ } } };
  return {
    getItem: (k) => (Object.hasOwn(data, k) ? data[k] : null),
    setItem: (k, v) => { data[k] = String(v); save(); },
    removeItem: (k) => { delete data[k]; save(); },
  };
}

const hex = (n) => n.toString(16).padStart(4, '0');
const matches = (f, d) => (f.vendorId === undefined || f.vendorId === d.vendorId) && (f.productId === undefined || f.productId === d.productId)
  && (f.usagePage === undefined || f.usagePage === d.usagePage) && (f.usage === undefined || f.usage === d.usage);

class MouseService extends EventEmitter {
  /** `busy()` : chemins HID déjà pris par le clavier. `idle()` : secondes depuis le dernier geste sur le PC. */
  constructor({ dir = null, hid = null, demo = false, prefs = () => ({}), savePrefs = () => {}, busy = () => [], usb = null, idle = () => Infinity } = {}) {
    super();
    Object.assign(this, { dir, hid, demo, prefs, savePrefs, busy, idle });
    this.usb = usb || new Usb(hid, { paths: () => null });
    this.pacer = new Pacer(this.usb, { base: 6000 });
    this.status = { state: 'search' };
    this.client = null;
    this.others = [];
    this.refused = new Map(); // interface → { until, reason }
    this.tail = Promise.resolve();
    this.visible = false;
    this.missed = 0;
  }

  start() { this.stopped = false; this.pacer.poke(); this.#tick(); }
  async stop() { this.stopped = true; clearTimeout(this.timer); clearTimeout(this.pollTimer); await this.#drop(); }

  /** Fenêtre ouverte sur la souris : on relit plus souvent. */
  setVisible(on) {
    if (this.visible === on) return;
    this.visible = on;
    if (this.client) this.#schedule(on && Date.now() - this.readAt > POLL_MS ? 0 : undefined);
    else if (on) { this.refused.clear(); this.pacer.poke(); }
  }

  /** Une case a changé dans Aimant : une souris décochée est rendue à Windows tout de suite. */
  async refresh() {
    if (this.client && this.usb.ignored().includes(this.id)) {
      await this.#queue(() => this.#drop());
      this.others = [];
      this.emit('state', null);
      this.#setStatus({ state: 'search' });
    } else if (this.client && this.others.some((o) => this.usb.ignored().includes(o.id))) {
      this.others = this.others.filter((o) => !this.usb.ignored().includes(o.id));
      this.#publish();
    }
    this.pacer.poke();
  }

  #setStatus(s) { this.status = s; this.emit('status', s); }
  #queue(fn) { const p = this.tail.then(fn, fn); this.tail = p.catch(() => {}); return p; }

  get id() { return this.device ? `${hex(this.device.vendorId)}:${hex(this.device.productId)}` : null; }
  get presets() {
    const saved = this.prefs().mouseDpi?.[this.id];
    return Array.isArray(saved) && saved.length === 4 && saved.every(Number.isInteger) ? saved : DEFAULT_STAGES;
  }

  view() {
    if (!this.client || !this.raw) return null;
    return view(this.client, this.raw, this.extra, { id: this.id, presets: this.presets, others: this.others, asleep: this.missed >= ASLEEP_AFTER, quiet: !!this.device?.quiet });
  }
  #publish() { this.emit('state', this.view()); }

  // ---- recherche --------------------------------------------------------

  /** Regarde la liste des appareils (sans rien ouvrir) ; ne cherche que si elle a changé. */
  #tick() {
    clearTimeout(this.timer);
    if (this.stopped) return;
    if (this.client) {
      const here = this.demo ? null : this.usb.present();
      if (here && this.device.parts?.length && !this.device.parts.some((p) => here.has(p.path))) this.#lost(this.device);
    } else if (this.demo || this.pacer.due()) this.#search();
    this.timer = setTimeout(() => this.#tick(), TICK_MS);
    this.timer.unref?.();
  }

  async #search() {
    if (this.client || this.stopped || this.searching) return;
    this.searching = true;
    const mark = this.demo ? null : this.usb.stamp();
    let failed = false;
    try {
      if (this.demo) await this.#demo(); else if (this.hid) await this.#scan();
    } catch (e) {
      failed = true;
      this.#setStatus({ state: 'error', message: e.message });
    }
    this.searching = false;
    // Une souris endormie ne répond pas : quelques essais espacés, puis on attend.
    if (!this.demo) this.pacer.done(failed || [...this.refused.values()].some((r) => r.until !== Infinity), mark);
  }

  async #demo() {
    if (this.usb.ignored().includes('3554:f58a')) return;
    const { DemoMouse } = require('./mouse-sim');
    this.device = { vendorId: 0x3554, productId: 0xf58a };
    this.client = new DemoMouse();
    await this.#read();
    this.#ready();
  }

  /** Une entrée par interface qu'un pilote accepte, la meilleure d'abord. */
  async #candidates() {
    const lib = await loadLibrary(this.dir);
    const taken = new Set(this.busy());
    const all = await this.usb.devices((d) => !KEYBOARD_VIDS.includes(d.vendorId) && isMouse(lib, d));
    const now = Date.now();
    const groups = groupInterfaces(all).filter((g) => g.infos.some((d) => lib.SUPPORTED_HID_FILTERS.some((f) => matches(f, d))) && !g.infos.some((d) => taken.has(d.path)));
    const present = new Set(groups.map((g) => g.key));
    for (const key of this.refused.keys()) if (!present.has(key)) this.refused.delete(key); // rebranchée : on réessaie
    const out = [];
    for (const g of groups) {
      if ((this.refused.get(g.key)?.until ?? 0) > now) continue;
      const device = new HidInterface(this.hid, g, () => this.#lost(device));
      const fits = lib.DEVICE_DRIVERS.filter((d) => { try { return d.supports(device); } catch { return false; } }).sort((a, b) => b.score(device) - a.score(device));
      const driver = fits[0];
      if (!driver) { if (!(await this.#razer(device, out))) this.refused.set(g.key, { until: Infinity, reason: 'aucun pilote' }); continue; }
      const only = ONLY_PAGE.find((r) => r.brand === driver.brand && (!r.vid || r.vid === device.vendorId));
      if (only) device.onlyPage = only.page;
      if (device.vendorId === SHARK && driver.brand === 'Attack Shark') device.quiet = true;
      const client = driver.create(device);
      if (!client || NOT_MICE.test(client.constructor.name)) { this.refused.set(g.key, { until: Infinity, reason: 'clavier' }); continue; }
      out.push({ device, client, score: driver.score(device), brand: driver.brand });
    }
    return out.sort((a, b) => b.score - a.score);
  }

  /** Windows cache le descripteur des Razer : leur numéro de modèle suffit, et la bonne interface est celle qui répond. */
  async #razer(device, out) {
    if (device.vendorId !== 0x1532) return false;
    const [products, main, v4, viper, mini, cobra, naga] = await Promise.all([
      import('@openmouse/protocol/razer-devices'), import('@openmouse/protocol/drivers/razer/hid'), import('@openmouse/protocol/drivers/razer/viper-v4-pro-hid'),
      import('@openmouse/protocol/drivers/razer/viper-hid'), import('@openmouse/protocol/drivers/razer/viper-mini-hid'),
      import('@openmouse/protocol/drivers/razer/cobra-hid'), import('@openmouse/protocol/drivers/razer/naga-hid'),
    ]);
    const pid = device.productId;
    const Client = v4.VIPER_V4_PRO_PRODUCTS.has(pid) ? v4.RazerViperV4ProHidClient : pid === viper.VIPER_PRODUCT_ID ? viper.RazerViperHidClient
      : pid === mini.VIPER_MINI_PRODUCT_ID ? mini.RazerViperMiniHidClient : pid === cobra.COBRA_PRODUCT_ID ? cobra.RazerCobraHidClient
        : pid === naga.NAGA_V2_HYPERSPEED_PRODUCT_ID ? naga.RazerNagaHidClient : products.RAZER_PRODUCTS.has(pid) ? main.RazerHidClient : null;
    if (!Client) return false;
    out.push({ device, client: new Client(device), score: 1, brand: 'Razer' });
    return true;
  }

  async #scan() {
    const list = await this.#candidates();
    const found = [];
    for (const c of list) {
      if (this.stopped) return;
      // Une fois l'interface trouvée, les autres du même appareil sont inutiles.
      if (found.some((f) => f.device.vendorId === c.device.vendorId && f.device.productId === c.device.productId && Number.isFinite(f.status.batteryPercent))) continue;
      try {
        await c.client.open?.();
        c.status = await c.client.readStatus();
        if (c.device.quiet && SHARK_SAFE.has(c.device.heard)) { c.device.quiet = false; c.status = await c.client.readStatus(); }
        found.push(c);
      } catch (e) {
        const never = e.name === 'NotAMouseError' || /not a mouse/i.test(e.message);
        this.refused.set(c.device.key, { until: never ? Infinity : Date.now() + 12000, reason: `${c.brand} : ${e.message}` });
      }
      await c.client.close?.().catch(() => {});
      await c.device.close();
    }
    if (!found.length) { if (this.status.state !== 'search') this.#setStatus({ state: 'search' }); return; }
    // Deux interfaces du même appareil : celle qui donne la batterie.
    const best = new Map();
    const rank = (c) => (Number.isFinite(c.status.batteryPercent) ? 2 : 0) + (c.status.ui?.receiverOnly ? 0 : 1);
    for (const c of found) {
      const id = `${hex(c.device.vendorId)}:${hex(c.device.productId)}`;
      if (!best.has(id) || rank(c) > rank(best.get(id))) best.set(id, c);
    }
    const choice = best.get(this.prefs().mouse) || [...best.values()].sort((a, b) => rank(b) - rank(a))[0];
    this.others = [...best].map(([id, c]) => ({ id, name: c.status.name || c.brand }));
    if (this.stopped || this.usb.ignored().includes(idOf(choice.device))) return;
    await this.#open(choice);
    if (this.stopped) await this.#drop();
  }

  async #open({ device, client }) {
    this.device = device;
    this.client = client;
    this.extra = null;
    this.missed = 0;
    try {
      await client.open?.();
      await this.#read({ full: true });
      this.#ready();
    } catch (e) {
      await this.#drop();
      throw e;
    }
  }

  #ready() {
    this.#setStatus({ state: 'ready' });
    this.#publish();
    this.#schedule();
  }

  async #drop() {
    const { client, device } = this;
    this.client = null; this.device = null; this.raw = null; this.extra = null;
    clearTimeout(this.pollTimer);
    if (!client) return;
    // Un pilote peut attendre une réponse qui ne viendra plus.
    await Promise.race([Promise.resolve(client.close?.()).catch(() => {}), new Promise((r) => setTimeout(r, 1500).unref?.())]);
    await device?.retire?.();
  }

  #lost(device) {
    if (this.device !== device || !this.client) return;
    this.#drop().then(() => {
      this.others = [];
      this.#setStatus({ state: 'search' });
      this.emit('state', null);
      this.pacer.poke();
      clearTimeout(this.timer);
      if (!this.stopped) this.timer = setTimeout(() => this.#tick(), 700);
    });
  }

  // ---- lecture ----------------------------------------------------------

  /** `full` : tous les réglages. Sinon le strict nécessaire (batterie, DPI actif), quand la souris le permet. */
  async #read({ fresh = false, full = fresh } = {}) {
    if (this.device.quiet && !this.device.mute && SHARK_SAFE.has(this.device.heard)) { this.device.quiet = false; full = true; }
    let st;
    try { st = await this.client.readStatus(full); } catch (e) {
      if (this.device?.vendorId !== SHARK || !full) throw e;
      this.device.quiet = true; // ce récepteur ne répond pas aux questions : on n'insiste pas
      this.device.mute = true;
      st = await this.client.readStatus();
    }
    if (!st || !st.brand) throw new Error('Réponse illisible.');
    // La mémoire interne des Logitech est longue à lire : seulement au branchement et après un réglage.
    if (!this.extra) this.extra = await readExtra(this.client, st);
    else if (fresh && this.extra.onboard !== undefined) this.extra = await readExtra(this.client, st, this.extra);
    this.raw = st;
    this.readAt = Date.now();
    this.missed = 0;
  }

  /** Adresse Bluetooth, si la souris est branchée comme ça. */
  get mac() { return macOf(this.device?.parts?.[0]?.path || ''); }

  get le() { return /00001812-/.test(this.device?.parts?.[0]?.path || ''); }

  /** Relire dès que la souris est posée (bouton « Actualiser »). */
  soon() { if (this.client) { this.hurry = true; this.#schedule(1500); } }

  #schedule(ms = this.visible ? POLL_MS : POLL_HIDDEN_MS) {
    clearTimeout(this.pollTimer);
    this.pollTimer = setTimeout(() => this.#poll(), ms);
    this.pollTimer.unref?.();
  }

  #poll() {
    clearTimeout(this.pollTimer);
    // La souris sert : on ne lui demande rien, on repassera.
    if (!this.demo && this.idle() < (this.visible || this.hurry ? STILL : STILL_HIDDEN)) return this.#schedule(this.visible || this.hurry ? 1500 : 5000);
    this.hurry = false;
    return this.#queue(async () => {
      if (!this.client) return;
      const { client } = this;
      try { await this.#read(); } catch { this.missed++; }
      if (this.client !== client) return;
      this.#publish();
      this.#schedule();
    });
  }

  // ---- réglages ---------------------------------------------------------

  /** `name` : une clé de OPS. La valeur montrée ensuite est toujours celle relue dans la souris. */
  set(name, arg) {
    if (!Object.hasOwn(OPS, name)) return Promise.reject(new Error('refusé'));
    return this.#queue(async () => {
      if (!this.client || !this.raw) throw Object.assign(new Error('nomouse'), { code: 'nomouse' });
      const { client } = this;
      const env = { presets: this.presets, savePresets: (list) => this.savePrefs({ mouseDpi: { ...this.prefs().mouseDpi, [this.id]: list } }) };
      let check = null;
      let failure = null;
      try { check = await OPS[name](client, this.raw, this.extra, arg, env); } catch (e) { failure = e.code ? e : Object.assign(new Error(e.message), { code: 'mouserefused', detail: e.message }); }
      if (this.client !== client) { if (failure) throw failure; return; } // redémarrée par le réglage : la recherche la retrouvera
      try { await this.#read({ fresh: true }); } catch { this.missed++; check = null; }
      if (this.client !== client) { if (failure) throw failure; return; }
      this.#publish();
      this.#schedule();
      if (failure) throw failure;
      if (check && !check(this.raw, this.extra)) throw Object.assign(new Error('mousekept'), { code: 'mousekept' });
    });
  }

  /** Une autre souris branchée. */
  async choose(id) {
    this.savePrefs({ mouse: id });
    if (id === this.id) return;
    await this.#queue(() => this.#drop());
    this.emit('state', null);
    this.#setStatus({ state: 'search' });
    this.refused.clear();
    await this.#search();
  }

  diagnostic() { return [...this.refused].map(([key, r]) => `${key.slice(0, 40)}  ${r.reason}`); }
}

/** Marques et modèles que la bibliothèque sait régler. */
const isMouse = (lib, d) => d.vendorId === 0x1532 || lib.SUPPORTED_HID_FILTERS.some((f) => (f.vendorId === undefined || f.vendorId === d.vendorId) && (f.productId === undefined || f.productId === d.productId));

module.exports = { isMouse, MouseService, loadLibrary };
