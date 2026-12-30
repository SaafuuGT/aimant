'use strict';
/**
 * Connecter ou déconnecter un appareil Bluetooth déjà appairé, comme les boutons des Paramètres de Windows.
 *
 * Connecter : seuls les casques et les enceintes s'y prêtent. On demande au pilote audio Bluetooth de
 * rappeler l'appareil (KSPROPSETID_BtAudio, documenté par Microsoft). Les manettes, claviers et souris
 * ne répondent pas à un appel du PC : ce sont eux qui se reconnectent quand on les allume.
 */
const { macOf } = require('./btbattery');
const winpads = require('./winpads');

const AUDIO = Buffer.from('04ad9469ef93d011a3cc00a0c9223196', 'hex'); // KSCATEGORY_AUDIO
const BT_AUDIO = Buffer.from('406ca07ff6b87e4c8556e8c33a12e54d', 'hex'); // KSPROPSETID_BtAudio
const JOIN = 0; // KSPROPERTY_ONESHOT_RECONNECT
const LEAVE = 1; // KSPROPERTY_ONESHOT_DISCONNECT

/** KSPROPERTY : ensemble, numéro, « lecture » (c'est la lecture qui déclenche l'action). */
function request(id) { const b = Buffer.alloc(24); BT_AUDIO.copy(b); b.writeUInt32LE(id, 16); b.writeUInt32LE(1, 20); return b; }

/** « \\?\bthenum#a#b#{guid}\src » → « bthenum\a\b », l'identifiant de l'appareil pour Windows. */
function instanceOf(path) {
  const m = /^\\\\\?\\(.+)#\{[0-9a-f-]{36}\}/i.exec(path);
  return m ? m[1].replace(/#/g, '\\') : null;
}

/** Filtres audio d'une adresse, un par appareil Windows. `parentsOf(id)` : identifiants des nœuds au-dessus. */
function filtersFor(mac, paths, parentsOf) {
  const out = new Map();
  for (const path of paths) {
    const id = instanceOf(path);
    if (!id || !/^bth/i.test(id)) continue; // jamais une carte son ordinaire
    // Le nœud « mains libres » ne porte pas l'adresse : elle est sur son parent.
    if ((macOf(id) || parentsOf(id).map(macOf).find(Boolean)) !== mac) continue;
    if (!out.has(id)) out.set(id, []);
    out.get(id).push(path);
  }
  return [...out.values()];
}

let api = null;
function load() {
  const koffi = require('koffi');
  const cfg = koffi.load('cfgmgr32.dll');
  const k = koffi.load('kernel32.dll');
  api = {
    size: cfg.func('uint32_t __stdcall CM_Get_Device_Interface_List_SizeW(_Out_ uint32_t *len, const uint8_t *guid, void *id, uint32_t flags)'),
    list: cfg.func('uint32_t __stdcall CM_Get_Device_Interface_ListW(const uint8_t *guid, void *id, _Out_ uint8_t *buffer, uint32_t len, uint32_t flags)'),
    locate: cfg.func('uint32_t __stdcall CM_Locate_DevNodeW(_Out_ uint32_t *inst, const char16_t *id, uint32_t flags)'),
    parent: cfg.func('uint32_t __stdcall CM_Get_Parent(_Out_ uint32_t *parent, uint32_t inst, uint32_t flags)'),
    id: cfg.func('uint32_t __stdcall CM_Get_Device_IDW(uint32_t inst, _Out_ uint8_t *buffer, uint32_t len, uint32_t flags)'),
    open: k.func('intptr_t __stdcall CreateFileW(const char16_t *path, uint32_t access, uint32_t share, void *security, uint32_t how, uint32_t flags, intptr_t template)'),
    ioctl: k.func('bool __stdcall DeviceIoControl(intptr_t h, uint32_t code, const uint8_t *input, uint32_t n, void *out, uint32_t m, _Out_ uint32_t *got, void *overlapped)'),
    close: k.func('bool __stdcall CloseHandle(intptr_t h)'),
  };
}

function audioPaths() {
  const len = [0];
  if (api.size(len, AUDIO, null, 0) !== 0 || len[0] < 2) return [];
  const buf = Buffer.alloc((len[0] + 256) * 2);
  return api.list(AUDIO, null, buf, len[0] + 256, 0) === 0 ? buf.toString('utf16le').split('\0').filter(Boolean) : [];
}

function parentsOf(id) {
  const inst = [0];
  const out = [];
  if (api.locate(inst, id, 0) !== 0) return out;
  for (let i = 0; i < 3; i++) {
    const up = [0];
    const buf = Buffer.alloc(512);
    if (api.parent(up, inst[0], 0) !== 0 || api.id(up[0], buf, 255, 0) !== 0) break;
    out.push(buf.toString('utf16le').split('\0')[0]);
    inst[0] = up[0];
  }
  return out;
}

function filters(mac) {
  if (process.platform !== 'win32') return [];
  if (!api) load();
  return filtersFor(mac, audioPaths(), parentsOf);
}

/** Envoie la demande hors du fil principal : elle peut prendre une seconde. */
function ask(path, id) {
  const h = api.open(path, 0xc0000000, 3, null, 3, 0, 0);
  if (h === -1 || h === 0) return Promise.resolve(false);
  return new Promise((resolve) => {
    api.ioctl.async(h, 0x2f0003, request(id), 24, null, 0, [0], null, (err, ok) => { api.close(h); resolve(!err && !!ok); }); // IOCTL_KS_PROPERTY
  });
}

async function send(mac, id) {
  let done = false;
  for (const paths of filters(mac)) for (const path of paths) if (await ask(path, id)) { done = true; break; }
  return done;
}

/** Un casque ou une enceinte que Windows sait rappeler ? */
const joinable = (mac) => { try { return filters(mac).length > 0; } catch { return false; } };
const connect = (mac) => send(mac, JOIN);
/** Le son d'abord (sinon son pilote peut rappeler l'appareil), puis toute la liaison. */
async function disconnect(mac) {
  const sound = await send(mac, LEAVE).catch(() => false);
  return winpads.disconnect(mac) || sound;
}

module.exports = { connect, disconnect, joinable, filtersFor, instanceOf, request, AUDIO };
