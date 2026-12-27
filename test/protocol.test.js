'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { Keyboard, encode, view, advanced, CMD } = require('../src/main/protocol');
const { SimTransport } = require('../src/main/sim');
let P;
const log = console.log;
test.before(async () => { P = (await import('@sparklinkplayjoy/protocol-keyboard')).default; console.log = () => {}; });
test.after(() => { console.log = log; });

const open = async (o) => { const sim = new SimTransport(o); const kb = new Keyboard(sim, { timeout: 60 }); return { sim, kb, s: await kb.readState(5658) }; };
const used = (r) => Buffer.from(r).subarray(0, 4 + r[1]).toString('hex');
/** Les octets utiles sont identiques ; l'app complète parfois avec des zéros. */
const sameData = (mine, theirs) => {
  const n = theirs[1];
  assert.equal(mine[2], theirs[2], 'commande');
  assert.equal(Buffer.from(mine).subarray(4, 4 + n).toString('hex'), Buffer.from(theirs).subarray(4, 4 + n).toString('hex'));
  assert.ok(Buffer.from(mine).subarray(4 + n).every((b) => b === 0));
};

test('lecture complète du C61 français', async () => {
  const { s } = await open();
  assert.equal(s.keys.length, 62);
  assert.equal(new Set(s.keys.map((k) => k.code)).size, 62);
  assert.deepEqual([s.keys.find((k) => k.code === 49).row, s.keys.find((k) => k.code === 49).col], [3, 12]);
  assert.deepEqual(s.range, { step: 10, min: 10, max: 3500 });
  assert.deepEqual(s.info.protocol, [1, 0, 7]);
  assert.equal(view(s).model, 'RK C61 (FR)');
});

test('trames identiques au paquet officiel SparkLink', async () => {
  const last = (sim, cmd) => sim.sent.findLast((r) => r[2] === cmd && (cmd === CMD.ORDER || r[4] === 1));
  const { sim, kb, s } = await open();
  // identité, ordres, disposition
  assert.equal(used(sim.sent[0]), used(P.infoProtocol.cmdSync()));
  assert.equal(used(encode(0, [112, 2, 255, 255])), used(P.infoProtocol.cmd({ type: 'ORDER_TYPE_CONFIG', hArgs: [2] })));
  assert.equal(used(encode(0, [80, 3, 255, 255])), used(P.infoProtocol.cmd({ type: 'ORDER_TYPE_ROES', hArgs: [3] })));
  assert.equal(used(encode(CMD.DEF_KEY, [0, 2, 3])), used(P.keyProtocol.cmdDefKey(2, 3)));
  assert.equal(used(encode(CMD.MATRIX, [2, 1, 255, 255])), used(P.performanceProtocol.rm6X21Pack(2, 1)));
  // valeurs par touche
  await kb.setTravel(s, [26], { act: 1230 });
  const theirs = P.keyProtocol.cmdKey(false, [{ key: 26, layout: 4, value: 1230 }]);
  assert.equal(last(sim, CMD.KEY).subarray(4, 9).toString('hex'), Buffer.from(theirs).subarray(4, 9).toString('hex'));
  // course globale
  await kb.setGlobal(s, { act: 1500, deadPress: 100, deadRelease: 150 });
  assert.equal(used(last(sim, CMD.TRAVEL)), used(P.performanceProtocol.cmdDB(false, { globalTouchTravel: 1500, pressDead: 100, releaseDead: 150 })));
  // éclairage (bit « réponse rapide » conservé tel que lu)
  await kb.setLight(s, { mode: 5, brightness: 4, speed: 1, sleep: 10, forward: true, on: true });
  const hex = s.light.colors.map((c) => '#' + c.map((v) => v.toString(16).padStart(2, '0')).join(''));
  assert.equal(used(last(sim, CMD.LIGHT)), used(P.lightingProtocol.cmdPRGB(false, { colors: hex, open: true, direction: true, superResponse: true, luminance: 4, mode: 5, speed: 1, sleepDelay: 10, staticColor: 0 }, '1.0.7')));
  // couleur par touche
  await kb.paint(s, [[4, [1, 2, 3]]]);
  assert.equal(last(sim, CMD.KEY_RGB).subarray(4, 9).toString('hex'), Buffer.from(P.lightingProtocol.cmdSingleRGB(false, { key: 4, r: 1, g: 2, b: 3 })).subarray(4, 9).toString('hex'));
  // fonctions avancées
  await kb.setAdv(s, 4, { type: 'socd', keys: [4, 7], mode: 1 });
  sameData(last(sim, CMD.SOCD), P.higherKeyProtocol.cmdSOCD(false, { pos1: 4, pos2: 7, key1: 4, key2: 7, type: 0, mode: 1, delay: 0 }, '1.0.7'));
  await kb.setAdv(s, 57, { type: 'mt', hold: 224, tap: 57, delay: 200 });
  sameData(last(sim, CMD.MT), P.higherKeyProtocol.cmdMT(false, { key: 57, dks: [224, 57], delay: 20 }));
  await kb.setAdv(s, 20, { type: 'tgl', key: 20, delay: 300 });
  sameData(last(sim, CMD.TGL), P.higherKeyProtocol.cmdTGL(false, { key: 20, dks: 20, delay: 300 }));
  await kb.setAdv(s, 21, { type: 'end', key: 9 });
  sameData(last(sim, CMD.END), P.higherKeyProtocol.cmdEND(false, { key: 21, dks: 9, delay: 0 }, '1.0.7'));
  await kb.setAdv(s, 8, { type: 'dks', keys: [8, 9, 0, 0], marks: [1, 24, 0, 0], travel: [900, 2800] });
  sameData(last(sim, CMD.DKS), P.higherKeyProtocol.cmdDKS(false, { key: 8, dks: [8, 9, 0, 0], trps: [1, 24, 0, 0], dbs: [900, 2800] }));
});

test('protocole 1.0.9 : l’octet de couleur dynamique est conservé', async () => {
  const { sim, kb, s } = await open({ protocol: [1, 0, 9] });
  sim.profiles[0].light[43] = 6;
  await kb.setLight(s, { brightness: 1 });
  assert.equal(sim.sent.findLast((r) => r[2] === CMD.LIGHT && r[4] === 1)[1], 44);
  assert.equal(sim.profiles[0].light[43], 6);
});

test('Rapid Trigger sur plusieurs touches, puis retour au global', async () => {
  const { sim, kb, s } = await open();
  const all = s.keys.map((k) => k.code);
  await kb.setTravel(s, all, { mode: 'rapid', act: 1200, rtPress: 153, rtRelease: 200, deadPress: 0, deadRelease: 100 });
  const again = await kb.readState(5658);
  assert.deepEqual(again, s);
  const z = view(again).keys.find((k) => k.code === 26);
  assert.deepEqual([z.mode, z.act, z.rtPress, z.rtRelease, z.deadPress, z.deadRelease], ['rapid', 1200, 150, 200, 0, 100]);
  // le mode part en dernier
  const writes = sim.sent.filter((r) => r[2] === CMD.KEY && r[4] === 1);
  assert.equal(writes[0][6], 4);
  await kb.setTravel(s, [26], { mode: 'global' });
  assert.equal(view(s).keys.find((k) => k.code === 26).mode, 'global');
  await kb.setTravel(s, [26], { act: 99999 });
  assert.equal(s.keys.find((k) => k.code === 26).raw[4], 3500);
});

test('valeurs RT jamais réglées : complétées avant l’activation', async () => {
  const { sim, kb, s } = await open();
  for (const k of [20, 21]) sim.profiles[0].keys[26].v[k] = 0;
  const f = await kb.readState(5658);
  await kb.setTravel(f, [26], { mode: 'rapid' });
  assert.deepEqual([f.keys.find((k) => k.code === 26).raw[20], f.keys.find((k) => k.code === 26).raw[21]], [300, 300]);
});

test('fonctions avancées : aller-retour et suppression', async () => {
  const { kb, s } = await open();
  await kb.setTravel(s, [4, 7], { mode: 'rapid' });
  for (const a of [
    { type: 'mt', hold: 224, tap: 4, delay: 200 }, { type: 'tgl', key: 4, delay: 500 }, { type: 'end', key: 44 },
    { type: 'dks', keys: [4, 7, 0, 0], marks: [1, 128, 0, 0], travel: [700, 2900] }, { type: 'socd', keys: [4, 7], mode: 0 },
    { type: 'socd', keys: [4, 49], mode: 3 },
  ]) {
    await kb.setAdv(s, 4, a);
    assert.deepEqual(advanced(await kb.readState(5658), 4), a);
  }
  await kb.clearAdv(s, 49);
  const f = await kb.readState(5658);
  assert.ok(view(f).keys.every((k) => k.adv === null));
  assert.equal(view(f).keys.find((k) => k.code === 4).mode, 'rapid');
});

test('profils séparés, sauvegarde et restauration', async () => {
  const { kb, s } = await open();
  const before = structuredClone(s);
  await kb.setTravel(s, [26, 4], { mode: 'single', act: 800 });
  await kb.paint(s, [[26, [255, 0, 0]]]);
  await kb.setAdv(s, 4, { type: 'socd', keys: [4, 7], mode: 0 });
  await kb.save(); await kb.selectProfile(2);
  const other = await kb.readState(5658);
  assert.equal(other.profile, 2);
  assert.equal(view(other).keys.find((k) => k.code === 26).mode, 'global');
  await kb.save(); await kb.selectProfile(0);
  const back = await kb.readState(5658);
  await kb.restore(back, before);
  assert.deepEqual(view(await kb.readState(5658)).keys, view(before).keys);
  assert.deepEqual(back.light, before.light);
  await assert.rejects(kb.restore(back, { ...before, keys: before.keys.map((k) => ({ ...k, code: 200 })) }), /autre clavier/);
});

test('réponses perdues : trois essais puis erreur claire', async () => {
  const kb = new Keyboard(new SimTransport({ drop: 2 }), { timeout: 20 });
  assert.equal((await kb.info()).name, 'RK-C61 FR');
  await assert.rejects(new Keyboard(new SimTransport({ drop: 99 }), { timeout: 20 }).info(), /ne répond pas/);
});

test('réponses destinées à un autre programme : ignorées', async () => {
  const sim = new SimTransport();
  const kb = new Keyboard(sim, { timeout: 100 });
  const s = await kb.readState(5658);
  const send = sim.write.bind(sim);
  sim.write = async (r) => { // un navigateur ouvert lit autre chose au même moment
    await send(encode(CMD.KEY, [0, 9, 4, 0, 0, ...new Array(52).fill(255)]));
    await send(encode(CMD.ORDER, [80, 7, 255, 255]));
    return send(r);
  };
  const again = await kb.readState(5658);
  assert.deepEqual(again, s);
});

test('lecture de la course en direct', async () => {
  const { kb, s } = await open({ animate: true });
  const t = await kb.readTravel(s);
  assert.equal(Object.keys(t).length, 62);
  assert.ok(Object.values(t).every((v) => v >= 0 && v <= 3500));
});
