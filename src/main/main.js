'use strict';
const { app, globalShortcut, BrowserWindow, Tray, Menu, ipcMain, dialog, shell, nativeImage, powerMonitor, Notification } = require('electron');
const path = require('node:path');
const fs = require('node:fs');
const { Service, isKeyboard } = require('./service');
const { MouseService, isMouse, loadLibrary } = require('./mouse');
const { PadService, isPad } = require('./pads');
const { Usb } = require('./usb');
const { deviceList, toggled } = require('./devices');
const { Batteries } = require('./batteries');
const { BatteryTray } = require('./battery-window');
const { bluetooth } = require('./btbattery');
const btlink = require('./btlink');
const foreground = require('./foreground');
const FACTORY = require('./factory');
const { Updater } = require('./updater');
const { fromViewLight } = require('./royuan');

const DEMO = ['polar', 'monsgeek'].find((k) => process.argv.includes(`--demo=${k}`)) || process.argv.includes('--demo');
const HIDDEN = process.argv.includes('--hidden');
if (DEMO) app.setPath('userData', path.join(app.getPath('appData'), 'Aimant-demo'));

let win = null;
let tray = null;
let quitting = false;
let calibrating = false;
let goSettings = false;
let service;
let mouse;
let usb;
let pads;
let batteries;
let batteryTray;
let settings;
const auto = new foreground.AutoProfile();
let updater;

const DEFAULTS = {
  v: 2, lang: null, legends: 'azerty', tray: true, minToTray: false, autostart: true, trayHintSeen: false,
  enabled: [true, true, true, true], swap: null, swapOrig: [], neverSleep: false, reopenHidden: false,
  autoSwitch: true, names: ['', '', '', ''], rules: [],
  mouse: null, mouseDpi: {}, macros: [], ignored: [], pads: null, batteries: null,
};
const settingsFile = () => path.join(app.getPath('userData'), 'reglages.json');

function applyAutostart() {
  if (app.isPackaged && !DEMO) app.setLoginItemSettings({ openAtLogin: settings.autostart, args: ['--hidden'] });
}

function loadSettings() {
  let saved = {};
  try { saved = JSON.parse(fs.readFileSync(settingsFile(), 'utf8')); } catch { /* premier lancement */ }
  const firstRun = saved.v !== DEFAULTS.v;
  if (firstRun) { delete saved.autostart; delete saved.v; }
  settings = { ...DEFAULTS, ...saved };
  // Une seule fois : si tu le désactives ensuite (ici ou dans Windows), ça reste désactivé.
  if (firstRun) { applyAutostart(); fs.mkdirSync(app.getPath('userData'), { recursive: true }); fs.writeFileSync(settingsFile(), JSON.stringify(settings, null, 2)); }
  if (!settings.lang) settings.lang = app.getLocale().startsWith('fr') ? 'fr' : 'en';
}

function saveSettings(patch) {
  Object.assign(settings, patch);
  fs.mkdirSync(app.getPath('userData'), { recursive: true });
  fs.writeFileSync(settingsFile(), JSON.stringify(settings, null, 2));
  send('settings', settings);
  batteryTray?.send('settings', settings);
  if ('autostart' in patch) applyAutostart();
  buildTray();
}

/** Mise à jour discrète : seulement sans fenêtre ouverte, et pas pendant un jeu réglé dans Aimant. */
function quiet() {
  if (win) return false;
  try {
    const now = foreground.current();
    return !settings.rules.some((r) => r.exe.toLowerCase() === now?.exe);
  } catch { return true; }
}

function startUpdater() {
  // La version installée seulement : ni la démo, ni « npm start ».
  const lib = app.isPackaged && !DEMO ? require('electron-updater').autoUpdater : null;
  updater = new Updater({
    lib, canInstall: quiet, onChange: (s) => send('update', s),
    beforeInstall: (shown) => { quitting = true; saveSettings({ reopenHidden: !shown }); },
  });
  updater.start();
}

const send = (channel, data) => { if (win && !win.isDestroyed()) win.webContents.send(channel, data); };
const asset = (f) => path.join(__dirname, '..', 'assets', f);

function openWindow() {
  service.poke();
  if (win) { if (win.isMinimized()) win.restore(); win.show(); win.focus(); return; }
  win = new BrowserWindow({
    width: 1300, height: 860, minWidth: 1040, minHeight: 700, show: false,
    backgroundColor: '#1b2029', title: 'Aimant', icon: asset('icon.png'),
    frame: false,
    webPreferences: { preload: path.join(__dirname, '..', 'preload.js'), contextIsolation: true, sandbox: true, nodeIntegration: false, spellcheck: false },
  });
  win.removeMenu();
  win.loadFile(path.join(__dirname, '..', 'renderer', 'index.html'));
  win.once('ready-to-show', () => win.show());
  for (const e of ['maximize', 'unmaximize']) win.on(e, () => send('max', win.isMaximized()));
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  win.webContents.on('will-navigate', (e) => e.preventDefault());
  win.on('close', () => { if (!quitting && settings.tray) hintTray(); });
  win.on('closed', () => { win = null; service.setLive(false); mouse?.setVisible(false); pads?.setVisible(false);
    if (calibrating) ACTIONS.calibrate(false).catch(() => {});
    if (!settings.tray) app.quit(); });
}

function hintTray() {
  if (settings.trayHintSeen || process.platform !== 'win32') return;
  tray?.displayBalloon({ title: 'Aimant', content: T('hint'), iconType: 'info' });
  saveSettings({ trayHintSeen: true });
}

const TEXT = {
  fr: { charge: 'Batterie faible : pense à le recharger.', noBattery: 'Aucune batterie à afficher', cut: 'Déconnecter', join: 'Connecter', no_usb: 'Branché par câble : à débrancher', no_rf: 'Relié par son récepteur USB : à éteindre sur l’appareil', no_le: 'Windows ne permet pas de déconnecter cet appareil', no_pad: 'Pour la connecter, appuie sur le bouton central de la manette', no_wake: 'Se reconnecte tout seul quand tu l’allumes', hideDevice: 'Masquer de la liste', hideIcon: 'Masquer cette icône', xbox: 'Manette Xbox', mouse: 'Souris', open: 'Ouvrir Aimant', quit: 'Quitter', profile: 'Profil', hint: "Aimant reste ici pour changer de profil quand tu lances un jeu. Clic droit pour quitter." },
  en: { charge: 'Low battery: time to charge it.', noBattery: 'No battery to show', cut: 'Disconnect', join: 'Connect', no_usb: 'Connected by cable: unplug it', no_rf: 'Uses its USB receiver: turn it off on the device', no_le: 'Windows cannot disconnect this device', no_pad: 'To connect it, press the controller’s center button', no_wake: 'Reconnects by itself when you turn it on', hideDevice: 'Hide from the list', hideIcon: 'Hide this icon', xbox: 'Xbox controller', mouse: 'Mouse', open: 'Open Aimant', quit: 'Quit', profile: 'Profile', hint: 'Aimant stays here to switch profiles when you start a game. Right-click to quit.' },
};
const T = (k) => TEXT[settings.lang === 'fr' ? 'fr' : 'en'][k];

function buildTray() {
  batteryTray?.update(settings.tray && batteries.options.tray);
  if (!settings.tray) { tray?.destroy(); tray = null; return; }
  if (!tray) {
    tray = new Tray(nativeImage.createFromPath(asset('tray.png')));
    tray.on('click', openWindow);
  }
  const active = service?.state?.profile;
  const power = mouse?.view()?.battery;
  tray.setToolTip(['Aimant', active !== undefined && (settings.names[active] || `${T('profile')} ${active + 1}`), power && `${T('mouse')} ${power.percent} %`, ...(pads?.view().pads || []).filter((p) => p.battery).map((p) => `${p.name} ${p.battery.percent} %`)].filter(Boolean).join(' · '));
  tray.setContextMenu(Menu.buildFromTemplate([
    { label: T('open'), click: openWindow },
    { type: 'separator' },
    ...[0, 1, 2, 3].slice(0, service?.slots ?? 4).filter((n) => settings.enabled[n] || n === active).map((n) => ({
      label: settings.names[n] || `${T('profile')} ${n + 1}`, type: 'radio', checked: n === active, enabled: active !== undefined,
      click: () => service.profile(n).catch(() => {}),
    })),
    { type: 'separator' },
    { label: T('quit'), click: () => { quitting = true; app.quit(); } },
  ]));
}

function startPads(hid, ok) {
  const sim = DEMO ? require('./pad-sim').simPads(['edge', 'ds5'], { animate: true, rate: 40 }) : null;
  const win32 = require('./winpads');
  pads = new PadService({
    hid: sim ? sim.hid : hid, usb: sim ? new Usb(sim.hid, { ignored: () => settings.ignored.map((d) => d.id), paths: () => null }) : usb,
    dir: DEMO ? null : app.getPath('userData'), prefs: () => settings, savePrefs: saveSettings, ...(DEMO ? {} : win32),
  });
  pads.on('state', (s) => { send('pads', s); batteries?.refresh(); buildTray(); });
  pads.on('live', (l) => send('padLive', l));
  if (DEMO || ok) setTimeout(() => pads.start(), DEMO ? 0 : 2500);
  powerMonitor.on('suspend', () => pads.suspend());
}

/** Ce qu'Aimant lit lui-même : la souris et les manettes. */
function ownBatteries() {
  const out = [];
  const m = mouse?.view();
  if (m?.battery) out.push({ id: `usb:${m.id}`, mac: mouse.mac, le: mouse.le, name: m.name, kind: 'mouse', link: mouse.mac ? 'bt' : m.wireless === false ? 'usb' : 'rf', percent: m.battery.percent, charging: m.battery.charging, at: mouse.readAt });
  const p = pads?.view();
  for (const x of p?.pads || []) out.push({ id: `usb:${x.id}`, mac: x.mac, name: x.name, kind: 'pad', link: x.bt ? 'bt' : 'usb', percent: x.battery ? x.battery.percent : null, charging: x.battery?.charging, locked: x.bt && x.full === false });
  for (const x of p?.xbox || []) if (!x.wired && x.level) out.push({ id: `xbox:${x.index}`, name: `${T('xbox')} ${x.index + 1}`, kind: 'pad', link: 'rf', percent: null, level: x.level });
  return out;
}

function startBatteries() {
  const off = new Set();
  const demo = () => [['a0a0a0a0a001', 'Casque de démo', 78, true, 'headset'], ['a0a0a0a0a002', 'Écouteurs', 35, true, 'headset'], ['a0a0a0a0a003', 'Enceinte', 90, false, 'speaker']].map(([mac, name, percent, on, kind]) => ({ mac, name, percent, on: on !== off.has(mac), kind }));
  /** Une manette s'éteint par sa propre page ; tout autre appareil, par Windows. */
  const cut = async (d) => {
    const mac = d.id.slice(3);
    const pad = pads.view().pads.find((p) => p.bt && p.mac === mac);
    if (pad) { await pads.off(pad.key); return true; }
    if (DEMO) { off.add(mac); return true; }
    return btlink.disconnect(mac);
  };
  const join = async (d) => { const mac = d.id.slice(3); if (!DEMO) return btlink.connect(mac); if (off.has(mac)) off.delete(mac); else off.add(mac); return true; };
  const joinable = (d) => (DEMO ? true : btlink.joinable(d.id.slice(3)));
  batteries = new Batteries({ bluetooth: DEMO ? demo : bluetooth, own: ownBatteries, cut, join, joinable, file: DEMO ? null : path.join(app.getPath('userData'), 'batteries.json'), prefs: () => settings, savePrefs: saveSettings });
  batteryTray = new BatteryTray({ batteries, text: T, onOpen: openWindow, onQuit: () => { quitting = true; app.quit(); }, onHide: () => { batteries.set({ tray: false }); } });
  batteries.on('state', (v) => { send('batteries', v); batteryTray.send('batteries', v); buildTray(); });
  batteries.on('low', (d) => { if (Notification.isSupported()) new Notification({ title: `${d.name} : ${d.percent ?? 0} %`, body: T('charge'), icon: asset('icon.png') }).show(); });
  batteries.start();
}

/** Touche de changement : le clavier envoie F24, Windows nous prévient. */
let lastSwap = 0;
function listenSwap() {
  globalShortcut.unregisterAll();
  if (!settings.swap) return true;
  return globalShortcut.register('F24', () => {
    const held = Date.now() - lastSwap < 200; // touche maintenue : Windows répète
    lastSwap = Date.now();
    if (!held) service.next()?.catch(() => {});
  });
}

async function applyPrefs() {
  try { await service.applyPrefs(); } catch (e) { if (e.code !== 'nokb') throw e; } // sera fait au branchement
}

let lastExe = null;
function watchForeground() {
  setInterval(() => {
    if (!settings.autoSwitch || !settings.rules.length || !service.state) return;
    let now;
    try { now = foreground.current(); } catch { return; }
    // Un même programme doit rester devant deux lectures de suite (Alt+Tab rapide).
    const id = now?.self ? 'self' : now?.exe;
    if (id !== lastExe) { lastExe = id; return; }
    const target = auto.decide(now, settings.rules.filter((r) => settings.enabled[r.profile] && r.profile < service.slots), service.state.profile);
    if (target !== null && target < service.slots && settings.enabled[target]) service.profile(target).catch(() => {});
  }, 250);
}

// ---- demandes de la fenêtre ----------------------------------------------

const int = (v, max) => { if (!Number.isInteger(v) || v < 0 || v > max) throw new Error('valeur invalide'); return v; };
const change = (fn) => service.change(fn);
/** La touche de changement ne se modifie que depuis la page Profils. */
const notSwap = (code, layer) => {
  if (settings.swap && settings.swap.code === code && settings.swap.layer === layer) throw Object.assign(new Error('swapkey'), { code: 'swapkey' });
};
const ACTIONS = {
  travel: ({ codes, patch }) => change((k, s) => k.setTravel(s, codes, patch)),
  global: (patch) => change((k, s) => k.setGlobal(s, patch)),
  light: (patch) => change((k, s) => k.setLight(s, s.family === 'royuan' ? fromViewLight(patch) : patch)),
  paint: (colors) => change((k, s) => k.paint(s, colors)),
  bind: ({ code, layer, value }) => change((k, s) => {
    if (code === 1 && layer === 0) throw Object.assign(new Error('fnkey'), { code: 'fnkey' });
    notSwap(code, layer);
    return k.writeValues(s, [[code, int(layer, 3), int(value, 0xffff)]]);
  }),
  unbind: ({ code, layer }) => change((k, s) => {
    notSwap(code, layer);
    int(layer, 3);
    let value;
    if (k.factoryValue) {
      // Couche Fn : on remet ce que la première sauvegarde avait lu sur ce clavier.
      value = k.factoryValue(code, layer) ?? service.firstValue(code, layer) ?? 1;
    } else {
      const f = FACTORY.find(([c, l]) => c === code && l === layer);
      value = f ? f[2] : layer ? 1 : code === 1 ? 0xf001 : code;
    }
    return k.writeValues(s, [[code, layer, value]]);
  }),
  adv: ({ code, adv }) => change((k, s) => { notSwap(code, 0); if (adv.type === 'socd') notSwap(adv.keys[1], 0); return k.setAdv(s, code, adv); }),
  clearAdv: (code) => change((k, s) => k.clearAdv(s, code)),
  profile: (n) => service.profile(int(n, service.slots - 1)),
  os: (os) => change((k, s) => k.setOs(s, os)),
  rate: (i) => service.reboot((k) => k.setRate(int(i, 6))),
  factory: () => { saveSettings({ swapOrig: [] }); return service.reboot((k) => k.factoryReset()); },
  async swap(swap) {
    if (swap && (!Number.isInteger(swap.code) || swap.code === 1 || ![0, 1].includes(swap.layer))) throw Object.assign(new Error('fnkey'), { code: 'fnkey' });
    if (swap?.layer === 0 && service.state && service.view().keys.find((k) => k.code === swap.code)?.adv) throw Object.assign(new Error('advkey'), { code: 'advkey' });
    saveSettings({ swap: swap ? { code: swap.code, layer: swap.layer } : null });
    if (!listenSwap()) { saveSettings({ swap: null }); throw Object.assign(new Error('hotkey'), { code: 'hotkey' }); }
    await applyPrefs();
  },
  async neverSleep(on) { saveSettings({ neverSleep: !!on }); await applyPrefs(); },
  async enable({ n, on }) {
    const enabled = settings.enabled.map((x, i) => (i === int(n, 3) ? !!on : x));
    if (!enabled.some(Boolean)) throw Object.assign(new Error('lastprofile'), { code: 'lastprofile' });
    saveSettings({ enabled });
    if (!on && service.state?.profile === n) await service.next();
    if (on) await applyPrefs();
  },
  minimize: () => { if (settings.minToTray && settings.tray) { win.hide(); hintTray(); } else win.minimize(); },
  maximize: () => (win.isMaximized() ? win.unmaximize() : win.maximize()),
  close: () => win.close(),
  calibrate: (on) => { calibrating = !!on; return change((k) => k.calibrate(calibrating)); },
  live: (on) => service.setLive(!!on),
  mouse: ({ name, arg }) => mouse.set(name, arg),
  mouseVisible: (on) => mouse.setVisible(!!on),
  pad: (patch) => pads.set(patch),
  batteries: (patch) => batteries.set(patch),
  batteryRefresh: () => { batteries.refresh(); mouse.soon(); },
  batteryHello: () => ({ lang: settings.lang, view: batteries.view() }),
  batterySize: (n) => batteryTray.size(n),
  batteryMenu: (id) => batteryTray.popup(String(id)),
  batteryClose: () => batteryTray.hide(),
  batterySettings: () => { batteryTray.hide(); goSettings = !win; openWindow(); if (!goSettings) send('goto', 'settings'); },
  padOff: (key) => pads.off(String(key)),
  padSlot: ({ key, slot, patch }) => pads.setSlot({ key, slot, patch }),
  padRestore: ({ key, slot }) => pads.restoreSlot({ key, slot }),
  padVisible: (on) => pads.setVisible(!!on),
  mouseChoose: (id) => mouse.choose(String(id)),
  async devices() {
    const lib = await loadLibrary(app.getPath('userData'));
    const board = service.state && service.view();
    const m = mouse.view();
    return deviceList({
      seen: DEMO || !usb.hid ? [] : await usb.seen(), names: usb.names, ignored: settings.ignored,
      kinds: [{ kind: 'keyboard', test: isKeyboard }, { kind: 'mouse', test: (d) => isMouse(lib, d) }, { kind: 'pad', test: isPad }],
      known: [
        board && { id: service.usbId, kind: 'keyboard', name: board.model },
        m && { id: m.id, kind: 'mouse', name: m.name }, ...(m?.others || []).map((o) => ({ ...o, kind: 'mouse' })),
        ...pads.view().pads.map((p) => ({ id: p.id, kind: 'pad', name: p.name })),
      ].filter(Boolean),
    });
  },
  /** Décoché : Aimant referme l'appareil tout de suite et ne l'ouvre plus. */
  async device(d) {
    saveSettings({ ignored: toggled(settings.ignored, d) });
    service.refresh();
    await mouse.refresh();
    await pads.refresh();
  },
  original: () => service.importFrom(service.originalPath(service.state.profile)),
  async export() {
    const r = await dialog.showSaveDialog(win, { defaultPath: `${service.state.model || 'C61'}-profil-${service.state.profile + 1}.json`, filters: [{ name: 'Aimant', extensions: ['json'] }] });
    if (r.canceled) return false;
    service.exportTo(r.filePath);
    return true;
  },
  async import() {
    const r = await dialog.showOpenDialog(win, { properties: ['openFile'], filters: [{ name: 'Aimant', extensions: ['json'] }] });
    if (r.canceled) return false;
    await service.importFrom(r.filePaths[0]);
    return true;
  },
  async browseExe() {
    const r = await dialog.showOpenDialog(win, { properties: ['openFile'], filters: [{ name: 'Programme', extensions: ['exe'] }] });
    return r.canceled ? null : path.win32.basename(r.filePaths[0]).toLowerCase();
  },
  openApps: () => foreground.openApps(),
  checkUpdate: () => updater.check(),
  installUpdate: () => updater.install(),
  openRepo: () => shell.openExternal(require('../../package.json').homepage),
  diagnostic: async () => { const d = await service.diagnostic(); return { ...d, mouse: mouse.diagnostic() }; },
  windowsLanguage: () => shell.openExternal('ms-settings:regionlanguage'),
  settings: (patch) => saveSettings(Object.fromEntries(Object.entries(patch).filter(([k]) => k in DEFAULTS && !['ignored', 'pads', 'batteries'].includes(k)))),
  hello: () => { const goto = goSettings ? 'settings' : null; goSettings = false; return { ...hello(), goto }; },
};
const hello = () => ({ settings, status: service.status, state: service.state && { ...service.view(), loading: service.stale }, mouse: mouse.view(), pads: pads.view(), mouseStatus: mouse.status, demo: !!DEMO, version: app.getVersion(), update: updater.status, batteries: batteries.view() });
/** Ce que la petite fenêtre des batteries a le droit de demander. */
const POPUP = ['pad', 'batteries', 'batteryRefresh', 'batteryHello', 'batterySize', 'batteryMenu', 'batteryClose', 'batterySettings'];

ipcMain.handle('do', async (e, name, arg) => {
  const small = batteryTray?.owns(e.sender) && POPUP.includes(name);
  if ((!small && e.sender !== win?.webContents) || !Object.hasOwn(ACTIONS, name)) return { error: 'refusé' };
  try {
    return { ok: await ACTIONS[name](arg) };
  } catch (err) {
    return { error: err.message, code: err.code };
  }
});

if (!DEMO && !app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.setAppUserModelId('fr.aimant.app');
  app.on('second-instance', openWindow);
  app.on('window-all-closed', () => {});
  app.on('before-quit', () => { quitting = true; if (batteryTray) batteryTray.quitting = true; });
  app.whenReady().then(() => {
    loadSettings();
    let hid = null;
    let hidError = null;
    try { hid = require('node-hid'); } catch (e) { hidError = e; }
    usb = new Usb(hid, { ignored: () => settings.ignored.map((d) => d.id) });
    service = new Service({ usb, dir: app.getPath('userData'), demo: DEMO, hid, prefs: () => settings, savePrefs: saveSettings });
    service.on('status', (s) => send('status', s));
    service.on('state', (s) => { send('state', s); buildTray(); });
    service.on('live', (t) => send('live', t));
    mouse = new MouseService({ usb, idle: () => powerMonitor.getSystemIdleTime(), dir: app.getPath('userData'), demo: !!DEMO, hid, prefs: () => settings, savePrefs: saveSettings, busy: () => service.taken });
    mouse.on('status', (s) => send('mouseStatus', s));
    mouse.on('state', (s) => { send('mouse', s); batteries?.refresh(); buildTray(); });
    // Le clavier d'abord : la souris ne touche pas à ce qu'il a pris.
    if (!hidError || DEMO) setTimeout(() => mouse.start(), DEMO ? 0 : 1500);
    startPads(hid, !hidError);
    if (hidError && !DEMO) service.status = { state: 'error', message: hidError.message };
    else service.start();
    buildTray(); // l'icône d'Aimant d'abord : Windows retient la place de chacune
    startBatteries();
    buildTray();
    watchForeground();
    listenSwap();
    startUpdater();
    // Au démarrage du PC ou après une mise à jour discrète : pas de fenêtre, sauf si l'icône près de l'horloge est désactivée.
    const hidden = HIDDEN || settings.reopenHidden;
    if (settings.reopenHidden) saveSettings({ reopenHidden: false });
    if (!hidden) openWindow();
    else if (!settings.tray) { openWindow(); win.minimize(); }
  });
}
