'use strict';
/* Le clavier dessiné, commun aux pages. */

/**
 * cap(k) → { text, sub, tl, bl, br, badge, color, selected, dim, title }
 * mode : 'select' (clic + cadre), 'paint' (on glisse), 'pick' (un clic)
 */
function board({ cap, mode, onpick, onbox, onpaint, onpaintend }) {
  const places = layoutOf(S.kb.keys);
  const cols = Math.max(...places.map((p) => p.x + p.w));
  const rows = Math.max(...places.map((p) => p.y + p.h));
  const root = h('div', { class: `board ${mode}`, role: 'group', 'aria-label': L('Clavier', 'Keyboard'), style: { '--cols': cols, '--rows': rows } });
  for (const p of places) {
    const k = keyOf(p.code);
    const c = cap(k);
    const el = h('button', {
      type: 'button', class: `key${p.iso ? ' iso' : ''}${c.selected ? ' on' : ''}${c.dim ? ' dim' : ''}${c.color ? ' lit' : ''}`,
      'data-code': p.code, 'data-fid': `k:${p.code}`, title: c.title, 'aria-pressed': mode === 'pick' || mode === 'select' ? String(!!c.selected) : undefined,
      'aria-label': `${nameOf(p.code)}${c.title ? `, ${c.title}` : ''}`,
      style: { '--x': p.x, '--y': p.y, '--w': p.w, '--h': p.h, ...(c.color ? { '--lit': rgbCss(c.color) } : {}) },
    }, h('span', { class: 'face' },
      h('i', { class: 'depth' }),
      h('span', { class: `txt ${String(c.text).length > 5 ? 'long' : ''}` }, c.sub && h('span', { class: 'up' }, c.sub), c.text),
      c.tl && h('span', { class: 'v tl' }, c.tl), c.bl && h('span', { class: 'v bl' }, c.bl), c.br && h('span', { class: 'v br' }, c.br),
      c.badge && h('span', { class: 'badge' }, c.badge)));
    root.append(el);
  }
  const at = (e) => { const el = document.elementFromPoint(e.clientX, e.clientY)?.closest?.('.key'); return el && root.contains(el) ? +el.dataset.code : null; };
  let start = null;
  let boxEl = null;
  let touched = null;
  root.addEventListener('pointerdown', (e) => {
    if (e.button !== 0) return;
    start = { x: e.clientX, y: e.clientY, code: at(e) };
    if (mode === 'paint') { touched = new Set(); root.setPointerCapture(e.pointerId); if (start.code) { touched.add(start.code); onpaint(start.code, root); } }
    if (mode === 'select') root.setPointerCapture(e.pointerId);
  });
  root.addEventListener('pointermove', (e) => {
    if (!start) return;
    if (mode === 'paint') { const c = at(e); if (c && !touched.has(c)) { touched.add(c); onpaint(c, root); } return; }
    if (mode !== 'select') return;
    if (!boxEl && Math.hypot(e.clientX - start.x, e.clientY - start.y) < 6) return;
    if (!boxEl) { boxEl = h('div', { class: 'lasso' }); document.body.append(boxEl); }
    const [x, y] = [Math.min(e.clientX, start.x), Math.min(e.clientY, start.y)];
    Object.assign(boxEl.style, { left: `${x}px`, top: `${y}px`, width: `${Math.abs(e.clientX - start.x)}px`, height: `${Math.abs(e.clientY - start.y)}px` });
  });
  const up = (e) => {
    if (!start) return;
    const s = start;
    start = null;
    if (mode === 'paint') { onpaintend([...touched]); return; }
    if (boxEl) {
      const b = boxEl.getBoundingClientRect();
      boxEl.remove(); boxEl = null;
      onbox([...root.querySelectorAll('.key')].filter((el) => { const r = el.getBoundingClientRect(); return r.left < b.right && r.right > b.left && r.top < b.bottom && r.bottom > b.top; }).map((el) => +el.dataset.code), e.ctrlKey || e.shiftKey);
      return;
    }
    if (e.type === 'pointerup' && s.code) { const el = root.querySelector(`[data-code="${s.code}"]`); el?.focus({ focusVisible: false }); onpick(s.code, e); }
  };
  root.addEventListener('pointerup', up);
  root.addEventListener('pointercancel', () => { start = null; boxEl?.remove(); boxEl = null; });
  // Clavier : Entrée ou Espace sur une touche dessinée.
  root.addEventListener('click', (e) => {
    if (e.detail !== 0) return;
    const code = +e.target.closest('.key')?.dataset.code;
    if (!code) return;
    if (mode === 'paint') { onpaint(code, root); onpaintend([code]); } else onpick(code, e);
  });
  return root;
}

/** Texte gravé d'une touche selon la disposition choisie. */
function engraved(code, layer = 0) {
  const k = keyOf(code);
  if (layer) {
    const f = k.layers[layer];
    return f === 1 ? { text: '', dim: true } : { text: nameOf(f, true) };
  }
  if (code === 1) return { text: 'Fn' };
  const f = k.layers[0] || code;
  const l = legend(f, S.settings.legends);
  return l ? { text: l[0], sub: l[1] } : { text: nameOf(f, true) };
}

/* ---- coupe du switch ---------------------------------------------------- */

/**
 * La même échelle verticale sert à trois choses : la tige aimantée qui descend,
 * les seuils (qu'on peut faire glisser) et la trace des dernières secondes.
 */
class Section {
  constructor({ max, onmove, onset }) {
    this.max = max;
    this.onmove = onmove;
    this.onset = onset;
    this.W = 340; this.H = 362; this.top = 28; this.bot = 336;
    this.trace = [];
    this.on = false;
    this.low = 0; this.peak = 0;
    this.v = {};
    this.el = this.#build();
  }
  y(um) { return this.top + (Math.min(um, this.max) / this.max) * (this.bot - this.top); }
  #build() {
    const { W, H, top, bot } = this;
    const g = [];
    for (let i = 0; i <= Math.round(this.max / 100); i++) {
      const y = this.y(i * 100);
      const big = i % 10 === 0;
      g.push(h('svg:line', { x1: big ? 26 : i % 5 ? 36 : 32, x2: 41, y1: y, y2: y, class: 'tick' }));
      if (big) g.push(h('svg:text', { x: 20, y: y + 4, 'text-anchor': 'end', class: 'num' }, String(i / 10)));
    }
    this.deadTop = h('svg:rect', { x: 46, width: W - 46, y: top, height: 0, class: 'dead' });
    this.deadBot = h('svg:rect', { x: 46, width: W - 46, y: bot, height: 0, class: 'dead' });
    this.stem = h('svg:g', { class: 'stem' },
      h('svg:rect', { x: 66, y: -26, width: 52, height: 17, rx: 3, class: 'cap' }),
      h('svg:rect', { x: 86, y: -10, width: 12, height: 26, class: 'rod' }),
      h('svg:rect', { x: 76, y: 0, width: 32, height: 0, class: 'edge' }));
    this.stem.append(h('svg:line', { x1: 60, x2: 124, y1: 0, y2: 0, class: 'level' }));
    this.magnetN = h('svg:rect', { x: 80, width: 24, y: -9, height: 9, class: 'north' });
    this.magnetS = h('svg:rect', { x: 80, width: 24, y: 0, height: 9, class: 'south' });
    this.stem.append(this.magnetN, this.magnetS);
    this.path = h('svg:g', { class: 'trace' });
    this.lineAct = this.#handle('act', 'north-line');
    this.rt = h('svg:g', { class: 'rt' });
    this.svg = h('svg:svg', { viewBox: `0 0 ${W} ${H}`, class: 'section', role: 'img', 'aria-label': L('Coupe du switch : enfoncement en direct et point de déclenchement', 'Switch cross-section: live travel and actuation point') },
      h('svg:rect', { x: 60, y: top, width: 64, height: bot - top + 12, rx: 4, class: 'well' }),
      this.deadTop, this.deadBot, g,
      h('svg:rect', { x: 78, y: bot + 2, width: 28, height: 6, rx: 1, class: 'sensor' }),
      this.path, this.rt, this.stem, this.lineAct);
    return this.svg;
  }
  #handle(id, cls) {
    const g = h('svg:g', { class: `handle ${cls}` },
      h('svg:line', { x1: 46, x2: this.W - 66, y1: 0, y2: 0 }),
      h('svg:rect', { x: this.W - 66, y: -11, width: 62, height: 22, rx: 3 }),
      h('svg:text', { x: this.W - 35, y: 4.5, 'text-anchor': 'middle' }, ''),
      h('svg:rect', { x: 46, y: -12, width: this.W - 46, height: 24, class: 'grab' }));
    let moving = false;
    const value = (e) => {
      const r = this.svg.getBoundingClientRect();
      const y = ((e.clientY - r.top) / r.height) * this.H;
      return Math.max(100, Math.min(this.max, Math.round((((y - this.top) / (this.bot - this.top)) * this.max) / 10) * 10));
    };
    g.addEventListener('pointerdown', (e) => { moving = true; g.setPointerCapture(e.pointerId); });
    g.addEventListener('pointermove', (e) => { if (moving) { const v = value(e); this.set({ act: v }); this.onmove(v); } });
    g.addEventListener('pointerup', (e) => { if (moving) { moving = false; this.onset(value(e)); } });
    return g;
  }
  /** Réglages montrés : { act, rapid, rtPress, rtRelease, deadPress, deadRelease } */
  set(v) {
    Object.assign(this.v, v);
    const { act, rapid, rtPress, rtRelease, deadPress = 0, deadRelease = 0 } = this.v;
    this.lineAct.setAttribute('transform', `translate(0 ${this.y(act)})`);
    this.lineAct.querySelector('text').textContent = `${mm(act)}`;
    this.deadTop.setAttribute('height', Math.max(0, this.y(deadPress) - this.top));
    this.deadBot.setAttribute('y', this.y(this.max - deadRelease));
    this.deadBot.setAttribute('height', Math.max(0, this.bot - this.y(this.max - deadRelease)));
    this.rt.replaceChildren();
    if (rapid) {
      const px = (um) => (um / this.max) * (this.bot - this.top);
      const mid = Math.min(this.y(act) + 40, this.bot - 10);
      const arrow = (x, a, b, cls) => h('svg:g', { class: cls },
        h('svg:line', { x1: x, x2: x, y1: a, y2: b }), h('svg:path', { d: b > a ? `M${x - 4} ${b - 5}L${x} ${b}L${x + 4} ${b - 5}` : `M${x - 4} ${b + 5}L${x} ${b}L${x + 4} ${b + 5}` }));
      this.rt.append(arrow(134, mid, mid + Math.max(px(rtPress), 7), 'press'), arrow(144, mid, mid - Math.max(px(rtRelease), 7), 'release'));
    }
  }
  /** Reproduit la logique du clavier pour colorer la trace. */
  #logic(d) {
    const { act, rapid, rtPress, rtRelease, deadPress = 0, deadRelease = 0 } = this.v;
    if (!rapid) { this.on = d >= act; return; }
    if (d <= Math.max(deadPress, 10)) { this.on = false; this.armed = false; this.low = d; this.peak = d; return; }
    if (this.on) {
      this.peak = Math.max(this.peak, d);
      if (d <= this.peak - rtRelease && this.peak < this.max - deadRelease + rtRelease) { this.on = false; this.low = d; }
    } else {
      this.low = Math.min(this.low, d);
      if ((!this.armed && d >= act) || (this.armed && d >= this.low + rtPress)) { this.on = true; this.armed = true; this.peak = d; }
    }
  }
  /** Sans profondeur connue : active (au point de déclenchement) ou relâchée (en haut). */
  signal(on) {
    this.on = on;
    this.#draw(on ? this.v.act : 0);
  }
  push(d) {
    this.#logic(d);
    this.#draw(d);
  }
  #draw(d) {
    const now = performance.now();
    this.trace.push([now, d, this.on]);
    while (this.trace.length && now - this.trace[0][0] > 3200) this.trace.shift();
    this.stem.setAttribute('transform', `translate(0 ${this.y(d)})`);
    this.svg.classList.toggle('fired', this.on);
    const x = (t) => this.W - 70 - ((now - t) / 3200) * (this.W - 70 - 156);
    const runs = [];
    for (const [t, v, on] of this.trace) {
      const p = `${x(t).toFixed(1)} ${this.y(v).toFixed(1)}`;
      const last = runs.at(-1);
      if (!last || last.on !== on) { if (last) last.p.push(p); runs.push({ on, p: [p] }); } else last.p.push(p);
    }
    while (this.path.children.length > runs.length) this.path.lastChild.remove();
    while (this.path.children.length < runs.length) this.path.append(h('svg:polyline'));
    runs.forEach((r, i) => { const el = this.path.children[i]; el.setAttribute('points', r.p.join(' ')); el.setAttribute('class', r.on ? 'on' : 'off'); });
  }
}
