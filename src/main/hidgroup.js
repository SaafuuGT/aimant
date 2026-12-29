'use strict';
/**
 * Une souris vue comme dans un navigateur : un appareil par interface USB.
 *
 * Windows découpe chaque interface en plusieurs « collections », avec un chemin
 * chacune. Une Logitech, par exemple, reçoit les demandes courtes sur l'une et
 * répond sur l'autre. On les regroupe, on écoute partout, et chaque rapport part
 * par le chemin qui le déclare.
 */
const { parseDescriptor } = require('./webhid');

const RAZER = 0x1532;
const FIDO = 0xf1d0; // clés de sécurité : jamais ouvertes

/** \\?\HID#VID_046D&PID_C54D&MI_02&Col01#8&1a2b3c&0&0000#{…} → même texte pour Col01 et Col02. */
function interfaceKey(info) {
  const id = `${info.vendorId}:${info.productId}`;
  const m = /^\\\\\?\\hid#(.+?)&col[0-9a-f]+#(.+)&[0-9a-f]+#/i.exec(info.path || '');
  return m ? `${id}:${m[1]}#${m[2]}`.toLowerCase() : `${id}:${info.path}`;
}

function groupInterfaces(infos) {
  const groups = new Map();
  for (const info of infos) {
    const key = interfaceKey(info);
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(info);
  }
  return [...groups].filter(([, g]) => !g.some((x) => x.usagePage === FIDO)).map(([key, list]) => ({ key, infos: list }));
}

/** Souris et clavier du système : Windows les lit lui-même, on ne peut qu'y envoyer des réglages. */
const system = (c) => c.usagePage === 1 && [1, 2, 6, 7].includes(c.usage);

const sizes = (collections, kind) => {
  const out = new Map();
  const walk = (list) => list.forEach((c) => {
    for (const r of c[kind]) out.set(r.reportId, Math.max(out.get(r.reportId) || 0, Math.ceil(r.items.reduce((n, x) => n + x.reportSize * x.reportCount, 0) / 8)));
    walk(c.children);
  });
  walk(collections);
  return out;
};

const bytesOf = (data) => Buffer.from(ArrayBuffer.isView(data) ? data.buffer.slice(data.byteOffset, data.byteOffset + data.byteLength) : data);
const bare = (info) => ({ usagePage: info.usagePage, usage: info.usage, inputReports: [], outputReports: [], featureReports: [], children: [] });

class HidInterface {
  constructor(HID, { key, infos }, onLost = () => {}) {
    this.HID = HID;
    this.key = key;
    this.vendorId = infos[0].vendorId;
    this.productId = infos[0].productId;
    this.productName = (infos.find((i) => i.product)?.product || '').trim();
    this.onLost = onLost;
    this.listeners = new Set();
    this.opened = false;
    this.onlyPage = null;
    this.quiet = false; // écoute seulement : rien n'est envoyé ni demandé à la souris
    this.heard = null; // modèle annoncé par un récepteur Attack Shark
    const paths = new Map();
    for (const info of infos) paths.set(info.path, [...(paths.get(info.path) || []), info]);
    this.parts = [...paths].map(([path, list]) => {
      let collections = null;
      if (this.vendorId !== RAZER && !list.every(system)) {
        try {
          const probe = new HID.HID(path);
          try { collections = parseDescriptor(probe.getReportDescriptor()); } finally { probe.close(); }
        } catch { /* illisible : on garde ce que Windows en dit */ }
      }
      const known = !!collections?.length;
      collections = known ? collections : list.map(bare);
      return {
        path, collections, known, system: collections.every(system),
        input: sizes(collections, 'inputReports'), output: sizes(collections, 'outputReports'), feature: sizes(collections, 'featureReports'),
      };
    });
    this.collections = this.parts.flatMap((p) => p.collections);
  }

  /** Les collections système ne servent qu'aux Razer, dont les réglages passent par là. */
  get #usable() {
    const own = this.parts.filter((p) => !p.system || this.vendorId === RAZER);
    const only = this.onlyPage === null ? [] : own.filter((p) => p.collections.some((c) => c.usagePage === this.onlyPage));
    return only.length ? only : own;
  }

  async open() {
    if (this.retired) throw new Error('Souris rendue à Windows.');
    if (this.opened) return;
    this.handles = [];
    let failure = null;
    for (const part of this.#usable) {
      try {
        const dev = await this.HID.HIDAsync.open(part.path);
        const handle = { part, dev };
        const since = Date.now();
        dev.on('error', () => {
          // Une collection que Windows refuse de lire échoue aussitôt ouverte : les autres suffisent.
          if (Date.now() - since < 800 && this.handles.length > 1) {
            this.handles = this.handles.filter((h) => h !== handle);
            Promise.resolve().then(() => dev.close()).catch(() => {});
          } else if (this.opened) this.onLost();
        });
        this.handles.push(handle);
        // Écouter une collection sans rapport d'entrée la fait échouer sous Windows.
        if (part.system || (part.known && !part.input.size)) continue;
        const numbered = !part.known || [...part.input.keys()].some((id) => id > 0);
        dev.on('data', (d) => {
          const b = Buffer.from(d);
          const body = Uint8Array.from(numbered ? b.subarray(1) : b);
          if (this.vendorId === 0x1d57 && numbered && b[0] === 3 && b[1]) this.heard = b[1];
          for (const fn of [...this.listeners]) fn({ device: this, reportId: numbered ? b[0] : 0, data: new DataView(body.buffer) });
        });
      } catch (e) { failure = e; }
    }
    if (!this.handles.length) throw failure || new Error('Souris inaccessible.');
    this.opened = true;
  }

  async close() {
    if (!this.opened) return;
    this.opened = false;
    this.listeners.clear();
    const list = this.handles;
    this.handles = [];
    for (const { dev } of list) { try { await dev.close(); } catch { /* déjà débranchée */ } }
  }

  /** Fermée pour de bon : un pilote en pleine lecture ne peut pas la rouvrir derrière nous. */
  async retire() { this.retired = true; await this.close(); }

  addEventListener(type, fn) { if (type === 'inputreport') this.listeners.add(fn); }
  removeEventListener(type, fn) { if (type === 'inputreport') this.listeners.delete(fn); }

  /** Essaie les chemins qui déclarent ce rapport ; à défaut, tous. */
  async #through(kind, id, fn) {
    if (!this.opened) throw new Error('La souris n’est pas ouverte.');
    if (this.quiet) throw new Error('Écoute seulement.');
    const declared = this.handles.filter((h) => h.part[kind].has(id));
    let failure = null;
    for (const h of declared.length ? declared : this.handles) {
      try { return await fn(h.dev, declared.length ? h.part[kind].get(id) : null); } catch (e) { failure = e; }
    }
    throw failure || new Error('Aucune interface de la souris n’accepte ce rapport.');
  }

  /** Windows refuse un rapport plus court que prévu : on complète par des zéros. */
  static #frame(id, data, size) {
    const body = bytesOf(data);
    return Buffer.concat([Buffer.from([id]), body, Buffer.alloc(Math.max(0, (size ?? 0) - body.length))]);
  }

  async sendReport(id, data) { await this.#through('output', id, (dev, size) => dev.write(HidInterface.#frame(id, data, size))); }
  async sendFeatureReport(id, data) { await this.#through('feature', id, (dev, size) => dev.sendFeatureReport(HidInterface.#frame(id, data, size))); }
  async receiveFeatureReport(id) {
    // 90 octets : le plus grand rapport non déclaré (Razer).
    const b = await this.#through('feature', id, async (dev, size) => Buffer.from(await dev.getFeatureReport(id, (size ?? 90) + 1)));
    if (id === 0) return new DataView(Uint8Array.from(b.subarray(1)).buffer);
    b[0] = id; // comme dans un navigateur, le numéro reste devant ; Windows y laisse parfois 0
    return new DataView(Uint8Array.from(b).buffer);
  }
}

module.exports = { HidInterface, groupInterfaces, interfaceKey };
