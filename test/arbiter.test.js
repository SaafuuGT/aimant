'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const os = require('node:os');
const fs = require('node:fs');
const path = require('node:path');
const { EventEmitter } = require('node:events');
const { ArbiterKeyboard, encode, KEYS, FN_FACTORY, CMD } = require('../src/main/arbiter');
const { ArbiterSim } = require('../src/main/arbiter-sim');
const { Service } = require('../src/main/service');

const open = async (o) => { const sim = new ArbiterSim(); const kb = new ArbiterKeyboard(sim, { timeout: 60, ...o }); return { sim, kb, s: await kb.readState(0xa001) }; };
const key = (kb, s, code) => kb.view(s).keys.find((k) => k.code === code);

test('Polar : trames et table de touches identiques à la bibliothèque OpenMouse', async () => {
  const L = await import('@openmouse/keyboard-protocol/arbiter');
  const same = (a, b) => assert.equal(Buffer.from(a).toString('hex'), Buffer.from(b).toString('hex'));
  same(encode(CMD.GET_VERSION), L.encodeArbiterShortRead(2));
  same(encode(CMD.GET_TRAVEL, [0x31]), L.encodeArbiterTableRead(1, 1, 3));
  same(encode(CMD.SET_TRAVEL, [0x32, 12, 3]), L.encodeArbiterTravelWrite(2, 3, [{ make: 12, break: 3 }]));
  same(encode(CMD.SET_KEYS, [0x65, 65, 0]), L.encodeArbiterKeyMappingWrite(5, 6, [{ keyCode: 65, param: 0 }]));
  same(encode(CMD.SET_PROFILE, [2]), L.encodeArbiterBoardProfile(2, 3));
  same(encode(CMD.SET_USER, [0, 1, 1, 0, 42, 44]), L.encodeArbiterUserModeWrite({ layoutIndex: 0, mode: 1, checkFlag: 1, flag: 0, alternative: 0, keyIndex: [42, 44] }));
  const { layers } = L.arbiterLayout(L.arbiterProduct(0x371c, 0xa001, 0xff02));
  assert.deepEqual(KEYS.map((k) => k[0]), layers[0].slice(0, 81));
  assert.deepEqual(KEYS.map(([vk]) => FN_FACTORY[vk] ?? vk), layers[1].slice(0, 81));
});

test('Polar : lecture', async () => {
  const { sim, kb, s } = await open({ start: 1 });
  assert.equal(sim.active, 1);
  const v = kb.view(s);
  assert.equal(v.keys.length, 81);
  assert.equal(new Set(v.keys.map((k) => k.code)).size, 81);
  assert.equal(v.info.firmware, 'V0208');
  assert.deepEqual(v.keys.find((k) => k.code === 26).layers.slice(0, 2), [26, 1]);
  assert.equal(v.keys.find((k) => k.code === 53).layers[1], 73);
  assert.equal(v.global.act, 500);
  // aucune touche dessinée sur une autre
  const cells = v.keys.map((k) => k.at);
  for (const a of cells) for (const b of cells) if (a !== b) assert.ok(a.y !== b.y || a.x + a.w <= b.x + 1e-9 || b.x + b.w <= a.x + 1e-9);
});

test('Polar : course et Rapid Trigger, le reste de la table est intact', async () => {
  const { sim, kb, s } = await open();
  sim.profiles[0].travel[81] = [77, 66]; // emplacement sans touche
  await kb.setTravel(s, [26, 4], { mode: 'rapid', act: 800 });
  assert.deepEqual([key(kb, s, 26).mode, key(kb, s, 26).act, key(kb, s, 26).rtRelease], ['rapid', 800, 300]);
  await kb.setTravel(s, [26], { rtRelease: 150 });
  assert.equal(key(kb, s, 26).rtPress, 200);
  await kb.setTravel(s, [26], { mode: 'single', act: 99999 });
  assert.deepEqual([key(kb, s, 26).mode, key(kb, s, 26).act], ['single', 3800]);
  assert.deepEqual(sim.profiles[0].travel[81], [77, 66]);
  assert.deepEqual(sim.profiles[0].travel[0], [10, 10]);
});

test('Polar : touches, couche Fn, fonction inconnue conservée', async () => {
  const { sim, kb, s } = await open();
  await kb.writeValues(s, [[57, 0, 224], [30, 1, 4329]]);
  assert.equal(sim.profiles[0].map[41][0], 162);
  assert.equal(sim.profiles[0].map[81 + 14][0], 175);
  assert.equal(sim.profiles[0].map[81 + 71][0], 242, 'code inconnu gardé');
  await kb.writeValues(s, [[30, 1, kb.factoryValue(30, 1)], [57, 0, kb.factoryValue(57, 0)]]);
  assert.deepEqual(sim.profiles[0].map, new ArbiterSim().profiles[0].map);
  await assert.rejects(async () => kb.writeValues(s, [[57, 0, 29441]]), /ne propose pas/);
});

test('Polar : éclairage et Super Tap', async () => {
  const { sim, kb, s } = await open();
  await kb.setLight(s, { mode: 1, brightness: 4, speed: 3, colors: s.light.colors.map((c, i) => (i === s.light.index ? [1, 2, 3] : c)) });
  assert.deepEqual(sim.profiles[0].light.slice(0, 5), [1, 1, 4, 0, 3]);
  assert.deepEqual(sim.profiles[0].light.slice(14, 17), [1, 2, 3]);
  await kb.setAdv(s, 4, { type: 'socd', keys: [4, 7], mode: 0 });
  assert.deepEqual(key(kb, s, 7).adv, { type: 'socd', keys: [4, 7], mode: 0 });
  await kb.clearAdv(s);
  assert.equal(key(kb, s, 7).adv, null);
  await assert.rejects(kb.setAdv(s, 4, { type: 'mt' }), /ne propose pas/);
});

test('Polar : sauvegarde, restauration, réponse perdue, table inattendue', async () => {
  const { sim, kb, s } = await open();
  const before = structuredClone(s);
  await kb.setTravel(s, [26, 4], { act: 300 });
  await kb.writeValues(s, [[57, 0, 224]]);
  await kb.setAdv(s, 4, { type: 'socd', keys: [4, 7], mode: 0 });
  sim.drop = 2;
  await kb.restore(s, before);
  assert.deepEqual(sim.profiles[0], new ArbiterSim().profiles[0]);
  await assert.rejects(kb.restore(s, { ...before, family: 'royuan' }), /autre clavier/);
  sim.profiles[0].travel.pop();
  const n = sim.sent.length;
  await assert.rejects(kb.setTravel(s, [26], { act: 300 }), /inattendue/);
  assert.ok(sim.sent.slice(n).every((f) => (f[1] & 63) !== CMD.SET_TRAVEL), 'rien n’est écrit');
});

test('Polar : service, trois profils, changement au clavier retenu', async () => {
  const sim = new ArbiterSim();
  const info = { vendorId: 0x371c, productId: 0xa001, usagePage: 0xff02, usage: 1, path: 'p', product: 'Polar 75 PRO - Gaming Keyboard' };
  const hid = { devicesAsync: async () => [{ ...info, usagePage: 1, usage: 6, path: 'frappe' }, info], HIDAsync: { open: async (p) => {
    assert.equal(p, 'p');
    const dev = new EventEmitter();
    sim.onReport((r) => dev.emit('data', r));
    dev.write = (b) => sim.write(b.subarray(1));
    dev.close = async () => {};
    return dev;
  } } };
  const p = { enabled: [true, true, true, true], swap: null, swapOrig: [], neverSleep: true };
  const s = new Service({ dir: fs.mkdtempSync(path.join(os.tmpdir(), 'aimant-')), hid, prefs: () => p, savePrefs: (x) => Object.assign(p, x) });
  const warns = []; s.on('warn', (w) => warns.push(w));
  s.start();
  await new Promise((r) => s.once('state', r));
  await s.change(() => {});
  assert.equal(s.slots, 3);
  await s.next(); await s.next(); assert.equal(sim.active, 2);
  await s.next(); assert.equal(sim.active, 0, 'pas de quatrième profil');
  await s.change((k, st) => k.setTravel(st, [26], { act: 700 }));
  sim.press(2);
  await new Promise((r) => setTimeout(r, 60));
  await s.change(() => {});
  assert.deepEqual([s.state.profile, p.polarProfile, s.view().keys.find((k) => k.code === 26).act], [2, 2, 100]);
  await s.profile(0); await s.change(() => {});
  assert.equal(s.view().keys.find((k) => k.code === 26).act, 700);
  p.swap = { code: 230, layer: 0 };
  await s.applyPrefs();
  assert.deepEqual(sim.profiles.map((x) => x.map[71][0]), [135, 135, 135]);
  p.swap = null; await s.applyPrefs();
  assert.deepEqual(sim.profiles.map((x) => x.map[71][0]), [165, 165, 165]);
  assert.deepEqual(warns, []);
  await s.stop();
});

test('Polar : tables avec ou sans la case vide finale, anciens et nouveaux réglages', async () => {
  for (const o of [{}, { ghostTravel: true }, { ghostMap: true }, { ghostTravel: true, ghostMap: true, longUser: true }]) {
    const sim = new ArbiterSim(o);
    const kb = new ArbiterKeyboard(sim, { timeout: 60 });
    const s = await kb.readState(0xa001);
    const size = o.ghostTravel ? 82 : 81;
    assert.equal(kb.view(s).keys.length, 81);
    await kb.setTravel(s, [26], { act: 700, mode: 'rapid', rtRelease: 200 });
    const w = s.keys.find((k) => k.code === 26).pos;
    assert.deepEqual(sim.profiles[0].travel[w], [7, 2]);
    assert.equal(sim.profiles[0].travel.length, size);
    assert.equal(sim.profiles[0].travel.filter((v) => v.join() !== '10,10').length, 1);
    await kb.writeValues(s, [[26, 1, 82]]);
    const half = sim.profiles[0].map.length / 2;
    assert.deepEqual(sim.profiles[0].map[half + w], [38, 0]);
    assert.equal(key(kb, s, 26).layers[1], 82);
    await kb.setAdv(s, 4, { type: 'socd', keys: [4, 7] });
    assert.deepEqual(kb.view(s).keys.filter((k) => k.adv).map((k) => k.code).sort(), [4, 7]);
    if (o.longUser) assert.deepEqual([sim.profiles[0].user.length, ...sim.profiles[0].user.slice(0, 3)], [10, 0, 7, 9]);
  }
});

test('Polar : un ordre de touches inconnu bloque tout, sans écriture', async () => {
  const sim = new ArbiterSim();
  sim.profiles[0].map.reverse();
  await assert.rejects(new ArbiterKeyboard(sim, { timeout: 60 }).readState(0xa001), /Ordre des touches/);
  assert.ok(sim.sent.every((f) => ![CMD.SET_TRAVEL, CMD.SET_KEYS, CMD.SET_LIGHT, CMD.SET_USER].includes(f[1] & 0x3f)));
});
