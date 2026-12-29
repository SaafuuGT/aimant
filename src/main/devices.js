'use strict';
/** La liste à cocher : tout ce qu'Aimant sait gérer parmi les appareils branchés, et ce que l'utilisateur a décoché. */
const { idOf } = require('./usb');

/**
 * `kinds` : [{ kind: 'keyboard', test(d) }]. `known` : appareils en cours d'utilisation [{ id, kind, name }].
 * `ignored` : [{ id, kind, name }]. Rend [{ id, kind, name, on, here }].
 */
function deviceList({ seen, names, kinds, known, ignored }) {
  const out = new Map();
  for (const d of ignored) out.set(d.id, { ...d, on: false, here: false });
  for (const d of known) if (d.id && !out.has(d.id)) out.set(d.id, { id: d.id, kind: d.kind, name: d.name, on: true, here: true });
  for (const d of seen) {
    const id = idOf(d);
    const have = out.get(id);
    if (have) { have.here = true; continue; }
    const fits = kinds.filter((k) => k.test(d));
    if (fits.length) out.set(id, { id, kind: fits.length === 1 ? fits[0].kind : 'other', name: names.get(id) || (d.product || '').trim() || null, on: true, here: true });
  }
  const order = ['keyboard', 'mouse', 'pad', 'other'];
  return [...out.values()].sort((a, b) => order.indexOf(a.kind) - order.indexOf(b.kind) || (a.name || a.id).localeCompare(b.name || b.id));
}

/** Nouvelle liste des décochés. */
function toggled(ignored, { id, kind, name, on }) {
  if (!/^[0-9a-f]{4}:[0-9a-f]{4}$/.test(id)) throw new Error('valeur invalide');
  const rest = ignored.filter((d) => d.id !== id);
  return on ? rest : [...rest, { id, kind: ['keyboard', 'mouse', 'pad'].includes(kind) ? kind : 'other', name: name ? String(name).slice(0, 80) : null }];
}

module.exports = { deviceList, toggled };
