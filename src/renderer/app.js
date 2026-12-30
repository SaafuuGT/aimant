'use strict';
const TABS = [['touch', ['Pression', 'Touch']], ['light', ['Éclairage', 'Lighting']], ['keys', ['Touches', 'Keys']], ['profiles', ['Profils', 'Profiles']], ['settings', ['Réglages', 'Settings']]];
const PAGES = { touch: touchPage, light: lightPage, keys: keysPage, profiles: profilesPage, settings: settingsPage };

function diagText(d) {
  const id = (n) => n.toString(16).toUpperCase().padStart(4, '0');
  const list = (d?.devices || []).map((x) => `${id(x.vid)}:${id(x.pid)}  ${x.product || L('(sans nom)', '(no name)')}`);
  const out = list.length ? list : [L('Aucun appareil USB de saisie trouvé.', 'No USB input device found.')];
  if (d?.trace?.length) out.push('', L('Dernières réponses du clavier :', 'Last replies from the keyboard:'), ...d.trace);
  if (d?.mouse?.length) out.push('', L('Souris essayées :', 'Mice tried:'), ...d.mouse);
  return [`Aimant ${S.version || ''}`.trim(), ...out].join('\n');
}

const diagnosticTools = () => [
  btn(L('Voir ce que Windows détecte', 'See what Windows detects'), async () => { S.diag = diagText(await act('diagnostic', null, { quiet: true })); render(); }),
  S.diag && h('pre', { tabindex: 0 }, S.diag),
  S.diag && btn(L('Copier le diagnostic', 'Copy the diagnostic'), async () => { await navigator.clipboard.writeText(S.diag); toast(L('Diagnostic copié', 'Diagnostic copied')); })];

function waitingPage() {
  const st = S.status;
  const text = {
    search: [L('Branche ton clavier magnétique', 'Plug in your magnetic keyboard'), L('Aimant le trouve tout seul avec le câble USB. Si rien ne se passe, essaie un port directement sur le PC, sans hub.', 'Aimant finds it by itself over the USB cable. If nothing happens, try a port directly on the PC, without a hub.')],
    reading: [L('Lecture du clavier…', 'Reading the keyboard…'), L('Une à deux secondes.', 'One or two seconds.')],
    ready: [L('Lecture du clavier…', 'Reading the keyboard…'), ''],
    unsupported: [L('Clavier non reconnu', 'Keyboard not recognised'), `${st.message || ''} ${L('Aimant n’y touche pas, pour ne pas risquer de le dérégler.', 'Aimant leaves it alone, to avoid messing up its settings.')}`],
    dongle: [L('Branche le câble USB', 'Plug in the USB cable'), L('Aimant voit le récepteur sans fil, mais les réglages passent par le câble. Branche-le et mets le clavier en mode filaire ; les réglages restent ensuite dans le clavier.', 'Aimant sees the wireless receiver, but settings go over the cable. Plug it in and switch the keyboard to wired mode; the settings then stay in the keyboard.')],
    error: [L('Impossible de lire le clavier', 'Cannot read the keyboard'), `${st.message || ''} ${L('Ferme le site de réglage officiel ou SignalRGB, puis rebranche le câble. Aimant réessaie tout seul.', 'Close the official settings site or SignalRGB, then replug the cable. Aimant retries by itself.')}`],
  }[st.state];
  return h('div', { class: 'waiting' },
    h('div', { class: `magnet ${st.state === 'reading' ? 'busy' : ''}`, 'aria-hidden': 'true' }, h('i'), h('i')),
    h('h1', {}, text[0]), h('p', {}, text[1]),
    st.state !== 'reading' && st.state !== 'ready' && diagnosticTools());
}

const winBtn = (id, label, d) => h('button', { type: 'button', class: `win-${id}`, title: label, 'aria-label': label, onclick: () => act(id, null, { quiet: true }) }, h('svg:svg', { width: 12, height: 12, viewBox: '0 0 12 12', 'aria-hidden': 'true' }, h('svg:path', { d })));

function footer() {
  const f = document.querySelector('footer');
  if (!f) return;
  const link = (ok, text) => h('span', { class: `link ${ok ? 'ok' : ''}` }, text);
  const m = S.mouse;
  const saved = S.saving ? (S.section === 'pad' ? L('Envoi à la manette…', 'Sending to controller…') : S.section === 'mouse' ? L('Envoi à la souris…', 'Sending to mouse…') : L('Envoi au clavier…', 'Sending to keyboard…'))
    : S.savedAt && (S.section === 'mouse' ? m : S.section === 'kb' && S.kb) ? (S.section === 'mouse' ? L('Enregistré dans la souris', 'Saved in the mouse') : L('Enregistré dans le clavier', 'Saved in the keyboard')) : '';
  f.replaceChildren(
    link(S.kb, S.kb ? `${S.kb.model} ${L('connecté', 'connected')}` : L('Aucun clavier', 'No keyboard')),
    link(m && !m.asleep, m ? `${m.name}${m.battery ? ` : ${m.battery.percent} %` : ''}` : L('Aucune souris', 'No mouse')),
    padCount() ? link(true, S.pads.pads[0] ? `${S.pads.pads[0].name}${S.pads.pads[0].battery ? ` : ${S.pads.pads[0].battery.percent} %` : ''}` : L('Manette Xbox', 'Xbox controller')) : '',
    S.demo && h('span', { class: 'demo' }, L('Mode démo : appareils simulés', 'Demo mode: simulated devices')) || '',
    h('span', { class: 'grow' }),
    h('span', {}, S.section === 'kb' && S.kb?.loading ? L('Lecture du profil…', 'Reading the profile…') : saved));
}

function render() {
  if (!S.settings) return;
  document.documentElement.lang = S.settings.lang;
  const active = document.activeElement?.dataset?.fid;
  const scroll = [...document.querySelectorAll('[data-scroll]')].map((e) => [e.dataset.scroll, e.scrollTop]);
  const mainTop = document.querySelector('main')?.scrollTop;
  const hidden = { light: caps().noLight, keys: caps().noRemap, profiles: caps().noProfiles };
  if (hidden[S.tab]) S.tab = 'touch';
  const isMouse = S.section === 'mouse';
  const isPad = S.section === 'pad';
  if (isPad && S.ptab !== 'settings' && padCount() && !padTabs().some(([id]) => id === S.ptab)) S.ptab = 'power';
  const home = S.section === 'home';
  const tabs = home ? [['menu', ['Mes appareils', 'My devices']], ['settings', ['Réglages', 'Settings']]] : isMouse ? MTABS : isPad ? padTabs() : TABS.filter(([id]) => !hidden[id]);
  const current = home ? S.htab : isMouse ? S.mtab : isPad ? S.ptab : S.tab;
  const body = current === 'settings' ? settingsPage
    : home ? homePage
      : isMouse ? (S.mouse?.ready ? MPAGES[S.mtab] : mouseWaiting)
        : isPad ? (padCount() ? PPAGES[S.ptab] : padWaiting)
        : S.kb ? PAGES[S.tab] : waitingPage;
  section = null;
  document.getElementById('app').replaceChildren(
    h('header', {},
      h('button', { type: 'button', class: 'brand', 'data-fid': 'home', 'aria-label': L('Aimant, menu principal', 'Aimant, main menu'), onclick: () => leave() }, h('span', { class: 'mark', 'aria-hidden': 'true' }, h('i'), h('i')), 'Aimant', h('small', {}, 'by saafuu')),
      !home && h('div', { class: 'which' }, segmented(L('Appareil', 'Device'), [['kb', L('Clavier', 'Keyboard')], ['mouse', L('Souris', 'Mouse')], ['pad', L('Manette', 'Controller')]], S.section, enter)),
      h('nav', { role: 'tablist' }, tabs.map(([id, name]) => h('button', { type: 'button', role: 'tab', 'data-fid': `tab:${id}`, 'aria-selected': String(current === id), onclick: () => go(id) }, pick(name)))),
      h('span', { class: 'grow drag' }),
      S.update.state === 'ready' && h('button', { type: 'button', class: 'main update', title: L(`Installer la version ${S.update.version} et relancer Aimant`, `Install version ${S.update.version} and restart Aimant`), onclick: () => act('installUpdate', null, { quiet: true }) }, L('Mettre à jour', 'Update')),
      S.section === 'kb' && S.kb && !caps().noProfiles && h('label', { class: 'prof' }, L('Profil actif', 'Active profile'), h('select', { 'data-fid': 'prof', onchange: (e) => act('profile', +e.target.value) }, slots().filter((n) => S.settings.enabled[n] || n === S.kb.profile).map((n) => h('option', { value: n, selected: n === S.kb.profile }, profileName(n))))),
      h('div', { class: 'win' },
        winBtn('minimize', L('Réduire', 'Minimize'), 'M1 6h10'),
        winBtn('maximize', S.max ? L('Restaurer', 'Restore') : L('Agrandir', 'Maximize'), S.max ? 'M1.5 3.5h7v7h-7zM3.5 3.5v-2h7v7h-2' : 'M1.5 1.5h9v9h-9z'),
        winBtn('close', L('Fermer', 'Close'), 'M1.5 1.5l9 9M10.5 1.5l-9 9'))),
    h('main', { class: S.section === 'kb' && S.kb?.loading && S.tab !== 'settings' ? 'loading' : '' }, body()),
    h('footer'));
  footer();
  if (mainTop) document.querySelector('main').scrollTop = mainTop;
  for (const [id, top] of scroll) { const e = document.querySelector(`[data-scroll="${id}"]`); if (e) e.scrollTop = top; }
  if (active) document.querySelector(`[data-fid="${CSS.escape(active)}"]`)?.focus({ preventScroll: true, focusVisible: false });
}

async function go(tab) {
  if (S.calib) { S.calib = null; await act('calibrate', false, { quiet: true }); }
  if (S.section === 'home') S.htab = tab;
  else if (S.section === 'mouse') { S.mtab = tab; S.macro.rec = false; } else if (S.section === 'pad') S.ptab = tab;
  else S.tab = tab;
  S.swapPick = null;
  S.dialog = null;
  if (tab === 'settings') loadDevices();
  liveWanted();
  render();
}
/** Ce qu'on voit sur l'onglet Réglages, où qu'on soit. */
const onSettings = () => (S.section === 'home' ? S.htab : S.section === 'mouse' ? S.mtab : S.section === 'pad' ? S.ptab : S.tab) === 'settings';
async function loadDevices() {
  const r = await window.aimant.do('devices');
  if (!r.ok || JSON.stringify(r.ok) === JSON.stringify(S.devices)) return;
  S.devices = r.ok;
  if (onSettings()) render();
}
async function leave() {
  if (S.calib) await go('touch');
  S.macro.rec = false;
  S.htab = 'menu';
  enter('home');
}
/** La course en direct ne tourne que quand on la regarde. */
function liveWanted() { act('live', S.section === 'kb' && S.tab === 'touch' && !document.hidden, { quiet: true }); }
/** La souris est relue plus souvent quand elle est à l'écran. */
function watchers() { liveWanted(); act('mouseVisible', ['home', 'mouse'].includes(S.section) && !document.hidden, { quiet: true }); act('padVisible', S.section === 'pad' && !document.hidden, { quiet: true }); }
document.addEventListener('visibilitychange', watchers);

window.aimant.on('state', (kb) => {
  S.kb = kb;
  if (!kb) { S.calib = null; S.edit = null; S.key = null; }
  if (kb && S.key && S.edit?.type === 'simple') openKey(S.key);
  if (kb) liveWanted();
  if (onSettings()) loadDevices();
  render();
});
window.aimant.on('mouse', (m) => {
  if (onSettings()) loadDevices();
  const same = JSON.stringify(m) === JSON.stringify(S.mouse);
  S.mouse = m;
  if (!['home', 'mouse'].includes(S.section)) footer();
  else if (!same || S.saving) render(); // une simple relecture ne ferme pas une liste ouverte
});
window.aimant.on('mouseStatus', (x) => { S.mouseStatus = x; });
window.aimant.on('status', (s) => { S.status = s; if (!S.kb && ['home', 'kb'].includes(S.section)) render(); });
window.aimant.on('settings', (s) => { S.settings = s; render(); });
window.aimant.on('live', onLive);
window.aimant.on('padLive', onPadLive);
window.aimant.on('goto', () => { S.htab = 'settings'; enter('home'); loadDevices(); });
window.aimant.on('batteries', (b) => { const same = JSON.stringify(b.options) === JSON.stringify(S.batteries?.options); S.batteries = b; if (onSettings() && !same) render(); });
window.aimant.on('pads', (p) => {
  const same = JSON.stringify(p) === JSON.stringify(S.pads);
  const before = edgePad()?.edge.slots;
  S.pads = p;
  if (!edgePad() || (!before && edgePad().edge.slots)) S.edge.draft = null;
  if (onSettings()) loadDevices();
  if (!['home', 'pad'].includes(S.section)) footer();
  else if (!same) render();
});
window.aimant.on('update', (u) => { const was = S.update.state; S.update = u; if (onSettings() || u.state !== was) render(); });
window.aimant.on('max', (m) => { S.max = m; render(); });

(async () => {
  const r = (await window.aimant.do('hello')).ok;
  Object.assign(S, { settings: r.settings, status: r.status, kb: r.state, mouse: r.mouse, pads: r.pads, batteries: r.batteries, mouseStatus: r.mouseStatus, demo: r.demo, version: r.version, update: r.update });
  if (r.goto) { S.htab = 'settings'; loadDevices(); }
  watchers();
  render();
})();
