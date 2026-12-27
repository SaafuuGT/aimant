'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { EventEmitter } = require('node:events');
const { Updater } = require('../src/main/updater');

const setup = (can) => {
  const lib = new EventEmitter();
  lib.checks = 0;
  lib.checkForUpdates = async () => { lib.checks++; };
  lib.quitAndInstall = (...a) => { lib.installed = a; };
  const u = new Updater({ lib, canInstall: () => can.now, beforeInstall: (shown) => { u.shown = shown; } });
  return { lib, u };
};

test('la mise à jour attend que la fenêtre soit fermée', async () => {
  const can = { now: false };
  const { lib, u } = setup(can);
  await u.check();
  lib.emit('update-available', { version: '1.4.2' });
  await u.check();
  assert.equal(lib.checks, 1, 'pas de deuxième recherche pendant le téléchargement');
  lib.emit('download-progress', { percent: 41.7 });
  assert.equal(u.status.percent, 41);
  lib.emit('update-downloaded', { version: '1.4.2' });
  assert.equal(u.status.state, 'ready');
  assert.equal(lib.installed, undefined);
  can.now = true;
  u.tryInstall();
  assert.deepEqual([lib.installed, u.shown], [[true, true], false]);
});

test('installation demandée, erreur réseau, démo', () => {
  const { lib, u } = setup({ now: false });
  u.install();
  assert.equal(lib.installed, undefined, 'rien à installer');
  lib.emit('error', new Error('réseau'));
  assert.equal(u.status.state, 'error');
  lib.emit('update-downloaded', { version: '2.0.0' });
  lib.emit('error', new Error('réseau'));
  assert.equal(u.status.state, 'ready');
  u.install();
  assert.deepEqual([lib.installed, u.shown], [[true, true], true]);
  const off = new Updater({ lib: null, canInstall: () => true });
  off.start(); off.tryInstall(); off.install();
  assert.equal(off.status.state, 'off');
});
