'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const os = require('node:os');
const fs = require('node:fs');
const path = require('node:path');
const { AutoProfile } = require('../src/main/foreground');
const { Service } = require('../src/main/service');

test('le profil suit le jeu puis revient', () => {
  const a = new AutoProfile();
  const rules = [{ exe: 'valorant.exe', profile: 2 }, { exe: 'javaw.exe', profile: 1 }, { exe: 'off.exe', profile: 3, on: false }];
  assert.equal(a.decide({ exe: 'discord.exe' }, rules, 0), null);
  assert.equal(a.decide({ exe: 'valorant.exe' }, rules, 0), 2);
  assert.equal(a.decide({ exe: 'valorant.exe' }, rules, 3), null, 'choix manuel respecté');
  assert.equal(a.decide({ self: true }, rules, 2), null, 'rien ne bouge dans Aimant');
  assert.equal(a.decide({ exe: 'javaw.exe' }, rules, 2), 1, "d'un jeu à l'autre");
  assert.equal(a.decide(null, rules, 1), null);
  assert.equal(a.decide({ exe: 'discord.exe' }, rules, 1), 0, "retour au profil d'avant");
  assert.equal(a.decide({ exe: 'discord.exe' }, rules, 0), null);
  assert.equal(a.decide({ exe: 'off.exe' }, rules, 0), null);
});

test('service : première sauvegarde, export, import, file abîmée', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'aimant-'));
  const s = new Service({ dir, demo: true });
  s.start();
  await new Promise((r) => s.on('state', r));
  assert.ok(fs.existsSync(s.originalPath(0)));
  const states = [];
  s.on('state', (x) => states.push(x));
  await s.change((k, st) => k.setTravel(st, [26], { mode: 'single', act: 700 }));
  assert.equal(states.at(-1).keys.find((k) => k.code === 26).act, 700);
  await s.importFrom(s.originalPath(0));
  assert.equal(states.at(-1).keys.find((k) => k.code === 26).mode, 'global');
  const bad = path.join(dir, 'x.json');
  fs.writeFileSync(bad, '{');
  await assert.rejects(s.importFrom(bad), /badfile/);
  await s.profile(3);
  assert.ok(s.stale && s.state.profile === 3, 'le clavier a changé avant la lecture');
  await s.change(() => {});
  assert.ok(!s.stale && fs.existsSync(s.originalPath(3)));
  // une valeur refusée ne casse pas la connexion et l'état affiché reste vrai
  await assert.rejects(s.change((k, st) => k.setAdv(st, 4, { type: 'socd', keys: [4, 4], mode: 0 })), /différentes/);
  assert.ok(s.kb);
  s.setLive(true);
  const live = await new Promise((r) => s.once('live', r));
  assert.equal(Object.keys(live).length, 62);
  await s.stop();
});
