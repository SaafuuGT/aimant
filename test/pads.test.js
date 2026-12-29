'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { crc32 } = require('node:zlib');
const ds = require('../src/main/dualsense');
const { PadService, isPad } = require('../src/main/pads');
const { simPads, PATHS } = require('../src/main/pad-sim');
const { disconnect, xbox } = require('../src/main/winpads');

const wait = (ms) => new Promise((r) => setTimeout(r, ms));
async function start(kinds, { pads = {}, sim: so, ...o } = {}) {
  const sim = simPads(kinds, so);
  const prefs = { pads };
  const svc = new PadService({ hid: sim.hid, prefs: () => prefs, savePrefs: (p) => Object.assign(prefs, p), ...o });
  svc.start();
  await until(() => svc.pads.size === kinds.length);
  return { svc, sim, prefs };
}
async function until(ok, ms = 4000) { for (const end = Date.now() + ms; !ok();) { if (Date.now() > end) throw new Error('trop long'); await wait(10); } }

test('Manette : batterie USB, Bluetooth complet, PS4', () => {
  const sim = simPads();
  sim.battery = { edge: 0x17, ds5: 0x04, ds4: 0x1b };
  assert.deepEqual(ds.parse(sim.report('edge'), { ds5: true, bt: false }).battery, { percent: 75, charging: true, full: false });
  assert.deepEqual(ds.parse(sim.report('ds5'), { ds5: true, bt: true }).battery, { percent: 45, charging: false, full: false });
  assert.deepEqual(ds.parse(sim.report('ds4'), { bt: true }).battery, { percent: 100, charging: false, full: true });
  sim.full = false;
  const simple = ds.parse(sim.report('ds5'), { ds5: true, bt: true });
  assert.deepEqual([simple.battery, simple.full, simple.pressed], [null, false, false]);
});

test('Manette : le stick qui dérive ne compte pas comme un geste', () => {
  const s = (sticks, pressed = false) => ({ sticks, l2: 0, r2: 0, pressed });
  assert.ok(!ds.moved(s([120, 128, 128, 128]), s([123, 128, 128, 131])));
  assert.ok(ds.moved(s([128, 128, 128, 128]), s([160, 128, 128, 128])));
  assert.ok(ds.moved(s([255, 128, 128, 128]), s([255, 128, 128, 128])), 'stick tenu à fond');
  assert.ok(ds.moved(null, s([128, 128, 128, 128], true)));
});

test('Gâchettes : octets attendus', () => {
  assert.equal(ds.trigger({ mode: 'off' }).toString('hex'), '0500000000000000000000');
  // Force 8 à partir de la zone 8 : zones 8 et 9, trois bits à 7 chacune.
  assert.equal(ds.trigger({ mode: 'resist', start: 8, force: 8 }).toString('hex'), '2100030000003f00000000');
  assert.equal(ds.trigger({ mode: 'click', start: 3, force: 5 }).toString('hex'), '2518000400000000000000');
  assert.throws(() => ds.trigger({ mode: 'resist', start: 0, force: 9 }), { code: 'valeur' });
});

test('Message : lumières et vibrations jamais touchées', () => {
  const usb = ds.output({ bt: false, left: { mode: 'click', start: 3, force: 5 }, right: { mode: 'off' }, soften: 2 });
  assert.equal(usb.length, 48);
  assert.deepEqual([usb[1], usb[2], usb[39]], [0x0c, 0x40, 0], 'seulement gâchettes et puissance');
  assert.deepEqual([usb[11], usb[22], usb[37]], [0x05, 0x25, 0x22]);
  assert.ok([3, 4, 9, 10, 43, 44, 45, 46, 47].every((i) => usb[i] === 0));
  const bt = ds.output({ bt: true, seq: 17, right: { mode: 'off' } });
  assert.deepEqual([bt.length, bt[0], bt[1], bt[2]], [78, 0x31, 0x10, 0x10]);
  assert.equal(bt.readUInt32LE(74), crc32(Buffer.concat([Buffer.from([0xa2]), bt.subarray(0, 74)])));
  assert.equal(bt[3], 4);
});

test('Edge : ce qu’Aimant ne règle pas est rendu à l’identique', () => {
  const old = [0, 1, 2].map((k) => { const b = Buffer.alloc(64); for (let i = 2; i < 60; i++) b[i] = (i * 7 + k * 31) & 255; b[0] = 0x73 + k; b[1] = k; return b; });
  old[2][30] = 1; old[2][32] = 3; old[2][31] = 0x80;
  const out = ds.encodeSlot(old, 'square', { l2: [5, 200], r2: [0, 90] }, { now: 1.7e12 });
  const changed = [];
  out.forEach((p, k) => p.forEach((v, i) => { if (v !== old[k][i]) changed.push(`${k}.${i}`); }));
  const allowed = new Set(['0.0', '1.0', '2.0', '0.2', '2.4', '2.5', '2.6', '2.7', '2.31', ...[34, 35, 36, 37, 38, 39, 56, 57, 58, 59].map((i) => `2.${i}`), ...[0, 1, 2].flatMap((k) => [60, 61, 62, 63].map((i) => `${k}.${i}`))]);
  assert.deepEqual(changed.filter((c) => !allowed.has(c)), []);
  assert.deepEqual([...out[2].subarray(4, 8)], [5, 200, 0, 90]);
  assert.equal(out[2].readUInt32LE(56), crc32(Buffer.concat([out[0].subarray(2, 60), out[1].subarray(2, 60), out[2].subarray(2, 56)])));
});

test('Edge : nom, sensibilité et course relus', () => {
  const empty = [0, 1, 2].map(() => { const b = Buffer.alloc(64); b[1] = 16; return b; });
  const long = 'Profil très long avec des accents éàü 12';
  const out = ds.encodeSlot(empty, 'circle', { name: long, r2: [0, 60], left: { type: 4, level: 9 }, right: { type: 5, level: 2 } });
  const v = ds.slotView(out);
  assert.deepEqual(v, { empty: false, name: long.slice(0, 40), l2: [0, 255], r2: [0, 60], left: { type: 4, level: 9 }, right: { type: 5, level: 2 } });
  assert.deepEqual([...out[2].subarray(10, 26)], Array.from({ length: 16 }, (_, i) => i), 'touches d’origine');
  assert.throws(() => ds.encodeSlot(empty, 'circle', { l2: [200, 210] }), { code: 'valeur' });
  assert.deepEqual(ds.curve(1, 5), [38, 38, 107, 167, 255, 255]);
});

test('Manette : rien n’est écrit tant qu’on ne demande rien', async () => {
  const { svc, sim } = await start(['edge', 'ds5', 'ds4']);
  await until(() => svc.view().pads.every((p) => p.battery) && svc.view().pads[0].edge.slots);
  assert.deepEqual([sim.wrote.length, sim.features.length], [0, 0]);
  assert.deepEqual(svc.view().pads.map((p) => [p.name, p.bt]), [['DualSense Edge', false], ['DualSense', true], ['DualShock 4', true]]);
  await svc.stop();
});

test('Bluetooth simple (sans Steam) : Aimant ne change pas le mode tout seul', async () => {
  const { svc, sim } = await start(['ds5'], { sim: { full: false }, pads: { right: { mode: 'click', start: 3, force: 5 } } });
  await until(() => svc.view().pads[0]?.full === false);
  await wait(1200);
  assert.deepEqual([sim.wrote.length, sim.reads, sim.full], [0, 0, false]);
  sim.full = true; // Steam arrive
  svc.setVisible(true);
  await until(() => sim.wrote.length === 1);
  assert.equal(sim.wrote[0].b[3], 4, 'seule la gâchette réglée');
  await svc.stop();
});

test('Gâchettes : envoyées à la demande, remises d’origine', async () => {
  const { svc, sim, prefs } = await start(['edge']);
  await svc.set({ left: { mode: 'resist', start: 4, force: 6 } });
  assert.equal(sim.wrote.at(-1).b[22], 0x21);
  await svc.set({ left: { mode: 'off' } });
  assert.equal(sim.wrote.at(-1).b[22], 0x05);
  assert.equal(prefs.pads.left.mode, 'off');
  await assert.rejects(svc.set({ off: 3 }), { code: 'valeur' });
  await assert.rejects(svc.set({ touches: 1 }), { code: 'valeur' });
  await svc.stop();
});

test('Extinction automatique : seulement en Bluetooth et sans geste', async () => {
  let t = 1e6;
  const cut = [];
  const { svc, sim } = await start(['edge', 'ds5'], { pads: { off: 5 }, now: () => t, disconnect: (mac) => { cut.push(mac); sim.gone.add('ds5'); return true; } });
  await until(() => svc.pads.get(PATHS.ds5).battery);
  t += 4 * 60000;
  sim.hat = 2; // une touche
  await until(() => svc.pads.get(PATHS.ds5).activeAt === t);
  sim.hat = 8;
  t += 4 * 60000;
  await wait(1300);
  assert.deepEqual(cut, [], 'elle a servi il y a 4 minutes');
  t += 61000;
  await until(() => cut.length === 1);
  assert.deepEqual(cut, ['a0b1c2d3e4f5']);
  await wait(1100);
  assert.equal(svc.view().pads.length, 1, 'la manette USB reste');
  await svc.stop();
});

test('Extinction : sans Windows, la DualSense s’éteint par son propre message', async () => {
  const { svc, sim } = await start(['ds5']);
  await svc.off(PATHS.ds5);
  const f = sim.features[0].b;
  assert.deepEqual([f.length, f[0], f[1]], [47, 8, 2]);
  assert.equal(f.readUInt32LE(43), crc32(Buffer.concat([Buffer.from([0x53]), f.subarray(0, 43)])));
  await svc.stop();
});

test('Edge : écrire, relire, revenir à l’origine', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'aimant-'));
  const { svc, sim } = await start(['edge'], { dir });
  const slots = () => svc.view().pads[0].edge.slots;
  await until(() => svc.view().pads[0].edge.slots);
  assert.deepEqual([slots().square.name, slots().square.right, slots().circle.empty, slots().square.changed], ['FPS', { type: 2, level: 7 }, true, false]);
  await svc.setSlot({ key: PATHS.edge, slot: 'square', patch: { l2: [0, 128], r2: [0, 40] } });
  assert.deepEqual([slots().square.r2, slots().square.name, slots().square.changed], [[0, 40], 'FPS', true]);
  await svc.setSlot({ key: PATHS.edge, slot: 'circle', patch: { name: 'Neuf' } });
  assert.equal(slots().circle.name, 'Neuf');
  await svc.restoreSlot({ key: PATHS.edge, slot: 'circle' });
  await svc.restoreSlot({ key: PATHS.edge, slot: 'square' });
  assert.deepEqual([slots().circle.empty, slots().square.r2, slots().square.changed], [true, [0, 90], false]);
  sim.stubborn = true;
  await assert.rejects(svc.setSlot({ key: PATHS.edge, slot: 'cross', patch: { name: 'x' } }), { code: 'padkept' });
  await assert.rejects(svc.setSlot({ key: PATHS.edge, slot: 'triangle', patch: {} }), { code: 'valeur' });
  await svc.stop();
});

test('Manette prise par un autre logiciel, débranchée, batterie faible', async () => {
  const sim = simPads(['ds5']);
  sim.locked = true;
  const svc = new PadService({ hid: sim.hid });
  svc.start();
  await until(() => svc.view().locked === 'DualSense');
  sim.locked = false;
  sim.battery.ds5 = 0x01;
  const low = new Promise((r) => { svc.on('low', r); });
  svc.setVisible(true);
  assert.deepEqual(await low, { name: 'DualSense', percent: 15 });
  assert.equal(svc.view().locked, null);
  sim.unplug('ds5');
  await until(() => svc.pads.size === 0);
  await svc.stop();
});

test('Steam : ses appareils ne sont jamais ouverts', () => {
  assert.ok(!isPad({ vendorId: 0x28de, productId: 0x1142, path: '\\\\?\\HID#VID_28DE&PID_1142&MI_01' }));
  assert.ok(!isPad({ vendorId: 0x28de, productId: 0x11ff, path: '\\\\?\\HID#VID_28DE&PID_11FF&IG_00' }));
  assert.ok(isPad({ vendorId: 0x045e, productId: 0x0b13, path: '\\\\?\\HID#VID_045E&PID_0B13&IG_00' }));
});

test('Windows : les fonctions des manettes répondent', { skip: process.platform !== 'win32' }, () => {
  assert.ok(Array.isArray(xbox()));
  assert.equal(disconnect('a0b1c2d3e4f5'), false, 'pas de Bluetooth ici, mais pas d’erreur');
});
