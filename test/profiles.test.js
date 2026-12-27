'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const os = require('node:os');
const fs = require('node:fs');
const path = require('node:path');
const { EventEmitter } = require('node:events');
const { Service } = require('../src/main/service');
const { SimTransport } = require('../src/main/sim');
const { CMD, ORDER } = require('../src/main/protocol');

async function start(prefs = {}) {
  const sim = new SimTransport();
  const hid = { devicesAsync: async () => [{ vendorId: 0x1ca2, productId: 5658, usagePage: 0xffa0, usage: 1, path: 'x' }], HIDAsync: { open: async () => {
    const dev = new EventEmitter();
    sim.onReport((r) => dev.emit('data', r));
    dev.write = (b) => sim.write(b.subarray(1));
    dev.close = async () => {};
    return dev;
  } } };
  const p = { enabled: [true, true, true, true], swap: null, swapOrig: [], neverSleep: false, ...prefs };
  const s = new Service({ dir: fs.mkdtempSync(path.join(os.tmpdir(), 'aimant-')), hid, prefs: () => p, savePrefs: (x) => Object.assign(p, x) });
  s.warns = [];
  s.on('warn', (w) => s.warns.push(w));
  s.start();
  await new Promise((r) => s.once('state', r));
  await s.change(() => {});
  return { sim, s, p };
}
const v = (sim, n, code, layer) => sim.profiles[n].keys[code].v[layer];

test('changer de profil : deux échanges USB, puis la lecture', async () => {
  const { sim, s } = await start();
  await s.applyPrefs(); // tout est lu et enregistré
  await s.profile(1);
  await s.change(() => {});
  await new Promise((r) => setTimeout(r, 1400));
  sim.sent.length = 0;
  await s.profile(2);
  assert.deepEqual(sim.sent.slice(0, 2).map((r) => [r[2], r[4], r[5]]), [[CMD.ORDER, ORDER.PROFILE, 2], [CMD.ORDER, ORDER.PROFILE, 4]]);
  await s.change(() => {});
  assert.ok(sim.sent.length < 8, `profil déjà connu : ${sim.sent.length} échanges`);
  await s.stop();
});

test('première visite : lecture allégée et interrompue par un nouveau changement', async () => {
  const { sim, s } = await start();
  sim.sent.length = 0;
  await s.profile(1);
  assert.ok(s.stale);
  const b = s.profile(2);
  const c = s.profile(3);
  await Promise.all([b, c]);
  assert.equal(sim.active, 3);
  await s.change(() => {});
  assert.ok(sim.sent.length < 90, `${sim.sent.length} échanges`);
  assert.equal(s.state.profile, 3);
  assert.deepEqual(s.warns, []);
  await s.stop();
});

test('un réglage est enregistré avant de quitter le profil', async () => {
  const { sim, s } = await start();
  await s.change((k, st) => k.setTravel(st, [26], { mode: 'single', act: 700 }));
  sim.sent.length = 0;
  await s.profile(1);
  assert.deepEqual([sim.sent[0][4], sim.sent[1][4]], [ORDER.SAVE, ORDER.PROFILE]);
  await s.profile(0);
  assert.equal(s.state.keys.find((k) => k.code === 26).raw[4], 700);
  await s.change(() => {});
  await s.profile(1);
  await s.change(() => {});
  assert.equal(s.state.keys.find((k) => k.code === 26).raw[4], 2000, 'pas de mélange entre profils');
  await s.stop();
});

test('profil suivant : saute les profils désactivés', async () => {
  const { sim, s, p } = await start({ enabled: [true, false, true, false] });
  await s.next(); assert.equal(sim.active, 2);
  await s.next(); assert.equal(sim.active, 0);
  await Promise.all([s.next(), s.next(), s.next()]);
  assert.equal(sim.active, 2, 'trois appuis rapides comptent tous');
  p.enabled = [false, false, true, false];
  assert.equal(s.next(), null);
  await s.stop();
});

test('touche de changement posée partout, déplacée, puis retirée', async () => {
  const { sim, s, p } = await start({ enabled: [true, true, true, false] });
  sim.profiles[1].keys[101].v[0] = 77;
  p.swap = { code: 101, layer: 0 };
  await s.applyPrefs();
  assert.deepEqual([0, 1, 2, 3].map((n) => v(sim, n, 101, 0)), [115, 115, 115, 101]);
  assert.equal(sim.active, 0);
  p.swap = { code: 101, layer: 1 };
  await s.applyPrefs();
  assert.deepEqual([0, 1, 2].map((n) => v(sim, n, 101, 0)), [101, 77, 101], 'fonction d’origine rendue');
  assert.deepEqual([0, 1, 2].map((n) => v(sim, n, 101, 1)), [115, 115, 115]);
  await s.importFrom(s.originalPath(0));
  assert.equal(v(sim, 0, 101, 1), 115, 'survit au chargement d’une sauvegarde');
  p.swap = null;
  await s.applyPrefs();
  assert.deepEqual([0, 1, 2].map((n) => v(sim, n, 101, 1)), [81, 81, 81]);
  assert.deepEqual(p.swapOrig, []);
  await s.stop();
});

test('jamais éteint : tous les profils activés, et ceux réactivés plus tard', async () => {
  const { sim, s, p } = await start({ enabled: [true, true, true, false] });
  for (const x of sim.profiles) x.light[41] = 10;
  s.cache.clear(); s.stale = true;
  p.neverSleep = true;
  await s.applyPrefs();
  assert.deepEqual(sim.profiles.map((x) => x.light[41]), [0, 0, 0, 10]);
  p.enabled[3] = true;
  await s.profile(3);
  await s.change(() => {});
  assert.equal(sim.profiles[3].light[41], 0);
  await s.stop();
});
