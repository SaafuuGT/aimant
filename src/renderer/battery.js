'use strict';
/* La petite fenêtre des batteries, au-dessus de l'horloge. */
let V = null; // vue
let lang = 'fr';
let openHidden = false;
let drag = null;
const L = (fr, en) => (lang === 'en' ? en : fr);
const SVG = 'http://www.w3.org/2000/svg';
function h(tag, props = {}, ...kids) {
  const svg = tag.startsWith('svg:');
  const el = svg ? document.createElementNS(SVG, tag.slice(4)) : document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (v === undefined || v === null || v === false) continue;
    if (k.startsWith('on')) el.addEventListener(k.slice(2), v); else if (k === 'selected') el.selected = true; else el.setAttribute(k, v === true ? '' : v);
  }
  el.append(...kids.flat(3).filter((x) => x !== null && x !== undefined && x !== false));
  return el;
}
const set = (patch) => window.aimant.do('batteries', patch);
const draw = (d, size = 20) => h('svg:svg', { viewBox: '0 0 24 24', width: size, height: size, 'aria-hidden': 'true' }, d.map((p) => h('svg:path', { d: p })));
const ICONS = {
  headset: ['M4 14v-2a8 8 0 0 1 16 0v2', 'M4 14h3v6H6a2 2 0 0 1-2-2z', 'M20 14h-3v6h1a2 2 0 0 0 2-2z'],
  speaker: ['M7 3h10v18H7z', 'M12 17a3 3 0 1 0 0-6 3 3 0 0 0 0 6z', 'M12 7h.01'],
  mouse: ['M12 3a6 6 0 0 1 6 6v6a6 6 0 0 1-12 0V9a6 6 0 0 1 6-6z', 'M12 7v3'],
  keyboard: ['M3 7h18v10H3z', 'M7 11h.01', 'M12 11h.01', 'M17 11h.01', 'M8 14h8'],
  pad: ['M7 7h10a4 4 0 0 1 4 3l1 6a2.5 2.5 0 0 1-4.5 1.5L15.500 15h-7l-2 2.500A2.500 2.500 0 0 1 2 16l1-6a4 4 0 0 1 4-3z', 'M8 9.500v3', 'M6.500 11h3', 'M16 11h.01'],
  phone: ['M8 3h8v18H8z', 'M11.500 18h1'],
  bt: ['M7 8l10 8-5 4V4l5 4L7 16'],
};
const TUNE = ['M4 8h8', 'M18 8h2', 'M15 11a3 3 0 1 0 0-6 3 3 0 0 0 0 6z', 'M4 16h2', 'M12 16h8', 'M9 19a3 3 0 1 0 0-6 3 3 0 0 0 0 6z'];
const RELOAD = ['M19 12a7 7 0 1 1-2-4.900', 'M19 4v4h-4'];
const LEVELS = { empty: ['vide', 'empty'], low: ['faible', 'low'], medium: ['moyenne', 'medium'], full: ['pleine', 'full'] };

function ago(at) {
  const m = Math.floor((Date.now() - at) / 60000);
  if (m < 1) return L('à l’instant', 'just now');
  if (m < 60) return L(`il y a ${m} min`, `${m} min ago`);
  const hr = Math.floor(m / 60);
  if (hr < 24) return L(`il y a ${hr} h`, `${hr} h ago`);
  const d = Math.floor(hr / 24);
  return L(`il y a ${d} j`, `${d} d ago`);
}
function stateOf(d) {
  if (d.moving === 'busy') return L('Déconnexion…', 'Disconnecting…');
  if (d.moving === 'joining') return L('Connexion…', 'Connecting…');
  if (d.moving === 'missing') return L('Pas trouvé : allume-le, puis réessaie', 'Not found: turn it on, then try again');
  if (d.moving === 'failed') return L('Toujours connecté : Windows a refusé, ou il est revenu tout seul', 'Still connected: Windows refused, or it came back by itself');
  if (!d.on) return d.at ? L(`Éteint, vu ${ago(d.at)}`, `Off, seen ${ago(d.at)}`) : L('Éteint', 'Off');
  if (d.charging) return L('En charge', 'Charging');
  if (d.at && Date.now() - d.at > 120000) return L(`Lu ${ago(d.at)}`, `Read ${ago(d.at)}`);
  return d.link === 'bt' ? 'Bluetooth' : d.link === 'usb' ? L('Câble USB', 'USB cable') : L('Sans fil', 'Wireless');
}

function move(id, before) {
  const order = V.devices.map((d) => d.id).filter((x) => x !== id);
  order.splice(before === null ? order.length : order.indexOf(before), 0, id);
  set({ sort: 'mine', order });
}
const unmark = () => document.querySelectorAll('.over, .after').forEach((x) => x.classList.remove('over', 'after'));
/** Le pointeur est dans la moitié basse de la ligne : on dépose après elle. */
const lower = (e, el) => { const r = el.getBoundingClientRect(); return e.clientY > r.top + r.height / 2; };
function shift(id, by) {
  const ids = V.devices.map((d) => d.id);
  const i = ids.indexOf(id);
  const j = i + by;
  if (j < 0 || j >= ids.length) return;
  [ids[i], ids[j]] = [ids[j], ids[i]];
  set({ sort: 'mine', order: ids });
}

function row(d) {
  const low = d.on && !d.charging && (d.percent !== null ? d.percent <= (V.options.alert || 15) : d.level === 'empty' || d.level === 'low');
  const el = h('div', {
    class: `dev ${low ? 'low' : ''} ${d.on ? '' : 'off'}`, draggable: 'true', tabindex: '0', 'data-id': d.id, role: 'listitem',
    'aria-label': `${d.name}, ${d.percent !== null ? `${d.percent} %` : d.level ? LEVELS[d.level][lang === 'en' ? 1 : 0] : '?'}`,
    onkeydown: (e) => { if (e.altKey && ['ArrowUp', 'ArrowDown'].includes(e.key)) { e.preventDefault(); shift(d.id, e.key === 'ArrowUp' ? -1 : 1); } },
    oncontextmenu: (e) => { e.preventDefault(); window.aimant.do('batteryMenu', d.id); },
    ondragstart: (e) => { drag = d.id; e.dataTransfer.effectAllowed = 'move'; e.dataTransfer.setData('text/plain', d.id); el.classList.add('dragging'); },
    ondragend: () => { drag = null; render(); },
    ondragover: (e) => { if (!drag) return; e.preventDefault(); unmark(); if (drag !== d.id) el.classList.add(lower(e, el) ? 'after' : 'over'); },
    ondrop: (e) => { e.preventDefault(); const id = drag; drag = null; if (!id || id === d.id) return; if (!lower(e, el)) return move(id, d.id); const rest = V.devices.map((x) => x.id).filter((x) => x !== id); move(id, rest[rest.indexOf(d.id) + 1] ?? null); },
  },
  h('span', { class: 'kind' }, draw(ICONS[d.kind] || ICONS.bt, 34)),
  h('span', { style: 'min-width:0' }, h('span', { class: 'name' }, d.name), h('small', {}, stateOf(d))),
  d.percent !== null ? h('span', { class: 'val' }, String(d.percent), h('em', {}, '%')) : h('span', { class: 'val word' }, d.level ? L(...LEVELS[d.level]) : '?'),
  d.percent !== null && h('span', { class: 'bar' }, h('i', { style: `--p:${d.percent}%` })),
  d.locked && h('span', { class: 'note' }, h('small', {}, L('Elle ne donne sa batterie que si Steam tourne.', 'It only reports its battery while Steam is running.')), h('button', { type: 'button', title: L('Un vieux jeu lancé sans Steam peut alors ne plus voir la manette jusqu’à ce que tu la reconnectes.', 'An older game started without Steam may then stop seeing the controller until you reconnect it.'), onclick: () => window.aimant.do('pad', { full: true }) }, L('Lire quand même', 'Read anyway'))));
  return el;
}

function render() {
  if (!V || drag) return;
  const o = V.options;
  const root = document.getElementById('pop');
  const at = document.activeElement?.dataset?.id;
  const scroll = root.querySelector('.list')?.scrollTop || 0;
  root.replaceChildren(
    h('div', { class: 'top' }, h('h1', {}, 'Batteries'),
      h('select', { 'aria-label': L('Trier', 'Sort'), onchange: (e) => set({ sort: e.target.value }) }, [['low', L('Plus basse d’abord', 'Lowest first')], ['name', L('Par nom', 'By name')], ['mine', L('Mon ordre', 'My order')]].map(([v, t]) => h('option', { value: v, selected: o.sort === v }, t))),
      h('button', { type: 'button', class: 'ico', title: L('Actualiser', 'Refresh'), 'aria-label': L('Actualiser', 'Refresh'), onclick: () => window.aimant.do('batteryRefresh') }, draw(RELOAD, 17)),
      h('button', { type: 'button', class: 'ico', title: L('Réglages', 'Settings'), 'aria-label': L('Réglages', 'Settings'), onclick: () => window.aimant.do('batterySettings') }, draw(TUNE, 18))),
    V.devices.length ? h('div', { class: 'list', role: 'list', ondragover: (e) => drag && e.preventDefault(), ondrop: (e) => { if (e.target.classList.contains('list') && drag) { const id = drag; drag = null; move(id, null); } } }, V.devices.map(row))
      : h('p', { class: 'empty' }, V.hidden.length ? L('Tous tes appareils sont masqués.', 'All your devices are hidden.') : L('Aucun appareil n’annonce sa batterie pour l’instant. Allume un casque, une souris ou une manette sans fil.', 'No device reports its battery right now. Turn on a wireless headset, mouse or controller.')),
    ...(V.devices.length ? [h('p', { class: 'tip' }, L('Clic droit pour les options, glisse pour ranger.', 'Right-click for options, drag to arrange.'))] : []),
    ...(V.hidden.length ? [h('div', { class: 'foot' }, h('button', { type: 'button', 'aria-expanded': String(openHidden), onclick: () => { openHidden = !openHidden; render(); } }, `${V.hidden.length} ${V.hidden.length > 1 ? L('appareils masqués', 'hidden devices') : L('appareil masqué', 'hidden device')}`),
      openHidden && h('div', { class: 'masked' }, V.hidden.map((d) => h('div', {}, h('span', {}, d.name), h('button', { type: 'button', onclick: () => set({ hidden: o.hidden.filter((x) => x !== d.id) }) }, L('Afficher', 'Show'))))))] : []));
  const list = root.querySelector('.list');
  if (list) list.scrollTop = scroll;
  for (const n of root.querySelectorAll('.name')) if (n.scrollWidth > n.clientWidth) n.title = n.textContent; // bulle seulement si le nom est coupé
  if (at) root.querySelector(`[data-id="${CSS.escape(at)}"]`)?.focus();
  // Hauteur voulue : tout le contenu, sans défilement si l'écran le permet.
  const tall = 2 + [...root.children].reduce((n, el) => n + (el.classList.contains('list') ? el.scrollHeight : el.offsetHeight), 0);
  window.aimant.do('batterySize', Math.ceil(tall));
}
window.aimant.on('batteries', (x) => { V = x; render(); });
window.aimant.on('settings', (s) => { lang = s.lang; document.documentElement.lang = lang; render(); });
window.addEventListener('keydown', (e) => { if (e.key === 'Escape') window.aimant.do('batteryClose'); });
setInterval(render, 60000);
(async () => { const r = (await window.aimant.do('batteryHello')).ok; lang = r.lang; V = r.view; document.documentElement.lang = lang; await document.fonts.ready; render(); })();
