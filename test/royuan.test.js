'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const os = require('node:os');
const fs = require('node:fs');
const path = require('node:path');
const { EventEmitter } = require('node:events');
const { RoyuanKeyboard, DB, closestMatrix } = require('../src/main/royuan');
const { RoyuanSim } = require('../src/main/royuan-sim');
const { Service } = require('../src/main/service');

const FAST = { gap: 0, settle: 0, pace: 0 };
const open = async (o = {}, vid = 0x3151) => { const sim = new RoyuanSim(o); const kb = new RoyuanKeyboard(sim, { vid, ...FAST }); return { sim, kb, s: await kb.readState(0x5030) }; };
const key = (kb, s, code) => kb.view(s).keys.find((k) => k.code === code);
const last = (sim, cmd) => sim.sent.filter((f) => f[0] === cmd).at(-1);
const W = 26; const A = 4; const D = 7;

test('MonsGeek : lecture du FUN60 MAX', async () => {
  const { kb, s } = await open();
  const v = kb.view(s);
  assert.equal(v.model, 'MonsGeek FUN60 MAX');
  assert.equal(v.info.firmware, '3.06');
  assert.equal(v.rate, 3);
  assert.equal(v.keys.length, 61);
  assert.ok(v.keys.some((k) => k.code === 1), 'touche Fn');
  assert.deepEqual([key(kb, s, W).act, key(kb, s, W).rtPress, key(kb, s, W).mode], [2000, 300, 'single']);
  assert.equal(key(kb, s, 30).layers[1], 58);
  assert.equal(v.caps.untried, false);
});

test('MonsGeek : un clavier lent est lu juste, à son rythme', async () => {
  const sim = new RoyuanSim({ lag: 30 });
  const kb = new RoyuanKeyboard(sim, { vid: 0x3151, gap: 10, settle: 0, pace: 0 });
  const s = await kb.readState(1);
  assert.ok(kb.gap > 10); // Windows arrondit les attentes à 15,6 ms : pas de valeur exacte
  const { kb: k2, s: s2 } = await open();
  assert.deepEqual(kb.view(s).keys, k2.view(s2).keys);
});

test('MonsGeek : pression et Rapid Trigger, dans l’unité du clavier', async () => {
  for (const [precision, raw] of [[0, 12], [1, 120], [2, 240]]) {
    const { sim, kb, s } = await open({ precision });
    await kb.setTravel(s, [W, A], { act: 1200, mode: 'rapid', rtPress: 200, rtRelease: 100 });
    const at = s.keys.find((k) => k.code === W).pos;
    assert.equal(sim.mag[0][at], raw);
    assert.equal(sim.mag[7][at], 0x80);
    assert.equal(key(kb, s, W).act, 1200);
    assert.equal(key(kb, s, D).act, 2000);
    assert.equal(sim.mag[0].filter((x) => x === raw).length, 2);
    await kb.setTravel(s, [W], { mode: 'single' });
    assert.equal(sim.mag[7][at], 0);
  }
});

test('MonsGeek : la fonction avancée d’une touche survit au Rapid Trigger', async () => {
  const { sim, kb, s } = await open();
  const at = s.keys.find((k) => k.code === A).pos;
  sim.mag[7][at] = 7;
  await kb.refreshMagnetism(s);
  await kb.setTravel(s, [A], { mode: 'rapid' });
  assert.equal(sim.mag[7][at], 0x87);
});

test('MonsGeek : trame d’une touche, octet pour octet', async () => {
  const { sim, kb, s } = await open();
  await kb.selectProfile(2); s.profile = 2;
  await kb.writeValues(s, [[57, 0, 224]]);
  const f = last(sim, 0x0a);
  const pos = s.keys.find((k) => k.code === 57).pos;
  assert.deepEqual([...f.subarray(0, 12)], [0x0a, 2, pos, 0, 0, 1, 0, 255 - ((0x0a + 2 + pos + 1) & 255), 0, 0, 224, 0]);
  assert.deepEqual(sim.keymatrix[0][pos], [0, 0, 57, 0]);
  assert.deepEqual(sim.keymatrix[2][pos], [0, 0, 224, 0]);
});

test('MonsGeek : la couche Fn modifiée est celle qui est en service', async () => {
  const { sim, kb } = await open();
  sim.options[1] = 1;
  const s = await kb.readState(0x5030);
  await kb.writeValues(s, [[W, 1, 82]]);
  const pos = s.keys.find((k) => k.code === W).pos;
  assert.deepEqual(sim.fn[0][1][pos], [0, 0, 82, 0]);
  assert.deepEqual(sim.fn[0][0][pos], [0, 0, 0, 0]);
  assert.equal(key(kb, s, W).layers[1], 82);
});

test('MonsGeek : couleur choisie = 8, et 7 sur les autres marques', async () => {
  const other = Object.entries(DB.devices).find(([k, v]) => v[2] && k.startsWith('12625:') && v[1] >= 0);
  for (const [o, own] of [[{}, 8], [{ id: +other[0].split(':')[1], matrix: DB.matrices[other[1][1]] }, 7]]) {
    const { sim, kb, s } = await open(o);
    await kb.setLight(s, { on: true, mode: 1, colors: [[1, 2, 3]] });
    assert.deepEqual(sim.led.slice(0, 1).concat(sim.led.slice(3)), [1, own, 1, 2, 3]);
  }
});

test('MonsGeek : couleurs touche par touche, extinction et rallumage', async () => {
  const { sim, kb, s } = await open();
  await kb.paint(s, [[W, [9, 8, 7]], [224, [1, 2, 3]]]);
  const pos = s.keys.find((k) => k.code === W).pos;
  assert.deepEqual([...sim.pic.subarray(3 * pos, 3 * pos + 3)], [9, 8, 7]);
  assert.deepEqual(key(kb, s, D).rgb, [40, 40, 40]);
  assert.equal(sim.led[0], 13);
  await kb.setLight(s, { on: false });
  assert.equal(sim.led[0], 0);
  await kb.setLight(s, { on: true });
  assert.equal(sim.led[0], 13);
});

test('MonsGeek : course en direct', async () => {
  const { sim, kb, s } = await open();
  await kb.readTravel(s);
  assert.equal(sim.reporting, true);
  sim.press(s.keys.find((k) => k.code === W).pos, 1500);
  assert.equal((await kb.readTravel(s))[W], 1500);
  await kb.stopLive();
  assert.equal(sim.reporting, false);
});

test('MonsGeek : chaque modèle de la liste s’ouvre, se règle et se remet', async () => {
  const list = Object.entries(DB.devices).filter(([, v]) => v[0].startsWith('MonsGeek') && v[1] >= 0);
  assert.ok(list.length >= 37);
  for (const [id, model] of list) {
    const [vid, dev] = id.split(':').map(Number);
    const { sim, kb, s } = await open({ id: dev, matrix: DB.matrices[model[1]] }, vid);
    const v = kb.view(s);
    assert.ok(v.keys.length >= 60 && v.keys.length <= 104, `${model[0]} : ${v.keys.length} touches`);
    assert.equal(new Set(v.keys.map((k) => k.code)).size, v.keys.length);
    const before = structuredClone(s);
    await kb.setTravel(s, [W], { act: 800, mode: 'rapid' });
    await kb.writeValues(s, [[4, 0, 5]]);
    await kb.restore(s, before);
    const at = s.keys.find((k) => k.code === W).pos;
    assert.deepEqual([sim.mag[0][at], sim.mag[7][at]], [200, 0]);
    assert.equal(key(kb, s, 4).layers[0], 4);
  }
});

test('MonsGeek : modèle sans plan, le bon est reconnu même avec des touches changées', async () => {
  const matrix = [...DB.matrices[DB.devices['12625:2811'][1]]]; // un FUN68
  const free = matrix.findIndex((c, i) => !c && i > 6 && i < 126);
  matrix[free] = 100; // la touche en plus du clavier ISO
  const sim = new RoyuanSim({ id: 3429, matrix, fnAt: -1 });
  const caps = matrix.indexOf(57);
  sim.keymatrix[0][caps] = [0, 0, 224, 0];
  const kb = new RoyuanKeyboard(sim, { vid: 14574, ...FAST });
  const s = await kb.readState(1);
  assert.equal(s.model, 'MonsGeek FUN68 ISO');
  assert.equal(key(kb, s, 57).layers[0], 224, 'Verr. Maj reste Verr. Maj');
  assert.equal(s.keys.find((k) => k.code === 100).pos, free);
  assert.equal(kb.view(s).caps.untried, true);
  assert.equal(closestMatrix(Array(126).fill(0)), null);
});

test('MonsGeek : un modèle à l’ancienne puce ne reçoit aucune écriture', async () => {
  const sim = new RoyuanSim({ id: 1604 }); // M1W HE
  const kb = new RoyuanKeyboard(sim, { vid: 0x3151, ...FAST });
  await assert.rejects(kb.readState(1), { code: 'unsupported' });
  assert.ok(sim.sent.every((f) => f[0] === 0x8f));
});

test('MonsGeek : service complet par USB, récepteur sans fil écarté', async () => {
  const sim = new RoyuanSim();
  class Dev extends EventEmitter {
    constructor(p) { super(); this.p = p; if (p === 'e') sim.onEvent((d) => this.emit('data', d)); }
    async sendFeatureReport(b) { await sim.send(Buffer.from(b)); return b.length; }
    async getFeatureReport() { return Buffer.concat([Buffer.from([0]), await sim.receive()]); }
    async close() {}
  }
  const base = { vendorId: 0x3151, productId: 0x5030, usagePage: 0xffff };
  const hid = {
    devicesAsync: async () => [
      { ...base, productId: 0x5038, usage: 2, path: 'd', product: '2.4G Wireless Receiver' },
      { ...base, usage: 2, path: 'c', product: 'MonsGeek Keyboard' }, { ...base, usage: 1, path: 'e', product: 'MonsGeek Keyboard' }],
    HIDAsync: { open: async (p) => { assert.notEqual(p, 'd'); return new Dev(p); } },
  };
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'aimant-'));
  const p = { enabled: [true, true, true, true], swap: null, swapOrig: [], neverSleep: true };
  const svc = new Service({ dir, hid, prefs: () => p, savePrefs: (x) => Object.assign(p, x) });
  const ready = new Promise((ok, ko) => { svc.on('status', (x) => { if (x.state === 'ready') ok(); if (x.state === 'error' || x.state === 'unsupported') ko(new Error(x.message)); }); });
  svc.start();
  await ready;
  assert.equal(svc.view().model, 'MonsGeek FUN60 MAX');
  // touche de changement de profil : posée dans les 4 profils, puis rendue
  const menu = DB.matrices[DB.devices['12625:2306'][1]].indexOf(101);
  const inAll = (v) => sim.keymatrix.forEach((m) => assert.deepEqual(m[menu], [0, 0, v, 0]));
  p.swap = { code: 101, layer: 0 }; await svc.applyPrefs();
  inAll(115);
  p.swap = null; await svc.applyPrefs();
  inAll(101);
  assert.equal(sim.profile, 0);
  await svc.stop();
  fs.rmSync(dir, { recursive: true, force: true });
});

test('MonsGeek : une réponse en retard n’est jamais prise pour la suivante', async () => {
  const { kb, s, sim } = await open();
  const right = await kb.readFn();
  const keys = await kb.pages(0x8a, 8, (i) => [s.profile, 0xff, i, 0]);
  for (let turn = 0; turn < 3; turn++) {
    sim.lag = 30;
    kb.gap = 20; // le rythme retenu ne suffit plus
    assert.deepEqual(await kb.pages(0x8a, 8, (i) => [s.profile, 0xff, i, 0]), keys);
    kb.gap = 20;
    assert.deepEqual(await kb.readFn(), right);
  }
  assert.ok(kb.gap > 20, 'et le rythme s’adapte');
});
