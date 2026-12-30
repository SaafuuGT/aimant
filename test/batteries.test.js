'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { bluetooth, group, macOf, kindOf, KEYS } = require('../src/main/btbattery');
const { connect, disconnect, joinable, filtersFor, request } = require('../src/main/btlink');
const { Batteries } = require('../src/main/batteries');
const { draw, toBitmap, sizeFor, place } = require('../src/main/battery-icon');

const DEV = 'BTHENUM\\DEV_A0B1C2D3E4F5\\7&1A2B3C&0&BLUETOOTHDEVICE_A0B1C2D3E4F5';
const HFP = 'BTHENUM\\{0000111E-0000-1000-8000-00805F9B34FB}_VID&00010075_PID&A013\\7&1A2B3C&0&A0B1C2D3E4F5_C00000000';

test('Bluetooth : l’adresse, sous toutes ses formes', () => {
  assert.equal(macOf(DEV), 'a0b1c2d3e4f5');
  assert.equal(macOf(HFP), 'a0b1c2d3e4f5');
  assert.equal(macOf('BTHLE\\DEV_D0B1C2D3E4F5\\8&1&0&D0B1C2D3E4F5'), 'd0b1c2d3e4f5');
  assert.equal(macOf('BTHLEDEVICE\\{0000180F-0000-1000-8000-00805F9B34FB}_DEV_VID&02046D_PID&B023_REV&0011_D0B1C2D3E4F5\\9&1&0&0020'), 'd0b1c2d3e4f5');
  assert.equal(macOf('\\\\?\\HID#{00001812-0000-1000-8000-00805f9b34fb}_Dev_VID&02046d_PID&b023_REV&0011_d0b1c2d3e4f5&Col01#a&1&0&0000#{4d1e55b2}'), 'd0b1c2d3e4f5');
  assert.equal(macOf('\\\\?\\HID#VID_046D&PID_C547&MI_02&Col02#8&abc&0&0001#{4d1e55b2-f16f-11cf-88cb-001111000030}'), null, 'un récepteur USB n’en a pas');
  assert.equal(macOf('BTHENUM\\{00001124-0000-1000-8000-00805F9B34FB}_LOCALMFG&0000\\7&1&0&000000000000_00000000'), null);
});

test('Bluetooth : niveau sur un nœud, connexion et nom sur l’autre', () => {
  assert.deepEqual(group([
    { id: HFP, battery: 78, connected: false, name: 'Buds2 de S. Hands-Free AG', cod: 0 },
    { id: DEV, battery: null, connected: true, name: 'Buds2 de S.', cod: 0x240404 },
    { id: 'BTHENUM\\DEV_111111111111\\7&1&0&X', battery: null, connected: true, name: 'Sans batterie', cod: 0 },
  ]), [{ mac: 'a0b1c2d3e4f5', name: 'Buds2 de S.', percent: 78, on: true, kind: 'headset', le: false }]);
  assert.equal(group([{ id: 'BTHLE\\DEV_D0B1C2D3E4F5\\8&1', battery: 60, connected: true, name: 'MX' }])[0].le, true);
  assert.equal(group([{ id: HFP, battery: 40, name: 'Stealth 500P Hands-Free AG' }])[0].name, 'Stealth 500P');
  assert.deepEqual([0x240414, 0x002508, 0x002580, 0x002540, 0x5a020c, 0].map(kindOf), ['speaker', 'pad', 'mouse', 'keyboard', 'phone', null]);
  assert.equal(KEYS.battery.toString('hex'), '19a34e10' + 'e26e' + '0147' + 'bd478ddbf425bbe5' + '02000000');
});

test('Bluetooth : la vraie lecture de Windows', { skip: process.platform !== 'win32' }, () => { assert.ok(Array.isArray(bluetooth())); });

function make({ bt = [], own = [], ...o } = {}) {
  const src = { bt, own };
  const prefs = {};
  let t = 1e12;
  const b = new Batteries({ bluetooth: () => src.bt, own: () => src.own, prefs: () => prefs, savePrefs: (p) => Object.assign(prefs, p), now: () => t, ...o });
  return { b, src, prefs, go: (ms) => { t += ms; } };
}
const buds = { mac: 'a1', name: 'Buds2', percent: 78, on: true, kind: 'headset' };
const mifa = { mac: 'a2', name: 'Mifa_A1', percent: 9, on: false, kind: 'speaker' };
const mouse = { id: 'usb:046d:c547', mac: null, name: 'G502 X PLUS', kind: 'mouse', link: 'rf', percent: 50 };

test('Batteries : la plus basse parmi les appareils allumés et visibles', () => {
  const { b } = make({ bt: [buds, mifa], own: [mouse] });
  b.refresh();
  assert.equal(b.lowest().name, 'G502 X PLUS', 'l’enceinte éteinte ne compte pas');
  assert.deepEqual(b.view().devices.map((d) => d.name), ['G502 X PLUS', 'Buds2', 'Mifa_A1']);
  b.set({ hidden: [mouse.id] });
  assert.equal(b.lowest().name, 'Buds2');
  assert.deepEqual([b.view().devices.length, b.view().hidden.map((d) => d.name)], [2, ['G502 X PLUS']]);
  b.set({ off: false });
  assert.deepEqual(b.view().devices.map((d) => d.name), ['Buds2']);
});

test('Batteries : trier, puis ranger à la main', () => {
  const { b } = make({ bt: [buds, { ...mifa, on: true }], own: [mouse] });
  b.refresh();
  b.set({ sort: 'name' });
  assert.deepEqual(b.view().devices.map((d) => d.name), ['Buds2', 'G502 X PLUS', 'Mifa_A1']);
  b.set({ sort: 'mine' });
  assert.deepEqual(b.view().devices.map((d) => d.name), ['Buds2', 'G502 X PLUS', 'Mifa_A1'], 'rien ne bouge');
  b.set({ order: ['bt:a2', 'bt:a1', mouse.id] });
  assert.deepEqual(b.view().devices.map((d) => d.name), ['Mifa_A1', 'Buds2', 'G502 X PLUS']);
  assert.throws(() => b.set({ sort: 'x' }), { code: 'valeur' });
  assert.throws(() => b.set({ order: [1] }), { code: 'valeur' });
});

test('Batteries : une manette vue par Windows et par Aimant n’apparaît qu’une fois', () => {
  const pad = { id: 'usb:054c:0ce6', mac: 'c3', name: 'DualSense', kind: 'pad', link: 'bt', percent: 45 };
  const { b, src } = make({ bt: [{ mac: 'c3', name: 'DualSense Wireless Controller', percent: 40, on: true, kind: 'pad' }], own: [pad] });
  b.refresh();
  assert.deepEqual(b.view().devices.map((d) => [d.name, d.percent]), [['DualSense', 45]]);
  src.bt = [];
  src.own = [{ ...pad, link: 'usb', percent: 65, charging: true }];
  b.refresh();
  assert.deepEqual(b.view().devices.map((d) => [d.percent, d.link, d.charging]), [[65, 'usb', true]]);
  src.own = [{ ...pad, percent: null, locked: true }];
  b.refresh();
  assert.deepEqual(b.view().devices.map((d) => [d.percent, d.on, d.locked]), [[65, true, true]], 'dernier niveau connu');
});

test('Batteries : le dernier niveau survit à l’extinction et au redémarrage', () => {
  const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'aimant-')), 'batteries.json');
  const a = make({ own: [mouse], file });
  a.b.refresh();
  a.src.own = [];
  a.go(3600000);
  a.b.refresh();
  assert.deepEqual(a.b.view().devices.map((d) => [d.on, d.percent, d.at]), [[false, 50, 1e12]]);
  const again = make({ file });
  again.b.refresh();
  assert.deepEqual(again.b.view().devices.map((d) => [d.name, d.on, d.percent]), [['G502 X PLUS', false, 50]]);
  assert.equal(again.b.lowest(), null);
});

test('Batteries : une seule alerte, jamais pour un appareil masqué, éteint ou en charge', () => {
  const { b, src } = make({ own: [{ ...mouse, percent: 16 }] });
  const low = [];
  b.on('low', (d) => low.push(d.percent));
  const at = (percent, more = {}) => { src.own = [{ ...mouse, percent, ...more }]; b.refresh(); };
  b.refresh(); at(15); at(14); at(16); at(15);
  assert.deepEqual(low, [15]);
  at(60); at(12);
  assert.deepEqual(low, [15, 12]);
  at(60); at(12, { charging: true });
  b.set({ hidden: [mouse.id] }); at(60); at(5);
  b.set({ hidden: [], alert: 0 }); at(60); at(5);
  assert.deepEqual(low, [15, 12]);
});

test('Batteries : une panne de lecture n’efface rien', () => {
  let broken = false;
  const { b } = make({ bluetooth: () => { if (broken) throw new Error('non'); return [buds]; } });
  b.refresh();
  broken = true;
  b.refresh();
  assert.deepEqual(b.view().devices.map((d) => [d.name, d.percent]), [['Buds2', 78]]);
});

test('Icône : jauge juste, à toutes les tailles', () => {
  assert.deepEqual([1, 1.25, 1.5, 1.75, 2, 2.25, 3, 5].map(sizeFor), [16, 20, 24, 28, 32, 40, 48, 64]);
  for (const size of [16, 20, 24, 28, 32, 40, 48, 64]) {
    for (const [percent, want] of [[0, 0], [1, 1], [50, size / 2], [100, size]]) {
      const px = draw({ percent, size });
      const y = size - 2;
      let blue = 0;
      for (let x = 0; x < size; x++) if (px[(y * size + x) * 4 + 2] === 255 && px[(y * size + x) * 4] === 88) blue++;
      assert.equal(blue, want, `${percent} % en ${size} px`);
    }
    assert.equal(draw({ percent: null, size, dark: false }).length, size * size * 4);
  }
  assert.deepEqual([...toBitmap(Buffer.from([200, 100, 50, 128]))], [25, 50, 100, 128]);
});

test('Fenêtre : toujours entière à l’écran, quelle que soit la barre des tâches', () => {
  const area = { x: 0, y: 0, width: 1920, height: 1032 };
  const p = place({ x: 1700, y: 1036, width: 24, height: 40 }, area, 300);
  assert.deepEqual([p.x + p.width <= 1912, p.y + p.height], [true, 1024]);
  const top = place({ x: 1700, y: 4, width: 24, height: 40 }, { x: 0, y: 48, width: 1920, height: 1032 }, 300);
  assert.equal(top.y, 56);
  assert.equal(place({ x: 1900, y: 1036, width: 24, height: 40 }, area, 5000).height, 1016);
  const left = place({ x: -200, y: 700, width: 24, height: 24 }, { x: -1280, y: 0, width: 1280, height: 720 }, 300);
  assert.ok(left.x >= -1272 && left.x + left.width <= -8);
});

test('Clic droit : ce qui est possible, et pourquoi le reste ne l’est pas', async () => {
  const cut = [];
  const mx = { mac: 'd4', name: 'MX', percent: 60, on: true, kind: 'mouse', le: true };
  const pad = { mac: 'e5', name: 'DualSense Wireless Controller', percent: 40, on: false, kind: 'pad' };
  const t = make({ bt: [buds, mifa, mx, pad], own: [mouse], steps: [5, 5], joinable: (d) => ['bt:a1', 'bt:a2'].includes(d.id), cut: (d) => { cut.push(d.id); t.src.bt = [{ ...buds, on: false }, mifa, mx, pad]; return true; } });
  t.b.refresh();
  const can = (id) => t.b.can(t.b.devices.get(id));
  assert.deepEqual(['bt:a1', 'bt:a2', 'bt:d4', 'bt:e5', mouse.id, 'rien'].map(can), ['cut', 'join', 'le', 'pad', 'rf', 'wake']);
  for (const id of ['bt:a2', 'bt:d4', 'bt:e5', mouse.id, 'rien']) assert.equal(await t.b.disconnect(id), false);
  for (const id of ['bt:a1', 'bt:d4', 'bt:e5', mouse.id, 'rien']) assert.equal(await t.b.connect(id), false);
  assert.deepEqual(cut, []);
  const seen = [];
  t.b.on('state', (v) => seen.push(v.devices.find((d) => d.id === 'bt:a1').moving));
  assert.equal(await t.b.disconnect('bt:a1'), true);
  assert.deepEqual([cut, seen[0], seen.at(-1), t.b.devices.get('bt:a1').on, can('bt:a1')], [['bt:a1'], 'busy', null, false, 'join']);
});

test('Déconnecter : un refus ou un retour immédiat est annoncé', async () => {
  for (const cut of [() => false, () => true, () => { throw new Error('non'); }]) {
    const { b } = make({ bt: [buds], steps: [5, 5], cut });
    b.refresh();
    assert.equal(await b.disconnect('bt:a1'), false);
    assert.equal(b.view().devices[0].moving, 'failed');
  }
});

test('Connecter : attend que l’appareil réponde, sinon le dit', async () => {
  const t = make({ bt: [mifa], steps: [5, 5], joinable: () => true, join: () => { setTimeout(() => { t.src.bt = [{ ...mifa, on: true }]; }, 7); return true; } });
  t.b.refresh();
  const run = t.b.connect('bt:a2');
  assert.equal(t.b.view().devices[0].moving, 'joining');
  assert.equal(await t.b.connect('bt:a2'), false, 'un seul appel à la fois');
  assert.equal(await run, true);
  const { b } = make({ bt: [mifa], steps: [5], joinable: () => true, join: () => true });
  b.refresh();
  assert.equal(await b.connect('bt:a2'), false);
  assert.equal(b.view().devices[0].moving, 'missing');
});

test('Connecter : le bon pilote audio, et jamais la carte son', () => {
  const G = '#{6994ad04-93ef-11d0-a3cc-00a0c9223196}';
  const a2dp = `\\\\?\\bthenum#{0000110b-0000-1000-8000-00805f9b34fb}_vid&00010075_pid&a013#7&1&0&a0b1c2d3e4f5_c00000000${G}\\src`;
  const hfp = ['wave', 'topo'].map((x) => `\\\\?\\bthhfenum#bthhfpaudio#8&2&0&97${G}\\${x}`);
  const paths = [a2dp, ...hfp, `\\\\?\\hdaudio#func_01&ven_10ec#5&1&0&0001${G}\\eheadphonetopo`, a2dp.replace('a0b1c2d3e4f5', '111111111111')];
  const parents = (id) => (/^bthhfenum/i.test(id) ? ['BTHENUM\\{0000111E-0000-1000-8000-00805F9B34FB}_VID&00010075_PID&A013\\7&1&0&A0B1C2D3E4F5_C00000000'] : []);
  assert.deepEqual(filtersFor('a0b1c2d3e4f5', paths, parents), [[a2dp], hfp]);
  assert.deepEqual(filtersFor('222222222222', paths, parents), []);
  assert.equal(request(0).toString('hex'), '406ca07ff6b87e4c8556e8c33a12e54d0000000001000000');
});

test('Connecter : les fonctions de Windows répondent', { skip: process.platform !== 'win32' }, async () => {
  assert.equal(joinable('a0b1c2d3e4f5'), false);
  assert.equal(await connect('a0b1c2d3e4f5'), false);
  assert.equal(await disconnect('a0b1c2d3e4f5'), false);
});
