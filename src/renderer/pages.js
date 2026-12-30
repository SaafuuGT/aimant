'use strict';
/* Les cinq pages. Chacune renvoie un élément ; les réglages partent au clavier dès qu'on lâche. */

let section = null; // coupe du switch affichée

/* ---- Pression ----------------------------------------------------------- */

const PRESETS = [
  { name: ['Très rapide', 'Very fast'], patch: { mode: 'rapid', act: 500, rtPress: 150, rtRelease: 150 } },
  { name: ['Jeu équilibré', 'Balanced gaming'], patch: { mode: 'rapid', act: 1200, rtPress: 300, rtRelease: 300 } },
  { name: ['Écriture', 'Typing'], patch: { mode: 'single', act: 2000 } },
];

function shownTouch() {
  const first = S.sel.size ? keyOf([...S.sel][0]) : null;
  const mode = first ? first.mode : 'global';
  const g = S.kb.global;
  return {
    mode: first ? mode : 'global', act: mode === 'global' ? g.act : first.act, rapid: mode === 'rapid',
    rtPress: first?.rtPress || 300, rtRelease: first?.rtRelease || 300,
    deadPress: first ? first.deadPress ?? 0 : g.deadPress, deadRelease: first ? first.deadRelease ?? 0 : g.deadRelease,
  };
}

function touchPage() {
  if (S.calib) return calibPage();
  const { min, max, step } = S.kb.range;
  const lo = Math.max(min, step, 100);
  const v = shownTouch();
  const codes = [...S.sel];
  const many = codes.length;
  const mixed = many > 1 && new Set(codes.map((c) => { const k = keyOf(c); return `${k.mode}/${k.mode === 'global' ? '' : k.act}/${k.mode === 'rapid' ? `${k.rtPress}/${k.rtRelease}` : ''}`; })).size > 1;
  const all = S.kb.keys.map((k) => k.code);
  const write = (patch) => act('travel', { codes, patch });
  // Sans sélection, choisir un mode l'applique à tout le clavier.
  const setMode = (mode) => { if (!many) { S.sel = new Set(all); return act('travel', { codes: all, patch: { mode } }); } return write({ mode }); };

  section = new Section({
    max,
    onmove: (x) => document.querySelector('[data-row="act"]')?.show(x),
    onset: (x) => setAct(x),
  });
  const setAct = (x) => {
    if (!many) return act('global', { act: x });
    return write(v.mode === 'global' ? { mode: 'single', act: x } : { act: x });
  };
  section.set(v);
  section.push(0);

  const select = (list) => { S.sel = new Set(list.filter((c) => keyOf(c))); render(); };
  const moveName = GROUPS.move.map((c) => nameOf(c)).join('');

  const kb = board({
    mode: 'select',
    cap: (k) => {
      const own = k.mode !== 'global';
      return {
        ...engraved(k.code), selected: S.sel.has(k.code), tl: undefined,
        bl: own ? mm(k.act) : null, br: k.mode === 'rapid' ? 'RT' : null,
        title: k.mode === 'global' ? `${L('Réglage global', 'Global setting')}, ${mm(S.kb.global.act)} mm`
          : `${mm(k.act)} mm${k.mode === 'rapid' ? `, Rapid Trigger ${mm(k.rtPress)} / ${mm(k.rtRelease)} mm` : ''}`,
      };
    },
    onpick: (c) => { if (S.sel.has(c)) S.sel.delete(c); else { S.sel.add(c); S.focus = c; } render(); },
    onbox: (list, add) => select(add ? [...S.sel, ...list] : list),
  });

  const sel = many === 0 ? L('Toutes les touches sans réglage propre', 'Every key without its own setting')
    : many === 1 ? `${L('Touche', 'Key')} ${nameOf(codes[0])}` : `${many} ${L('touches choisies', 'keys selected')}`;

  const settings = h('section', { class: 'panel controls' },
    h('div', { class: 'row between' },
      h('div', {}, h('h2', {}, sel), h('p', { class: 'hint' }, mixed
        ? L('Leurs réglages sont différents : la première touche choisie est affichée.', 'Their settings differ: the first selected key is shown.')
        : many ? L('Les changements ne touchent que cette sélection.', 'Changes only affect this selection.')
          : L('Choisis des touches sur le clavier pour les régler à part. Rapid Trigger sans sélection s’applique à toutes.', 'Select keys on the keyboard to tune them separately. Rapid Trigger with no selection applies to all of them.'))),
      segmented(L('Mode', 'Mode'), [['global', L('Global', 'Global')], ['single', L('Point fixe', 'Fixed point')], ['rapid', 'Rapid Trigger']].filter(([id]) => (id !== 'global' || !caps().noGlobal) && (id !== 'rapid' || !caps().noRapid)), mixed || (caps().noGlobal && !many) ? null : v.mode, setMode)),
    h('div', { class: 'sliders' },
      distance({
        id: 'act', tone: 'north', label: v.rapid ? L('Premier déclenchement', 'First actuation') : L('Point de déclenchement', 'Actuation point'), value: v.act, min: lo, max, step,
        help: v.mode === 'global' && many ? L('Le modifier donne un réglage propre à la sélection.', 'Changing it gives the selection its own setting.') : L('Profondeur à laquelle la touche s’active. Plus c’est court, plus c’est sensible.', 'Depth at which the key registers. Shorter is more sensitive.'),
        oninput: (x) => section.set({ act: x }), oncommit: setAct,
      }),
      v.rapid && caps().oneRt ? distance({ id: 'rt', tone: 'south', label: 'Rapid Trigger', value: v.rtRelease, min: step, max: caps().oneRt, step, help: L('Mouvement nécessaire pour relâcher la touche, puis pour la réactiver.', 'Movement needed to release the key, then to fire it again.'), oninput: (x) => section.set({ rtPress: x, rtRelease: x }), oncommit: (x) => write({ rtRelease: x }) }) : null,
      v.rapid && !caps().oneRt && distance({ id: 'rtp', tone: 'north', label: L('Réactivation en appuyant', 'Re-press distance'), value: v.rtPress, min: step, max: 2000, step, help: L('Descente nécessaire pour réactiver la touche.', 'Downward movement that fires the key again.'), oninput: (x) => section.set({ rtPress: x }), oncommit: (x) => write({ rtPress: x }) }),
      v.rapid && !caps().oneRt && distance({ id: 'rtr', tone: 'south', label: L('Relâchement en remontant', 'Release distance'), value: v.rtRelease, min: step, max: 2000, step, help: L('Remontée nécessaire pour la relâcher. Sous 0,10 mm, des doubles frappes sont possibles.', 'Upward movement that releases it. Below 0.10 mm, double presses can happen.'), oninput: (x) => section.set({ rtRelease: x }), oncommit: (x) => write({ rtRelease: x }) }),
      many && !caps().noDeadTop ? distance({ id: 'dp', label: L('Zone morte en haut', 'Top dead zone'), value: v.deadPress, min: 0, max: 1000, step, help: L('Évite les activations quand le doigt frôle la touche.', 'Avoids presses when a finger brushes the key.'), oninput: (x) => section.set({ deadPress: x }), oncommit: (x) => write({ deadPress: x }) }) : null,
      many && !caps().noDeadBottom ? distance({ id: 'dr', label: L('Zone morte en bas', 'Bottom dead zone'), value: v.deadRelease, min: 0, max: 1000, step, help: L('Ignore les petits rebonds quand la touche est au fond.', 'Ignores small bounces when the key is bottomed out.'), oninput: (x) => section.set({ deadRelease: x }), oncommit: (x) => write({ deadRelease: x }) }) : null),
    h('div', { class: 'row presets' }, h('span', { class: 'hint' }, many ? L('Appliquer à la sélection', 'Apply to selection') : L('Appliquer à tout le clavier', 'Apply to the whole keyboard')),
      PRESETS.filter((p) => !caps().noRapid || p.patch.mode !== 'rapid').map((p) => btn(pick(p.name), () => act('travel', { codes: many ? codes : all, patch: p.patch }).then((ok) => ok && toast(`${pick(p.name)} : ${many || all.length} ${L('touches réglées', 'keys set')}`))))));

  return h('div', { class: 'page touch' },
    h('div', { class: 'main-col' },
      h('div', { class: 'row tools' },
        btn(L('Tout', 'All'), () => select(all)), btn(moveName, () => select(GROUPS.move)), btn(L('Lettres', 'Letters'), () => select(GROUPS.letters)), btn(L('Chiffres', 'Digits'), () => select(GROUPS.digits)),
        btn(L('Aucune', 'None'), () => select([]), { disabled: !many }),
        h('span', { class: 'grow' }),
        !caps().noCalibrate && btn(L('Calibrer', 'Calibrate'), async () => { if (await act('calibrate', true)) { S.calib = {}; render(); } })),
      kb, settings),
    h('aside', { class: 'panel gauge' },
      h('h2', {}, caps().noLive ? L('Déclenchement en direct', 'Live actuation') : L('Enfoncement en direct', 'Live travel')),
      section.el,
      h('p', { class: 'readout' }, h('b', { id: 'live-key' }, nameOf(S.focus)), h('span', { id: 'live-mm' }, caps().noLive ? pressText(false) : `${mm(0)} mm`)),
      h('p', { class: 'hint' }, caps().noLive ? L('Appuie sur une touche : elle s’allume tant qu’elle est active. Ce clavier n’envoie pas la profondeur exacte, donc pas de millimètres. La trace monte et descend au moment du déclenchement et du relâchement.', 'Press a key: it lights up while it is active. This keyboard does not send the exact depth, so no millimeters here. The trace steps when the key fires and when it releases.') : L('Appuie sur une touche pour voir sa course. La ligne rouge se fait glisser. La trace est rouge quand la touche est active, calculée d’après tes réglages.', 'Press a key to see its travel. Drag the red line. The trace is red while the key is active, computed from your settings.'))));
}

function calibPage() {
  section = null;
  const done = Object.values(S.calib).filter((d) => d > 2500).length;
  return h('div', { class: 'page touch' }, h('div', { class: 'main-col' },
    h('div', { class: 'row between' }, h('div', {}, h('h2', {}, L('Calibrage', 'Calibration')), h('p', { class: 'hint', id: 'calib-count' }, calibText(done))),
      h('button', { type: 'button', class: 'main', onclick: async () => { await act('calibrate', false); S.calib = null; render(); } }, L('Terminer le calibrage', 'Finish calibration'))),
    board({ mode: 'pick', cap: (k) => ({ ...engraved(k.code), selected: S.calib[k.code] > 2500 }), onpick: () => {} }),
    h('p', { class: 'hint wide' }, L('Enfonce chaque touche jusqu’au fond, normalement, puis relâche-la. Une touche terminée passe en bleu.', 'Press each key all the way down with normal force, then let go. Finished keys turn blue.'))));
}
const calibText = (n) => `${n} / ${S.kb.keys.length} ${L('touches enfoncées à fond', 'keys fully pressed')}`;

/** Course en direct : on modifie seulement ce qui bouge, sans tout redessiner. */
function onLive(t) {
  S.live = t;
  if (S.tab !== 'touch' || !S.kb) return;
  let best = S.focus;
  let depth = 0;
  for (const el of document.querySelectorAll('.board .key')) {
    const d = t[el.dataset.code] || 0;
    const p = Math.min(100, (d / S.kb.range.max) * 100);
    if (el.dataset.p !== p.toFixed(0)) { el.dataset.p = p.toFixed(0); el.style.setProperty('--d', `${p}%`); }
    if (d > depth) { depth = d; best = +el.dataset.code; }
    if (S.calib && d > (S.calib[el.dataset.code] || 0)) {
      S.calib[el.dataset.code] = d;
      if (d > 2500 && !el.classList.contains('on')) { el.classList.add('on'); document.getElementById('calib-count').textContent = calibText(document.querySelectorAll('.board .key.on').length); }
    }
  }
  if (!section) return;
  // On suit une touche jusqu'à ce qu'elle remonte, pour une trace lisible.
  const held = t[S.focus] || 0;
  if (held < 100 && best !== S.focus && depth > 300 && !S.sel.size) { S.focus = best; section.trace = []; const k = keyOf(best); section.set({ act: k.mode === 'global' ? S.kb.global.act : k.act, rapid: k.mode === 'rapid', rtPress: k.rtPress, rtRelease: k.rtRelease }); }
  if (S.sel.size && !S.sel.has(S.focus)) S.focus = [...S.sel][0];
  if (S.sel.size && held < 100) { const b = [...S.sel].reduce((a, c) => ((t[c] || 0) > (t[a] || 0) ? c : a), S.focus); if ((t[b] || 0) > 300) S.focus = b; }
  section.push(t[S.focus] || 0);
  document.getElementById('live-key').textContent = nameOf(S.focus);
  document.getElementById('live-mm').textContent = `${mm(t[S.focus] || 0)} mm`;
}

/**
 * Claviers qui n'envoient pas la profondeur : on montre ce que Windows reçoit,
 * c'est-à-dire l'instant où la touche s'active et celui où elle se relâche.
 */
const pressed = new Set();
const pressText = (on) => (on ? L('active', 'active') : L('relâchée', 'released'));
let pressTimer = null;
let pressAt = 0;
const pressView = () => S.section === 'kb' && S.tab === 'touch' && !!S.kb && !!caps().noLive;

function showPressed() {
  if (!pressView() || !section) return;
  for (const el of document.querySelectorAll('.board .key')) el.classList.toggle('down', pressed.has(+el.dataset.code));
  const on = pressed.has(S.focus);
  section.signal(on);
  document.getElementById('live-key').textContent = nameOf(S.focus);
  document.getElementById('live-mm').textContent = pressText(on);
}
function pressEvent(e) {
  if (!pressView()) return;
  const usage = USAGE[e.code];
  const key = usage && !e.repeat && (S.kb.keys.find((k) => k.raw?.[0] === usage) || keyOf(usage));
  if (!key) return;
  const down = e.type === 'keydown';
  // AltGr arrive de Windows comme Ctrl gauche + Alt droit : ce Ctrl n'a pas été touché.
  if (down && usage === 230 && e.getModifierState?.('AltGraph')) pressed.delete((S.kb.keys.find((k) => k.raw?.[0] === 224) || {}).code ?? 224);
  if (down) pressed.add(key.code); else pressed.delete(key.code);
  if (down && key.code !== S.focus && (!S.sel.size || S.sel.has(key.code))) {
    S.focus = key.code;
    section.trace = [];
    section.set({ act: key.mode === 'global' ? S.kb.global.act : key.act, rapid: key.mode === 'rapid', rtPress: key.rtPress, rtRelease: key.rtRelease });
  }
  pressAt = performance.now();
  showPressed();
  // La trace défile encore un peu après la dernière frappe, puis tout s'arrête.
  pressTimer ||= setInterval(() => {
    if (!pressView() || (!pressed.size && performance.now() - pressAt > 3400)) { clearInterval(pressTimer); pressTimer = null; }
    showPressed();
  }, 33);
}
window.addEventListener('keydown', pressEvent, true);
window.addEventListener('keyup', pressEvent, true);
window.addEventListener('blur', () => { pressed.clear(); showPressed(); });

/* ---- Éclairage ---------------------------------------------------------- */

const SWATCHES = ['#ff2a1f', '#ff8a00', '#ffd500', '#37e03b', '#00d5d5', '#1f6bff', '#8a3cff', '#ff3fae', '#ffffff', '#000000'].map(fromHex);

function lightPage() {
  const l = S.kb.light;
  const set = (patch) => act('light', patch);
  const custom = l.on && l.mode === 21;
  const fixedMode = caps().fixedMode ?? 0;
  const fixed = l.on && l.mode === fixedMode;
  const places = layoutOf(S.kb.keys);
  // Certains effets suivent aussi une couleur choisie.
  const tinted = fixed || (l.on && !!caps().colored?.includes(l.mode));
  const color = tinted ? l.colors[l.index] : S.color;
  const setColor = (c) => {
    if (tinted) set({ colors: l.colors.map((x, i) => (i === l.index ? c : x)) });
    else { S.color = c; render(); }
  };
  const width = Math.max(...places.map((p) => p.x + p.w));
  const height = Math.max(...places.map((p) => p.y + p.h));
  const gradient = (dir) => places.map((p) => {
    const f = dir === 'h' ? (p.x + p.w / 2) / width : (p.y + p.h / 2) / height;
    return [p.code, S.color.map((a, i) => Math.round(a + (S.color2[i] - a) * f))];
  });
  const rainbow = () => places.map((p) => [p.code, hsv(((p.x + p.w / 2) / width) * 300)]);
  const entry = (id, name) => h('button', { type: 'button', class: 'item', role: 'radio', 'data-fid': `e:${id}`, 'aria-checked': String(id === 'off' ? !l.on : l.on && l.mode === id), onclick: () => set(id === 'off' ? { on: false } : { on: true, mode: id }) }, name);

  const kb = board({
    mode: custom ? 'paint' : 'pick',
    cap: (k) => ({ ...engraved(k.code), color: custom ? k.rgb : fixed ? l.colors[l.index] : null }),
    onpick: () => {},
    onpaint: (c, root) => {
      const el = root.querySelector(`[data-code="${c}"]`);
      if (S.tool === 'pick') { S.color = keyOf(c).rgb; S.tool = 'paint'; S.picked = true; return; }
      el.style.setProperty('--lit', rgbCss(S.color));
    },
    onpaintend: (codes) => { if (S.picked) { S.picked = false; render(); return; } if (codes.length) act('paint', codes.map((c) => [c, S.color])); },
  });

  const colorPanel = (custom || tinted) && h('div', { class: 'colors' },
    h('h2', {}, fixed ? L('Couleur du clavier', 'Keyboard color') : tinted ? L('Couleur de l’effet', 'Effect color') : L('Pinceau', 'Brush')),
    h('div', { class: 'row' },
      h('input', { type: 'color', value: toHex(color), 'aria-label': L('Couleur', 'Color'), 'data-fid': 'color', onchange: (e) => setColor(fromHex(e.target.value)) }),
      SWATCHES.map((c) => h('button', { type: 'button', class: 'swatch', 'aria-label': toHex(c), title: toHex(c), 'aria-pressed': String(toHex(c) === toHex(color)), style: { '--c': rgbCss(c) }, onclick: () => setColor(c) }))),
    custom && h('div', { class: 'row wrap' },
      btn(L('Tout remplir', 'Fill all'), () => act('paint', S.kb.keys.map((k) => [k.code, S.color]))),
      btn(L('Prendre une couleur du clavier', 'Pick a color from the board'), () => { S.tool = 'pick'; toast(L('Clique la touche dont tu veux la couleur.', 'Click the key whose color you want.')); }),
      btn(L('Arc-en-ciel', 'Rainbow'), () => act('paint', rainbow()))),
    custom && h('div', { class: 'row wrap' },
      h('span', { class: 'hint' }, L('Dégradé vers', 'Gradient to')),
      h('input', { type: 'color', value: toHex(S.color2), 'aria-label': L('Deuxième couleur', 'Second color'), onchange: (e) => { S.color2 = fromHex(e.target.value); render(); } }),
      btn(L('Horizontal', 'Horizontal'), () => act('paint', gradient('h'))), btn(L('Vertical', 'Vertical'), () => act('paint', gradient('v')))));

  return h('div', { class: 'page light' },
    h('nav', { class: 'panel list', role: 'radiogroup', 'aria-label': L('Effets', 'Effects'), 'data-scroll': 'effects' },
      entry('off', L('Éteint', 'Off')), caps().effects
        ? caps().effects.map(([id, fr, en]) => entry(id, L(fr, en)))
        : [entry(0, pick(EFFECTS[0])), entry(21, pick(EFFECTS[21])), h('hr'), range(1, 20).map((i) => entry(i, pick(EFFECTS[i])))]),
    h('div', { class: 'main-col' }, kb,
      h('p', { class: 'hint center' }, custom ? L('Clique ou glisse sur les touches pour les peindre.', 'Click or drag across keys to paint them.')
        : !l.on ? L('L’éclairage est éteint.', 'Lighting is off.') : fixed ? L('Toutes les touches ont la même couleur.', 'Every key has the same color.')
          : L('Cet effet tourne dans le clavier : regarde-le directement sur tes touches.', 'This effect runs inside the keyboard: watch it on your keys.')),
      h('section', { class: 'panel controls light-controls' },
        colorPanel,
        h('div', { class: 'sliders' },
          steps({ id: 'bri', label: L('Luminosité', 'Brightness'), value: l.brightness, max: caps().brightMax ?? 4, text: (x) => `${Math.round((x * 100) / (caps().brightMax ?? 4))} %`, oncommit: (x) => set({ brightness: x }) }),
          !fixed && !custom && l.on && steps({ id: 'spd', label: L('Vitesse', 'Speed'), value: l.speed, max: caps().speedMax ?? 4, text: (x) => `${x + 1} / ${(caps().speedMax ?? 4) + 1}`, oncommit: (x) => set({ speed: x }) }),
          !caps().noSleep && toggle(L('Ne jamais s’éteindre', 'Never turn off'), S.settings.neverSleep, (x) => act('neverSleep', x), L('Sur tous tes profils.', 'On all your profiles.')),
          !caps().noSleep && !S.settings.neverSleep && steps({ id: 'slp', label: L('Extinction après', 'Turn off after'), value: Math.min(l.sleep, 60), max: 60, text: (x) => (x ? `${x} min` : L('jamais', 'never')), oncommit: (x) => set({ sleep: x }) }),
          !caps().noReverse && !fixed && !custom && l.on && toggle(L('Inverser le sens', 'Reverse direction'), !l.forward, (x) => set({ forward: !x }))))));
}
function hsv(hue) {
  const f = (n) => { const k = (n + hue / 60) % 6; return Math.round(255 * (1 - Math.max(0, Math.min(k, 4 - k, 1)))); };
  return [f(5), f(3), f(1)];
}

/* ---- Touches ------------------------------------------------------------ */

const KINDS = {
  simple: { name: ['Une touche ou une action', 'A key or an action'] },
  socd: { name: ['Deux touches opposées (SOCD)', 'Opposite keys (SOCD)'], badge: 'SOCD', help: ['Relie deux touches comme gauche et droite : une seule compte à la fois.', 'Links two keys such as left and right: only one counts at a time.'] },
  mt: { name: ['Appui court / appui long', 'Tap / hold'], badge: '2x', help: ['Une action en appuyant brièvement, une autre en maintenant.', 'One action on a tap, another when held.'] },
  tgl: { name: ['Bascule', 'Toggle'], badge: 'ON', help: ['Un appui court garde la touche enfoncée, un deuxième la relâche.', 'A tap keeps the key held, a second tap releases it.'] },
  dks: { name: ['Plusieurs actions selon la profondeur (DKS)', 'Several actions by depth (DKS)'], badge: 'DKS', help: ['Jusqu’à quatre actions, à deux profondeurs, à la descente et à la remontée.', 'Up to four actions, at two depths, on the way down and up.'] },
  end: { name: ['Action au relâchement', 'Action on release'], badge: '↑', help: ['Envoie une autre touche quand tu relâches celle-ci.', 'Sends another key when you let go of this one.'] },
};
const DOTS = [1, 2, 4, 24, 32, 64, 128];

const freshAdv = (type, code) => {
  const own = keyOf(code).layers[0];
  return {
    simple: null, socd: { type, keys: [code, 0], mode: 0 }, mt: { type, hold: 0, tap: own, delay: 200 }, tgl: { type, key: own, delay: 200 },
    dks: { type, keys: [own, 0, 0, 0], marks: [0, 0, 0, 0], travel: [1000, 3000] }, end: { type, key: 0 },
  }[type];
};
const advReady = (a) => a.type === 'socd' ? a.keys[1] !== 0 : a.type === 'mt' ? a.hold && a.tap : a.type === 'dks' ? a.keys.some((k, i) => k && a.marks[i]) && a.travel[0] < a.travel[1] : a.key;

function keysPage() {
  const k = S.key && keyOf(S.key);
  const e = S.edit;
  const kb = board({
    mode: 'pick',
    cap: (x) => {
      const eng = engraved(x.code, S.layer);
      const factory = S.layer === 0 && x.layers[0] !== SWAP && x.layers[0] !== x.code && x.code !== 1 && !(x.code === 49 && x.layers[0] === 50);
      return { ...eng, selected: x.code === S.key || (e?.type === 'socd' && e.adv.keys.includes(x.code)), badge: S.layer === 0 && x.adv ? KINDS[x.adv.type]?.badge || '?' : factory ? '•' : null, title: S.layer === 0 && x.adv ? pick(KINDS[x.adv.type]?.name || ['Autre fonction', 'Other function']) : factory ? L('Modifiée', 'Remapped') : undefined };
    },
    onpick: (c) => {
      if (e?.type === 'socd' && !e.adv.keys[1] && c !== S.key) { e.adv.keys[1] = c; render(); return; }
      openKey(c); render();
    },
  });
  return h('div', { class: 'page keys' }, h('div', { class: 'main-col' },
    h('div', { class: 'row tools' },
      segmented(L('Couche', 'Layer'), [[0, L('Normale', 'Normal')], [1, L('Avec Fn', 'With Fn')], [2, L('Avec Fn2', 'With Fn2')], [3, L('Avec Fn3', 'With Fn3')]].slice(0, caps().layers ?? 4), S.layer, (n) => { S.layer = n; S.edit = null; if (S.key) openKey(S.key); render(); }),
      h('span', { class: 'hint' }, S.layer ? L('Ce que font les touches pendant que tu maintiens Fn. Une case vide ne change rien.', 'What keys do while you hold Fn. A blank key changes nothing.') : null)),
    kb, k ? keyEditor(k) : h('section', { class: 'panel controls empty' }, h('h2', {}, L('Choisis une touche', 'Choose a key')), h('p', { class: 'hint' }, L('Clique une touche du clavier pour changer ce qu’elle fait.', 'Click a key on the board to change what it does.')))));
}

function openKey(code) {
  S.key = code;
  const a = S.layer === 0 ? keyOf(code).adv : null;
  S.edit = a && KINDS[a.type] ? { type: a.type, adv: structuredClone(a), slot: a.type === 'mt' ? 1 : 0 } : { type: 'simple', adv: null, slot: 0 };
}

function keyEditor(k) {
  const e = S.edit;
  const layer = S.layer;
  const isFn = k.code === 1 && layer === 0;
  const chip = (i, code, label) => h('button', { type: 'button', class: 'slot', 'aria-pressed': String(e.slot === i), 'data-fid': `c:${i}`, onclick: () => { e.slot = i; render(); } }, h('small', {}, label), h('b', {}, code ? nameOf(code) : L('À choisir', 'Choose')));
  const choose = (code) => {
    if (e.type === 'simple') { act('bind', { code: k.code, layer, value: code }); return; }
    const a = e.adv;
    if (a.type === 'mt') { if (e.slot === 0) { a.hold = code; e.slot = 1; } else { a.tap = code; e.slot = 0; } } else if (a.type === 'dks') a.keys[e.slot] = code; else a.key = code;
    render();
  };
  const current = e.type === 'simple' ? k.layers[layer] : null;
  let form = null;
  const a = e.adv;
  if (e.type === 'socd') {
    form = h('div', { class: 'form' },
      h('div', { class: 'row' }, h('span', { class: 'pole n' }, nameOf(a.keys[0])), h('span', {}, L('et', 'and')), h('span', { class: 'pole s' }, a.keys[1] ? nameOf(a.keys[1]) : '?'),
        a.keys[1] ? btn(L('Changer la deuxième', 'Change the second'), () => { a.keys[1] = 0; render(); }) : h('span', { class: 'hint' }, L('Clique la deuxième touche sur le clavier.', 'Click the second key on the board.'))),
      caps().socdLast ? h('p', { class: 'hint' }, L('La dernière touche enfoncée gagne. Ce clavier ne garde qu’une paire par profil.', 'The last key pressed wins. This keyboard keeps one pair per profile.')) : h('label', { class: 'field' }, L('Quand les deux sont enfoncées', 'When both are pressed'),
        h('select', { 'data-fid': 'socd', onchange: (ev) => { a.mode = +ev.target.value; } }, [
          L('la dernière enfoncée gagne', 'the last one pressed wins'), `${nameOf(a.keys[0])} ${L('gagne toujours', 'always wins')}`,
          `${a.keys[1] ? nameOf(a.keys[1]) : L('la deuxième', 'the second')} ${L('gagne toujours', 'always wins')}`, L('aucune ne compte', 'neither counts'),
        ].map((t, i) => h('option', { value: i, selected: a.mode === i }, t)))),
      h('p', { class: 'warn' }, L('Certains jeux l’interdisent : Counter-Strike 2 exclut les joueurs qui l’utilisent sur ses serveurs officiels. Vérifie les règles de ton jeu.', 'Some games forbid this: Counter-Strike 2 kicks players who use it on official servers. Check your game’s rules.')));
  } else if (e.type === 'mt') {
    form = h('div', { class: 'form' }, h('div', { class: 'row' }, chip(1, a.tap, L('Appui court', 'Tap')), chip(0, a.hold, L('Appui long', 'Hold'))), delayRow(a));
  } else if (e.type === 'tgl') {
    form = h('div', { class: 'form' }, h('div', { class: 'row' }, chip(0, a.key, L('Touche gardée enfoncée', 'Key kept held'))), delayRow(a));
  } else if (e.type === 'end') {
    form = h('div', { class: 'form' }, h('div', { class: 'row' }, chip(0, a.key, L('Envoyée au relâchement', 'Sent on release'))));
  } else if (e.type === 'dks') {
    const heads = [`↓ ${mm(a.travel[0])}`, '', `↓ ${mm(a.travel[1])}`, '', `↑ ${mm(a.travel[1])}`, '', `↑ ${mm(a.travel[0])}`];
    form = h('div', { class: 'form' },
      h('div', { class: 'dks' }, h('span'), heads.map((t) => h('small', {}, t)),
        a.keys.map((code, r) => [chip(r, code, `${L('Action', 'Action')} ${r + 1}`), DOTS.map((bits, i) => h('button', {
          type: 'button', class: `dot ${i % 2 ? 'span' : ''}`, 'data-fid': `d:${r}:${i}`, 'aria-pressed': String((a.marks[r] & bits) !== 0), 'aria-label': `${L('Action', 'Action')} ${r + 1}, ${L('étape', 'stage')} ${i + 1}`,
          onclick: () => { a.marks[r] = a.marks[r] & bits ? a.marks[r] & ~bits : a.marks[r] | bits; render(); },
        }))])),
      h('p', { class: 'hint' }, L('Un rond envoie l’action à cet instant, un trait la garde enfoncée entre deux instants.', 'A circle fires the action at that moment, a bar keeps it held between two moments.')),
      h('div', { class: 'sliders two' }, [0, 1].map((i) => distance({ id: `dks${i}`, label: i ? L('Deuxième profondeur', 'Second depth') : L('Première profondeur', 'First depth'), value: a.travel[i], min: 100, max: S.kb.range.max, oncommit: (x) => { a.travel[i] = x; render(); } }))));
  }
  const needsPalette = e.type !== 'socd' && !isFn;
  const palette = caps().noMouse ? PALETTE.filter((p) => p.id !== 'mouse' && p.id !== 'board') : PALETTE;
  const group = palette.find((p) => p.id === S.palette) || palette[0];
  let codes = group.id === 'letters' ? [...[...range(4, 29), 51].filter((c) => /^\p{L}$/u.test(nameOf(c))).sort((x, y) => nameOf(x).localeCompare(nameOf(y))), ...range(30, 39)] : group.codes;
  // Codes propres au C61 (Fn2, Fn3, bureau) : absents des autres familles.
  if (caps().noMouse) codes = codes.filter((c) => c !== 61442 && c !== 61443 && c !== 4767);
  const active = e.type === 'simple' ? current : a?.type === 'mt' ? (e.slot ? a.tap : a.hold) : a?.type === 'dks' ? a.keys[e.slot] : a?.key;
  return h('section', { class: 'panel controls editor' },
    h('div', { class: 'row between' },
      h('div', {}, h('h2', {}, `${L('Touche', 'Key')} ${k.code === 1 ? 'Fn' : nameOf(k.code)}`),
        h('p', { class: 'hint' }, k.adv && !KINDS[k.adv.type] ? L('Fonction posée par un autre logiciel. Tu peux seulement la retirer.', 'Set by another program. You can only remove it.')
          : isFn ? L('Fn garde sa fonction : elle ouvre les autres couches.', 'Fn keeps its function: it opens the other layers.')
            : e.type === 'simple' ? `${L('Fait actuellement', 'Currently does')} : ${nameOf(current)}` : pick(KINDS[e.type].help))),
      h('div', { class: 'row' },
        layer === 0 && !isFn && !caps().noAdv && h('label', { class: 'field inline' }, L('Fonction', 'Function'), h('select', { 'data-fid': 'kind', onchange: (ev) => { S.edit = { type: ev.target.value, adv: freshAdv(ev.target.value, k.code), slot: 0 }; render(); } },
          Object.entries(KINDS).filter(([id]) => id === 'simple' || !caps().adv || caps().adv.includes(id)).map(([id, t]) => h('option', { value: id, selected: id === e.type }, pick(t.name))))),
        e.type !== 'simple' && h('button', { type: 'button', class: 'main', disabled: !advReady(a), onclick: async () => { if (await act('adv', { code: k.code, adv: a })) toast(L('Fonction enregistrée.', 'Function saved.')); } }, L('Enregistrer', 'Save')),
        !isFn && btn(L('Remettre d’origine', 'Restore default'), async () => { if (layer === 0 && k.adv) await act('clearAdv', k.code); await act('unbind', { code: k.code, layer }); openKey(k.code); render(); }))),
    form,
    needsPalette && h('div', { class: 'palette' },
      h('div', { class: 'row wrap tabs2', role: 'tablist' }, palette.map((p) => h('button', { type: 'button', role: 'tab', 'data-fid': `p:${p.id}`, 'aria-selected': String(p.id === group.id), onclick: () => { S.palette = p.id; render(); } }, pick(p.name)))),
      h('div', { class: 'chips' }, layer ? h('button', { type: 'button', class: 'chip', 'aria-pressed': String(active === 1), onclick: () => choose(1) }, L('Ne rien changer', 'No change')) : null,
        codes.map((c) => h('button', { type: 'button', class: 'chip', 'data-fid': `f:${c}`, 'aria-pressed': String(active === c), onclick: () => choose(c) }, nameOf(c))))));
}
const delayRow = (a) => h('label', { class: 'field' }, L('Durée qui sépare appui court et long', 'Time between tap and hold'),
  h('select', { 'data-fid': 'delay', onchange: (e) => { a.delay = +e.target.value; } }, [...new Set([100, 150, 200, 250, 300, 400, 500, 750, 1000, a.delay])].sort((x, y) => x - y).map((v) => h('option', { value: v, selected: v === a.delay }, `${v} ms`))));

/* ---- Profils ------------------------------------------------------------ */

function profilesPage() {
  const s = S.settings;
  const cur = S.kb.profile;
  const rules = s.rules;
  const saveRules = (r) => act('settings', { rules: r }, { quiet: true });
  const known = (exe) => rules.some((r) => r.exe === exe);
  const add = (exe) => { if (!known(exe)) saveRules([...rules, { exe, profile: cur, on: true }]); S.dialog = null; };
  return h('div', { class: 'page profiles' },
    swapPanel(),
    h('section', { class: 'panel' }, h('h2', {}, L(`Les ${slots().length === 3 ? 'trois' : 'quatre'} profils du clavier`, `The keyboard’s ${slots().length === 3 ? 'three' : 'four'} profiles`)),
      h('p', { class: 'hint' }, L('Ils sont enregistrés dans le clavier et marchent même sur un autre PC.', 'They live in the keyboard and work on any PC.')),
      h('ul', { class: 'rows' }, slots().map((n) => h('li', { class: `${n === cur ? 'current' : ''} ${s.enabled[n] ? '' : 'off'}` },
        h('input', { type: 'text', maxlength: 24, value: s.names[n], placeholder: `${L('Profil', 'Profile')} ${n + 1}`, 'data-fid': `pn:${n}`, 'aria-label': `${L('Nom du profil', 'Profile name')} ${n + 1}`, onchange: (e) => act('settings', { names: s.names.map((x, i) => (i === n ? e.target.value.trim() : x)) }, { quiet: true }) }),
        n === cur ? h('span', { class: 'state' }, L('En cours', 'In use')) : s.enabled[n] && btn(L('Utiliser', 'Use'), () => act('profile', n), { 'data-fid': `pa:${n}` }),
        h('span', { class: 'mini' }, toggle(`${L('Activer', 'Enable')} ${profileName(n)}`, s.enabled[n], (on) => act('enable', { n, on })))))),
      h('p', { class: 'hint' }, L('Un profil désactivé garde ses réglages, mais n’apparaît plus nulle part et la touche de changement le saute.', 'A disabled profile keeps its settings, but no longer shows up anywhere and the switch key skips it.')),
      h('h3', {}, L('Sauvegarder le profil actif', 'Back up the active profile')),
      h('div', { class: 'row wrap' },
        btn(L('Enregistrer dans un fichier', 'Save to a file'), async () => { if (await act('export', null, { quiet: true })) toast(L('Profil enregistré.', 'Profile saved.')); }),
        btn(L('Charger un fichier', 'Load a file'), async () => { if (await act('import')) toast(L('Profil chargé dans le clavier.', 'Profile loaded into the keyboard.')); }),
        btn(L('Revenir à la première sauvegarde', 'Go back to the first backup'), async () => {
          if (await confirmBox(L('Revenir à la première sauvegarde ?', 'Go back to the first backup?'), L(`« ${profileName(cur)} » reprendra les réglages qu'il avait la première fois qu'Aimant l'a lu. Tes réglages actuels seront remplacés.`, `“${profileName(cur)}” gets back the settings it had when Aimant first read it. Your current settings are replaced.`), L('Remplacer mes réglages', 'Replace my settings'), true)) {
            if (await act('original')) toast(L('Première sauvegarde remise.', 'First backup restored.'));
          }
        }))),
    h('section', { class: 'panel' },
      h('div', { class: 'row between' }, h('h2', {}, L('Un profil par jeu', 'One profile per game')), toggle(L('Changement automatique', 'Automatic switching'), s.autoSwitch, (x) => act('settings', { autoSwitch: x }, { quiet: true }))),
      h('p', { class: 'hint' }, L('Quand le jeu passe au premier plan, son profil s’active. Quand tu le quittes, le profil d’avant revient. Aimant doit rester ouvert près de l’horloge.', 'When the game comes to the front, its profile turns on. When you leave it, the previous one returns. Aimant has to stay open near the clock.')),
      rules.length ? h('ul', { class: 'rows' }, rules.map((r, i) => h('li', { class: r.on === false ? 'off' : '' },
        h('b', { class: 'grow' }, r.exe),
        h('select', { 'aria-label': L('Profil', 'Profile'), 'data-fid': `rp:${i}`, onchange: (e) => saveRules(rules.map((x, j) => (j === i ? { ...x, profile: +e.target.value } : x))) }, slots().filter((n) => s.enabled[n] || n === r.profile).map((n) => h('option', { value: n, selected: n === r.profile }, `${profileName(n)}${s.enabled[n] ? '' : L(' (désactivé)', ' (disabled)')}`))),
        btn(L('Retirer', 'Remove'), () => saveRules(rules.filter((_, j) => j !== i)), { 'data-fid': `rr:${i}` }))))
        : h('p', { class: 'blank' }, L('Aucun jeu pour l’instant. Lance ton jeu, reviens ici et ajoute-le.', 'No game yet. Start your game, come back here and add it.')),
      h('div', { class: 'row wrap' },
        h('button', { type: 'button', class: 'main', onclick: async () => { S.dialog = 'apps'; S.apps = null; render(); S.apps = (await act('openApps', null, { quiet: true })) || []; render(); } }, L('Ajouter un jeu ouvert', 'Add an open game')),
        btn(L('Choisir un fichier .exe', 'Choose an .exe file'), async () => { const exe = await act('browseExe', null, { quiet: true }); if (typeof exe === 'string') add(exe); })),
      S.dialog === 'apps' && h('div', { class: 'picker' }, !S.apps ? h('p', { class: 'hint' }, L('Recherche des programmes ouverts…', 'Looking for open programs…'))
        : S.apps.length ? S.apps.map((a) => h('button', { type: 'button', class: 'item', disabled: known(a.exe), onclick: () => add(a.exe) }, h('b', {}, a.title), h('small', {}, a.exe)))
          : h('p', { class: 'hint' }, L('Aucun programme avec une fenêtre ouverte. Choisis plutôt son fichier .exe.', 'No program with an open window. Choose its .exe file instead.')))));
}

/** Une touche du clavier pour passer au profil suivant. */
function swapPanel() {
  const cur = S.settings.swap;
  const p = S.swapPick;
  const label = (x) => `${x.layer ? 'Fn + ' : ''}${keyName(x.code, S.settings.lang, S.settings.legends)}`;
  const choose = async (code) => {
    if (p.layer === 0 && ![101, 228, 230, 227, 57].includes(code)
      && !(await confirmBox(`${L('Utiliser', 'Use')} ${keyName(code, S.settings.lang, S.settings.legends)} ${L('?', '?')}`, L('Seule, cette touche ne fera plus que changer de profil. Pour garder sa fonction normale, choisis plutôt « Fn + une touche ».', 'On its own, this key will only switch profiles. To keep its normal function, choose “Fn + a key” instead.'), L('Utiliser cette touche', 'Use this key')))) return;
    S.swapPick = null;
    if (await act('swap', { code, layer: p.layer })) toast(`${label({ code, layer: p.layer })} : ${L('profil suivant', 'next profile')}`);
  };
  return h('section', { class: 'panel wide-panel' },
    h('div', { class: 'row between' },
      h('div', {}, h('h2', {}, L('Touche pour changer de profil', 'Key to switch profiles')),
        h('p', { class: 'hint' }, L('Chaque appui passe au profil activé suivant, même en jeu. Aimant doit rester ouvert près de l’horloge.', 'Each press moves to the next enabled profile, even in a game. Aimant has to stay open near the clock.'))),
      h('div', { class: 'row' },
        h('b', { class: 'swap-key' }, cur ? label(cur) : L('Aucune', 'None')),
        p ? btn(L('Annuler', 'Cancel'), () => { S.swapPick = null; render(); }) : btn(cur ? L('Changer', 'Change') : L('Choisir une touche', 'Choose a key'), () => { S.swapPick = { layer: cur?.layer ?? 0 }; render(); }, { class: cur ? '' : 'main' }),
        cur && !p && btn(L('Retirer la touche', 'Remove the key'), () => act('swap', null)))),
    p && h('div', { class: 'swap-pick' },
      h('div', { class: 'row' }, segmented(L('Type', 'Type'), [[0, L('Une touche seule', 'A single key')], [1, L('Fn + une touche', 'Fn + a key')]], p.layer, (layer) => { p.layer = layer; render(); }),
        h('span', { class: 'hint' }, L('Clique la touche. Menu et Ctrl droit servent rarement.', 'Click the key. Menu and right Ctrl are rarely used.'))),
      board({ mode: 'pick', cap: (k) => ({ ...engraved(k.code), dim: k.code === 1 || (p.layer === 0 && !!k.adv), selected: cur && cur.code === k.code && cur.layer === p.layer }), onpick: choose })));
}

function updateText() {
  const u = S.update;
  return {
    off: L('Les mises à jour marchent dans la version installée.', 'Updates work in the installed version.'),
    idle: L('Aimant se met à jour tout seul.', 'Aimant updates itself.'), checking: L('Recherche d’une mise à jour…', 'Checking for updates…'),
    latest: L('Tu as la dernière version. Aimant se met à jour tout seul.', 'You have the latest version. Aimant updates itself.'),
    downloading: L(`Téléchargement de la version ${u.version} : ${u.percent ?? 0} %`, `Downloading version ${u.version}: ${u.percent ?? 0}%`),
    ready: L(`La version ${u.version} est prête. Sans rien faire, elle s’installera quand la fenêtre sera fermée.`, `Version ${u.version} is ready. If you do nothing, it installs once the window is closed.`),
    error: L('Impossible de vérifier les mises à jour. Aimant réessaiera plus tard.', 'Could not check for updates. Aimant will try again later.'),
  }[u.state];
}

/* ---- Réglages ----------------------------------------------------------- */

function batteryPanel() {
  const o = S.batteries?.options;
  if (!o) return null;
  const put = (patch) => act('batteries', patch);
  return h('section', { class: 'panel form' }, h('h2', {}, 'Batteries'),
    toggle(L('Icône de batterie près de l’horloge', 'Battery icon near the clock'), o.tray, (tray) => put({ tray }), S.settings.tray ? L('Montre l’appareil le plus bas. Clique dessus pour voir tous les autres, les trier ou en masquer.', 'Shows the lowest device. Click it to see all the others, sort them or hide some.') : L('Active d’abord « Rester près de l’horloge ».', 'Turn on “Stay near the clock” first.')),
    toggle(L('Garder les appareils éteints dans la liste', 'Keep turned-off devices in the list'), o.off, (off) => put({ off }), L('En gris, avec leur dernier niveau connu.', 'Greyed out, with their last known level.')),
    h('label', { class: 'field' }, L('Prévenir quand un appareil descend à', 'Warn when a device drops to'), h('select', { 'data-fid': 'batalert', onchange: (e) => put({ alert: +e.target.value }) }, [0, 10, 15, 20, 25, 30].map((n) => h('option', { value: n, selected: n === o.alert }, n ? `${n} %` : L('Jamais', 'Never'))))),
    h('p', { class: 'hint' }, L('Windows cache les nouvelles icônes derrière la flèche ^ : fais glisser celle-ci à côté du Wi-Fi pour la garder visible.', 'Windows hides new icons behind the ^ arrow: drag this one next to the Wi-Fi icon to keep it visible.')));
}

const DEVICE_KINDS = { keyboard: ['Clavier', 'Keyboard'], mouse: ['Souris', 'Mouse'], pad: ['Manette', 'Controller'], other: ['Autre', 'Other'] };
/** Une case par appareil. Décoché, Aimant ne l'ouvre plus du tout. */
function devicesPanel() {
  const list = S.devices;
  return h('section', { class: 'panel devices' }, h('h2', {}, L('Appareils gérés par Aimant', 'Devices handled by Aimant')),
    h('p', { class: 'hint' }, L('Décoche un appareil pour qu’Aimant n’y touche plus du tout : utile s’il a des à-coups, ou si un autre logiciel s’en occupe. Ses réglages actuels ne changent pas.', 'Untick a device and Aimant leaves it completely alone: handy if it stutters, or if another app handles it. Its current settings do not change.')),
    !list ? h('p', { class: 'hint' }, L('Recherche…', 'Searching…')) : !list.length ? h('p', { class: 'hint' }, L('Aucun appareil reconnu n’est branché.', 'No supported device is plugged in.'))
      : h('div', { class: 'ticks' }, list.map((d) => h('label', { class: 'tick' },
        h('input', { type: 'checkbox', checked: d.on, 'data-fid': `dev:${d.id}`, onchange: async (e) => {
          const on = e.target.checked;
          if (await act('device', { id: d.id, kind: d.kind, name: d.name, on }, { quiet: true }) === undefined) return;
          toast(on ? L(`${d.name || 'Appareil'} : de nouveau géré par Aimant.`, `${d.name || 'Device'}: handled by Aimant again.`) : L(`${d.name || 'Appareil'} : Aimant n’y touche plus.`, `${d.name || 'Device'}: Aimant now leaves it alone.`));
          S.devices = list.map((x) => (x.id === d.id ? { ...x, on } : x));
          render();
          setTimeout(loadDevices, 3500);
        } }),
        h('span', {}, d.name || L('Appareil sans nom', 'Unnamed device'), h('small', {}, `${pick(DEVICE_KINDS[d.kind])}, ${d.id.toUpperCase()}${d.here ? '' : L(', pas branché', ', not plugged in')}`))))));
}

function settingsPage() {
  const s = S.settings;
  const kb = S.kb;
  const save = (p) => act('settings', p, { quiet: true });
  const line = (k, v) => [h('dt', {}, k), h('dd', {}, v)];
  return h('div', { class: 'page settings' },
    devicesPanel(),
    batteryPanel(),
    h('section', { class: 'panel' }, h('h2', {}, L('Langue', 'Language')),
      h('label', { class: 'field' }, L('Langue de l’application', 'App language'), h('select', { 'data-fid': 'lang', onchange: (e) => save({ lang: e.target.value }) }, [['fr', 'Français'], ['en', 'English']].map(([v, t]) => h('option', { value: v, selected: s.lang === v }, t)))),
      h('label', { class: 'field' }, L('Lettres affichées sur les touches', 'Letters shown on the keys'), h('select', { 'data-fid': 'leg', onchange: (e) => save({ legends: e.target.value }) }, [['azerty', 'AZERTY (français)'], ['qwerty', 'QWERTY (US)'], ['qwertz', 'QWERTZ (Deutsch)'], ['es', 'QWERTY (español)']].map(([v, t]) => h('option', { value: v, selected: s.legends === v }, t)))),
      h('p', { class: 'hint' }, L('C’est Windows qui décide de la lettre envoyée. Si tu tapes Q et que A s’affiche, change la langue du clavier dans Windows.', 'Windows decides which letter is typed. If you press Q and A shows up, change the keyboard language in Windows.')),
      btn(L('Ouvrir la langue du clavier dans Windows', 'Open keyboard language in Windows'), () => act('windowsLanguage', null, { quiet: true }))),
    kb && caps().untried && h('section', { class: 'panel' }, h('h2', {}, L('Clavier pas encore essayé', 'Keyboard not tried yet')), h('p', { class: 'hint' }, L('Aimant connaît ce modèle par l’app de son fabricant, mais personne ne l’a encore testé avec un vrai clavier. Chaque réglage est relu après envoi, et tes réglages d’origine sont dans Profils, « Revenir à la première sauvegarde ».', 'Aimant knows this model from its maker’s app, but nobody has tested it on a real keyboard yet. Every setting is read back after sending, and your original settings are in Profiles, “Go back to the first backup”.'))),
    kb && caps().noProfiles && h('section', { class: 'panel' }, h('h2', {}, L('Sauvegarde des réglages', 'Settings backup')),
      caps().untested && h('p', { class: 'hint' }, L('Ce modèle n’a jamais été essayé avec Aimant. Seuls le déclenchement et le Rapid Trigger sont réglables. Aimant relit chaque valeur après l’avoir écrite.', 'This model has never been tried with Aimant. Only actuation and Rapid Trigger can be set. Aimant reads every value back after writing it.')),
      h('div', { class: 'row wrap' },
        btn(L('Enregistrer dans un fichier', 'Save to a file'), async () => { if (await act('export', null, { quiet: true })) toast(L('Réglages enregistrés.', 'Settings saved.')); }),
        btn(L('Charger un fichier', 'Load a file'), async () => { if (await act('import')) toast(L('Réglages chargés dans le clavier.', 'Settings loaded into the keyboard.')); }),
        btn(L('Revenir à la première sauvegarde', 'Go back to the first backup'), async () => { if (await act('original')) toast(L('Première sauvegarde remise.', 'First backup restored.')); }))),
    mouseInfoPanel(),
    kb && h('section', { class: 'panel' }, h('h2', {}, L('Clavier', 'Keyboard')),
      kb.rate !== null && h('label', { class: 'field' }, L('Fréquence d’envoi (polling)', 'Polling rate'), h('select', { 'data-fid': 'rate', onchange: async (e) => {
        const i = +e.target.value;
        if (await confirmBox(L('Changer la fréquence ?', 'Change the polling rate?'), L('Le clavier redémarre : il se coupe une à deux secondes puis revient.', 'The keyboard restarts: it goes away for a second or two, then comes back.'), `${L('Passer à', 'Switch to')} ${RATES[i]} Hz`)) act('rate', i); else render();
      } }, RATES.map((r, i) => h('option', { value: i, selected: i === kb.rate }, `${r} Hz`)))),
      kb.os && h('div', { class: 'field' }, L('Système', 'System'), segmented(L('Système', 'System'), [['win', 'Windows'], ['mac', 'Mac']], kb.os, (os) => act('os', os))),
      h('dl', {}, line(L('Modèle', 'Model'), kb.model), line(L('Micrologiciel', 'Firmware'), kb.info.firmware || '?'), line(L('Protocole', 'Protocol'), kb.info.protocol.join('.')), line(L('Course réglable', 'Adjustable travel'), `${mm(kb.range.min)} – ${mm(kb.range.max)} mm`)),
      !caps().noFactory && btn(L('Remettre le clavier à neuf', 'Factory reset'), async () => {
        if (await confirmBox(L('Remettre le clavier à neuf ?', 'Factory reset the keyboard?'), L('Les quatre profils seront effacés : pression, couleurs et touches. Seules tes sauvegardes dans des fichiers restent.', 'All four profiles are erased: travel, colors and keys. Only your backup files remain.'), L('Effacer les quatre profils', 'Erase all four profiles'), true)) act('factory');
      }, { class: 'danger-quiet' })),
    h('section', { class: 'panel' }, h('h2', {}, 'Windows'),
      toggle(L('Rester près de l’horloge quand je ferme la fenêtre', 'Stay near the clock when I close the window'), s.tray, (x) => save({ tray: x }), L('Nécessaire pour changer de profil selon le jeu.', 'Needed to switch profiles per game.')),
      s.tray && toggle(L('Réduire près de l’horloge', 'Minimize near the clock'), s.minToTray, (x) => save({ minToTray: x }), L('Sinon, le bouton Réduire envoie la fenêtre dans la barre des tâches.', 'Otherwise the Minimize button sends the window to the taskbar.')),
      toggle(L('Démarrer avec Windows', 'Start with Windows'), s.autostart, (x) => save({ autostart: x }), L('S’ouvre sans fenêtre, près de l’horloge.', 'Opens without a window, near the clock.')),
),
    h('section', { class: 'panel' }, h('h2', {}, `Aimant ${S.version}`),
      h('p', { class: 'hint' }, updateText()),
      h('div', { class: 'row wrap' },
        S.update.state === 'ready' ? h('button', { type: 'button', class: 'main', onclick: () => act('installUpdate', null, { quiet: true }) }, L('Installer et relancer', 'Install and restart'))
          : S.update.state !== 'off' && btn(L('Chercher une mise à jour', 'Check for updates'), () => act('checkUpdate', null, { quiet: true }), { disabled: ['checking', 'downloading'].includes(S.update.state) }),
        btn(L('Voir le code sur GitHub', 'View code on GitHub'), () => act('openRepo', null, { quiet: true }))),
      h('p', { class: 'hint' }, `By saafuu. ${L('Application libre et non officielle, sans lien avec les fabricants des claviers, des souris et des manettes.', 'Free, open-source and unofficial app, not affiliated with any keyboard, mouse or controller maker.')}`)));
}
