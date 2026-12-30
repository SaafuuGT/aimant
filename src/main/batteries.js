'use strict';
/**
 * Toutes les batteries au même endroit : ce que Windows sait du Bluetooth, plus la souris et les
 * manettes qu'Aimant lit déjà. Garde le dernier niveau connu des appareils éteints.
 */
const { EventEmitter } = require('node:events');
const fs = require('node:fs');

const EVERY_MS = 30000;
const DEFAULTS = { tray: true, sort: 'low', order: [], hidden: [], alert: 15, off: true };
const ALERTS = [0, 10, 15, 20, 25, 30];
/** Pour les manettes Xbox, Windows n’a que quatre niveaux : une valeur pour les ranger, jamais affichée. */
const RANK = { empty: 3, low: 20, medium: 55, full: 100 };
const rank = (d) => d.percent ?? RANK[d.level] ?? 101;

class Batteries extends EventEmitter {
  /** `bluetooth()` : appareils vus par Windows. `own()` : ceux qu'Aimant lit lui-même. */
  constructor({ bluetooth = () => [], own = () => [], cut = () => false, join = () => false, joinable = () => false, steps = [600, 1000, 1500, 2500, 3000], file = null, prefs = () => ({}), savePrefs = () => {}, now = Date.now } = {}) {
    super();
    Object.assign(this, { bluetooth, own, cut, join, joinable, steps, file, prefs, savePrefs, now });
    this.devices = new Map();
    this.warned = new Set();
    this.moving = new Map(); // id → 'busy' | 'joining' (en cours), 'failed' | 'missing' (raté)
    try { for (const d of JSON.parse(fs.readFileSync(file, 'utf8'))) if (d.id && d.name) this.devices.set(d.id, { ...d, on: false, charging: false }); } catch { /* première fois */ }
  }

  get options() { const o = this.prefs().batteries || {}; return { ...DEFAULTS, ...o }; }

  start() { this.refresh(); this.timer = setInterval(() => this.refresh(), EVERY_MS); this.timer.unref?.(); }
  stop() { clearInterval(this.timer); }

  refresh() {
    const t = this.now();
    let bt = [];
    try { bt = this.bluetooth(); this.error = null; } catch (e) { this.error = e.message; }
    const found = new Map();
    for (const d of bt) found.set(`bt:${d.mac}`, { id: `bt:${d.mac}`, name: d.name || 'Bluetooth', kind: d.kind, link: 'bt', le: !!d.le, percent: d.percent, level: null, charging: false, on: d.on, at: d.on ? t : undefined });
    const xboxSeen = bt.some((d) => d.on && /xbox/i.test(d.name || ''));
    for (const d of this.own()) {
      if (d.level !== undefined && xboxSeen) continue; // Windows donne déjà son pourcentage en Bluetooth
      const id = d.mac ? `bt:${d.mac}` : d.id;
      const seen = found.get(id);
      // Ce qu'Aimant lit lui-même est plus frais, sauf s'il n'a pas encore de niveau.
      if (d.percent === null && d.level === undefined && seen) { Object.assign(seen, { kind: d.kind, on: true, at: t }); continue; }
      found.set(id, { id, name: d.name, kind: d.kind, link: d.link, le: seen ? seen.le : !!d.le, percent: d.percent, level: d.level ?? null, charging: !!d.charging, on: true, at: d.percent === null && !d.level ? undefined : d.at ?? t, locked: !!d.locked });
    }
    const before = JSON.stringify([...this.devices.values()]);
    for (const [id, d] of this.devices) if (!found.has(id)) Object.assign(d, { on: false, charging: false, locked: false });
    for (const [id, d] of found) {
      const old = this.devices.get(id) || {};
      const blank = d.percent === null && !d.level; // pas de lecture cette fois : on garde la dernière
      this.devices.set(id, { ...d, kind: d.kind || old.kind || null, percent: blank ? old.percent ?? null : d.percent, level: blank ? old.level ?? null : d.level, at: d.at ?? old.at ?? null });
    }
    this.#warn();
    if (JSON.stringify([...this.devices.values()]) !== before) { this.#save(); this.emit('state', this.view()); }
  }

  #save() {
    if (!this.file) return;
    // Une écriture par minute suffit, sauf quand un niveau ou un état change.
    const what = [...this.devices.values()].filter((d) => d.percent !== null || d.level).map(({ id, name, kind, link, percent, level, at, on }) => ({ id, name, kind, link, percent, level, at, on }));
    const mark = JSON.stringify(what.map((d) => ({ ...d, at: Math.floor((d.at || 0) / 600000) })));
    if (mark === this.saved) return;
    this.saved = mark;
    try { fs.writeFileSync(this.file, JSON.stringify(what)); } catch { /* disque plein : on réessaiera */ }
  }

  #warn() {
    const { alert, hidden } = this.options;
    for (const d of this.devices.values()) {
      const level = d.percent ?? (d.level === 'empty' ? 0 : 101);
      if (!d.on || d.charging || level > alert + 5) this.warned.delete(d.id);
      else if (alert && level <= alert && !hidden.includes(d.id) && !this.warned.has(d.id)) { this.warned.add(d.id); this.emit('low', d); }
    }
  }

  /**
   * Ce que le clic droit propose : 'cut' (déconnecter), 'join' (connecter), ou la raison pour laquelle
   * c'est impossible : 'usb' (câble), 'rf' (récepteur), 'le' (Bluetooth basse consommation) si l'appareil
   * est allumé ; 'pad' ou 'wake' (c'est à lui de se reconnecter) s'il est éteint.
   */
  can(d) {
    if (!d) return 'wake';
    if (d.on) return d.link !== 'bt' ? d.link : d.le ? 'le' : 'cut';
    if (d.kind === 'pad') return 'pad';
    return d.id.startsWith('bt:') && !d.le && this.joinable(d) ? 'join' : 'wake';
  }

  disconnect(id) { return this.#link(id, 'cut', this.cut, 'busy', 'failed', (d) => !d?.on || d.link !== 'bt', this.steps); }
  /** L'appareil doit être allumé et à portée : on lui laisse une douzaine de secondes. */
  connect(id) { return this.#link(id, 'join', this.join, 'joining', 'missing', (d) => !!d?.on, [...this.steps, ...this.steps.slice(-1)]); }

  /** Demande à Windows, puis attend qu'il le confirme. L'appareil reste appairé dans tous les cas. */
  async #link(id, want, action, during, failed, ok, steps) {
    const d = this.devices.get(id);
    if (this.can(d) !== want || ['busy', 'joining'].includes(this.moving.get(id))) return false;
    const say = (state) => { if (state) this.moving.set(id, state); else this.moving.delete(id); this.emit('state', this.view()); };
    say(during);
    let asked = false;
    try { asked = await action(d); } catch { /* refusé */ }
    for (const ms of asked ? steps : []) {
      await new Promise((r) => setTimeout(r, ms));
      this.refresh();
      if (ok(this.devices.get(id))) { say(null); return true; }
    }
    say(failed);
    setTimeout(() => { if (this.moving.get(id) === failed) say(null); }, 10000).unref?.();
    return false;
  }

  /** Tous les appareils, dans l'ordre choisi. Les éteints passent toujours après, sauf dans « mon ordre ». */
  view() {
    const o = this.options;
    const place = (d) => { const i = o.order.indexOf(d.id); return i < 0 ? 1e6 : i; };
    const name = (a, b) => a.name.localeCompare(b.name, 'fr', { sensitivity: 'base', numeric: true });
    const by = { low: (a, b) => b.on - a.on || rank(a) - rank(b) || name(a, b), name: (a, b) => b.on - a.on || name(a, b), mine: (a, b) => place(a) - place(b) || name(a, b) }[o.sort];
    const all = [...this.devices.values()].map((d) => ({ ...d, moving: this.moving.get(d.id) || null })).sort(by);
    return { devices: all.filter((d) => !o.hidden.includes(d.id) && (d.on || o.off)), hidden: all.filter((d) => o.hidden.includes(d.id)), lowest: this.lowest()?.id || null, options: o, error: this.error || null };
  }

  /** L'appareil allumé le plus bas, parmi ceux qu'on n'a pas masqués. */
  lowest() {
    const { hidden } = this.options;
    const on = [...this.devices.values()].filter((d) => d.on && !hidden.includes(d.id) && d.percent !== null);
    return on.sort((a, b) => a.percent - b.percent || a.name.localeCompare(b.name))[0] || null;
  }

  set(patch) {
    const next = { ...this.options };
    const list = (v) => { if (!Array.isArray(v) || v.length > 200 || v.some((x) => typeof x !== 'string' || x.length > 60)) throw Object.assign(new Error('valeur'), { code: 'valeur' }); return [...new Set(v)]; };
    for (const [k, v] of Object.entries(patch)) {
      if (k === 'tray' || k === 'off') next[k] = !!v;
      else if (k === 'sort' && ['low', 'name', 'mine'].includes(v)) {
        // On part de ce qui est à l'écran : passer à « mon ordre » ne bouscule rien.
        if (v === 'mine' && next.sort !== 'mine' && !patch.order) next.order = this.view().devices.map((d) => d.id);
        next.sort = v;
      } else if (k === 'order' || k === 'hidden') next[k] = list(v);
      else if (k === 'alert' && ALERTS.includes(v)) next.alert = v;
      else throw Object.assign(new Error('valeur'), { code: 'valeur' });
    }
    this.savePrefs({ batteries: next });
    this.#warn();
    this.emit('state', this.view());
  }
}

module.exports = { Batteries, DEFAULTS, ALERTS };
