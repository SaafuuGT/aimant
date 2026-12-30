'use strict';
/**
 * La batterie que Windows connaît pour chaque appareil Bluetooth (celle de ses propres Paramètres).
 * Ce sont des propriétés rangées par Windows : aucun appareil n'est ouvert ni interrogé.
 *
 * Pour un casque, le niveau est noté sur le nœud « Hands-Free » et l'état connecté sur le nœud
 * principal : on regroupe donc par adresse Bluetooth.
 */
const guid = (s) => {
  const [a, b, c, d, e] = s.split('-');
  return Buffer.concat([Buffer.from(a, 'hex').reverse(), Buffer.from(b, 'hex').reverse(), Buffer.from(c, 'hex').reverse(), Buffer.from(d + e, 'hex')]);
};
const key = (id, pid) => { const b = Buffer.alloc(20); guid(id).copy(b); b.writeUInt32LE(pid, 16); return b; };
const KEYS = {
  battery: key('104ea319-6ee2-4701-bd47-8ddbf425bbe5', 2),
  connected: key('83da6326-97a6-4088-9453-a1923f573b29', 15),
  name: key('a45c254e-df1c-4efd-8020-67d146a850e0', 14),
  kind: key('2bd67d8b-8beb-48d5-87e0-6cda3428040a', 10), // « Class of Device »
};

/** Adresse Bluetooth écrite dans l'identifiant Windows, sous ses trois formes. */
function macOf(id) {
  const m = /DEV_([0-9a-f]{12})(?![0-9a-f])/i.exec(id) || /&([0-9a-f]{12})_C[0-9a-f]{8}/i.exec(id) || /_([0-9a-f]{12})(?=[\\&#]|$)/i.exec(id);
  const mac = m && m[1].toLowerCase();
  return mac && mac !== '000000000000' ? mac : null;
}

/** Sorte d'appareil, d'après la classe Bluetooth annoncée à l'appairage. */
function kindOf(cod) {
  if (!cod) return null;
  const major = (cod >> 8) & 31;
  const minor = (cod >> 2) & 63;
  if (major === 2) return 'phone';
  if (major === 4) return minor === 5 || minor === 7 || minor === 10 ? 'speaker' : 'headset';
  if (major === 5) {
    if ([1, 2].includes(minor & 15)) return 'pad';
    if (minor & 16) return 'keyboard';
    if (minor & 32) return 'mouse';
  }
  return null;
}

/** nodes : [{ id, battery, connected, name, cod }] → un appareil par adresse, seulement ceux qui ont un niveau. */
function group(nodes) {
  const all = new Map();
  for (const n of nodes) {
    const mac = macOf(n.id);
    if (!mac) continue;
    const d = all.get(mac) || { mac, name: null, main: false, percent: null, fresh: false, on: false, kind: null, le: true };
    const main = /^BTH(ENUM|LE)\\DEV_/i.test(n.id);
    if (n.connected) d.on = true;
    if (/^BTHENUM\\/i.test(n.id)) d.le = false; // Bluetooth classique : Windows sait couper la liaison
    if (n.name && (!d.name || (main && !d.main))) { d.name = main ? n.name : n.name.replace(/\s+(Hands-?Free|Mains[ -]libres|Stereo|Avrcp).*$/i, ''); d.main = main; }
    // Un vieux niveau peut traîner sur un autre nœud : celui d'un nœud connecté passe devant.
    if (Number.isInteger(n.battery) && n.battery <= 100 && (d.percent === null || (n.connected && !d.fresh))) { d.percent = n.battery; d.fresh = !!n.connected; }
    d.kind ||= kindOf(n.cod);
    all.set(mac, d);
  }
  return [...all.values()].filter((d) => d.percent !== null).map(({ mac, name, percent, on, kind, le }) => ({ mac, name, percent, on, kind, le }));
}

let api = null;
function load() {
  const koffi = require('koffi');
  const lib = koffi.load('cfgmgr32.dll');
  api = {
    size: lib.func('uint32_t __stdcall CM_Get_Device_ID_List_SizeW(_Out_ uint32_t *len, const char16_t *filter, uint32_t flags)'),
    list: lib.func('uint32_t __stdcall CM_Get_Device_ID_ListW(const char16_t *filter, _Out_ uint8_t *buffer, uint32_t len, uint32_t flags)'),
    locate: lib.func('uint32_t __stdcall CM_Locate_DevNodeW(_Out_ uint32_t *inst, const char16_t *id, uint32_t flags)'),
    prop: lib.func('uint32_t __stdcall CM_Get_DevNode_PropertyW(uint32_t inst, const uint8_t *key, _Out_ uint32_t *type, _Out_ uint8_t *buffer, _Inout_ uint32_t *size, uint32_t flags)'),
  };
}

function ids(enumerator) {
  const flags = 0x1 | 0x100; // ce fabricant de nœuds, et seulement les appareils présents (appairés)
  const len = [0];
  if (api.size(len, enumerator, flags) !== 0 || len[0] < 2) return [];
  const buf = Buffer.alloc((len[0] + 64) * 2);
  return api.list(enumerator, buf, len[0] + 64, flags) === 0 ? buf.toString('utf16le').split('\0').filter(Boolean) : [];
}

/** Appareils Bluetooth appairés dont Windows connaît la batterie : [{ mac, name, percent, on, kind }]. */
function bluetooth() {
  if (process.platform !== 'win32') return [];
  if (!api) load();
  const buf = Buffer.alloc(512);
  const nodes = [];
  for (const id of ['BTHENUM', 'BTHLE', 'BTHLEDEVICE'].flatMap(ids)) {
    const inst = [0];
    if (!macOf(id) || api.locate(inst, id, 0) !== 0) continue;
    const read = (k) => {
      const size = [buf.length];
      return api.prop(inst[0], KEYS[k], [0], buf, size, 0) === 0 && size[0] ? Buffer.from(buf.subarray(0, size[0])) : null;
    };
    const cod = read('kind');
    nodes.push({ id, battery: read('battery')?.[0] ?? null, connected: !!read('connected')?.[0], name: read('name')?.toString('utf16le').split('\0')[0] || null, cod: cod?.length >= 4 ? cod.readUInt32LE(0) : 0 });
  }
  return group(nodes);
}

module.exports = { bluetooth, group, macOf, kindOf, KEYS };
