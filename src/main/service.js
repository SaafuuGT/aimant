'use strict';
/** Garde le lien avec le clavier : connexion, file d'attente, sauvegardes, course en direct. */
const { EventEmitter } = require('node:events');
const fs = require('node:fs');
const path = require('node:path');
const { Keyboard, view, advanced, SWAP_KEY, MODELS, VID, USAGE_PAGE, USAGE } = require('./protocol');
const royuan = require('./royuan');
const arbiter = require('./arbiter');
const { BrandKeyboard, findBrand, BRANDS } = require('./brands');
const { Usb, Pacer, idOf } = require('./usb');

const SEARCH_MS = 2500;
/** Seules ces marques sont interrogées. Une souris inconnue n'est jamais dérangée. */
const KEYBOARDS = new Set([VID, arbiter.VID, ...royuan.VIDS, ...BRANDS.flatMap((b) => b.vids)]);
const isKeyboard = (d) => KEYBOARDS.has(d.vendorId);

class HidTransport {
  static async open(HID, devicePath, onLost) {
    const dev = await HID.HIDAsync.open(devicePath);
    const t = new HidTransport();
    t.dev = dev;
    dev.on('error', onLost);
    dev.on('data', (d) => t.fn?.(Buffer.from(d)));
    return t;
  }
  onReport(fn) { this.fn = fn; }
  // Windows attend un numéro de rapport (0) devant les 64 octets.
  write(r) { return this.dev.write(Buffer.concat([Buffer.from([0]), r])); }
  async close() { this.fn = null; try { await this.dev.close(); } catch { /* déjà débranché */ } }
}

/** Liaison des claviers RongYuan : « feature reports », et une seconde interface pour la course. */
class FeatureTransport {
  static async open(HID, config, events, onLost) {
    const t = new FeatureTransport();
    t.dev = await HID.HIDAsync.open(config.path);
    if (events) {
      try {
        t.events = await HID.HIDAsync.open(events.path);
        t.events.on('error', onLost); // c'est elle qui signale le débranchement
        t.events.on('data', (d) => t.fn?.(Buffer.from(d)));
      } catch { /* sans elle : tout marche sauf la course en direct */ }
    }
    return t;
  }
  onEvent(fn) { this.fn = fn; }
  send(b) { return this.dev.sendFeatureReport(b); }
  async receive() { return Buffer.from(await this.dev.getFeatureReport(0, 65)).subarray(1); }
  async close() {
    this.fn = null;
    for (const d of [this.events, this.dev]) { try { await d?.close(); } catch { /* déjà débranché */ } }
  }
}

class Service extends EventEmitter {
  /** `prefs()` : { swap: { code, layer } | null, swapOrig: [], neverSleep, enabled: [4 booléens] } */
  constructor({ dir, demo = false, hid = null, prefs = () => ({}), savePrefs = () => {}, usb = null }) {
    super();
    this.dir = dir;
    this.demo = demo;
    this.hid = hid;
    this.usb = usb || new Usb(hid, { paths: () => null });
    this.pacer = new Pacer(this.usb);
    this.taken = []; // chemins USB du clavier : le côté souris n'y touche pas
    this.prefs = prefs;
    this.savePrefs = savePrefs;
    this.kb = null;
    this.state = null;
    this.status = { state: 'search' };
    this.chain = Promise.resolve();
    this.live = false;
    this.stale = false; // le contenu du profil actif n'a pas encore été lu
    this.cache = new Map(); // profils déjà lus depuis le branchement
    this.ticket = 0;
    this.dirty = false;
  }

  start() { this.#search(); }

  /** Fenêtre ouverte : on retente un clavier qui n'avait pas répondu. */
  poke() { if (!this.kb) this.pacer.poke(); }

  /** Case décochée dans Aimant : le clavier est rendu à Windows tout de suite. */
  refresh() { if (this.kb && this.usbId && this.usb.ignored().includes(this.usbId)) this.#lost(); }

  stop() { clearTimeout(this.timer); clearTimeout(this.saveTimer); this.live = false; return this.chain.then(() => this.kb?.close()).catch(() => {}); }

  /** Une seule commande à la fois sur le câble. */
  #queue(fn) {
    const p = this.chain.then(fn);
    this.chain = p.catch(() => {});
    return p;
  }

  #setStatus(status) { this.status = status; this.emit('status', status); }

  async #search() {
    clearTimeout(this.timer);
    if (this.kb || this.stopped) return;
    const again = () => { this.timer = setTimeout(() => this.#search(), SEARCH_MS); };
    if (!this.demo && !this.pacer.due()) return again();
    const mark = this.usb.stamp();
    let retry = false;
    try {
      if (this.demo) {
        this.usbId = { monsgeek: '3151:5030', polar: '371c:a001' }[this.demo] || '1ca2:161a';
        if (this.usb.ignored().includes(this.usbId)) return again();
        if (this.demo === 'monsgeek') {
          const { RoyuanSim } = require('./royuan-sim');
          const sim = new RoyuanSim({ animate: true });
          await this.#attach(sim, 0x5030, new royuan.RoyuanKeyboard(sim, { vid: 0x3151 }));
          return;
        }
        if (this.demo === 'polar') {
          const { ArbiterSim } = require('./arbiter-sim');
          await this.#attachArbiter(new ArbiterSim(), 0xa001);
          return;
        }
        const { SimTransport } = require('./sim');
        await this.#attach(new SimTransport({ animate: true }), 5658);
        return;
      }
      const all = await this.usb.devices(isKeyboard);
      const take = (d) => { this.usbId = idOf(d); this.taken = all.filter((x) => x.vendorId === d.vendorId && x.productId === d.productId).map((x) => x.path); };
      this.taken = [];
      // Famille SparkLink (RK C61 et cousins) : le C61 d'abord s'il y en a plusieurs.
      const spark = all.filter((d) => d.vendorId === VID && d.usagePage === USAGE_PAGE && d.usage === USAGE);
      const known = spark.find((d) => MODELS[d.productId] || /C61/i.test(d.product || '')) || spark[0];
      if (known) {
        take(known);
        const t = await HidTransport.open(this.hid, known.path, () => this.#lost());
        await this.#attach(t, known.productId);
        return;
      }
      // Famille RongYuan (MonsGeek, Akko…). Le récepteur sans fil a la même interface : on l'écarte.
      const ry = all.filter((d) => royuan.VIDS.includes(d.vendorId) && d.usagePage === royuan.USAGE_PAGE && d.usage === royuan.USAGE_CONFIG);
      const wired = ry.find((d) => !/2\.4G|dongle|receiver/i.test(d.product || ''));
      if (wired) {
        const events = all.find((d) => d.vendorId === wired.vendorId && d.productId === wired.productId && d.usagePage === royuan.USAGE_PAGE && d.usage === royuan.USAGE_EVENTS);
        take(wired);
        const t = await FeatureTransport.open(this.hid, wired, events, () => this.#lost());
        await this.#attach(t, wired.productId, new royuan.RoyuanKeyboard(t, { vid: wired.vendorId }));
        return;
      }
      // Arbiter Studio Polar 75 PRO.
      const polar = all.find((d) => d.vendorId === arbiter.VID && arbiter.PIDS.includes(d.productId) && d.usagePage === arbiter.USAGE_PAGE && d.usage === arbiter.USAGE);
      if (polar) {
        take(polar);
        const t = await HidTransport.open(this.hid, polar.path, () => this.#lost());
        await this.#attachArbiter(t, polar.productId);
        return;
      }
      // Keychron, ATK, MCHOSE, AULA, SteelSeries.
      const found = !ry.length && this.hid.HID && await findBrand(this.hid, all, () => this.#lost());
      if (found) {
        take(found.device);
        const kb = new BrandKeyboard(found);
        await this.#attach(kb, found.device.productId, kb);
        return;
      }
      retry = !!ry.length;
      if (ry.length) this.#setStatus({ state: 'dongle', product: ry[0].product });
      else if (this.status.state !== 'search') this.#setStatus({ state: 'search' });
    } catch (e) {
      retry = true;
      if (e.code === 'unsupported') this.#setStatus({ state: 'unsupported', message: e.message });
      else this.#setStatus({ state: 'error', message: e.message });
    }
    this.pacer.done(retry, mark);
    again();
  }

  #attachArbiter(transport, pid) {
    return this.#attach(transport, pid, new arbiter.ArbiterKeyboard(transport, {
      start: this.prefs().polarProfile ?? 0, onProfile: (n) => this.#changedOnKeyboard(n),
    }));
  }

  /** L'utilisateur a changé de profil sur le clavier lui-même. */
  #changedOnKeyboard(n) {
    this.#queue(() => {
      const s = this.state;
      if (!s || s.profile === n) return;
      if (!this.stale) this.cache.set(s.profile, this.#content(s));
      this.state = { ...s, profile: n, ...this.cache.get(n) };
      this.stale = !this.cache.has(n);
      this.target = n;
      this.#selected(n);
      this.#publish();
    }).then(() => this.stale && this.change(() => {})).catch((e) => this.emit('warn', e.message));
  }

  /** Ce clavier ne sait pas dire quel profil est actif : on retient le dernier. */
  #selected(n) { if (this.state?.family === 'arbiter' && this.prefs().polarProfile !== n) this.savePrefs({ polarProfile: n }); }

  /** Ce qu'un profil contient, à garder en mémoire quand on le quitte. */
  #content(s) { return { global: s.global, light: s.light, keys: s.keys, ...('pair' in s ? { pair: s.pair } : {}) }; }

  /** Nombre de profils du clavier branché. */
  get slots() { return this.state ? this.view().caps?.profiles ?? 4 : 4; }

  async #attach(transport, pid, driver) {
    // Un modèle inconnu est relu à chaque tour : on ne fait pas clignoter l'écran.
    if (this.status.state !== 'unsupported') this.#setStatus({ state: 'reading' });
    const kb = driver || new Keyboard(transport);
    this.kb = kb;
    try {
      this.state = await this.#queue(() => kb.readState(pid));
    } catch (e) {
      if (this.kb === kb) this.kb = null;
      this.lastFailure = [e.message, ...(kb.trace || [])];
      await kb.close();
      throw e;
    }
    if (this.kb !== kb) return; // débranché pendant la lecture
    this.stale = false;
    this.cache.clear();
    this.target = null;
    this.dirty = false;
    this.#firstBackup();
    this.#setStatus({ state: 'ready' });
    this.#publish();
    this.#queue(() => this.#guard(() => this.#ensure())).catch((e) => this.emit('warn', e.message));
    this.#liveLoop();
  }

  #lost() {
    const kb = this.kb;
    if (!kb) return;
    this.kb = null;
    this.state = null;
    this.cache.clear();
    this.dirty = false;
    clearTimeout(this.saveTimer);
    kb.close();
    this.#setStatus({ state: 'search' });
    this.emit('state', null);
    this.pacer.poke();
    this.timer = setTimeout(() => this.#search(), 800);
  }

  /** État simplifié, selon la famille du clavier branché. */
  view() { return this.state && (this.kb?.view ? this.kb.view(this.state) : view(this.state)); }

  #publish() { this.emit('state', this.state && { ...this.view(), loading: this.stale }); }

  /** Sépare les refus du clavier (on reste connecté) des pannes de liaison. */
  async #guard(fn) {
    if (!this.kb || !this.state) throw Object.assign(new Error('nokb'), { code: 'nokb' });
    try {
      return await fn(this.kb);
    } catch (e) {
      if (e.code === 'cancelled') throw e;
      if (e.code === 'timeout' || !e.code) this.#lost();
      throw e;
    }
  }

  /** Exécute une modification, puis publie ce que le clavier a réellement gardé. */
  change(fn) {
    return this.#queue(() => this.#guard(async (kb) => {
      await this.#load();
      try {
        this.dirty = true;
        await fn(kb, this.state);
        if (this.state.family === 'royuan') this.cache.clear(); // couche Fn et couleurs communes aux profils
        this.#saveSoon();
      } catch (e) {
        if (e.code && e.code !== 'timeout') { // la valeur affichée doit rester celle du clavier
          Object.assign(this.state, await kb.readProfile(this.state));
          this.#publish();
        }
        throw e;
      }
      this.#publish();
    }));
  }

  /** Enregistre peu après le dernier réglage : le changement de profil n'a plus à l'attendre. */
  #saveSoon() {
    clearTimeout(this.saveTimer);
    this.saveTimer = setTimeout(() => this.#queue(() => this.#guard(() => this.#flush())).catch(() => {}), 1200);
  }

  async #flush() {
    if (!this.dirty) return;
    await this.kb.save();
    this.dirty = false;
  }

  /** Passe au profil n. Son contenu vient de la mémoire s'il a déjà été lu. */
  async #select(n) {
    const s = this.state;
    if (s.profile === n) return;
    await this.#flush();
    await this.kb.selectProfile(n);
    if (!this.stale) this.cache.set(s.profile, this.#content(s));
    const known = this.cache.get(n);
    this.state = { ...s, profile: n, ...known };
    this.stale = !known;
    this.#selected(n);
  }

  /** Lit le contenu du profil actif s'il est encore inconnu. */
  async #load() {
    if (!this.stale) return;
    this.state = { ...this.state, ...(await this.kb.readProfile(this.state)) };
    this.stale = false;
    this.#firstBackup();
    await this.#ensure();
  }

  /**
   * Le clavier change tout de suite ; la lecture détaillée suit en arrière-plan
   * et s'interrompt si un autre changement arrive.
   */
  async profile(n) {
    const ticket = ++this.ticket;
    this.target = n;
    const newer = () => ticket !== this.ticket;
    try {
      await this.#queue(() => (newer() ? null : this.#guard(async () => { await this.#select(n); this.#publish(); })));
    } catch (e) { if (!newer()) this.target = null; throw e; }
    this.#queue(() => (newer() ? null : this.#guard(async (kb) => {
      kb.cancelled = newer;
      try {
        if (this.stale) await this.#load();
        else this.state.light = await kb.readLight(this.state.info); // modifiable avec Fn sur le clavier
      } finally { kb.cancelled = null; }
      this.#publish();
    }))).catch((e) => { if (e.code !== 'cancelled') this.emit('warn', e.message); });
  }

  /** Profil suivant parmi ceux qui sont activés. */
  next() {
    if (!this.state) return null;
    const on = [0, 1, 2, 3].slice(0, this.slots).filter((n) => this.prefs().enabled?.[n] !== false);
    const from = this.target ?? this.state.profile;
    const to = on.find((n) => n > from) ?? on[0];
    return to === undefined || to === from ? null : this.profile(to);
  }

  /** Pose dans le profil actif la touche de changement et la veille choisies dans l'app. */
  async #ensure() {
    const { swap, swapOrig = [], neverSleep } = this.prefs();
    const s = this.state;
    if (s.family === 'brand') return; // ni touche de changement ni veille sur ces claviers
    const id = `${s.info.serial}/${s.profile}`;
    const isSwap = (o) => swap && o.code === swap.code && o.layer === swap.layer;
    // Anciennes touches de changement : on leur rend leur fonction.
    const old = swapOrig.filter((o) => o.id === id && !isSwap(o));
    const back = old.filter((o) => s.keys.find((k) => k.code === o.code)?.raw[o.layer] === SWAP_KEY);
    if (back.length) { this.dirty = true; await this.kb.writeValues(s, back.map((o) => [o.code, o.layer, o.value])); }
    let orig = swapOrig.filter((o) => !old.includes(o));
    const key = swap && s.keys.find((k) => k.code === swap.code);
    if (key && key.raw[swap.layer] !== SWAP_KEY && !(swap.layer === 0 && advanced(s, swap.code))) {
      orig = [...orig.filter((o) => !(o.id === id && isSwap(o))), { id, code: swap.code, layer: swap.layer, value: key.raw[swap.layer] }];
      this.savePrefs({ swapOrig: orig }); // noté avant d'écrire : la fonction d'origine n'est jamais perdue
      this.dirty = true;
      await this.kb.writeValues(s, [[swap.code, swap.layer, SWAP_KEY]]);
    } else if (old.length) this.savePrefs({ swapOrig: orig });
    if (neverSleep && s.light.sleep !== 0) { this.dirty = true; await this.kb.setLight(s, { sleep: 0 }); }
    if (this.dirty) this.#saveSoon();
  }

  /** Applique la touche de changement et la veille à tous les profils activés. */
  applyPrefs() {
    return this.#queue(() => this.#guard(async () => {
      if (this.state.family === 'brand') return;
      const home = this.state.profile;
      const { enabled = [] } = this.prefs();
      try {
        for (const n of [home, ...[0, 1, 2, 3].slice(0, this.slots).filter((x) => x !== home && enabled[x] !== false)]) {
          await this.#select(n);
          await this.#load();
          await this.#ensure();
        }
      } finally { // même en cas de refus, on revient au profil de départ
        if (this.kb) { await this.#select(home); await this.#load(); this.#publish(); }
      }
    }));
  }

  /** Le clavier redémarre après ces ordres : on se reconnecte. */
  reboot(fn) {
    return this.#queue(async () => {
      if (!this.kb) throw Object.assign(new Error('nokb'), { code: 'nokb' });
      await this.#flush();
      await fn(this.kb);
      await new Promise((r) => setTimeout(r, 400));
      this.#lost();
    });
  }

  setLive(on) {
    const was = this.live;
    this.live = on;
    if (on && !was) this.#liveLoop();
  }

  async #liveLoop() {
    if (this.looping) return;
    this.looping = true;
    while (this.live && this.kb && this.state) {
      try {
        const t = await this.#queue(() => (this.kb && this.state ? this.kb.readTravel(this.state) : null));
        if (t) this.emit('live', t);
      } catch (e) { if (e.code !== 'cancelled') break; }
      await new Promise((r) => setTimeout(r, 12));
    }
    this.looping = false;
    if (this.kb?.stopLive) this.#queue(() => this.kb?.stopLive()).catch(() => {});
  }

  // ---- sauvegardes --------------------------------------------------------

  #backupDir() {
    const id = (this.state.info.serial || 'clavier').replace(/[^\w-]/g, '').slice(0, 40) || 'clavier';
    return path.join(this.dir, 'sauvegardes', id);
  }

  originalPath(n) { return path.join(this.#backupDir(), `origine-profil-${n + 1}.json`); }

  /** Fonction qu'avait la touche à la première lecture de ce profil. */
  firstValue(code, layer) {
    try {
      const data = JSON.parse(fs.readFileSync(this.originalPath(this.state.profile), 'utf8'));
      return data.state.keys.find((k) => k.code === code)?.raw[layer] ?? null;
    } catch { return null; }
  }

  /** La toute première fois qu'un profil est lu, on en garde une copie intacte. */
  #firstBackup() {
    try {
      const file = this.originalPath(this.state.profile);
      if (fs.existsSync(file)) return;
      fs.mkdirSync(path.dirname(file), { recursive: true });
      fs.writeFileSync(file, JSON.stringify(this.#dump(), null, 1));
    } catch (e) { this.emit('warn', e.message); }
  }

  #dump() { return { app: 'aimant', version: 1, date: new Date().toISOString(), state: this.state }; }

  exportTo(file) { fs.writeFileSync(file, JSON.stringify(this.#dump(), null, 1)); }

  importFrom(file) {
    let data;
    try { data = JSON.parse(fs.readFileSync(file, 'utf8')); } catch { data = null; }
    const ok = data?.app === 'aimant' && Array.isArray(data.state?.keys) && data.state.light && data.state.global;
    if (!ok) return Promise.reject(Object.assign(new Error('badfile'), { code: 'badfile' }));
    return this.change(async (kb, s) => { await kb.restore(s, data.state); await this.#ensure(); });
  }

  async diagnostic() {
    if (!this.hid) return { devices: [], trace: [] };
    const all = await this.hid.devicesAsync();
    const seen = new Map();
    for (const d of all) {
      const id = `${d.vendorId}:${d.productId}`;
      if (!seen.has(id)) seen.set(id, { vid: d.vendorId, pid: d.productId, product: (d.product || '').trim() });
    }
    return { devices: [...seen.values()], trace: this.lastFailure || [] };
  }
}

module.exports = { Service, isKeyboard };
