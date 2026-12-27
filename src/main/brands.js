'use strict';
/**
 * Keychron, ATK / MADLIONS, MCHOSE, AULA et SteelSeries, par les pilotes de
 * @openmouse/keyboard-protocol (AGPL-3.0-or-later).
 *
 * Aimant n'y règle que la course (point de déclenchement et Rapid Trigger).
 * Aucun de ces modèles n'a été essayé sur du matériel : chaque écriture est
 * relue et comparée, et les valeurs d'origine sont sauvegardées à la lecture.
 *
 * Chaque marque fournit : open(client) → { model, firmware, keys, step, min, max,
 * rapid, profile, read(), write(changes) }. Les distances sont en micromètres,
 * et `read()` rend un Map code → { act, rapid, rtPress, rtRelease }.
 */
const { KeyboardError } = require('./protocol');
const { NodeHidDevice } = require('./webhid');

const LIB = '@openmouse/keyboard-protocol';
const um = (mm) => Math.round(mm * 1000);

/** Une touche par code connu ; les codes propres au fabricant sont laissés de côté. */
function keyList(entries) {
  const seen = new Set();
  return entries.filter((k) => ((k.code >= 4 && k.code <= 101) || (k.code >= 224 && k.code <= 231) || k.code === 1) && !seen.has(k.code) && seen.add(k.code));
}

const grid = (codes, cols, toCode) => keyList(codes.map((raw, i) => ({ code: toCode(raw), row: Math.floor(i / cols), col: i % cols })));
/** Code QMK : touche simple, ou touche de couche (la « Fn »). */
const fromQmk = (c) => (c >= 0x5200 && c < 0x5300 ? 1 : c <= 255 ? c : 0);

const BRANDS = [
  {
    id: 'keychron', vids: [0x3434], brand: 'Keychron', module: `${LIB}/drivers/keychron/hid`, client: 'KeychronHidClient',
    async open(client) {
      const status = await client.readStatus();
      const k = status.keychron;
      const { keychronKeyBitmap } = await import(`${LIB}/keychron`);
      const unit = um(k.unit);
      const keys = grid((await client.readKeymap(0)).flat(), k.cols, fromQmk);
      return {
        model: status.name, firmware: status.firmware[0], keys, profile: status.activeProfile, step: unit,
        min: um(k.travel?.min ?? 0.1), max: um(k.travel?.max ?? 3.4), rapid: true,
        async read() {
          const p = await client.readProfile(this.profile);
          return new Map(keys.map((key) => {
            const own = p.keys[key.row][key.col];
            const slot = own.mode === 0 ? p.global : own;
            return [key.code, {
              act: (slot.distance || p.global.distance) * unit, rapid: slot.mode === 2,
              rtPress: slot.advancePress * unit, rtRelease: slot.advanceRelease * unit,
            }];
          }));
        },
        async write(changes) {
          const groups = new Map();
          for (const c of changes) {
            const id = `${c.rapid}/${c.act}/${c.rtPress}/${c.rtRelease}`;
            if (!groups.has(id)) groups.set(id, []);
            groups.get(id).push(c);
          }
          for (const list of groups.values()) {
            const v = list[0];
            await client.setTravel({
              workMode: v.rapid ? 2 : 1, press: Math.round(v.act / unit), sensitivePress: Math.round(v.rtPress / unit),
              sensitiveRelease: Math.round(v.rtRelease / unit), keyMode: 0, buffer: [...keychronKeyBitmap(list.map((c) => c.key))],
            });
          }
          await client.saveProfile();
        },
      };
    },
  },
  {
    id: 'atk', vids: [0x373b], brand: 'ATK', module: `${LIB}/drivers/atk/hid`, client: 'AtkKeyboardHidClient',
    async open(client) {
      const status = await client.readStatus();
      const codes = await client.readKeymap();
      const { atkKeyboardProduct } = await import(`${LIB}/atk`);
      const keys = grid(codes, atkKeyboardProduct(client.device.productId).cols, fromQmk);
      return {
        model: status.name, firmware: status.firmwareVersion, keys, profile: 0, step: 10, rapid: true,
        min: um(status.atk.travelLimits?.travelMin || 0.1), max: um(status.atk.travelLimits?.travelMax || 3.3),
        async read() {
          const out = new Map();
          for (const k of keys) {
            const act = await client.readKeyTravel(k.row, k.col);
            const rt = await client.readKeyRapidTrigger(k.row, k.col);
            out.set(k.code, { act: um(act), rapid: rt.enabled, rtPress: um(rt.press), rtRelease: um(rt.release) });
          }
          return out;
        },
        async write(changes) {
          for (const c of changes) {
            if (c.act !== c.before.act) await client.setKeyTravel(c.key.row, c.key.col, c.act / 1000);
            if (c.rapid !== c.before.rapid || c.rtPress !== c.before.rtPress || c.rtRelease !== c.before.rtRelease) {
              await client.setKeyRapidTrigger(c.key.row, c.key.col, { enabled: c.rapid, press: c.rtPress / 1000, release: c.rtRelease / 1000 });
            }
          }
        },
      };
    },
  },
  {
    id: 'mchose', vids: [0x41e4, 0x3837], brand: 'MCHOSE', module: `${LIB}/drivers/mchose/hid`, client: 'MchoseKeyboardHidClient',
    async open(client) {
      const status = await client.readStatus();
      const m = status.mchose;
      if (!m.layout || !m.base) throw new KeyboardError('layout', "Le clavier n'a pas donné la disposition de ses touches.");
      const keys = keyList(m.layout.map((k, i) => ({ code: k.usage === 0xff ? 1 : k.usage, row: k.row, col: i, index: k.index })));
      const STEPS = [10, 5, 1]; // micromètres par cran, selon la précision de la touche
      let raw = [];
      return {
        model: status.name, firmware: status.firmwareVersion, keys, profile: m.base.activeProfile, step: 10, min: 100, max: 3400, rapid: true,
        async read() {
          raw = await client.readKeyTravel(this.profile);
          return new Map(keys.map((k) => {
            const t = raw[k.index];
            return [k.code, {
              act: t.actuation * 10, rapid: t.keyMode !== 0,
              rtPress: t.rapidTriggerPress * (STEPS[t.pressPrecision] ?? 10), rtRelease: t.rapidTriggerRelease * (STEPS[t.releasePrecision] ?? 10),
            }];
          }));
        },
        async write(changes) {
          await client.setKeyTravel(this.profile, changes.map((c) => {
            const t = raw[c.key.index];
            const u = { index: c.key.index };
            if (c.act !== c.before.act) u.actuation = Math.round(c.act / 10);
            if (c.rapid !== c.before.rapid) u.rapidTrigger = c.rapid;
            if (c.rtPress !== c.before.rtPress) u.rapidTriggerPress = Math.round(c.rtPress / (STEPS[t.pressPrecision] ?? 10));
            if (c.rtRelease !== c.before.rtRelease) u.rapidTriggerRelease = Math.round(c.rtRelease / (STEPS[t.releasePrecision] ?? 10));
            return u;
          }));
        },
      };
    },
  },
  {
    id: 'aula', vids: [0x372e], brand: 'AULA', module: `${LIB}/drivers/aula/hid`, client: 'AulaKeyboardHidClient',
    async open(client) {
      const status = await client.readStatus();
      const { AULA_HERO_68_XS_KEYS, AULA_HERO_68_XS_MODEL_ID } = await import(`${LIB}/aula`);
      if (status.aula.modelId !== AULA_HERO_68_XS_MODEL_ID) throw new KeyboardError('unsupported', 'Modèle AULA inconnu.');
      const sys = status.aula.systemMode === 'macOS' ? 1 : 0;
      const col = {};
      const keys = keyList(AULA_HERO_68_XS_KEYS.map((k) => ({
        code: /^fn$/i.test(k.label) ? 1 : k.defaultKeycode, row: k.row - 1, col: (col[k.row] = (col[k.row] ?? -1) + 1), keyId: k.keyId,
      })));
      const ids = keys.map((k) => k.keyId);
      return {
        model: status.name, firmware: status.aula.firmwareLabel, keys, profile: 0, step: status.aula.travelStepUm || 10,
        min: 100, max: 3400, rapid: true,
        async read() {
          const travel = new Map((await client.readKeyTravel(0, sys, ids)).map((e) => [e.keyId, e.travelUm]));
          const rt = new Map((await client.readRapidTrigger(0, sys, ids)).map((e) => [e.keyId, e]));
          return new Map(keys.map((k) => {
            if (!travel.has(k.keyId) || !rt.has(k.keyId)) throw new KeyboardError('layout', 'Réponse incomplète du clavier.');
            const r = rt.get(k.keyId);
            return [k.code, { act: travel.get(k.keyId), rapid: r.enabled, rtPress: r.pressUm, rtRelease: r.releaseUm }];
          }));
        },
        async write(changes) {
          const travel = changes.filter((c) => c.act !== c.before.act);
          const rt = changes.filter((c) => c.rapid !== c.before.rapid || c.rtPress !== c.before.rtPress || c.rtRelease !== c.before.rtRelease);
          if (travel.length) await client.setKeyTravel(0, sys, travel.map((c) => ({ keyId: c.key.keyId, travelUm: c.act })));
          if (rt.length) await client.setRapidTrigger(0, sys, rt.map((c) => ({ keyId: c.key.keyId, enabled: c.rapid, pressUm: c.rtPress, releaseUm: c.rtRelease })));
        },
      };
    },
  },
  {
    id: 'steelseries', vids: [0x1038], brand: 'SteelSeries', module: `${LIB}/drivers/steelseries/hid`, client: 'SteelSeriesKeyboardHidClient',
    async open(client) {
      const status = await client.readStatus();
      const { STEELSERIES_ACTUATION_POINTS, STEELSERIES_APEX_PRO_2023_SLOTS } = await import(`${LIB}/steelseries`);
      const first = await client.readAnalogProfile(0);
      const analog = first.keys.filter((k) => STEELSERIES_APEX_PRO_2023_SLOTS.includes(k.usage));
      const keys = keyList(analog.map((k, i) => ({ code: k.usage, row: 0, col: i })));
      const nearest = (raw) => 1 + STEELSERIES_ACTUATION_POINTS.reduce((best, p, i) => (Math.abs(p[0] - raw) < Math.abs(STEELSERIES_ACTUATION_POINTS[best][0] - raw) ? i : best), 0);
      let now = first;
      return {
        model: status.name, firmware: status.firmwareVersion, keys, profile: 0, step: 100, min: 100, max: 4000, rapid: false,
        async read() {
          const byUsage = new Map(now.keys.map((k) => [k.usage, k]));
          return new Map(keys.map((key) => {
            const k = byUsage.get(key.code);
            return [key.code, { act: 100 * (k.tenthsMm ?? nearest(k.actuation)), rapid: false, rtPress: 0, rtRelease: 0 }];
          }));
        },
        async write(changes) {
          const groups = new Map();
          for (const c of changes) {
            const tenths = Math.round(c.act / 100);
            groups.set(tenths, [...(groups.get(tenths) || []), c.key.code]);
          }
          for (const [tenths, usages] of groups) now = await client.setActuation(usages, tenths);
          now = await client.saveProfile(0);
        },
      };
    },
  },
];

/** Les interfaces propriétaires qu'un de ces pilotes reconnaît. */
async function findBrand(HID, all, onLost) {
  // Seuls les appareils de ces marques sont ouverts : souris, contrôleurs RGB… ne sont pas touchés.
  for (const info of all.filter((d) => d.usagePage >= 0xff00)) {
    let device = null;
    for (const spec of BRANDS.filter((b) => b.vids.includes(info.vendorId))) {
      try {
        const Client = (await import(spec.module))[spec.client];
        device ??= new NodeHidDevice(HID, info, onLost);
        if (Client.isSupported(device)) return { spec, client: new Client(device), device };
      } catch { break; } // interface illisible : on passe à la suivante
    }
  }
  return null;
}

const FIELDS = ['act', 'rapid', 'rtPress', 'rtRelease'];
const NO_LIGHT = { on: false, mode: 0, sleep: 0, speed: 0, brightness: 0, colors: [[0, 0, 0]] };

/** Même interface que la classe Keyboard de protocol.js. */
class BrandKeyboard {
  constructor({ spec, client, device }) {
    this.spec = spec;
    this.client = client;
    this.device = device;
  }

  async close() {
    try { await this.client.close(); } catch { /* déjà débranché */ }
    await this.device.close();
  }

  /** Une erreur du pilote est un refus : elle ne coupe pas la connexion (le débranchement est signalé à part). */
  async guard(fn) {
    try { return await fn(); } catch (e) {
      if (e.code) throw e;
      throw new KeyboardError('refused', e.message);
    }
  }

  readState(pid) {
    return this.guard(async () => {
      await this.client.open?.();
      this.port = await this.spec.open(this.client);
      const p = this.port;
      if (!p.keys.length) throw new KeyboardError('layout', "Le clavier n'a annoncé aucune touche.");
      const s = {
        family: 'brand', pid, model: p.model,
        info: { serial: `${this.spec.id}-${this.device.vendorId}-${this.device.productId}`, firmware: p.firmware || '?', protocol: [this.spec.brand], name: p.model },
        range: { step: p.step, min: p.min, max: p.max }, profile: p.profile ?? 0, rate: null, os: null, light: NO_LIGHT,
      };
      return { ...s, ...(await this.readProfile(s)) };
    });
  }

  readProfile(s) {
    return this.guard(async () => {
      const values = await this.port.read();
      const keys = this.port.keys.map((k) => ({ code: k.code, row: k.row, col: k.col, rgb: [0, 0, 0], raw: { 0: k.code, 1: 1 }, ...values.get(k.code) }));
      return { keys, light: s.light, global: this.globalOf(keys) };
    });
  }

  globalOf(keys) {
    const count = new Map();
    for (const k of keys) count.set(k.act, (count.get(k.act) || 0) + 1);
    return { act: [...count].sort((a, b) => b[1] - a[1])[0][0], deadPress: 0, deadRelease: 0 };
  }

  /** wanted : Map code → valeurs voulues. N'écrit que ce qui change, puis relit. */
  apply(s, wanted) {
    return this.guard(async () => {
      const now = await this.port.read(); // le profil a pu changer depuis le clavier
      const changes = [];
      for (const [code, value] of wanted) {
        const before = now.get(code);
        const next = { ...before, ...value };
        if (FIELDS.some((f) => next[f] !== before[f])) changes.push({ key: this.port.keys.find((k) => k.code === code), before, ...next });
      }
      if (!changes.length) return;
      await this.port.write(changes);
      const after = await this.port.read();
      for (const k of s.keys) Object.assign(k, after.get(k.code));
      s.global = this.globalOf(s.keys);
      const near = (a, b) => (typeof a === 'boolean' ? a === b : Math.abs(a - b) < this.port.step);
      if (changes.some((c) => FIELDS.some((f) => !near(c[f], after.get(c.key.code)[f])))) {
        throw new KeyboardError('kept', "Le clavier n'a pas gardé toutes les valeurs envoyées.");
      }
    });
  }

  /** patch : { mode, act, rtPress, rtRelease } */
  setTravel(s, codes, patch) {
    const { step, min, max } = s.range;
    const fit = (v, lo, hi) => Math.min(hi, Math.max(lo, Math.round(v / step) * step));
    if (!this.port.rapid && (patch.mode === 'rapid' || patch.rtPress !== undefined || patch.rtRelease !== undefined)) {
      return Promise.reject(new KeyboardError('type', 'Le Rapid Trigger n’est pas réglable sur ce clavier depuis Aimant.'));
    }
    const wanted = new Map();
    for (const k of s.keys.filter((x) => codes.includes(x.code))) {
      const v = {};
      if (patch.act !== undefined) v.act = fit(patch.act, min, max);
      if (patch.mode !== undefined) v.rapid = patch.mode === 'rapid';
      for (const f of ['rtPress', 'rtRelease']) {
        if (patch[f] !== undefined) v[f] = fit(patch[f], step, max);
        else if (v.rapid && !k[f]) v[f] = fit(300, step, max);
      }
      wanted.set(k.code, v);
    }
    return this.apply(s, wanted);
  }

  setGlobal(s, patch) { return patch.act === undefined ? Promise.resolve() : this.setTravel(s, s.keys.map((k) => k.code), { act: patch.act }); }

  restore(s, saved) {
    if (saved.info?.serial !== s.info.serial || saved.keys.length !== s.keys.length) {
      return Promise.reject(new KeyboardError('file', 'Cette sauvegarde vient d’un autre clavier.'));
    }
    const wanted = new Map();
    for (const old of saved.keys) {
      const ok = s.keys.some((k) => k.code === old.code) && typeof old.rapid === 'boolean'
        && ['act', 'rtPress', 'rtRelease'].every((f) => Number.isInteger(old[f]) && old[f] >= 0 && old[f] <= s.range.max);
      if (!ok) return Promise.reject(new KeyboardError('file', 'Sauvegarde illisible.'));
      wanted.set(old.code, Object.fromEntries(FIELDS.map((f) => [f, old[f]])));
    }
    return this.apply(s, wanted);
  }

  view(s) {
    return {
      pid: s.pid, model: s.model, info: s.info, range: s.range, profile: s.profile, rate: null, os: null, global: s.global, light: NO_LIGHT,
      keys: s.keys.map((k) => ({
        code: k.code, row: k.row, col: k.col, rgb: k.rgb, layers: [k.code, 0, 0, 0], mode: k.rapid ? 'rapid' : 'single',
        act: k.act, rtPress: k.rtPress, rtRelease: k.rtRelease, deadPress: 0, deadRelease: 0, adv: null,
      })),
      caps: {
        noGlobal: true, noDeadTop: true, noDeadBottom: true, noAdv: true, noCalibrate: true, noFactory: true, noSleep: true,
        noLight: true, noRemap: true, noProfiles: true, noLive: true, noRapid: !this.port.rapid, untested: true,
      },
    };
  }

  unavailable() { return Promise.reject(new KeyboardError('type', 'Pas encore géré sur ce clavier.')); }
  setLight() { return this.unavailable(); }
  paint() { return this.unavailable(); }
  writeValues() { return this.unavailable(); }
  setAdv() { return this.unavailable(); }
  clearAdv() { return this.unavailable(); }
  setOs() { return this.unavailable(); }
  setRate() { return this.unavailable(); }
  calibrate() { return this.unavailable(); }
  factoryReset() { return this.unavailable(); }
  selectProfile() { return this.unavailable(); }
  factoryValue() { return null; }
  async readLight() { return NO_LIGHT; }
  async readTravel() { return null; }
  async save() {}
}

module.exports = { BrandKeyboard, findBrand, BRANDS };
