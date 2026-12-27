'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const os = require('node:os');
const fs = require('node:fs');
const path = require('node:path');
const { EventEmitter } = require('node:events');
const { Service } = require('../src/main/service');
const { SimTransport } = require('../src/main/sim');

/** Faux module node-hid : même forme d'appels que le vrai. */
function fakeHid(devices) {
  const hid = { opened: [], devicesAsync: async () => devices, HIDAsync: { open: async (p) => {
    const dev = new EventEmitter();
    const sim = new SimTransport();
    sim.onReport((r) => dev.emit('data', r));
    dev.write = async (b) => { assert.equal(b.length, 65); assert.equal(b[0], 0); await sim.write(b.subarray(1)); return 65; };
    dev.close = async () => { dev.closed = true; };
    dev.path = p;
    hid.opened.push(dev);
    return dev;
  } } };
  return hid;
}
const dev = (o) => ({ vendorId: 0x1ca2, productId: 5658, usagePage: 0xffa0, usage: 1, path: 'bon', product: 'RK-C61 FR', ...o });
const until = (s, ev, ok) => new Promise((r) => s.on(ev, (x) => ok(x) && r(x)));
const dir = () => fs.mkdtempSync(path.join(os.tmpdir(), 'aimant-'));

test('branchement, débranchement, rebranchement', async () => {
  const list = [dev({ usagePage: 1, usage: 6, path: 'clavier Windows' }), dev()];
  const hid = fakeHid(list);
  const s = new Service({ dir: dir(), hid });
  const ready = until(s, 'state', Boolean);
  s.start();
  assert.equal((await ready).model, 'RK C61 (FR)');
  assert.equal(hid.opened[0].path, 'bon', 'jamais l’interface de frappe');
  const gone = until(s, 'state', (x) => x === null);
  const back = until(s, 'state', Boolean);
  hid.opened[0].emit('error', new Error('débranché'));
  await gone;
  assert.ok(hid.opened[0].closed);
  await assert.rejects(s.change(() => {}), /nokb/);
  await back;
  assert.equal(hid.opened.length, 2);
  await s.stop();
});

test('un cousin SparkLink du C61 est reconnu, une interface inconnue reste fermée', async () => {
  const hid = fakeHid([dev({ vendorId: 0x1234, path: 'autre' }), dev({ productId: 5638, product: 'RK-C84' })]);
  const s = new Service({ dir: dir(), hid });
  const ready = until(s, 'state', Boolean);
  s.start();
  await ready;
  assert.deepEqual(hid.opened.map((d) => d.path), ['bon']);
  await s.stop();
});
