'use strict';
/**
 * DualSense, DualSense Edge et DualShock 4 : lecture des messages, gâchettes adaptatives, profils de l'Edge.
 *
 * Formats recoupés entre dualsensectl (GPL-2.0-or-later), DS4Windows (GPL-3.0), et pour les profils de l'Edge
 * dualsense-tester, DSEdge-Studio et dualsense-edge-profile-web-application (MIT).
 * Aimant n'écrit que les champs sur lesquels ces projets sont d'accord.
 */
const { crc32 } = require('node:zlib');

const SONY = 0x054c;
const MODELS = {
  0x0ce6: { name: 'DualSense', ds5: true },
  0x0df2: { name: 'DualSense Edge', ds5: true, edge: true },
  0x05c4: { name: 'DualShock 4' },
  0x09cc: { name: 'DualShock 4' },
};

const ds5Battery = (b) => {
  const percent = Math.min((b & 15) * 10 + 5, 100);
  return { 0: { percent, charging: false, full: false }, 1: { percent, charging: true, full: false }, 2: { percent: 100, charging: false, full: true } }[b >> 4] || null;
};
const ds4Battery = (b) => {
  const level = b & 15;
  const cable = !!(b & 16);
  return { percent: level >= 10 ? 100 : level * 10 + 5, charging: cable && level < 11, full: cable && level >= 11 };
};

/**
 * Un message de la manette. En Bluetooth, elle commence en mode simple (rapport 1, sans batterie) ;
 * Steam et les jeux récents la passent en mode complet (0x31, ou 0x11 pour la PS4).
 */
function parse(d, { ds5, bt }) {
  const at = (sticks, l2, buttons, battery, touch, mask = 0xff) => ({
    sticks: [...d.subarray(sticks, sticks + 4)], l2: d[l2], r2: d[l2 + 1],
    pressed: (d[buttons] & 15) < 8 || d[buttons] > 15 || !!d[buttons + 1] || !!(d[buttons + 2] & mask) || (touch !== null && (!(d[touch] & 128) || !(d[touch + 4] & 128))),
    full: battery !== null, battery: battery === null ? null : ds5 ? ds5Battery(d[battery]) : ds4Battery(d[battery]),
  });
  if (ds5) {
    if (!bt && d[0] === 1 && d.length >= 54) return at(1, 5, 8, 53, 33);
    if (bt && d[0] === 0x31 && d.length >= 55) return at(2, 6, 9, 54, 34);
  } else {
    if (!bt && d[0] === 1 && d.length >= 40) return at(1, 8, 5, 30, 35, 3);
    if (bt && d[0] === 0x11 && d.length >= 42) return at(3, 10, 7, 32, 37, 3);
  }
  return bt && d[0] === 1 && d.length >= 10 ? at(1, 8, 5, null, null, 3) : null;
}

/** Un geste depuis la dernière lecture ? On compare à la précédente : un stick qui dérive un peu ne compte pas. */
const moved = (a, b) => b.pressed || b.l2 > 20 || b.r2 > 20 || (!!a && b.sticks.some((v, i) => Math.abs(v - a.sticks[i]) > 14)) || b.sticks.some((v) => Math.abs(v - 128) > 70);

// ---- gâchettes adaptatives ------------------------------------------------

const int = (v, lo, hi) => { if (!Number.isInteger(v) || v < lo || v > hi) throw Object.assign(new Error('valeur'), { code: 'valeur' }); return v; };

/** { mode: 'off' } | { mode: 'resist', start: 0–9, force: 1–8 } | { mode: 'click', start: 2–7, force: 1–8 } → 11 octets. */
function trigger(t) {
  const out = Buffer.alloc(11);
  if (t.mode === 'off') out[0] = 0x05;
  else if (t.mode === 'resist') {
    const start = int(t.start, 0, 9);
    const force = int(t.force, 1, 8) - 1;
    let zones = 0;
    let forces = 0;
    for (let i = start; i < 10; i++) { zones |= 1 << i; forces += force * 2 ** (3 * i); }
    out[0] = 0x21;
    out.writeUInt16LE(zones, 1);
    out.writeUInt32LE(forces, 3);
  } else if (t.mode === 'click') {
    const start = int(t.start, 2, 7);
    out[0] = 0x25;
    out.writeUInt16LE((1 << start) | (1 << (start + 1)), 1);
    out[3] = int(t.force, 1, 8) - 1;
  } else throw Object.assign(new Error('valeur'), { code: 'valeur' });
  return out;
}

/**
 * Message vers la manette. Seuls les champs signalés par leur drapeau sont pris en compte :
 * les lumières et les vibrations, dont Steam s'occupe, ne changent pas.
 * `soften` : 0 (pleine puissance) à 7, pour les vibrations et les gâchettes ensemble.
 */
function output({ bt, seq = 0, left, right, soften }) {
  const c = Buffer.alloc(47);
  if (right) { c[0] |= 4; trigger(right).copy(c, 10); }
  if (left) { c[0] |= 8; trigger(left).copy(c, 21); }
  if (soften !== undefined) { c[1] |= 0x40; c[36] = int(soften, 0, 7) * 17; }
  if (!bt) return Buffer.concat([Buffer.from([2]), c]);
  const f = Buffer.alloc(78);
  f[0] = 0x31; f[1] = (seq & 15) << 4; f[2] = 0x10;
  c.copy(f, 3);
  f.writeUInt32LE(crc32(Buffer.concat([Buffer.from([0xa2]), f.subarray(0, 74)])), 74);
  return f;
}

/** Éteint une DualSense en Bluetooth. */
function powerOff() {
  const f = Buffer.alloc(47);
  f[0] = 0x08; f[1] = 2;
  f.writeUInt32LE(crc32(Buffer.concat([Buffer.from([0x53]), f.subarray(0, 43)])), 43);
  return f;
}

// ---- profils de la DualSense Edge -----------------------------------------

/** △ est le profil d'origine : la manette ne permet pas de le changer. */
const SLOTS = { square: { read: 0x73, write: 0x60 }, cross: { read: 0x76, write: 0x61 }, circle: { read: 0x79, write: 0x62 } };
const NAME_MAX = 40;

/** Les six types de sensibilité de la PS5 : valeur de départ et pas de chaque point de la courbe. */
const CURVES = [
  { points: 3, adj: [[128], [128], [196], [196], [225], [225]] },
  { points: 3, adj: [[38], [38], [122, -3], [139, 6, 5], [255], [255]] },
  { points: 4, adj: [[70, 3], [57, -3, -4], [134, 3], [115, -6, -7], [196, 2], [177, -7, -8]] },
  { points: 4, adj: [[62, -1], [62, -1], [120, -4], [129, 0, -1], [197, 3, 2], [179, -5, -6]] },
  { points: 3, adj: [[38], [38], [38], [75, 18], [255], [255]] },
  { points: 3, adj: [[69, 3, 2], [57, -3, -4], [183, -4, -5], [198, 3], [255], [255]] },
];
function curve(type, level) {
  return CURVES[type].adj.map(([v, ...steps]) => {
    for (let i = 0; i < level && steps.length; i++) v += steps[i % steps.length];
    return Math.max(0, Math.min(255, v));
  });
}
const curveAt = (parts, side) => (side === 'left' ? [...parts[1].subarray(47, 53)] : [...parts[1].subarray(56, 60), ...parts[2].subarray(2, 4)]);
const TYPE_AT = { left: 30, right: 32 };

function stickView(parts, side) {
  const type = parts[2][TYPE_AT[side]];
  const now = curveAt(parts, side);
  if (!CURVES[type]) return { type: null, level: null };
  if (now.every((v) => v === 0)) return { type, level: 5 };
  const level = Array.from({ length: 11 }, (_, i) => i).find((i) => curve(type, i).join() === now.join());
  return { type, level: type === 0 ? 5 : level ?? null };
}

const nameOf = (parts) => {
  const raw = Buffer.concat([parts[0].subarray(6, 60), parts[1].subarray(2, 28)]).toString('utf16le');
  return raw.split('\0')[0];
};

function slotView(parts) {
  if (parts[0][1] === 16) return { empty: true, name: '', l2: [0, 255], r2: [0, 255], left: { type: 0, level: 5 }, right: { type: 0, level: 5 } };
  const p = parts[2];
  const both = !!(p[31] & 128);
  return { empty: false, name: nameOf(parts), l2: [p[4], p[5]], r2: both ? [p[4], p[5]] : [p[6], p[7]], left: stickView(parts, 'left'), right: stickView(parts, 'right') };
}

/** Profil neuf, tel que la PS5 le crée : tout d'origine, palettes arrière coupées. */
function blank(random) {
  const parts = [0, 1, 2].map(() => Buffer.alloc(64));
  random(16).copy(parts[1], 28);
  for (const [count, first, second] of [[44, 47, 6], [53, 56, 4]]) {
    parts[1][count] = 3;
    Buffer.from(curve(0, 0)).copy(parts[1], first, 0, second);
  }
  Buffer.from(curve(0, 0)).copy(parts[2], 2, 4);
  parts[2][5] = parts[2][7] = 255;
  for (let i = 0; i < 16; i++) parts[2][10 + i] = i;
  parts[2][28] = 0xc0;
  return parts;
}

/** Les trois messages qui écrivent un profil. On part des octets lus : ce qu'Aimant ne règle pas reste identique. */
function encodeSlot(old, slot, patch, { now = Date.now(), random = require('node:crypto').randomBytes } = {}) {
  const parts = old[0][1] === 16 ? blank(random) : old.map((p) => Buffer.from(p));
  parts.forEach((p, i) => { p[0] = SLOTS[slot].write; p[1] = i; });
  parts[0][2] = 1;
  if (patch.name !== undefined || !nameOf(parts)) {
    const text = [...String(patch.name || 'Aimant')].filter((c) => c.length === 1 && c >= ' ').slice(0, NAME_MAX).join('');
    const raw = Buffer.alloc(NAME_MAX * 2);
    raw.write(text || 'Aimant', 'utf16le');
    raw.copy(parts[0], 6, 0, 54);
    raw.copy(parts[1], 2, 54, 80);
  }
  const range = (r) => { int(r[0], 0, 255); int(r[1], 0, 255); if (r[1] - r[0] < 25) throw Object.assign(new Error('valeur'), { code: 'valeur' }); return r; };
  if (patch.l2 || patch.r2) {
    const v = slotView(parts);
    const l2 = range(patch.l2 || v.l2);
    const r2 = range(patch.r2 || v.r2);
    parts[2].set([...l2, ...r2], 4);
    if (l2.join() !== r2.join()) parts[2][31] &= 0x7f; // drapeau « même réglage pour les deux »
  }
  for (const side of ['left', 'right']) {
    if (!patch[side]) continue;
    const type = int(patch[side].type, 0, 5);
    const points = Buffer.from(curve(type, int(patch[side].level, 0, 10)));
    parts[2][TYPE_AT[side]] = type;
    parts[1][side === 'left' ? 44 : 53] = CURVES[type].points;
    if (side === 'left') points.copy(parts[1], 47); else { points.copy(parts[1], 56, 0, 4); points.copy(parts[2], 2, 4); }
  }
  parts[2].writeUIntLE(now, 34, 6);
  return seal(parts);
}

/** Sommes de contrôle : celle du profil, puis celle de chaque message. */
function seal(parts) {
  parts[2].writeUInt32LE(crc32(Buffer.concat([parts[0].subarray(2, 60), parts[1].subarray(2, 60), parts[2].subarray(2, 56)])), 56);
  for (const p of parts) {
    p.fill(0, 60);
    p.writeUInt32LE(crc32(Buffer.concat([Buffer.from([0xa3]), p])), 60);
  }
  return parts;
}

/** Même contenu, numéros de rapport et sommes mis à part ? */
const sameSlot = (a, b) => a.every((p, i) => p.subarray(2, i === 2 ? 56 : 60).equals(b[i].subarray(2, i === 2 ? 56 : 60)));
/** Un profil sauvegardé, prêt à être remis. */
const resend = (old, slot) => seal(old.map((p, i) => { const b = Buffer.from(p); b[0] = SLOTS[slot].write; b[1] = i; return b; }));
const CLEAR = { square: 2, cross: 3, circle: 4 };
function clearSlot(slot) { const f = Buffer.alloc(64); f[0] = 0x68; f[1] = CLEAR[slot]; return f; }

module.exports = { SONY, MODELS, parse, moved, trigger, output, powerOff, SLOTS, slotView, encodeSlot, sameSlot, resend, clearSlot, seal, curve, NAME_MAX };
