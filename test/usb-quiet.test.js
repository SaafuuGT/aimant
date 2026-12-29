'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { EventEmitter } = require('node:events');
const { Usb, Pacer, systemPaths, parsePath } = require('../src/main/usb');
const { Service, isKeyboard } = require('../src/main/service');
const { MouseService } = require('../src/main/mouse');
const { deviceList, toggled } = require('../src/main/devices');
const { fakeLogitech } = require('./mouse-fakes');

const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const ready = (svc) => new Promise((ok) => { svc.on('status', (s) => s.state === 'ready' && ok()); });
const p = (vid, pid, mi, col, last = 0) => `\\\\?\\HID#VID_${vid}&PID_${pid}&MI_0${mi}&Col0${col}#8&abc&0&000${last}#{4d1e55b2-f16f-11cf-88cb-001111000030}`;

test('USB : marque et modèle lus dans le chemin, sans ouvrir', () => {
  assert.deepEqual([parsePath(p('1D57', 'FA60', 2, 1)).vendorId, parsePath(p('1D57', 'FA60', 2, 1)).productId], [0x1d57, 0xfa60]);
  const bt = parsePath('\\\\?\\HID#{00001124-0000-1000-8000-00805f9b34fb}_VID&0002054c_PID&0ce6#9&1f&0&0000#{4d1e55b2}');
  assert.deepEqual([bt.vendorId, bt.productId], [0x054c, 0x0ce6]);
  assert.equal(parsePath('\\\\?\\HID#ConvertedDevice&Col01#5&2'), null);
});

test('USB : la vraie liste de Windows', { skip: process.platform !== 'win32' }, () => {
  const list = systemPaths();
  assert.ok(Array.isArray(list), require('../src/main/usb').error || 'Windows n’a pas répondu');
  const hid = require('node-hid').devices().map((d) => d.path.toLowerCase());
  const mine = new Set(list.map((x) => x.toLowerCase()));
  assert.ok(hid.every((x) => mine.has(x)), 'mêmes chemins que node-hid');
});

test('USB : chaque appareil est interrogé une seule fois, un décoché jamais', async () => {
  const asked = [];
  const list = [p('1CA2', '161A', 1, 1), p('1D57', 'FA60', 2, 1)];
  let off = ['1d57:fa60'];
  const usb = new Usb({ devicesAsync: async (v, q) => { asked.push(`${v}:${q}`); return list.map(parsePath).filter((d) => d.vendorId === v); } }, { ignored: () => off, paths: () => list });
  for (let i = 0; i < 5; i++) await usb.devices(() => true);
  assert.deepEqual(asked, [`${0x1ca2}:${0x161a}`]);
  const before = usb.stamp();
  off = [];
  assert.notEqual(usb.stamp(), before, 'cocher une case relance la recherche');
  await usb.devices(() => true);
  assert.equal(asked.length, 2);
});

test('USB : pas de recherche en boucle', () => {
  let list = ['a'];
  const usb = new Usb({}, { paths: () => list });
  const pacer = new Pacer(usb);
  assert.ok(pacer.due());
  pacer.done(false);
  assert.ok(!pacer.due());
  list = ['a', 'b'];
  usb.last.at = 0;
  assert.ok(pacer.due(), 'un appareil est arrivé');
});

test('Sans clavier compatible, une souris branchée n’est jamais interrogée', async () => {
  const asked = [];
  const usb = new Usb({ devicesAsync: async (...a) => { asked.push(a); return []; } }, { paths: () => [p('1D57', 'FA60', 2, 1)] });
  const s = new Service({ dir: null, usb, hid: usb.hid });
  s.start();
  await wait(5600);
  await s.stop();
  assert.deepEqual(asked, []);
});

test('Souris : aucune question pendant qu’on s’en sert', async () => {
  const { hid, mouse } = await fakeLogitech();
  let still = 100;
  const svc = new MouseService({ hid, idle: () => still });
  const ok = ready(svc);
  svc.start();
  await ok;
  still = 0;
  const n = mouse.sent.length;
  svc.readAt = 0;
  svc.setVisible(true); // demande une relecture tout de suite
  await wait(2200);
  assert.equal(mouse.sent.length, n, 'elle bouge : on attend');
  still = 100;
  await wait(1800);
  assert.ok(mouse.sent.length > n, 'elle est posée : on relit');
  await svc.stop();
});

test('Souris décochée : refermée tout de suite, plus jamais ouverte', async () => {
  const { hid, mouse } = await fakeLogitech();
  let off = [];
  const usb = new Usb(hid, { ignored: () => off, paths: () => null });
  const svc = new MouseService({ hid, usb });
  const ok = ready(svc);
  svc.start();
  await ok;
  off = [svc.id];
  await svc.refresh();
  assert.equal(svc.view(), null);
  const n = mouse.sent.length;
  await wait(2500);
  assert.equal(mouse.sent.length, n);
  await svc.stop();
});

/** Récepteur Attack Shark sous Windows : la souris appairée se nomme dans ses messages (03 modèle 40 01 …). */
function shark(model) {
  const sent = [];
  const desc = (page, usage, body) => Buffer.from([0x06, page & 255, page >> 8, 0x09, usage, 0xa1, 0x01, ...body, 0xc0]);
  const feature = (id, n) => [0x85, id, 0x75, 8, 0x95, n, 0x09, 1, 0xb1, 2];
  const infos = [[0x0c, 1, desc(0x0c, 1, [0x85, 3, 0x75, 8, 0x95, 4, 0x09, 1, 0x81, 0])], [0x0b, 0, desc(0x0b, 0, [...feature(4, 55), ...feature(5, 14), ...feature(6, 8), ...feature(0xa0, 8), ...feature(8, 58)])]]
    .map(([usagePage, usage, d], i) => ({ vendorId: 0x1d57, productId: 0xfa60, product: '2.4G Wireless Device', usagePage, usage, path: p('1D57', 'FA60', 2, i + 1, i), d }));
  class Handle extends EventEmitter {
    constructor(path) {
      super();
      this.info = infos.find((x) => x.path === path);
      if (this.info.usagePage === 0x0c) this.timer = setInterval(() => this.emit('data', Buffer.from([3, model, 0x40, 1, 80])), 100);
    }
    async write(b) { sent.push(b); return b.length; }
    async sendFeatureReport(b) { sent.push(b); return b.length; }
    async getFeatureReport(id, n) { sent.push(id); return Buffer.alloc(n); }
    async close() { clearInterval(this.timer); }
  }
  const hid = { devicesAsync: async () => infos, HIDAsync: { open: async (x) => new Handle(x) }, HID: class { constructor(x) { this.x = x; } getReportDescriptor() { return infos.find((i) => i.path === this.x).d; } close() {} } };
  return { hid, sent };
}

test('Attack Shark X11 Pro : Aimant écoute sans jamais rien lui envoyer', async () => {
  const { hid, sent } = shark(0xbe);
  const svc = new MouseService({ hid });
  const ok = ready(svc);
  svc.setVisible(true);
  svc.start();
  await ok;
  const v = svc.view();
  assert.equal(v.name, 'Attack Shark X11 Pro');
  assert.deepEqual([v.quiet, v.ready, v.asleep], [true, false, false]);
  svc.setVisible(false); svc.readAt = 0; svc.setVisible(true);
  await assert.rejects(svc.set('rate', 1000));
  await wait(500);
  assert.equal(sent.length, 0);
  await svc.stop();
});

test('Attack Shark X11 : on l’interroge, mais on n’insiste pas s’il ne répond pas', async () => {
  const { hid, sent } = shark(0x55);
  const svc = new MouseService({ hid });
  const ok = ready(svc);
  svc.start();
  await ok;
  // Le récepteur a pu se nommer après la première lecture : la suivante pose les questions.
  await wait(300);
  if (!sent.length) { svc.readAt = 0; svc.setVisible(true); await wait(4000); svc.setVisible(false); }
  const n = sent.length;
  assert.ok(n > 0);
  assert.equal(svc.view().quiet, true);
  svc.readAt = 0;
  svc.setVisible(true);
  await wait(400);
  assert.equal(sent.length, n);
  await svc.stop();
});

test('Liste à cocher', () => {
  const seen = [p('1CA2', '161A', 1, 1), p('1CA2', '161A', 1, 2), p('1D57', 'FA60', 2, 1), p('1234', '0001', 0, 1)].map(parsePath);
  const kinds = [{ kind: 'keyboard', test: isKeyboard }, { kind: 'mouse', test: (d) => d.vendorId === 0x1d57 }];
  let ignored = toggled([], { id: '1d57:fa60', kind: 'mouse', name: 'X11 Pro', on: false });
  const list = deviceList({ seen, names: new Map(), kinds, known: [{ id: '1ca2:161a', kind: 'keyboard', name: 'RK C61' }], ignored });
  assert.deepEqual(list.map((d) => [d.name, d.on, d.here]), [['RK C61', true, true], ['X11 Pro', false, true]]);
  ignored = toggled(ignored, { id: '1d57:fa60', on: true });
  assert.deepEqual(ignored, []);
  assert.throws(() => toggled([], { id: '../x', on: false }));
});
