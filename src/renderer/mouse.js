'use strict';
/* Menu principal et pages de la souris. */
const mset = (name, arg) => act('mouse', { name, arg });
const MTABS = [['perf', ['DPI et capteur', 'DPI and sensor']], ['buttons', ['Boutons et macros', 'Buttons and macros']], ['mlight', ['Lumières', 'Lighting']], ['power', ['Énergie', 'Power']], ['settings', ['Réglages', 'Settings']]];
const MPAGES = { perf: perfPage, buttons: buttonsPage, mlight: mouseLightPage, power: powerPage };

const seconds = (s) => (s < 60 ? `${s} s` : s % 3600 === 0 ? `${s / 3600} h` : s % 60 ? `${Math.floor(s / 60)} min ${s % 60} s` : `${s / 60} min`);
const choice = (label, value, options, text, onpick, disabled) => h('label', { class: 'field' }, label,
  h('select', { 'data-fid': `m:${label}`, disabled, onchange: (e) => onpick(options[e.target.selectedIndex]) }, (options.includes(value) ? options : [value, ...options]).map((o) => h('option', { selected: o === value, disabled: !options.includes(o) }, text(o)))));

// ---- menu principal ---------------------------------------------------------

function battery(b, big) {
  if (!b) return null;
  return h('span', { class: `battery ${big ? 'big' : ''} ${b.percent <= 15 && !b.charging ? 'low' : ''}`, role: 'img', 'aria-label': `${L('Batterie', 'Battery')} ${b.percent} %` },
    h('span', { class: 'cell' }, h('i', { style: { '--p': `${b.percent}%` } })), h('b', {}, `${b.percent} %`), b.charging && h('small', {}, L('en charge', 'charging')));
}

/** La souris vue de dessus. `on` : les boutons à mettre en avant. */
function mouseArt(on = []) {
  const part = (id, d) => h('svg:path', { d, class: on.includes(id) ? 'part on' : 'part' });
  return h('svg:svg', { viewBox: '0 0 150 236', class: 'mouse-art', 'aria-hidden': 'true' },
    h('svg:path', { class: 'body', d: 'M75 6C38 6 20 26 17 66c-2 26-5 44-5 74 0 58 26 90 63 90s63-32 63-90c0-30-3-48-5-74C130 26 112 6 75 6z' }),
    part('left', 'M71 10C40 11 25 29 22 66l-3 34c17 7 34 10 52 10z'), part('right', 'M79 10c31 1 46 19 49 56l3 34c-17 7-34 10-52 10z'),
    part('forward', 'M13 112c3-1 6 0 6 3v22c0 3-7 4-7 0z'), part('back', 'M11 144c4-1 7 0 7 3v22c0 3-6 4-7 0z'),
    h('svg:rect', { x: 68, y: 34, width: 14, height: 40, rx: 4, class: on.includes('middle') ? 'wheel on' : 'wheel' }));
}

function miniBoard() {
  const places = layoutOf(S.kb.keys);
  const w = Math.max(...places.map((p) => p.x + p.w));
  const hh = Math.max(...places.map((p) => p.y + p.h));
  const lit = S.kb.light?.on && !caps().noLight;
  return h('div', { class: 'mini-board', 'aria-hidden': 'true', style: { '--c': w, '--r': hh } }, places.map((p) => {
    const rgb = lit && S.kb.light.mode === 21 ? keyOf(p.code)?.rgb : null;
    return h('i', { style: { '--x': p.x, '--y': p.y, '--w': p.w, '--h': p.h, ...(rgb?.some((v) => v > 20) ? { '--k': rgbCss(rgb) } : {}) } });
  }));
}

function homePage() {
  const m = S.mouse;
  const card = (id, title, art, state, facts, empty) => h('button', { type: 'button', class: `device ${empty ? 'absent' : ''}`, 'data-fid': `home:${id}`, onclick: () => enter(id) },
    h('span', { class: 'art' }, art), h('span', { class: 'device-text' }, h('small', {}, title), h('span', { class: 'device-name' }, state), h('span', { class: 'facts' }, facts)));
  return h('div', { class: 'home' },
    card('kb', L('Clavier', 'Keyboard'), S.kb ? miniBoard() : h('span', { class: 'mini-board ghost', style: { '--c': 15, '--r': 5 } }, Array.from({ length: 5 }, (_, y) => Array.from({ length: 15 }, (_x, x) => h('i', { style: { '--x': x, '--y': y, '--w': 1, '--h': 1 } })))),
      S.kb ? S.kb.model : { reading: L('Lecture du clavier…', 'Reading the keyboard…'), unsupported: L('Clavier non reconnu', 'Keyboard not recognised'), error: L('Clavier illisible', 'Keyboard unreadable'), dongle: L('Branche le câble USB', 'Plug in the USB cable') }[S.status.state] || L('Aucun clavier branché', 'No keyboard plugged in'),
      S.kb ? [!caps().noProfiles && h('span', {}, profileName(S.kb.profile)), h('span', {}, `${mm(S.kb.global.act)} mm`)] : L('Branche ton clavier magnétique en USB.', 'Plug in your magnetic keyboard over USB.'), !S.kb),
    card('mouse', L('Souris', 'Mouse'), mouseArt(), m ? m.name : L('Aucune souris reconnue', 'No supported mouse found'),
      m ? [battery(m.battery), m.asleep ? h('span', {}, L('en veille', 'asleep')) : null, m.dpi?.value && h('span', {}, `${m.dpi.value} DPI`), m.rate && h('span', {}, `${m.rate.value} Hz`)] : L('Branche-la, ou bouge-la si elle est sans fil.', 'Plug it in, or move it if it is wireless.'), !m),
    padCard(card));
}

function enter(section) {
  if (S.calib) { S.calib = null; act('calibrate', false, { quiet: true }); }
  S.section = section;
  if (section === 'mouse' && S.mtab === 'settings') S.mtab = 'perf';
  if (section === 'pad' && S.ptab === 'settings') S.ptab = 'power';
  if (section === 'kb' && S.tab === 'settings') S.tab = 'touch';
  if (section !== 'home') document.querySelector('main')?.scrollTo(0, 0);
  watchers();
  render();
}

// ---- attente ----------------------------------------------------------------

function mouseWaiting() {
  const m = S.mouse;
  const [title, text] = m
    ? m.asleep ? [L('La souris est en veille', 'The mouse is asleep'), L('Bouge-la pour la réveiller. Aimant la retrouve tout seul.', 'Move it to wake it up. Aimant finds it by itself.')]
      : m.quiet ? [m.name, L('Aimant se contente d’écouter cette souris. Lui poser des questions bloque son récepteur un instant et donne des à-coups, donc ses réglages sont coupés ici : utilise le logiciel de la marque.', 'Aimant only listens to this mouse. Asking it questions freezes its receiver for a moment and makes it stutter, so its settings are off here: use the maker’s software.')]
      : [m.name, L('Aimant reconnaît cette souris, mais elle ne laisse pas lire ses réglages par cette connexion. Essaie avec le câble USB.', 'Aimant recognises this mouse, but it does not share its settings over this connection. Try the USB cable.')]
    : [L('Branche ta souris', 'Plug in your mouse'), L('Aimant connaît beaucoup de modèles Logitech, Razer, ATK, VGN, Pulsar, SteelSeries, Corsair, Glorious, Lamzu, Attack Shark… Si la tienne est sans fil, bouge-la. Ferme aussi le logiciel du fabricant.', 'Aimant knows many models from Logitech, Razer, ATK, VGN, Pulsar, SteelSeries, Corsair, Glorious, Lamzu, Attack Shark… If yours is wireless, move it. Also close the maker’s software.')];
  return h('div', { class: 'waiting' }, mouseArt(), h('h1', {}, title), h('p', {}, text), battery(m?.battery, true), !m && diagnosticTools());
}

// ---- DPI et capteur ---------------------------------------------------------

/** Curseur de DPI : échelle qui serre les grandes valeurs, pour régler finement de 400 à 3200. */
function dpiSlider(stage, i, d) {
  const at = (v) => Math.round((Math.log(v / d.min) / Math.log(d.max / d.min)) * 1000);
  const from = (p) => Math.min(d.max, Math.max(d.min, Math.round(d.min * (d.max / d.min) ** (p / 1000) / d.step) * d.step));
  const label = `DPI ${i + 1}`;
  const r = h('input', { type: 'range', min: 0, max: 1000, step: 1, 'aria-label': label, 'data-fid': `dpi:${i}` });
  const box = h('input', { type: 'text', inputmode: 'numeric', 'aria-label': `${label} (${L('valeur', 'value')})`, 'data-fid': `dpin:${i}`, value: stage.dpi });
  r.value = at(stage.dpi);
  const fill = () => r.style.setProperty('--p', `${r.value / 10}%`);
  fill();
  r.addEventListener('input', () => { box.value = from(+r.value); fill(); });
  r.addEventListener('change', () => mset('stage', { index: i, dpi: from(+r.value) }));
  box.addEventListener('focus', () => box.select());
  box.addEventListener('keydown', (e) => { if (e.key === 'Enter') box.blur(); });
  box.addEventListener('change', () => { const v = parseInt(box.value, 10); if (v > 0) mset('stage', { index: i, dpi: Math.min(d.max, Math.max(d.min, v)) }); else box.value = stage.dpi; });
  return [box, r];
}

function dpiPanel(m) {
  const d = m.dpi;
  if (!d.stages.length) return h('section', { class: 'panel' }, h('h2', {}, 'DPI'), h('p', { class: 'hint' }, L('Aimant ne sait pas régler le DPI de cette souris.', 'Aimant cannot set DPI on this mouse.')));
  return h('section', { class: 'panel controls' },
    h('div', { class: 'row between' },
      h('div', {}, h('h2', {}, L('Profils de DPI', 'DPI profiles')), h('p', { class: 'hint' }, d.kind === 'app'
        ? L('Cette souris n’a qu’un DPI en mémoire. Aimant garde tes quatre profils : clique sur celui que tu veux utiliser.', 'This mouse stores a single DPI. Aimant keeps your four profiles: click the one you want to use.')
        : d.start ? L('Enregistrés dans la souris. Le bouton DPI passe de l’un à l’autre ; celui choisi ici est actif au démarrage.', 'Stored in the mouse. The DPI button cycles through them; the one picked here is active at startup.')
          : L('Enregistrés dans la souris. Le bouton DPI passe de l’un à l’autre.', 'Stored in the mouse. The DPI button cycles through them.'))),
      d.countEditable && h('div', { class: 'row' }, btn('−', () => mset('count', d.stages.length - 1), { disabled: d.stages.length < 2, 'aria-label': L('Retirer un profil', 'Remove a profile') }), h('b', {}, d.stages.length), btn('+', () => mset('count', d.stages.length + 1), { disabled: d.stages.length >= d.limit, 'aria-label': L('Ajouter un profil', 'Add a profile') }))),
    h('div', { class: 'stages' }, d.stages.map((s, i) => h('div', { class: `stage ${i === d.active ? 'on' : ''}`, style: s.color ? { '--tone': s.color } : {} },
      h('div', { class: 'stage-head' },
        s.color ? h('input', { type: 'color', value: s.color, 'aria-label': L(`Couleur du profil ${i + 1}`, `Color of profile ${i + 1}`), onchange: (e) => mset('stageColor', { index: i, color: e.target.value }) }) : h('i', { class: 'pip' }),
        h('span', {}, `${L('Profil', 'Profile')} ${i + 1}`),
        i === d.active ? h('span', { class: 'state' }, d.start ? L('au démarrage', 'at startup') : L('actif', 'active')) : d.canActivate && btn(d.start ? L('Au démarrage', 'At startup') : L('Utiliser', 'Use'), () => mset('active', i), { 'data-fid': `use:${i}`, class: 'small' })),
      dpiSlider(s, i, d)))));
}

function rtPanel(m) {
  const r = m.rt;
  if (!r) return null;
  const names = [L('Clic gauche', 'Left click'), L('Clic droit', 'Right click')];
  const slide = (id, label, range, value, onset, off) => steps({ id, label, value: value - range.min, max: range.max - range.min, text: (x) => `${x + range.min}${r.unit === 'ms' && id.startsWith('rr') ? ' ms' : ` / ${range.max}`}`, oncommit: (x) => onset(x + range.min), off });
  return h('section', { class: 'panel controls' }, h('div', {}, h('h2', {}, 'Rapid Trigger'), h('p', { class: 'hint' }, L('Le clic se relâche dès que le bouton remonte, sans attendre un point fixe. 1 est le plus sensible.', 'The click releases as soon as the button moves up, without waiting for a fixed point. 1 is the most sensitive.'))),
    h('div', { class: 'two' }, r.buttons.map((b, i) => h('div', { class: 'form' }, h('h3', {}, names[i]),
      b.point !== null && slide(`rp${i}`, L('Point de déclenchement', 'Actuation point'), r.point, b.point, (point) => mset('rt', { button: i, point })),
      r.canSwitch && b.on !== null && toggle(`Rapid Trigger (${names[i]})`, b.on, (on) => mset('rt', { button: i, on })),
      r.rapid && b.rapid !== null && b.on !== false && slide(`rr${i}`, L('Sensibilité du Rapid Trigger', 'Rapid Trigger sensitivity'), r.rapid, b.rapid, (rapid) => mset('rt', { button: i, rapid })),
      r.haptics && steps({ id: `rh${i}`, label: L('Vibration du clic', 'Click haptics'), value: b.haptics, max: r.haptics, text: (x) => (x ? `${x} / ${r.haptics}` : L('aucune', 'none')), oncommit: (haptics) => mset('rt', { button: i, haptics }) })))));
}

const LODS = { Low: ['Basse', 'Low'], Medium: ['Moyenne', 'Medium'], High: ['Haute', 'High'] };

function perfPage() {
  const m = S.mouse;
  const s = m.sensor;
  const none = [s.ripple, s.snap, s.motion, s.angle, s.debounce, s.lod].every((x) => x === null);
  return h('div', { class: 'page mperf' },
    h('div', { class: 'main-col' }, m.host && hostNote(), dpiPanel(m), rtPanel(m)),
    h('div', { class: 'main-col' },
      m.rate && h('section', { class: 'panel form' }, h('h2', {}, L('Fréquence d’envoi (polling)', 'Polling rate')),
        m.rate.readOnly ? h('p', {}, h('b', {}, `${m.rate.value} Hz`), h('small', { class: 'below' }, L('Cette souris ne laisse pas changer sa fréquence par cette connexion.', 'This mouse does not allow changing its rate over this connection.')))
          : [h('div', { class: 'chips flat', role: 'radiogroup', 'aria-label': 'Polling rate' }, m.rate.options.map((hz) => h('button', { type: 'button', class: 'chip', role: 'radio', 'aria-checked': String(hz === m.rate.value), 'data-fid': `hz:${hz}`, onclick: () => hz !== m.rate.value && mset('rate', hz) }, `${hz} Hz`))),
            m.wireless && m.rate.options.at(-1) > 1000 && h('p', { class: 'hint' }, L('Au-dessus de 1000 Hz, la batterie se vide nettement plus vite.', 'Above 1000 Hz, the battery drains much faster.'))]),
      h('section', { class: 'panel form' }, h('h2', {}, L('Capteur', 'Sensor')),
        none && h('p', { class: 'hint' }, L('Cette souris n’a pas de réglage de capteur accessible.', 'This mouse has no accessible sensor setting.')),
        s.ripple !== null && toggle('Ripple control', s.ripple, (v) => mset('ripple', v), L('Lisse les tremblements à haut DPI. Ajoute un peu de retard.', 'Smooths jitter at high DPI. Adds a little latency.')),
        s.snap !== null && toggle('Angle snapping', s.snap, (v) => mset('snap', v), L('Redresse tes lignes. À couper pour viser.', 'Straightens your lines. Turn off for aiming.')),
        s.motion !== null && toggle('Motion sync', s.motion, (v) => mset('motion', v), L('Cale le capteur sur l’envoi au PC.', 'Aligns the sensor with reports to the PC.')),
        s.lod && h('div', { class: 'field' }, L('Hauteur de décrochage (LOD)', 'Lift-off distance (LOD)'), segmented('LOD', s.lod.options.map((o) => [o, pick(LODS[o])]), s.lod.value, (v) => mset('lod', v))),
        s.debounce && choice(L('Anti-rebond des clics', 'Click debounce'), s.debounce.value, s.debounce.options, (v) => `${v} ms`, (v) => mset('debounce', v)),
        s.angle && steps({ id: 'angle', label: L('Rotation du capteur', 'Sensor rotation'), value: s.angle.value - s.angle.min, max: s.angle.max - s.angle.min, text: (x) => `${x + s.angle.min}°`, oncommit: (x) => mset('angle', x + s.angle.min) })),
      m.profile && h('section', { class: 'panel form' }, h('h2', {}, L('Profil de la souris', 'Mouse profile')),
        h('div', {}, segmented(L('Profil de la souris', 'Mouse profile'), Array.from({ length: m.profile.count }, (_, i) => [i + 1, i + 1]), m.profile.value, (n) => mset('profile', n))))));
}

const hostNote = () => h('section', { class: 'panel row between' }, h('div', {}, h('h2', {}, L('La souris n’utilise pas sa mémoire', 'The mouse is not using its memory')),
  h('p', { class: 'hint' }, L('Un autre logiciel, souvent G HUB, la pilote. Ferme-le, puis repasse sur la mémoire de la souris pour que tes réglages comptent.', 'Another app, often G HUB, is driving it. Close it, then switch back to the mouse’s memory so your settings apply.'))),
btn(L('Utiliser sa mémoire', 'Use its memory'), () => mset('memory'), { class: 'main' }));

// ---- boutons et macros --------------------------------------------------------

const ACTION_FR = {
  'left click': 'Clic gauche', left: 'Clic gauche', 'left button': 'Clic gauche', 'right click': 'Clic droit', right: 'Clic droit', 'right button': 'Clic droit', 'middle click': 'Clic molette', middle: 'Clic molette', 'middle button': 'Clic molette', 'wheel click': 'Clic molette', 'scroll click': 'Clic molette',
  back: 'Page précédente', backward: 'Page précédente', forward: 'Page suivante', disabled: 'Rien', disable: 'Rien', none: 'Rien', off: 'Rien', 'double click': 'Double clic', 'triple click': 'Triple clic', 'fire key': 'Tir en rafale', 'rapid fire': 'Tir en rafale',
  'dpi cycle': 'DPI suivant (en boucle)', 'cycle dpi': 'DPI suivant (en boucle)', 'dpi loop': 'DPI suivant (en boucle)', 'dpi up': 'DPI +', 'next dpi': 'DPI +', 'dpi +': 'DPI +', 'dpi down': 'DPI −', 'previous dpi': 'DPI −', 'dpi -': 'DPI −', 'default dpi': 'DPI de démarrage', 'dpi shift': 'DPI de précision (maintenu)', 'dpi lock': 'DPI de précision (maintenu)',
  'scroll up': 'Molette vers le haut', 'wheel up': 'Molette vers le haut', 'scroll down': 'Molette vers le bas', 'wheel down': 'Molette vers le bas', 'tilt left': 'Molette vers la gauche', 'tilt right': 'Molette vers la droite', 'scroll left': 'Molette vers la gauche', 'scroll right': 'Molette vers la droite',
  'play/pause': 'Lecture / pause', 'play / pause': 'Lecture / pause', 'next track': 'Piste suivante', 'previous track': 'Piste précédente', stop: 'Arrêter la musique', 'volume up': 'Volume +', 'volume down': 'Volume −', mute: 'Couper le son', 'next profile': 'Profil suivant', 'previous profile': 'Profil précédent', 'cycle profiles': 'Profil suivant (en boucle)', 'profile cycle': 'Profil suivant (en boucle)', 'profile switch': 'Profil suivant (en boucle)',
  'polling rate cycle': 'Fréquence suivante', 'battery indicator': 'Montrer la batterie', 'toggle performance mode': 'Mode performance', macro: 'Macro', custom: 'Personnalisé',
};
const actionName = (v) => (S.settings.lang === 'fr' ? ACTION_FR[v.toLowerCase()] || v : v);
const BUTTON_FR = { left: 'Clic gauche', right: 'Clic droit', middle: 'Molette', wheel: 'Molette', back: 'Bouton latéral arrière', forward: 'Bouton latéral avant', dpi: 'Bouton DPI', bottom: 'Bouton du dessous' };
const buttonName = (b) => {
  const n = /^Button (\d+)$/.exec(b.name);
  if (n) return `${L('Bouton', 'Button')} ${n[1]}`;
  return S.settings.lang === 'fr' ? BUTTON_FR[b.name.toLowerCase()] || b.name : b.name;
};
const isLeft = (b) => b.id === 'left' || /^left( click| button)?$/i.test(b.value);

function buttonsPage() {
  const m = S.mouse;
  const b = m.buttons;
  return h('div', { class: 'page mbuttons' },
    h('div', { class: 'main-col' }, m.host && hostNote(),
      h('section', { class: 'panel' }, h('div', { class: 'row between' }, h('h2', {}, L('Boutons', 'Buttons')), b?.canReset && btn(L('Remettre d’origine', 'Restore defaults'), () => mset('resetButtons'))),
        b ? h('ul', { class: 'rows' }, b.list.map((k) => h('li', {}, h('span', { class: 'grow' }, buttonName(k)),
          k.fixed || !b.options.length ? h('span', { class: 'hint' }, actionName(k.value))
            : h('select', { 'aria-label': buttonName(k), 'data-fid': `mb:${k.id}`, onchange: (e) => { const v = e.target.value; mset('button', { id: k.id, action: v }); } },
              (b.options.includes(k.value) ? b.options : [k.value, ...b.options]).filter((o) => o !== 'Macro' || k.value === 'Macro' || !m.macros).map((o) => h('option', { value: o, selected: o === k.value, disabled: !b.options.includes(o) }, actionName(o)))))))
          : h('p', { class: 'hint gap' }, L('Aimant ne sait pas encore changer les boutons de cette souris.', 'Aimant cannot change the buttons of this mouse yet.')))),
    h('div', { class: 'main-col' }, macroPanel(m)));
}

const USAGE = (() => {
  const u = { Enter: 40, Escape: 41, Backspace: 42, Tab: 43, Space: 44, Minus: 45, Equal: 46, BracketLeft: 47, BracketRight: 48, Backslash: 49, Semicolon: 51, Quote: 52, Backquote: 53, Comma: 54, Period: 55, Slash: 56, CapsLock: 57, PrintScreen: 70, ScrollLock: 71, Pause: 72, Insert: 73, Home: 74, PageUp: 75, Delete: 76, End: 77, PageDown: 78, ArrowRight: 79, ArrowLeft: 80, ArrowDown: 81, ArrowUp: 82, NumLock: 83, NumpadDivide: 84, NumpadMultiply: 85, NumpadSubtract: 86, NumpadAdd: 87, NumpadEnter: 88, Numpad0: 98, NumpadDecimal: 99, IntlBackslash: 100, ContextMenu: 101, ControlLeft: 224, ShiftLeft: 225, AltLeft: 226, MetaLeft: 227, ControlRight: 228, ShiftRight: 229, AltRight: 230, MetaRight: 231 };
  for (let i = 0; i < 26; i++) u[`Key${String.fromCharCode(65 + i)}`] = 4 + i;
  for (let i = 1; i <= 9; i++) { u[`Digit${i}`] = 29 + i; u[`Numpad${i}`] = 88 + i; }
  u.Digit0 = 39;
  for (let i = 1; i <= 12; i++) u[`F${i}`] = 57 + i;
  return u;
})();

function record(e) {
  if (!S.macro.rec) return;
  e.preventDefault();
  e.stopPropagation();
  const key = USAGE[e.code];
  const down = e.type === 'keydown';
  if (!key || e.repeat || S.macro.steps.length >= 70) return;
  const now = performance.now();
  const last = S.macro.steps.at(-1);
  if (!down && !S.macro.steps.some((x) => x.key === key)) return; // relâchée après avoir été appuyée avant l'enregistrement
  if (last) last.wait = Math.min(10000, Math.round(now - S.macro.at));
  S.macro.steps.push({ key, down, wait: 0 });
  S.macro.at = now;
  render();
}
window.addEventListener('keydown', record, true);
window.addEventListener('keyup', record, true);
window.addEventListener('blur', () => { if (S.macro.rec) { S.macro.rec = false; render(); } });

function macroPanel(m) {
  const x = S.macro;
  const title = h('h2', {}, 'Macros');
  if (!m.macros) return h('section', { class: 'panel' }, title, h('p', { class: 'hint gap' }, L('Aimant ne sait pas écrire de macro dans cette souris. C’est possible sur les Logitech à mémoire interne, les WLMouse Beast X, les VXE R1, la Redragon Impact Elite et les Lamzu Atlantis.', 'Aimant cannot write macros to this mouse. It works on Logitech mice with onboard memory, WLMouse Beast X, VXE R1, Redragon Impact Elite and Lamzu Atlantis.')));
  const targets = (m.buttons?.list || []).filter((b) => !isLeft(b));
  const saved = S.settings.macros || [];
  if (!targets.some((b) => b.id === x.button)) x.button = (targets.find((b) => /^(back|forward)$/i.test(b.value)) || targets.at(-1))?.id ?? null;
  const MODES = { once: L('Une fois', 'Once'), hold: L('Tant que j’appuie', 'While held'), toggle: L('Jusqu’au prochain clic', 'Until next click') };
  if (!m.macros.modes.includes(x.mode)) x.mode = 'once';
  const final = () => (x.fast ? x.steps.map((s) => ({ ...s, wait: Math.min(s.wait, 20) })) : x.steps);
  const send = async () => {
    const steps_ = final();
    const name = x.name.trim() || 'Macro';
    if (!(await mset('macro', { id: x.button, name, mode: x.mode, steps: steps_ }))) return;
    act('settings', { macros: [{ name, mode: x.mode, steps: steps_ }, ...saved.filter((s) => s.name !== name)].slice(0, 30) }, { quiet: true });
    toast(L(`Macro « ${name} » enregistrée dans la souris.`, `Macro “${name}” saved to the mouse.`));
  };
  return h('section', { class: 'panel form' }, title,
    h('p', { class: 'hint' }, L('Enregistre une suite de touches, puis mets-la sur un bouton. Elle reste dans la souris, même sans Aimant. Certains jeux en ligne interdisent les macros.', 'Record a sequence of keys, then put it on a button. It stays in the mouse, even without Aimant. Some online games forbid macros.')),
    h('div', { class: 'row wrap' },
      h('button', { type: 'button', class: x.rec ? 'danger' : 'main', 'data-fid': 'rec', onclick: (e) => { e.currentTarget.blur(); Object.assign(x, x.rec ? { rec: false } : { rec: true, steps: [], at: performance.now() }); render(); } }, x.rec ? L('Arrêter', 'Stop') : L('Enregistrer une suite', 'Record a sequence')),
      x.steps.length > 0 && !x.rec && btn(L('Effacer', 'Clear'), () => { x.steps = []; render(); }),
      saved.length > 0 && !x.rec && h('select', { 'aria-label': L('Mes macros', 'My macros'), 'data-fid': 'mymacros', onchange: (e) => { const s = saved[e.target.selectedIndex - 1]; if (s) Object.assign(x, { name: s.name, mode: s.mode, steps: s.steps.map((k) => ({ ...k })), fast: false }); render(); } }, h('option', {}, L('Mes macros…', 'My macros…')), saved.map((s) => h('option', {}, s.name)))),
    h('div', { class: `tape ${x.rec ? 'rec' : ''}`, 'data-scroll': 'tape' }, x.steps.length ? final().map((s, i) => h('span', { class: `step ${s.down ? 'down' : 'up'}` }, h('b', {}, `${s.down ? '↓' : '↑'} ${nameOf(s.key)}`), i < x.steps.length - 1 && h('small', {}, `${s.wait} ms`)))
      : h('span', { class: 'hint' }, x.rec ? L('Tape tes touches maintenant…', 'Type your keys now…') : L('Rien d’enregistré.', 'Nothing recorded.'))),
    x.steps.length > 0 && toggle(L('Raccourcir les pauses', 'Shorten pauses'), x.fast, (v) => { x.fast = v; render(); }, L('20 ms au plus entre deux étapes.', 'At most 20 ms between steps.')),
    h('div', { class: 'two' },
      h('label', { class: 'field' }, L('Nom', 'Name'), h('input', { type: 'text', maxlength: 15, value: x.name, placeholder: 'Macro', 'data-fid': 'mname', oninput: (e) => { x.name = e.target.value; } })),
      h('label', { class: 'field' }, L('Bouton', 'Button'), h('select', { 'data-fid': 'mbtn', onchange: (e) => { x.button = targets[e.target.selectedIndex].id; } }, targets.map((b) => h('option', { selected: b.id === x.button }, buttonName(b)))))),
    h('div', { class: 'field' }, L('Répétition', 'Repeat'), segmented(L('Répétition', 'Repeat'), m.macros.modes.map((k) => [k, MODES[k]]), x.mode, (v) => { x.mode = v; render(); })),
    h('div', {}, h('button', { type: 'button', class: 'main', disabled: x.rec || x.steps.length < 2 || !x.button, onclick: send }, L('Mettre sur ce bouton', 'Put on this button'))));
}

// ---- lumières -----------------------------------------------------------------

const MODE_FR = {
  Off: 'Éteint', Battery: 'Niveau de batterie', Static: 'Couleur fixe', Cycling: 'Cycle de couleurs', Wave: 'Vague', Spectrum: 'Spectre', Reactive: 'Réactif', 'Breathing random': 'Respiration au hasard', 'Breathing single': 'Respiration', 'Breathing dual': 'Respiration à deux couleurs', Neon: 'Néon', 'Cycling Flash': 'Flash en cycle', 'YOYO Ball': 'Yo-yo', 'Single Flash': 'Flash', 'Breathing Loop': 'Respiration en boucle', 'Static DPI': 'Couleur du DPI', 'Breathing DPI': 'Respiration, couleur du DPI', 'Single color flow': 'Flux d’une couleur', Marquee: 'Défilement', Ring: 'Anneau', Buffer: 'Tampon', Chase: 'Poursuite',
};

function mouseLightPage() {
  const m = S.mouse;
  const zones = m.light || [];
  if (!zones.length && !m.lamp && m.power.dongle === null) return h('div', { class: 'waiting' }, mouseArt(), h('h1', {}, L('Pas de lumière à régler', 'No lighting to set')), h('p', {}, L('Cette souris n’a pas de LED, ou Aimant ne sait pas les commander.', 'This mouse has no LEDs, or Aimant cannot control them.')));
  S.zone = Math.min(S.zone, Math.max(0, zones.length - 1));
  const z = zones[S.zone];
  const set = (patch) => mset('light', { zone: z.zone, patch });
  const swatches = (value, onpick, label) => h('div', { class: 'row wrap' }, h('input', { type: 'color', value: value || '#ffffff', 'aria-label': label, 'data-fid': `c:${label}`, onchange: (e) => onpick(e.target.value) }),
    SWATCHES.slice(0, 9).map((c) => h('button', { type: 'button', class: 'swatch', 'aria-label': toHex(c), 'aria-pressed': String(toHex(c) === value), style: { '--c': rgbCss(c) }, onclick: () => onpick(toHex(c)) })));
  const lamp = m.lamp;
  const LAMP = [L('Éteinte', 'Off'), L('Fixe', 'Steady'), L('Respiration', 'Breathing')];
  const index = (list, v) => Math.max(0, list.indexOf(v));
  return h('div', { class: 'page mlight' },
    z && h('nav', { class: 'panel list', role: 'radiogroup', 'aria-label': L('Effets', 'Effects'), 'data-scroll': 'meffects' }, z.modes.map((mode) => h('button', { type: 'button', class: 'item', role: 'radio', 'data-fid': `me:${mode}`, 'aria-checked': String(mode === z.mode), onclick: () => set({ mode }) }, L(MODE_FR[mode] || mode, mode)))),
    h('div', { class: 'main-col' },
      z && h('section', { class: 'panel form' }, h('h2', {}, zones.length > 1 ? L('Zone', 'Zone') : z.zone === 'Logo' ? 'Logo' : L('Éclairage', 'Lighting')),
        zones.length > 1 && h('div', { class: 'chips flat' }, zones.map((x, i) => h('button', { type: 'button', class: 'chip', 'aria-pressed': String(i === S.zone), 'data-fid': `z:${i}`, onclick: () => { S.zone = i; render(); } }, x.zone))),
        z.writeOnly && z.mode === null && h('p', { class: 'hint' }, L('Cette souris ne dit pas quel effet tourne. Choisis-en un.', 'This mouse does not report its current effect. Pick one.')),
        (z.colorModes.includes(z.mode) || z.dualModes.includes(z.mode)) && h('div', { class: 'colors' }, h('span', {}, L('Couleur', 'Color')), swatches(z.color, (color) => set({ color }), L('Couleur', 'Color'))),
        z.dualModes.includes(z.mode) && h('div', { class: 'colors' }, h('span', {}, L('Deuxième couleur', 'Second color')), swatches(z.color2, (color2) => set({ color2 }), L('Deuxième couleur', 'Second color'))),
        z.speeds.length > 1 && z.speedModes.includes(z.mode) && steps({ id: 'mspd', label: L('Vitesse', 'Speed'), value: index(z.speeds, z.speed), max: z.speeds.length - 1, text: (i) => `${i + 1} / ${z.speeds.length}`, oncommit: (i) => set({ speed: z.speeds[i] }) }),
        z.levels.length > 1 && z.mode !== 'Off' && (!z.levelModes || z.levelModes.includes(z.mode)) && steps({ id: 'mbri', label: L('Luminosité', 'Brightness'), value: index(z.levels, z.brightness), max: z.levels.length - 1, text: (i) => `${z.levels[i]} %`, oncommit: (i) => set({ brightness: z.levels[i] }) }),
        z.moving !== null && toggle(L('Éteindre pendant le mouvement', 'Turn off while moving'), z.moving, (moving) => set({ moving }), L('Économise la batterie.', 'Saves battery.'))),
      lamp && h('section', { class: 'panel form' }, h('h2', {}, L('Voyant de DPI', 'DPI light')),
        segmented(L('Voyant de DPI', 'DPI light'), lamp.modes.map((x) => [x, LAMP[x]]), lamp.mode, (mode) => mset('lamp', { mode })),
        lamp.mode > 0 && lamp.levels.length > 1 && lamp.levelModes.includes(lamp.mode) && steps({ id: 'lbri', label: L('Luminosité', 'Brightness'), value: index(lamp.levels, lamp.brightness), max: lamp.levels.length - 1, text: (i) => `${i + 1} / ${lamp.levels.length}`, oncommit: (i) => mset('lamp', { brightness: lamp.levels[i] }) }),
        lamp.mode === 2 && lamp.speeds.length > 1 && steps({ id: 'lspd', label: L('Vitesse', 'Speed'), value: index(lamp.speeds, lamp.speed), max: lamp.speeds.length - 1, text: (i) => `${i + 1} / ${lamp.speeds.length}`, oncommit: (i) => mset('lamp', { speed: lamp.speeds[i] }) }),
        lamp.mode > 0 && lamp.sleep && choice(L('S’éteint après', 'Turns off after'), lamp.sleep.value, lamp.sleep.options, seconds, (sleep) => mset('lamp', { sleep }))),
      m.power.dongle !== null && h('section', { class: 'panel form' }, h('h2', {}, L('Récepteur', 'Receiver')), toggle(L('LED du récepteur USB', 'USB receiver LED'), m.power.dongle, (v) => mset('dongle', v)))));
}

// ---- énergie --------------------------------------------------------------------

function powerPage() {
  const m = S.mouse;
  const p = m.power;
  const none = !p.sleep && !p.deep && !p.low && !p.modes && p.perf === null && p.hyper === null;
  const off = m.light?.some((z) => z.modes.includes('Off') && z.mode !== 'Off') || (m.lamp?.modes.includes(0) && m.lamp.mode !== 0) || p.dongle;
  return h('div', { class: 'page mpower' },
    h('section', { class: 'panel form' }, h('h2', {}, L('Batterie', 'Battery')),
      m.battery ? [battery(m.battery, true), h('p', { class: 'hint' }, m.battery.full ? L('Batterie pleine.', 'Battery full.') : m.battery.charging ? L('En charge.', 'Charging.') : L('Mise à jour toute seule. Tu la vois aussi en passant sur l’icône d’Aimant, près de l’horloge.', 'Updates by itself. You also see it by hovering Aimant’s icon near the clock.')), m.spare && h('p', { class: 'hint' }, `${L('Batterie de rechange', 'Spare battery')} : ${m.spare.percent} %`)]
        : h('p', { class: 'hint' }, m.wireless === false ? L('Souris filaire : pas de batterie, ou elle ne l’annonce pas par le câble.', 'Wired mouse: no battery, or it does not report it over the cable.') : L('Cette souris n’annonce pas sa batterie.', 'This mouse does not report its battery.'))),
    h('section', { class: 'panel form' }, h('h2', {}, L('Veille et économies', 'Sleep and savings')),
      none && !off && h('p', { class: 'hint' }, L('Cette souris n’a pas de réglage d’énergie accessible.', 'This mouse has no accessible power setting.')),
      p.sleep && choice(L('S’endort après', 'Sleeps after'), p.sleep.value, p.sleep.options, seconds, (v) => mset('sleep', v)),
      p.deep && choice(L('Veille profonde après', 'Deep sleep after'), p.deep.value, Array.from({ length: 60 }, (_, i) => i + 1), (v) => `${v} min`, (v) => mset('deep', v)),
      p.low && choice(L('Alerte de batterie faible à', 'Low battery alert at'), p.low.value, p.low.options, (v) => `${v} %`, (v) => mset('low', v)),
      p.modes && h('div', { class: 'field' }, L('Mode d’énergie', 'Power mode'), segmented(L('Mode d’énergie', 'Power mode'), p.modes.options.map((o) => [o, o]), p.modes.value, (v) => mset('powerMode', v))),
      p.perf !== null && toggle(L('Mode performance', 'Performance mode'), p.perf, (v) => mset('perf', v), L('Capteur toujours à fond. Vide la batterie plus vite.', 'Sensor always at full speed. Drains the battery faster.')),
      p.hyper !== null && toggle(L('Longue portée', 'Long range'), p.hyper, (v) => mset('hyper', v), L('Liaison plus solide, batterie plus courte.', 'Stronger link, shorter battery life.')),
      off && h('div', {}, btn(L('Éteindre toutes les LED', 'Turn all LEDs off'), ledsOff), h('small', { class: 'below' }, L('Économise la batterie. Tu les rallumes dans Lumières.', 'Saves battery. Turn them back on in Lighting.')))));
}

async function ledsOff() {
  const m = S.mouse;
  for (const z of m.light || []) if (z.modes.includes('Off') && z.mode !== 'Off') if (!(await mset('light', { zone: z.zone, patch: { mode: 'Off' } }))) return;
  if (m.lamp?.modes.includes(0) && m.lamp.mode !== 0) await mset('lamp', { mode: 0 });
  if (m.power.dongle) await mset('dongle', false);
}

/** Dans Réglages : la souris branchée, et le choix s'il y en a plusieurs. */
function mouseInfoPanel() {
  const m = S.mouse;
  if (!m) return null;
  const line = (a, b) => [h('dt', {}, a), h('dd', {}, b)];
  return h('section', { class: 'panel' }, h('h2', {}, L('Souris', 'Mouse')),
    m.others.length > 1 && h('label', { class: 'field' }, L('Souris à régler', 'Mouse to configure'), h('select', { 'data-fid': 'whichmouse', onchange: (e) => act('mouseChoose', m.others[e.target.selectedIndex].id) }, m.others.map((o) => h('option', { selected: o.id === m.id }, o.name)))),
    h('dl', {}, line(L('Modèle', 'Model'), m.name), m.firmware && line(L('Micrologiciel', 'Firmware'), m.firmware), m.wireless !== null && line(L('Connexion', 'Connection'), m.wireless ? L('sans fil', 'wireless') : L('câble', 'cable')), line('USB', m.id.toUpperCase())));
}
