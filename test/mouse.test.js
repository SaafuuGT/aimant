'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { MouseService, loadLibrary } = require('../src/main/mouse');
const { interfaceKey, groupInterfaces } = require('../src/main/hidgroup');
const { chords, checkSteps } = require('../src/main/mouse-view');
const { fakeLogitech } = require('./mouse-fakes');

const start = async (o) => {
  const prefs = {};
  const svc = new MouseService({ prefs: () => prefs, savePrefs: (p) => Object.assign(prefs, p), ...o });
  const ready = new Promise((ok) => { svc.on('status', (s) => s.state === 'ready' && ok()); });
  svc.setVisible(true);
  svc.start();
  await ready;
  return { svc, prefs };
};
const tap = (key, hold = 20, gap = 30) => [{ key, down: true, wait: hold }, { key, down: false, wait: gap }];

test('Souris : les collections Windows d’une même interface sont réunies', () => {
  const p = (mi, col, last) => ({ vendorId: 1, productId: 2, usagePage: 0xff00, usage: 1, path: `\\\\?\\HID#VID_0001&PID_0002&MI_0${mi}&Col0${col}#8&abc&0&000${last}#{g}` });
  assert.equal(interfaceKey(p(2, 1, 0)), interfaceKey(p(2, 2, 1)));
  assert.notEqual(interfaceKey(p(1, 1, 0)), interfaceKey(p(2, 1, 0)));
  assert.equal(groupInterfaces([p(1, 1, 0), p(2, 1, 0), p(2, 2, 1)]).length, 2);
  assert.equal(groupInterfaces([{ ...p(1, 1, 0), usagePage: 0xf1d0 }]).length, 0, 'clé de sécurité jamais ouverte');
});

test('Souris Logitech : reconnue et lue à travers deux collections', async () => {
  const { hid, mouse } = await fakeLogitech();
  const { svc } = await start({ hid });
  const v = svc.view();
  assert.equal(v.name, 'Logitech PRO X Wireless');
  assert.deepEqual(v.battery, { percent: 64, charging: false, full: false });
  assert.deepEqual([v.rate.value, v.rate.options, v.rate.readOnly], [1000, [125, 250, 500, 1000], false]);
  assert.deepEqual(v.dpi.stages.map((s) => s.dpi), [400, 800, 1600]);
  assert.equal(v.dpi.active, 1);
  assert.deepEqual([v.dpi.min, v.dpi.max, v.dpi.limit], [100, 25600, 5]);
  assert.deepEqual(v.buttons.list.map((b) => b.value), ['Left click', 'Right click', 'Middle click', 'Back', 'Forward']);
  assert.equal(v.macros.kind, 'logitech');
  assert.ok(mouse.sent.every((f) => f[0] === 0x10 || f[0] === 0x11));
  await svc.stop();
});

test('Souris Logitech : DPI, fréquence et boutons vont dans la mémoire de la souris', async () => {
  const { hid, mouse } = await fakeLogitech();
  const { svc } = await start({ hid });
  await svc.set('stage', { index: 0, dpi: 638 });
  assert.deepEqual(mouse.profile().dpiStages.filter((s) => s.x).map((s) => s.x), [650, 800, 1600]);
  await svc.set('count', 4);
  assert.equal(svc.view().dpi.stages.length, 4);
  await svc.set('active', 3);
  assert.equal(mouse.profile().defaultDpiIndex, 3);
  await svc.set('rate', 500);
  assert.equal(mouse.profile().reportRateWireless ?? mouse.profile().reportRateWired, 500);
  await svc.set('button', { id: '4', action: 'DPI Shift' });
  assert.equal(svc.view().buttons.list[4].value, 'DPI Shift');
  assert.equal(mouse.mode, 1, 'la souris reste sur sa mémoire interne');
  await assert.rejects(svc.set('button', { id: '0', action: 'Back' }), { code: 'leftclick' });
  assert.equal(mouse.profile().buttonAssignments[0].action, 'Left click');
  await svc.stop();
});

test('Souris Logitech : une macro est écrite puis reliée au bouton', async () => {
  const { hid, mouse } = await fakeLogitech();
  const { svc } = await start({ hid });
  await svc.set('macro', { id: '3', name: 'gg', mode: 'once', steps: [{ key: 0xe0, down: true, wait: 10 }, ...tap(10), { key: 0xe0, down: false, wait: 0 }] });
  assert.equal(mouse.profile().buttonAssignments[3].binding.kind, 'macro');
  assert.equal(mouse.sectors.size, 3);
  await assert.rejects(svc.set('macro', { id: '0', name: 'x', mode: 'once', steps: tap(10) }), { code: 'leftclick' });
  await svc.stop();
});

test('Souris : débranchée puis rebranchée', async () => {
  const { hid, mouse } = await fakeLogitech();
  const { svc } = await start({ hid });
  const lost = new Promise((ok) => { svc.once('state', (s) => s === null && ok()); });
  mouse.unplug();
  await lost;
  assert.equal(svc.view(), null);
  await assert.rejects(svc.set('rate', 500), { code: 'nomouse' });
  const back = new Promise((ok) => { svc.on('status', (s) => s.state === 'ready' && ok()); });
  mouse.gone = false;
  await back;
  assert.equal(svc.view().battery.percent, 64);
  await svc.stop();
});

test('Souris : un appareil pris par le clavier, ou inconnu, n’est jamais ouvert', async () => {
  const { hid, infos } = await fakeLogitech();
  let opened = 0;
  hid.HIDAsync.open = async () => { opened++; throw new Error('non'); };
  const svc = new MouseService({ hid, busy: () => infos.map((i) => i.path) });
  svc.start();
  await new Promise((r) => setTimeout(r, 400));
  await svc.stop();
  hid.devicesAsync = async () => [{ vendorId: 0x1ca2, productId: 0x161a, usagePage: 0xffa0, usage: 1, path: 'c61' }, { vendorId: 0x1234, productId: 1, usagePage: 0xff00, usage: 1, path: 'x' }];
  const other = new MouseService({ hid });
  other.start();
  await new Promise((r) => setTimeout(r, 400));
  await other.stop();
  assert.equal(opened, 0);
});

test('Souris de démo : tous les réglages, un par un', async () => {
  const { svc } = await start({ demo: true });
  const set = async (name, arg, read, want) => { await svc.set(name, arg); assert.deepEqual(read(svc.view()), want, name); };
  assert.deepEqual([svc.view().dpi.min, svc.view().dpi.max, svc.view().dpi.limit], [50, 26000, 6]);
  await set('rate', 4000, (v) => v.rate.value, 4000);
  await set('stage', { index: 2, dpi: 1234 }, (v) => v.dpi.stages[2].dpi, 1250);
  await set('active', 2, (v) => [v.dpi.active, v.dpi.value], [2, 1250]);
  await set('count', 5, (v) => v.dpi.stages.length, 5);
  await set('stageColor', { index: 0, color: '#123456' }, (v) => v.dpi.stages[0].color, '#123456');
  await set('lod', 'High', (v) => v.sensor.lod.value, 'High');
  await set('ripple', true, (v) => v.sensor.ripple, true);
  await set('snap', true, (v) => v.sensor.snap, true);
  await set('motion', false, (v) => v.sensor.motion, false);
  await set('angle', -5, (v) => v.sensor.angle.value, -5);
  await set('debounce', 8, (v) => v.sensor.debounce.value, 8);
  await set('sleep', 60, (v) => v.power.sleep.value, 60);
  await set('perf', true, (v) => v.power.perf, true);
  await set('dongle', false, (v) => v.power.dongle, false);
  await set('profile', 2, (v) => v.profile.value, 2);
  await set('light', { zone: 'Logo', patch: { mode: 'Breathing single', color: '#ff0000', speed: 5 } }, (v) => [v.light[0].mode, v.light[0].color, v.light[0].speed], ['Breathing single', '#ff0000', 5]);
  await set('rt', { button: 0, point: 2, on: false }, (v) => [v.rt.buttons[0].point, v.rt.buttons[0].on, v.rt.buttons[1].on], [2, false, true]);
  await set('button', { id: 'Back', action: 'Mute' }, (v) => v.buttons.list[3].value, 'Mute');
  await set('macro', { id: 'Forward', name: 'saut', mode: 'hold', steps: tap(44) }, (v) => v.buttons.list[4].value, 'Macro');
  assert.deepEqual(svc.client.macros.Forward.events[0], { kind: 'key', code: 44, press: true, delayMs: 20 });
  await set('resetButtons', null, (v) => v.buttons.list[4].value, 'Forward');
  await assert.rejects(svc.set('button', { id: 'Left', action: 'Back' }), { code: 'leftclick' });
  await assert.rejects(svc.set('constructor', 1));
  svc.client.setRippleControl = async () => {}; // une souris qui ignore l'ordre
  await assert.rejects(svc.set('ripple', false), { code: 'mousekept' });
  svc.client.setPollingRate = async () => { throw new Error('no'); };
  await assert.rejects(svc.set('rate', 125), { code: 'mouserefused' });
  assert.equal(svc.view().rate.value, 4000);
  await svc.stop();
});

test('Souris sans paliers : quatre DPI gardés par Aimant', async () => {
  const { svc, prefs } = await start({ demo: true });
  delete svc.client.s.dpiStages;
  delete svc.client.s.ui.dpiStageEditor;
  await svc.set('ripple', true); // relecture
  await svc.set('active', 0);
  assert.equal(svc.view().dpi.kind, 'app');
  assert.equal(svc.client.s.dpi, 400);
  await svc.set('stage', { index: 0, dpi: 450 });
  assert.equal(svc.client.s.dpi, 450);
  assert.deepEqual(Object.values(prefs.mouseDpi)[0], [450, 800, 1600, 3200]);
  assert.equal(svc.view().dpi.active, 0);
  await svc.stop();
});

test('Souris endormie : dernières valeurs gardées, réglages masqués', async () => {
  const { svc } = await start({ demo: true });
  svc.client.readStatus = async () => { throw new Error('dort'); };
  await svc.set('ripple', true).catch(() => {});
  await svc.set('ripple', true).catch(() => {});
  const v = svc.view();
  assert.equal(v.asleep, true);
  assert.equal(v.battery.percent, 72);
  assert.equal(v.dpi, undefined);
  await svc.stop();
});

test('Macros : étapes contrôlées', () => {
  assert.deepEqual(chords([{ key: 0xe1, down: true, wait: 5 }, ...tap(4, 11, 22), { key: 0xe1, down: false, wait: 3 }]), [{ key: 4, modifiers: 2, delayMs: 5, holdMs: 11, gapMs: 25 }]);
  assert.throws(() => chords([{ key: 4, down: true, wait: 0 }, { key: 5, down: true, wait: 0 }, { key: 4, down: false, wait: 0 }, { key: 5, down: false, wait: 0 }]), { code: 'macroover' });
  for (const bad of [[], [{ key: 4, down: true, wait: 0 }, { key: 5, down: true, wait: 0 }], [{ key: 1, down: true, wait: 0 }, { key: 1, down: false, wait: 0 }], [{ key: 4, down: false, wait: 0 }, { key: 4, down: true, wait: 0 }]]) assert.throws(() => checkSteps(bad), { code: 'macrosteps' });
});

test('Souris : tous les pilotes de la bibliothèque se chargent hors navigateur', async () => {
  const lib = await loadLibrary(null);
  assert.ok(lib.DEVICE_DRIVERS.length > 90);
  assert.ok(lib.SUPPORTED_HID_FILTERS.length > 800);
});
