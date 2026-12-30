'use strict';
/* Petites briques d'interface. */
const S = {
  section: 'home', mouse: null, mouseStatus: { state: 'search' }, mtab: 'perf', pads: null, batteries: null, ptab: 'power', edge: { slot: 'square', draft: null, busy: false }, devices: null, htab: 'menu', zone: 0, macro: { button: null, name: '', mode: 'once', steps: [], rec: false, fast: false },
  settings: null, status: { state: 'search' }, kb: null, demo: false, version: '',
  tab: 'touch', sel: new Set(), layer: 0, key: null, edit: null, palette: 'letters',
  color: [255, 90, 79], color2: [76, 155, 255], tool: 'paint', draft: null, live: {}, focus: 26,
  calib: null, swapPick: null, max: false, update: { state: 'off' }, dialog: null, apps: null, diag: null, saving: 0, savedAt: 0,
};
const L = (fr, en) => (S.settings?.lang === 'en' ? en : fr);
const pick = (pair) => L(pair[0], pair[1]);
const SWAP = 115; // F24, envoyée par la touche de changement de profil
/** Ce que le clavier branché ne sait pas faire, et ses effets. Vide pour un C61. */
const caps = () => S.kb?.caps || {};
/** Numéros des profils de ce clavier (trois ou quatre). */
const slots = () => [0, 1, 2, 3].slice(0, caps().profiles ?? 4);
const nameOf = (code, short) => (code === SWAP && S.settings.swap) ? (short ? L('Profil', 'Profile') : L('Profil suivant', 'Next profile')) : keyName(code, S.settings.lang, S.settings.legends, short);
const mm = (um) => (um / 1000).toLocaleString(S.settings.lang === 'fr' ? 'fr-FR' : 'en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const rgbCss = (c) => `rgb(${c.join(',')})`;
const toHex = (c) => '#' + c.map((v) => v.toString(16).padStart(2, '0')).join('');
const fromHex = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
const keyOf = (code) => S.kb?.keys.find((k) => k.code === code);
const profileName = (n) => S.settings.names[n] || `${L('Profil', 'Profile')} ${n + 1}`;

const SVG = 'http://www.w3.org/2000/svg';
function h(tag, props = {}, ...kids) {
  const svg = tag.startsWith('svg:');
  const el = svg ? document.createElementNS(SVG, tag.slice(4)) : document.createElement(tag);
  for (const [k, v] of Object.entries(props || {})) {
    if (v === undefined || v === null || v === false) continue;
    if (k.startsWith('on')) el.addEventListener(k.slice(2).toLowerCase(), v);
    else if (k === 'style' && typeof v === 'object') for (const [p, x] of Object.entries(v)) el.style.setProperty(p, x);
    else if (k === 'value' && !svg) el.value = v;
    else if (k === 'checked' || k === 'disabled' || k === 'selected') el[k] = !!v;
    else el.setAttribute(k, v === true ? '' : v);
  }
  el.append(...kids.flat(3).filter((x) => x !== null && x !== undefined && x !== false).map((x) => (x instanceof Node ? x : document.createTextNode(String(x)))));
  return el;
}

const ERRORS = {
  edgeusb: ['Branche la DualSense Edge avec son câble pour modifier ses profils.', 'Plug the DualSense Edge in with its cable to edit its profiles.'],
  padkept: ['La manette n’a pas gardé ce profil. L’écran montre ce qu’elle contient vraiment.', 'The controller did not keep this profile. The screen shows what it really holds.'],
  padusb: ['Cette manette est branchée par câble : elle ne s’éteint qu’en Bluetooth.', 'This controller is on a cable: it can only be turned off over Bluetooth.'],
  padoff: ['Windows n’a pas réussi à éteindre cette manette. Maintiens le bouton PS dix secondes.', 'Windows could not turn this controller off. Hold the PS button for ten seconds.'],
  nomouse: ['La souris est débranchée ou endormie. Bouge-la, puis réessaie.', 'The mouse is unplugged or asleep. Move it, then try again.'],
  mousekept: ['La souris n’a pas gardé ce réglage. L’écran montre ses vraies valeurs.', 'The mouse did not keep this setting. The screen shows its real values.'],
  mouserefused: ['La souris a refusé ce réglage. Ferme le logiciel du fabricant (G HUB, Synapse…), puis réessaie.', 'The mouse refused this setting. Close the maker’s software (G HUB, Synapse…), then try again.'],
  leftclick: ['Il faut garder un clic gauche. Mets-le d’abord sur un autre bouton.', 'One left click has to stay. Put it on another button first.'],
  macrosteps: ['Macro vide ou incomplète. Enregistre au moins une touche, appuyée puis relâchée (70 étapes au plus).', 'Empty or incomplete macro. Record at least one key, pressed then released (70 steps at most).'],
  macroover: ['Cette souris joue une touche à la fois. Relâche chaque touche avant la suivante (Ctrl, Maj, Alt et Win peuvent rester enfoncées).', 'This mouse plays one key at a time. Release each key before the next one (Ctrl, Shift, Alt and Win may stay down).'],
  macromods: ['Les macros de cette souris n’acceptent pas Ctrl, Maj, Alt ni Win.', 'Macros on this mouse do not accept Ctrl, Shift, Alt or Win.'],
  macroslot: ['Ce bouton n’a pas de place pour une macro sur cette souris.', 'This button has no macro slot on this mouse.'],
  nokb: ['Le clavier est débranché. Rebranche-le pour continuer.', 'The keyboard is unplugged. Plug it back in to continue.'],
  fnkey: ['La touche Fn garde sa fonction, sinon tu perdrais les couches Fn.', 'The Fn key keeps its function, otherwise you would lose the Fn layers.'],
  swapkey: ['Cette touche sert à changer de profil. Retire-la d’abord dans la page Profils.', 'This key switches profiles. Remove it first on the Profiles page.'],
  advkey: ['Cette touche a déjà une fonction avancée. Choisis-en une autre.', 'This key already has an advanced function. Choose another one.'],
  hotkey: ['Un autre programme utilise déjà F24, la touche dont Aimant a besoin. Ferme-le puis réessaie.', 'Another program already uses F24, the key Aimant needs. Close it and try again.'],
  lastprofile: ['Il faut garder au moins un profil.', 'At least one profile has to stay on.'],
  badfile: ["Ce fichier n'est pas une sauvegarde d'Aimant.", 'This file is not an Aimant backup.'],
  kept: ["Le clavier n'a pas gardé ce réglage. L'écran montre ses vraies valeurs.", 'The keyboard did not keep this setting. The screen shows its real values.'],
  timeout: ['Le clavier ne répond plus. Ferme le site de réglage officiel ou SignalRGB, puis rebranche le câble.', 'The keyboard stopped answering. Close the official settings site or SignalRGB, then replug the cable.'],
  file: ["Cette sauvegarde vient d'un autre clavier.", 'This backup comes from another keyboard.'],
};

async function act(name, arg, { quiet = false } = {}) {
  if (!quiet) { S.saving++; footer(); }
  const r = await window.aimant.do(name, arg);
  if (!quiet) { S.saving--; if (!r.error) S.savedAt = Date.now(); footer(); }
  if (r.error) { toast(ERRORS[r.code] ? pick(ERRORS[r.code]) : ERRORS[r.error] ? pick(ERRORS[r.error]) : r.error, true); render(); return undefined; }
  return r.ok === undefined ? true : r.ok;
}

function toast(text, bad = false) {
  document.querySelector('.toast')?.remove();
  const el = h('div', { class: `toast ${bad ? 'bad' : ''}`, role: bad ? 'alert' : 'status' }, text, h('button', { class: 'plain', 'aria-label': L('Fermer', 'Close'), onclick: () => el.remove() }, '×'));
  document.body.append(el);
  setTimeout(() => el.remove(), bad ? 9000 : 3500);
}

const btn = (text, onclick, props = {}) => h('button', { type: 'button', onclick, 'data-fid': `b:${text}`, ...props }, text);

function segmented(label, options, value, onpick) {
  return h('div', { class: 'seg', role: 'radiogroup', 'aria-label': label }, options.map(([id, text]) => h('button', {
    type: 'button', role: 'radio', 'aria-checked': String(id === value), 'data-fid': `s:${label}:${id}`, onclick: () => id !== value && onpick(id),
  }, text)));
}

function toggle(label, on, onpick, help) {
  return h('label', { class: 'toggle' },
    h('input', { type: 'checkbox', role: 'switch', checked: on, 'data-fid': `t:${label}`, onchange: (e) => onpick(e.target.checked) }),
    h('span', { class: 'track' }), h('span', {}, label, help && h('small', {}, help)));
}

/** Curseur de distance, en millimètres. `oninput` pendant le geste, `oncommit` à la fin. */
function distance({ id, label, help, value, min, max, step = 10, tone = '', oninput, oncommit, disabled }) {
  const clampTo = (v) => Math.min(max, Math.max(min, Math.round(v / step) * step));
  const range_ = h('input', { type: 'range', min, max, step, disabled, 'data-fid': `r:${id}`, 'aria-label': label, 'data-dist': id });
  range_.value = value ?? min;
  const box = h('input', { type: 'text', inputmode: 'decimal', disabled, 'data-fid': `n:${id}`, 'aria-label': `${label} (mm)`, value: value === undefined ? '' : mm(value) });
  const fill = () => range_.style.setProperty('--p', `${((range_.value - min) / (max - min)) * 100}%`);
  const show = (v) => { range_.value = v; box.value = mm(v); fill(); };
  fill();
  range_.addEventListener('input', () => { show(+range_.value); oninput?.(+range_.value); });
  range_.addEventListener('change', () => oncommit(+range_.value));
  box.addEventListener('focus', () => box.select());
  box.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') box.blur();
    if (e.key === 'ArrowUp' || e.key === 'ArrowDown') { e.preventDefault(); const v = clampTo(+range_.value + (e.key === 'ArrowUp' ? step : -step)); show(v); oninput?.(v); box.dataset.dirty = '1'; }
  });
  box.addEventListener('input', () => { box.dataset.dirty = '1'; });
  box.addEventListener('blur', () => {
    if (!box.dataset.dirty) return;
    delete box.dataset.dirty;
    const n = parseFloat(box.value.replace(',', '.'));
    const v = Number.isFinite(n) ? clampTo(n * 1000) : +range_.value;
    show(v); oninput?.(v); oncommit(v);
  });
  const el = h('div', { class: `dist ${tone}` }, h('div', { class: 'dist-head' }, h('span', {}, label), h('span', { class: 'unit' }, box, 'mm')), range_, help && h('small', {}, help));
  el.show = show;
  el.dataset.row = id;
  return el;
}

function steps({ id, label, value, max, text, oncommit }) {
  const out = h('b', {}, text(value));
  const r = h('input', { type: 'range', min: 0, max, step: 1, 'aria-label': label, 'data-fid': `r:${id}` });
  r.value = value;
  const fill = () => r.style.setProperty('--p', `${(r.value / max) * 100}%`);
  fill();
  r.addEventListener('input', () => { out.textContent = text(+r.value); fill(); });
  r.addEventListener('change', () => oncommit(+r.value));
  return h('div', { class: 'dist' }, h('div', { class: 'dist-head' }, h('span', {}, label), out), r);
}

/** Demande de confirmation dans la fenêtre. */
function confirmBox(title, text, yes, danger = false) {
  return new Promise((resolve) => {
    const d = h('dialog', { class: 'box' },
      h('h2', {}, title), h('p', {}, text),
      h('div', { class: 'row end' },
        btn(L('Annuler', 'Cancel'), () => d.close('no')),
        h('button', { type: 'button', class: danger ? 'danger' : 'main', onclick: () => d.close('yes') }, yes)));
    d.addEventListener('close', () => { d.remove(); resolve(d.returnValue === 'yes'); });
    document.body.append(d);
    d.showModal();
  });
}
