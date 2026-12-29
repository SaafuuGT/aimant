'use strict';
/**
 * Qui est branché, sans déranger personne.
 *
 * La recherche de node-hid ouvre TOUS les appareils et leur redemande leur nom.
 * Certains récepteurs de souris (Attack Shark X11 Pro…) s'arrêtent un instant à
 * chaque fois : répétée, elle donne des à-coups. Ici, Windows donne la liste des
 * chemins, sans rien ouvrir. node-hid ne sert plus qu'une fois par appareil,
 * quand il vient d'être branché, et seulement si Aimant sait s'en servir.
 */

let api = null;
/** Chemins des interfaces HID présentes. `null` si Windows ne répond pas (ou ailleurs que sous Windows). */
function systemPaths() {
  if (process.platform !== 'win32') return null;
  try {
    if (!api) {
      const koffi = require('koffi');
      const lib = koffi.load('cfgmgr32.dll');
      api = {
        size: lib.func('uint32_t __stdcall CM_Get_Device_Interface_List_SizeW(_Out_ uint32_t *len, const uint8_t *guid, void *id, uint32_t flags)'),
        list: lib.func('uint32_t __stdcall CM_Get_Device_Interface_ListW(const uint8_t *guid, void *id, _Out_ uint8_t *buffer, uint32_t len, uint32_t flags)'),
        guid: Buffer.from('b2551e4d6ff1cf1188cb001111000030', 'hex'), // GUID_DEVINTERFACE_HID
      };
    }
    for (let i = 0; i < 4; i++) {
      const len = [0];
      if (api.size(len, api.guid, null, 0) !== 0) return null;
      const buf = Buffer.alloc((len[0] + 1) * 2);
      const r = api.list(api.guid, null, buf, len[0], 0);
      if (r === 0) return buf.toString('utf16le').split('\0').filter(Boolean);
      if (r !== 0x1a) return null; // CR_BUFFER_SMALL : un appareil vient d'arriver, on recommence
    }
  } catch (e) { module.exports.error = e.message; }
  return null;
}

const hex = (n) => n.toString(16).padStart(4, '0');
const idOf = (d) => `${hex(d.vendorId)}:${hex(d.productId)}`;

/** Marque et modèle, écrits dans le chemin (USB, Bluetooth et Bluetooth LE). */
function parsePath(path) {
  const m = /vid[_&]([0-9a-f]{4,8})[_&]+pid[_&]([0-9a-f]{4})/i.exec(path);
  return m && { path, vendorId: parseInt(m[1].slice(-4), 16), productId: parseInt(m[2], 16) };
}

class Usb {
  /** `ignored()` : numéros « 1d57:fa60 » que l'utilisateur a décochés. */
  constructor(hid, { ignored = () => [], paths = systemPaths } = {}) {
    Object.assign(this, { hid, ignored, paths });
    this.last = { at: -1e9, list: null };
    this.cache = new Map(); // « vid:pid » → { key, infos }
    this.names = new Map();
  }

  /** Une seconde de mémoire : le clavier, la souris et la manette posent la même question. */
  #list() {
    if (Date.now() - this.last.at > 900) this.last = { at: Date.now(), list: this.paths() };
    return this.last.list;
  }

  /** Change quand un appareil arrive ou part, ou quand on coche une case. `null` : inconnu. */
  stamp() {
    const list = this.#list();
    return list && `${[...list].sort().join('|')}#${[...this.ignored()].sort().join()}`;
  }

  /** Les chemins présents, ou `null`. */
  present() { const list = this.#list(); return list && new Set(list); }

  /** Appareils présents, sans ouvrir : [{ path, vendorId, productId }]. */
  async seen() {
    const list = this.#list();
    return list ? list.map(parsePath).filter(Boolean) : (await this.hid.devicesAsync()).filter((d) => d.path);
  }

  /** Détails des appareils que `want({ vendorId, productId })` accepte. Les décochés ne sont jamais interrogés. */
  async devices(want) {
    const off = new Set(this.ignored());
    const ok = (d) => !off.has(idOf(d)) && want(d);
    const list = this.#list();
    if (!list) return (await this.hid.devicesAsync()).filter((d) => d.path && ok(d)).map((d) => this.#name(d));
    const groups = new Map();
    for (const d of list.map(parsePath).filter(Boolean)) {
      if (!groups.has(idOf(d))) groups.set(idOf(d), { ...d, paths: [] });
      groups.get(idOf(d)).paths.push(d.path);
    }
    const out = [];
    for (const [id, g] of groups) {
      if (!ok(g)) continue;
      const key = g.paths.sort().join('|');
      if (this.cache.get(id)?.key !== key) {
        const infos = (await this.hid.devicesAsync(g.vendorId, g.productId)).filter((d) => d.path && idOf(d) === id);
        infos.forEach((d) => this.#name(d));
        this.cache.set(id, { key, infos });
      }
      out.push(...this.cache.get(id).infos);
    }
    for (const id of this.cache.keys()) if (!groups.has(id)) this.cache.delete(id);
    return out;
  }

  #name(d) { if (d.product?.trim()) this.names.set(idOf(d), d.product.trim()); return d; }
}

/**
 * Quand chercher : au démarrage, quand un appareil arrive ou part, et quelques
 * essais de plus en plus espacés si un appareil n'a pas répondu. Jamais en boucle.
 */
class Pacer {
  constructor(usb, { base = 2500, max = 300000, tries = 6 } = {}) { Object.assign(this, { usb, base, max, tries, fails: 0, next: 0, mark: undefined }); }
  poke() { this.fails = 0; this.next = 0; this.again = true; }
  due() {
    const mark = this.usb.stamp();
    if (mark !== null && mark !== this.mark) { this.fails = 0; return true; }
    return (mark === null || this.again) && this.fails < (mark === null ? Infinity : this.tries) && Date.now() >= this.next;
  }
  /** `again` : quelque chose est là mais n'a pas répondu. */
  done(again, mark = this.usb.stamp()) {
    this.mark = mark;
    this.again = again;
    this.next = Date.now() + Math.min(this.max, this.base * 2 ** this.fails);
    this.fails++;
  }
}

module.exports = { Usb, Pacer, systemPaths, parsePath, idOf };
