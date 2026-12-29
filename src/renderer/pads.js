'use strict';
/* Pages de la manette. */
const PTABS = [['power', ['Batterie et veille', 'Battery and sleep']], ['trig', ['Gâchettes', 'Triggers']], ['edge', ['Profils Edge', 'Edge profiles']], ['settings', ['Réglages', 'Settings']]];
const PPAGES = { power: padPowerPage, trig: padTriggerPage, edge: padEdgePage };
const pset = (patch) => act('pad', patch);
const padCount = () => (S.pads?.pads.length || 0) + (S.pads?.xbox.length || 0);
const edgePad = () => S.pads?.pads.find((p) => p.edge);
const padTabs = () => PTABS.filter(([id]) => (id === 'edge' ? !!edgePad() : id === 'trig' ? S.pads?.pads.some((p) => p.ds5) : true));
const SYMBOL = { square: '□', cross: '✕', circle: '○' };
const LEVEL_NAMES = { empty: ['vide', 'empty'], low: ['faible', 'low'], medium: ['moyenne', 'medium'], full: ['pleine', 'full'] };

/** Une manette sans marque. `on` : les pièces à mettre en avant. */
function padArt(on = []) {
  const part = (id, tag, props) => h(`svg:${tag}`, { ...props, class: on.includes(id) ? 'part on' : 'part' });
  return h('svg:svg', { viewBox: '0 0 260 180', class: 'pad-art', 'aria-hidden': 'true' },
    part('l2', 'path', { d: 'M48 34c2-16 12-24 28-24 8 0 12 5 12 12v12z' }), part('r2', 'path', { d: 'M212 34c-2-16-12-24-28-24-8 0-12 5-12 12v12z' }),
    h('svg:path', { class: 'body', d: 'M74 30h112c26 0 40 10 47 34l19 66c6 23-3 40-20 40-14 0-23-9-32-25l-9-15H69l-9 15c-9 16-18 25-32 25-17 0-26-17-20-40l19-66c7-24 21-34 47-34z' }),
    part('pad', 'path', { d: 'M62 62h12v12h12v12H74v12H62V86H50V74h12z' }),
    ...[[192, 62], [212, 80], [192, 98], [172, 80]].map(([cx, cy]) => part('face', 'circle', { cx, cy, r: 8 })),
    h('svg:circle', { class: 'stick', cx: 98, cy: 116, r: 17 }), h('svg:circle', { class: 'stick', cx: 162, cy: 116, r: 17 }));
}

function padBattery(p, big) {
  if (p.battery) return battery(p.battery, big);
  return null;
}
const padState = (p) => (p.battery?.full ? L('Batterie pleine.', 'Battery full.') : p.battery?.charging ? L('En charge.', 'Charging.') : '');

function padCard(card) {
  const s = S.pads;
  const first = s?.pads[0];
  const x = s?.xbox[0];
  const more = padCount() - 1;
  const name = first ? first.name : x ? L('Manette Xbox', 'Xbox controller') : s?.locked ? s.locked : L('Aucune manette', 'No controller');
  const facts = first ? [padBattery(first), h('span', {}, first.bt ? 'Bluetooth' : 'USB'), more > 0 && h('span', {}, `+ ${more}`)]
    : x ? [x.wired ? h('span', {}, L('câble', 'cable')) : x.level && h('span', {}, `${L('Batterie', 'Battery')} ${pick(LEVEL_NAMES[x.level])}`), more > 0 && h('span', {}, `+ ${more}`)]
      : s?.locked ? L('Un autre logiciel la garde pour lui.', 'Another program is holding it.') : L('PlayStation ou Xbox, en USB ou sans fil.', 'PlayStation or Xbox, USB or wireless.');
  return card('pad', L('Manette', 'Controller'), padArt(), name, facts, !padCount());
}

function padWaiting() {
  const l = S.pads?.locked;
  return h('div', { class: 'waiting' }, padArt(), h('h1', {}, l ? L(`${l} : déjà prise`, `${l}: already in use`) : L('Branche ta manette', 'Connect your controller')),
    h('p', {}, l ? L('Un autre logiciel la garde pour lui, sûrement DS4Windows ou DSX. Ferme-le, ou décoche la manette dans Réglages si tu préfères l’utiliser.', 'Another program is holding it, most likely DS4Windows or DSX. Close it, or untick the controller in Settings if you would rather use that.')
      : L('DualSense, DualSense Edge, DualShock 4 ou Xbox, en USB ou en Bluetooth. Aimant l’ouvre en partage : Steam continue de marcher normalement.', 'DualSense, DualSense Edge, DualShock 4 or Xbox, over USB or Bluetooth. Aimant shares it: Steam keeps working as usual.')));
}

// ---- batterie et veille -------------------------------------------------------

function padPowerPage() {
  const s = S.pads;
  const o = s.options;
  const simple = s.pads.some((p) => p.bt && p.full === false);
  const sony = s.pads.length > 0;
  return h('div', { class: 'page mpower' },
    h('div', { class: 'main-col' },
      ...s.pads.map((p) => h('section', { class: 'panel form' }, h('div', { class: 'row between' }, h('div', {}, h('h2', {}, p.name), h('small', {}, p.bt ? 'Bluetooth' : L('Câble USB', 'USB cable'))),
        p.bt && btn(L('Éteindre', 'Turn off'), async () => { if (await act('padOff', p.key)) toast(L(`${p.name} éteinte.`, `${p.name} turned off.`)); }, { 'data-fid': `off:${p.key}` })),
      p.battery ? [padBattery(p, true), padState(p) && h('p', { class: 'hint' }, padState(p))]
        : h('p', { class: 'hint' }, p.bt && p.full === false ? L('En Bluetooth, la manette ne donne sa batterie que quand Steam ou un jeu PS5 l’utilise.', 'Over Bluetooth, the controller only reports its battery while Steam or a PS5-aware game uses it.') : L('Lecture de la batterie…', 'Reading the battery…')))),
      ...s.xbox.map((x) => h('section', { class: 'panel form' }, h('h2', {}, `${L('Manette Xbox', 'Xbox controller')} ${x.index + 1}`),
        h('p', {}, x.wired ? L('Branchée par câble.', 'Connected by cable.') : x.level ? [L('Batterie : ', 'Battery: '), h('b', {}, pick(LEVEL_NAMES[x.level]))] : L('Elle n’annonce pas sa batterie.', 'It does not report its battery.')),
        h('p', { class: 'hint' }, L('Windows ne donne que quatre niveaux, pas un pourcentage. Une manette Xbox s’éteint toute seule après 15 minutes.', 'Windows only gives four levels, not a percentage. Xbox controllers turn themselves off after 15 minutes.'))))),
    h('div', { class: 'main-col' },
      sony && h('section', { class: 'panel form' }, h('h2', {}, L('Extinction automatique', 'Automatic turn-off')),
        choice(L('Éteindre sans activité depuis', 'Turn off after no activity for'), o.off, [0, 5, 10, 15, 30, 60], (v) => (v ? `${v} min` : L('Jamais', 'Never')), (off) => pset({ off })),
        h('p', { class: 'hint' }, L('En Bluetooth seulement. Un bouton, une gâchette, un stick ou le pavé tactile compte comme une activité.', 'Bluetooth only. A button, trigger, stick or touchpad counts as activity.')),
        toggle(L('Éteindre quand le PC se met en veille', 'Turn off when the PC goes to sleep'), o.sleepOff, (sleepOff) => pset({ sleepOff }))),
      sony && h('section', { class: 'panel form' }, h('h2', {}, L('Batterie', 'Battery')),
        toggle(L('Prévenir à 15 %', 'Warn at 15%'), o.warn, (warn) => pset({ warn }), L('Une notification Windows, une seule fois.', 'One Windows notification, only once.')),
        (simple || o.full) && toggle(L('Voir la batterie en Bluetooth même sans Steam', 'Show the battery over Bluetooth even without Steam'), o.full, (full) => pset({ full }), L('Passe la manette en mode complet, comme le fait Steam. Un vieux jeu lancé sans Steam peut alors ne plus la voir jusqu’à ce que tu la reconnectes.', 'Switches the controller to full mode, as Steam does. An older game started without Steam may stop seeing it until you reconnect it.'))),
      h('section', { class: 'panel' }, h('h2', {}, 'Steam'), h('p', { class: 'hint' }, L('Aimant ne change ni les touches, ni les lumières, ni les vibrations de la manette, et ne crée pas de manette virtuelle. Steam garde la main sur tout ça.', 'Aimant does not change the controller’s buttons, lights or rumble, and creates no virtual controller. Steam stays in charge of all that.')))));
}

// ---- gâchettes ----------------------------------------------------------------

const liveBar = (side, marks = []) => h('div', { class: 'pull', 'data-pull': side, role: 'img', 'aria-label': L('Enfoncement en direct', 'Live travel') }, h('i'), marks.map((m) => h('u', { style: { left: `${m}%` } })), h('b', {}, '0 %'));
function onPadLive({ key, l2, r2 }) {
  if (S.section !== 'pad' || (S.pads?.pads.length > 1 && key !== S.pads.pads[0].key && key !== edgePad()?.key)) return;
  for (const el of document.querySelectorAll('.pull')) {
    const v = Math.round((el.dataset.pull === 'left' ? l2 : r2) / 2.55);
    el.style.setProperty('--v', `${v}%`);
    el.lastChild.textContent = `${v} %`;
  }
}

function padTriggerPage() {
  const o = S.pads.options;
  const side = (id, name) => {
    const t = o[id];
    const put = (patch) => pset({ [id]: { ...t, ...patch } });
    const lo = t.mode === 'click' ? 2 : 0;
    const hi = t.mode === 'click' ? 7 : 9;
    return h('section', { class: 'panel form' }, h('h2', {}, name), liveBar(id, t.mode === 'off' ? [] : [t.start * 10]),
      h('div', { class: 'field' }, L('Sensation', 'Feel'), segmented(name, [['off', L('Normale', 'Normal')], ['resist', L('Résistance', 'Resistance')], ['click', L('Cran', 'Click')]], t.mode, (mode) => put({ mode }))),
      h('p', { class: 'hint' }, { off: L('La gâchette reste libre, comme d’origine.', 'The trigger moves freely, as it does by default.'), resist: L('Elle durcit à partir d’un point. Avec un départ tôt et une force à 8, elle s’arrête presque tout de suite.', 'It gets stiffer from a given point. With an early start and force 8, it stops almost at once.'), click: L('Elle bloque puis cède, comme la détente d’une arme.', 'It blocks and then gives way, like a gun trigger.') }[t.mode]),
      t.mode !== 'off' && steps({ id: `ts${id}`, label: L('Où ça commence', 'Where it starts'), value: t.start - lo, max: hi - lo, text: (x) => `${(x + lo) * 10} %`, oncommit: (x) => put({ start: x + lo }) }),
      t.mode !== 'off' && steps({ id: `tf${id}`, label: L('Force', 'Force'), value: t.force - 1, max: 7, text: (x) => `${x + 1} / 8`, oncommit: (x) => put({ force: x + 1 }) }));
  };
  const same = JSON.stringify(o.left) === JSON.stringify(o.right);
  return h('div', { class: 'page ptrig' },
    side('left', 'L2'), side('right', 'R2'),
    h('section', { class: 'panel form' }, h('h2', {}, L('Les deux', 'Both')),
      h('div', { class: 'row wrap' }, btn(L('Copier L2 vers R2', 'Copy L2 to R2'), () => pset({ right: o.left }), { disabled: same }), btn(L('Tout remettre d’origine', 'Reset everything'), () => pset({ left: { mode: 'off' }, right: { mode: 'off' }, soften: 0 }))),
      steps({ id: 'soften', label: L('Puissance des vibrations et des gâchettes', 'Rumble and trigger strength'), value: 7 - o.soften, max: 7, text: (x) => `${Math.round((x + 1) * 12.5)} %`, oncommit: (x) => pset({ soften: 7 - x }) })),
    h('section', { class: 'panel' }, h('h2', {}, L('Bon à savoir', 'Good to know')),
      h('p', { class: 'hint' }, L('Un jeu qui gère lui-même les gâchettes reprend la main. En Bluetooth, tes réglages reviennent quand Steam ou un jeu PS5 prend la manette, ou quand tu en changes un ici.', 'A game that drives the triggers itself takes over. Over Bluetooth, your settings come back when Steam or a PS5-aware game picks up the controller, or when you change one here.')),
      h('p', { class: 'hint gap' }, edgePad() ? L('Pour la course (tirer plus vite), va dans « Profils Edge ».', 'For the travel range (firing sooner), go to “Edge profiles”.') : L('La DualSense normale n’a pas de réglage de course en mémoire : pour tirer plus tôt, règle le point de déclenchement dans Steam Input. La DualSense Edge, elle, l’enregistre.', 'The regular DualSense cannot store a travel range: to fire sooner, set the trigger threshold in Steam Input. The DualSense Edge can store it.'))));
}

// ---- profils de l'Edge --------------------------------------------------------

const STICK_TYPES = [['Par défaut', 'Default'], ['Rapide', 'Quick'], ['Précis', 'Precise'], ['Stable', 'Steady'], ['Digital', 'Digital'], ['Dynamique', 'Dynamic']];
const pct = (v) => Math.round(v / 2.55);

function padEdgePage() {
  const p = edgePad();
  if (!p.edge.usb) return h('div', { class: 'waiting' }, padArt(), h('h1', {}, L('Branche l’Edge en USB', 'Plug the Edge in over USB')), h('p', {}, L('Ses profils ne se lisent et ne s’écrivent que par le câble. Ils restent ensuite dans la manette, même en Bluetooth et sur PS5.', 'Its profiles can only be read and written over the cable. They then stay in the controller, even over Bluetooth and on a PS5.')));
  if (!p.edge.slots) return h('div', { class: 'waiting' }, padArt(), h('h1', {}, p.edge.error ? L('Profils illisibles', 'Profiles unreadable') : L('Lecture des profils…', 'Reading the profiles…')), p.edge.error && h('p', {}, L('Débranche puis rebranche la manette.', 'Unplug the controller and plug it back in.')));
  const e = S.edge;
  const stored = p.edge.slots[e.slot];
  if (!e.draft) e.draft = structuredClone(stored);
  const d = e.draft;
  const dirty = JSON.stringify([d.name, d.l2, d.r2, d.left, d.right]) !== JSON.stringify([stored.name, stored.l2, stored.r2, stored.left, stored.right]);
  const change = (patch) => { Object.assign(d, patch); render(); };
  const travel = (id, name) => h('div', { class: 'form' }, h('h3', {}, name),
    liveBar(id === 'l2' ? 'left' : 'right'),
    steps({ id: `${id}a`, label: L('Commence à', 'Starts at'), value: pct(d[id][0]), max: 80, text: (x) => `${x} %`, oncommit: (x) => change({ [id]: [Math.round(x * 2.55), Math.max(d[id][1], Math.min(255, Math.round((x + 15) * 2.55)))] }) }),
    steps({ id: `${id}b`, label: L('À fond dès', 'Full pull at'), value: pct(d[id][1]) - 15, max: 85, text: (x) => `${x + 15} %`, oncommit: (x) => change({ [id]: [Math.min(d[id][0], Math.round(x * 2.55)), Math.round((x + 15) * 2.55)] }) }));
  const stick = (id, name) => {
    const s = d[id];
    return h('div', { class: 'form' }, h('h3', {}, name),
      h('label', { class: 'field' }, L('Sensibilité', 'Sensitivity'), h('select', { 'data-fid': `st:${id}`, onchange: (ev) => change({ [id]: { type: +ev.target.value, level: 5 } }) }, s.type === null && h('option', { selected: true, disabled: true }, L('Personnalisée', 'Custom')), STICK_TYPES.map((t, i) => h('option', { value: i, selected: s.type === i }, pick(t))))),
      s.type !== null && s.type !== 0 && (s.level === null ? h('p', { class: 'hint' }, L('Intensité réglée sur PS5, gardée telle quelle.', 'Intensity set on a PS5, kept as is.'))
        : steps({ id: `sl${id}`, label: L('Intensité', 'Intensity'), value: s.level, max: 10, text: (x) => (x - 5 > 0 ? `+${x - 5}` : `${x - 5}`), oncommit: (level) => change({ [id]: { ...s, level } }) })));
  };
  const save = async () => {
    const patch = {};
    for (const k of ['name', 'l2', 'r2', 'left', 'right']) if (JSON.stringify(d[k]) !== JSON.stringify(stored[k])) patch[k] = d[k];
    e.busy = true; render();
    const ok = await act('padSlot', { key: p.key, slot: e.slot, patch });
    e.busy = false; e.draft = null; render();
    if (ok) toast(L(`Profil enregistré dans la manette. Pour l’activer : Fn + ${SYMBOL[e.slot]}`, `Profile saved in the controller. To use it: Fn + ${SYMBOL[e.slot]}`));
  };
  const back = async () => {
    if (!(await confirmBox(L('Revenir au profil d’origine ?', 'Go back to the original profile?'), L('Ce profil redevient comme la première fois qu’Aimant a lu la manette.', 'This profile goes back to how it was the first time Aimant read the controller.'), L('Remettre d’origine', 'Restore it')))) return;
    e.busy = true; render();
    const ok = await act('padRestore', { key: p.key, slot: e.slot });
    e.busy = false; e.draft = null; render();
    if (ok) toast(L('Profil d’origine remis.', 'Original profile restored.'));
  };
  return h('div', { class: 'page pedge' },
    h('div', { class: 'panel list', role: 'radiogroup', 'aria-label': L('Profils de la manette', 'Controller profiles') },
      Object.entries(p.edge.slots).map(([id, s]) => h('button', { type: 'button', class: 'item eslot', role: 'radio', 'aria-checked': String(id === e.slot), 'data-fid': `slot:${id}`, onclick: () => { e.slot = id; e.draft = null; render(); } }, h('b', {}, SYMBOL[id]), h('span', {}, s.empty ? L('Vide', 'Empty') : s.name || L('Sans nom', 'Unnamed')))),
      h('p', { class: 'hint pad' }, L('Fn + △ garde les réglages d’origine de Sony : il ne se modifie pas.', 'Fn + △ keeps Sony’s original settings: it cannot be edited.'))),
    h('section', { class: 'panel controls' },
      h('div', { class: 'row between' },
        h('label', { class: 'field grow' }, `${L('Nom du profil', 'Profile name')} (Fn + ${SYMBOL[e.slot]})`, h('input', { type: 'text', maxlength: 40, value: d.name, placeholder: 'Aimant', 'data-fid': 'edgename', onchange: (ev) => change({ name: ev.target.value.trim() }) })),
        h('div', { class: 'row' }, stored.changed && btn(L('Remettre d’origine', 'Restore original'), back, { disabled: e.busy }),
          h('button', { type: 'button', class: 'main', 'data-fid': 'edgesave', disabled: e.busy || (!dirty && !stored.empty), onclick: save }, e.busy ? L('Écriture…', 'Writing…') : L('Enregistrer dans la manette', 'Save to controller')))),
      h('div', {}, h('h2', {}, L('Course des gâchettes', 'Trigger travel')), h('p', { class: 'hint' }, L('Baisse « À fond dès » pour tirer plus vite : la manette compte la gâchette comme enfoncée à fond dès ce point.', 'Lower “Full pull at” to fire sooner: the controller counts the trigger as fully pulled from that point.'))),
      h('div', { class: 'two' }, travel('l2', 'L2'), travel('r2', 'R2')),
      h('div', {}, h('h2', {}, 'Sticks')),
      h('div', { class: 'two' }, stick('left', L('Stick gauche', 'Left stick')), stick('right', L('Stick droit', 'Right stick'))),
      h('p', { class: 'hint' }, L('Le reste du profil (touches, palettes, zones mortes) est gardé tel quel. Les barres montrent la gâchette avec le profil actif en ce moment.', 'The rest of the profile (buttons, paddles, dead zones) is kept as is. The bars show the trigger with the profile that is active right now.'))));
}
