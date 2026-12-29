'use strict';
/**
 * Traduit ce que dit un pilote OpenMouse (« status ») en ce que l'interface montre, et
 * chaque réglage de l'interface en appel du pilote. Rien n'est propre à une marque ici,
 * sauf la mémoire interne des Logitech et le format des macros.
 *
 * Un réglage n'apparaît que si la souris l'annonce ET que son pilote sait l'écrire.
 */
const has = (c, name) => typeof c?.[name] === 'function';
const nums = (v) => (Array.isArray(v) ? v.filter((x) => Number.isFinite(x)) : []);
const uniq = (list) => [...new Set(list)].sort((a, b) => a - b);
const fail = (code, message = code) => Object.assign(new Error(message), { code });
const nearest = (list, v) => list.reduce((best, x) => (Math.abs(x - v) < Math.abs(best - v) ? x : best), list[0]);

const DEFAULT_STAGES = [400, 800, 1600, 3200];
/** Ces familles comptent la veille par tranches de 10 secondes. */
const TEN_SECONDS = { pulsar: 1, vgn: 1, teevolution: 1 };
const PULSAR_SLEEP = [1, 3, 6, 12, 30, 60, 180];
const NOT_MICE = /Keyboard|Ak820/; // claviers rangés parmi les pilotes de souris

const family = (st) => st.ui?.family ?? st.brand.toLowerCase();
const isLogitech = (st) => family(st) === 'logitech-hidpp';

/** Ce que le pilote sait mais que « status » ne dit pas : plages et, chez Logitech, la mémoire interne. */
async function readExtra(client, st, old) {
  const get = async (name) => { try { return has(client, name) ? await client[name]() : null; } catch { return null; } };
  const x = old || {
    dpi: uniq(nums(await get('getDpiOptions'))),
    rates: nums(await get('getSupportedPollingRates')).concat(nums(await get('getPollingRateOptions'))),
    sleep: nums([...((await get('getSleepOptions')) || [])]),
    debounce: nums([...((await get('getDebounceOptions')) || [])]),
    debounceMax: await get('getDebounceMaxMs'),
    lowPower: nums([...((await get('getLowPowerOptions')) || [])]),
    ten: TEN_SECONDS[family(st)] ? (nums([...((await get('getModelProfile'))?.sleepOptions || [])])) : null,
  };
  if (x.ten && !x.ten.length) x.ten = PULSAR_SLEEP;
  if (isLogitech(st) && st.onboardProfileFormat?.writable) {
    const lib = await import('@openmouse/protocol/drivers/logitech/onboard-profiles');
    try {
      const profiles = await client.readOnboardProfiles();
      const profile = profiles.find((p) => p.isCurrent) || profiles.find((p) => p.enabled) || profiles[0];
      const formatId = st.onboardProfileFormat.id;
      x.onboard = profile && profile.crcValid ? {
        profile, formatId,
        limits: lib.dpiStageCapabilitiesForOptions(lib.capabilitiesForFormat(formatId).dpiStages, x.dpi),
        actions: lib.LOGITECH_BUTTON_ACTIONS, macros: lib.supportsOnboardMacros(formatId),
      } : null;
    } catch { x.onboard = null; }
  }
  return x;
}

// ---- DPI --------------------------------------------------------------------

function dpiRange(st, x) {
  const e = st.ui?.dpiStageEditor;
  if (x.onboard?.limits) return { min: x.onboard.limits.minDpi, max: x.onboard.limits.maxDpi, step: x.onboard.limits.stepDpi };
  if (e) return { min: e.minDpi, max: e.maxDpi, step: e.stepDpi };
  if (st.eggCpiMin) return { min: st.eggCpiMin, max: st.eggCpiMax, step: st.eggCpiStepLow || 50 };
  if (x.dpi.length > 1) return { min: x.dpi[0], max: x.dpi.at(-1), step: Math.max(1, x.dpi[1] - x.dpi[0]) };
  return { min: 100, max: 26000, step: 50 };
}

/** Où vivent les paliers : dans la souris, dans sa mémoire Logitech, ou dans Aimant. */
function dpiKind(client, st, x) {
  if (x.onboard?.limits && x.onboard.profile.dpiStages.some((s) => s.x > 0)) return 'logitech';
  if (st.eggCpiStages?.length && has(client, 'setCpiStage')) return 'egg';
  if (st.dpiStages?.length && has(client, 'setDpiStageValue') && /\(\s*\w+\s*,\s*(dpi|value)/.test(Function.prototype.toString.call(client.setDpiStageValue))) return 'mouse';
  return has(client, 'setDpi') ? 'app' : null;
}

function dpiView(client, st, x, presets) {
  const kind = dpiKind(client, st, x);
  const range = dpiRange(st, x);
  const base = { value: st.dpi || null, ...range, kind: kind === 'app' ? 'app' : kind ? 'mouse' : null };
  if (kind === 'logitech') {
    const { profile, limits } = x.onboard;
    const stages = profile.dpiStages.filter((s) => s.x > 0);
    return { ...base, stages: stages.map((s) => ({ dpi: s.x })), active: Math.min(profile.defaultDpiIndex ?? 0, stages.length - 1), limit: limits.maxStages, countEditable: true, start: true, canActivate: true };
  }
  if (kind === 'egg') {
    const n = Math.min(st.eggCpiLevels || st.eggCpiStages.length, st.eggCpiStages.length);
    const stages = st.eggCpiStages.slice(0, n).map((s) => ({ dpi: s.x }));
    return { ...base, stages, active: stages.findIndex((s) => s.dpi === st.dpi), limit: st.eggCpiStages.length, countEditable: has(client, 'setCpiLevels'), canActivate: false };
  }
  if (kind === 'mouse') {
    const e = st.ui?.dpiStageEditor;
    const max = e?.maxStages ?? st.dpiStages.length;
    return {
      ...base, limit: max, active: st.activeDpiStage ?? -1, canActivate: has(client, 'setActiveDpiStage'),
      stages: st.dpiStages.map((dpi, i) => ({ dpi, color: has(client, 'setDpiStageColor') ? st.dpiStageColors?.[i] : undefined })),
      countEditable: has(client, 'setDpiStageCount') && e?.countEditable !== false && max > 1,
    };
  }
  const list = kind ? presets : [];
  return { ...base, stages: list.map((dpi) => ({ dpi })), active: list.indexOf(st.dpi), limit: 4, countEditable: false, canActivate: true };
}

/** Une valeur que la souris accepte vraiment. */
function fitDpi(st, x, v, index) {
  const e = st.ui?.dpiStageEditor;
  const own = e?.stageLimits?.[index];
  const values = e?.dpiValues?.length ? e.dpiValues : x.dpi;
  const { min, max, step } = own ? { min: own.minDpi, max: own.maxDpi, step: own.stepDpi } : dpiRange(st, x);
  const snapped = Math.min(max, Math.max(min, min + Math.round((v - min) / step) * step));
  return values.length && !own ? nearest(values, Math.min(max, Math.max(min, v))) : snapped;
}

// ---- vue --------------------------------------------------------------------

const flag = (client, st, field, method, hidden) => (typeof st[field] === 'boolean' && has(client, method) && !hidden ? st[field] : null);

function sleepView(client, st, x) {
  if (st.ui?.hideSleepCard || !has(client, 'setSleepTimeout') || !Number.isFinite(st.sleepTimeout)) return null;
  const k = x.ten ? 10 : family(st) === 'wallhack-mouse' && !x.sleep.length ? 60 : 1;
  const raw = x.ten || (x.sleep.length ? x.sleep : k === 60 ? [1, 2, 3, 5, 10, 15, 30] : null);
  if (!raw) return null;
  return { value: st.sleepTimeout * k, options: uniq(raw.map((v) => v * k)), unit: k };
}

function rtView(client, st) {
  const a = st.analogButtonTuning;
  if (a?.buttons.length === 2 && has(client, 'setAnalogButtonTuning')) {
    return {
      kind: 'analog', point: { min: 1, max: a.maxActuation }, rapid: { min: 1, max: a.maxRapidTrigger }, haptics: a.maxHaptics || null, unit: 'level', canSwitch: true,
      buttons: a.buttons.map((b) => ({ point: b.actuation, rapid: b.rapidTrigger, on: b.rapidTriggerEnabled ?? null, haptics: b.haptics })),
    };
  }
  const m = st.magneticButtons;
  if (m?.buttons.length === 2 && has(client, 'setMagneticTriggerPoint')) {
    return {
      kind: 'magnetic', point: m.triggerPointRange, rapid: has(client, 'setMagneticRapidTrigger') ? m.rapidTriggerRange : null, haptics: null, unit: m.rapidTriggerUnit, canSwitch: m.rapidTriggerSwitch,
      buttons: m.buttons.map((b) => ({ point: b.triggerPoint, rapid: b.rapidTrigger, on: b.rapidTriggerEnabled, haptics: null })),
    };
  }
  return null;
}

/** Marques dont on sait écrire les macros dans la souris. */
function macroKind(client, st, x) {
  if (x.onboard?.macros) return { kind: 'logitech', modes: ['once', 'hold'] };
  if (st.wlmouse?.macroSlots > 0 && has(client, 'saveMacro')) return { kind: 'wlmouse', modes: ['once', 'hold', 'toggle'] };
  if (has(client, 'setM913Macro') && st.buttonOptions?.includes('Macro')) return { kind: 'm913', modes: ['once', 'hold', 'toggle'] };
  if (st.ui?.aresonMacros && has(client, 'setMacro')) return { kind: 'areson', modes: ['once', 'hold', 'toggle'] };
  if (st.brand === 'VXE' && /^VXE R1(?:\s|$|SE)/i.test(st.name || '') && has(client, 'setR1ButtonMacro') && st.atkButtonMappings?.length) return { kind: 'atk', modes: ['once', 'toggle'] };
  return null;
}

const ATK_BUTTONS = ['left', 'right', 'middle', 'back', 'forward'];

function buttonsView(client, st, x) {
  if (x.onboard) {
    const list = x.onboard.profile.buttonAssignments;
    if (!list.length) return null;
    return { options: [...x.onboard.actions], canReset: false, list: list.map((b) => ({ id: String(b.button), name: `Button ${b.button + 1}`, value: b.action === 'Custom' ? b.label || 'Custom' : b.action })) };
  }
  const map = st.buttonMappings && has(client, 'setButtonMapping') ? st.buttonMappings : st.razerButtonMappings && has(client, 'setButtonMapping') ? st.razerButtonMappings : null;
  const options = st.buttonMappings ? st.buttonOptions : st.razerButtonOptions;
  if (map && options?.length) {
    return {
      options: [...options], canReset: has(client, 'resetButtonMappings') && !!st.defaultButtonMappings,
      list: Object.entries(map).map(([id, value]) => ({ id, name: id, value, fixed: !!st.fixedButtons?.includes(id) })),
    };
  }
  if (macroKind(client, st, x)?.kind === 'atk') {
    return { options: [], canReset: false, list: st.atkButtonMappings.filter((b) => ATK_BUTTONS.includes(b.id)).map((b) => ({ id: b.id, name: b.name, value: b.action, fixed: true, macro: b.id !== 'left' })) };
  }
  return null;
}

function lightView(client, st) {
  if (!has(client, 'setLighting')) return null;
  const zones = st.lightingZones?.length ? st.lightingZones : st.lighting ? [st.lighting] : [];
  const list = zones.filter((z) => z.modes?.length).map((z) => ({
    zone: z.zone, modes: [...z.modes], mode: z.mode, color: z.color, color2: z.color2,
    colorModes: [...(z.colorModes || [])], dualModes: [...(z.dualColorModes || [])], speedModes: [...(z.reactiveModes || [])],
    speeds: [...(z.speeds || [])], speed: z.speed, brightness: z.brightness ?? null, levels: [...(z.brightnessLevels || [])],
    levelModes: z.brightnessModes ? [...z.brightnessModes] : null, moving: typeof z.lightsOffWhileMoving === 'boolean' ? z.lightsOffWhileMoving : null, writeOnly: !!z.writeOnly,
  }));
  return list.length ? list : null;
}

function view(client, st, x, { id, presets, others, asleep, quiet = false }) {
  const ready = !quiet && st.ui?.settingsReady !== false && !st.ui?.receiverOnly && !asleep;
  const ui = st.ui || {};
  const rates = uniq(st.supportedPollingRates?.length ? st.supportedPollingRates : x.rates);
  const charging = /^Charging|^Almost/.test(st.batteryState);
  const base = {
    id, others, brand: st.brand, name: ui.receiverOnly ? st.brand : (st.name.startsWith(st.brand) || st.name.includes(st.brand) || family(st) === 'demo' ? st.name : `${st.brand} ${st.name}`),
    firmware: (st.firmware || []).filter(Boolean).join(', ') || null, asleep: !!asleep || !!ui.receiverOnly, ready, quiet,
    wireless: st.connectionType ? st.connectionType === 'Wireless' : null,
    battery: Number.isFinite(st.batteryPercent) ? { percent: Math.max(0, Math.min(100, Math.round(st.batteryPercent))), charging, full: st.batteryState === 'Full' } : null,
    spare: st.spareBattery ? { percent: st.spareBattery.percent } : null,
  };
  if (!ready) return { ...base, note: ui.statusNote || null };
  const debounce = !has(client, 'setDebounceTime') || !Number.isFinite(st.debounceMs) ? null : {
    value: st.debounceMs, options: x.debounce.length ? uniq(x.debounce) : Array.from({ length: (x.debounceMax ?? 20) + 1 }, (_, i) => i),
  };
  const lods = st.supportedLiftOffDistances ?? (ui.hideLodLow ? ['Medium', 'High'] : ['Low', 'Medium', 'High']);
  const lod = has(client, 'setLiftOffDistance') && st.liftOffDistance && lods.length > 1 && !(ui.lodRequiresSurface && st.gamingSurfaceMode === 'Off') ? { value: st.liftOffDistance, options: [...lods] } : null;
  const angle = Number.isFinite(st.angleTuning) && has(client, 'setAngleTuning') && ui.angleTuningWritable !== false ? { value: st.angleTuning, min: ui.angleTuningRange?.min ?? -30, max: ui.angleTuningRange?.max ?? 30 } : null;
  const lamp = ui.dpiLighting && has(client, 'setDpiLighting') && Number.isFinite(st.dpiLedMode) ? {
    mode: st.dpiLedMode, brightness: st.dpiLedBrightness, speed: st.dpiLedSpeed, modes: [...ui.dpiLighting.modes],
    levels: [...ui.dpiLighting.brightness], levelModes: [...(ui.dpiLighting.brightnessModes || [1, 2])], speeds: [...ui.dpiLighting.speed],
    sleep: ui.dpiLighting.sleepTimeouts && Number.isFinite(st.dpiLedSleepTimeout) && has(client, 'setDpiLedSleepTimeout') ? { value: st.dpiLedSleepTimeout, options: [...ui.dpiLighting.sleepTimeouts] } : null,
  } : null;
  const low = x.lowPower.length && has(client, 'setLowPowerThreshold') && Number.isFinite(st.lowBatteryWarning) ? { value: st.lowBatteryWarning, options: uniq(x.lowPower) } : null;
  const processing = ui.hideProcessingCard !== true;
  return {
    ...base,
    rate: ui.hidePollingCard || !st.pollingRateHz ? null : { value: st.pollingRateHz, options: rates.includes(st.pollingRateHz) ? rates : uniq([...rates, st.pollingRateHz]), readOnly: (ui.pollingReadOnly === true && !x.onboard) || !has(client, 'setPollingRate') || rates.length < 2 },
    dpi: dpiView(client, st, x, presets),
    sensor: {
      lod, angle, debounce,
      ripple: processing ? flag(client, st, 'rippleControl', 'setRippleControl', ui.hideRippleControl) : null,
      snap: processing ? flag(client, st, 'angleSnapping', 'setAngleSnapping', ui.hideAngleSnapping) : null,
      motion: processing ? flag(client, st, 'motionSync', 'setMotionSync', ui.hideMotionSync) : null,
    },
    rt: rtView(client, st),
    buttons: buttonsView(client, st, x),
    macros: macroKind(client, st, x),
    light: lightView(client, st),
    lamp,
    power: {
      sleep: sleepView(client, st, x), low,
      deep: Number.isFinite(st.deepSleepMinutes) && has(client, 'setDeepSleepTimeout') ? { value: st.deepSleepMinutes } : null,
      modes: st.powerModes?.length && has(client, 'setPowerMode') ? { value: st.powerMode, options: [...st.powerModes] } : null,
      perf: flag(client, st, 'performanceMode', 'setPerformanceMode'),
      dongle: flag(client, st, 'dongleLedEnabled', 'setDongleLed'),
      hyper: flag(client, st, 'longRangeMode', 'setLongRangeMode'),
    },
    profile: st.profileCount > 1 && Number.isFinite(st.activeProfile) && has(client, 'setProfile') ? { value: st.activeProfile, count: st.profileCount } : null,
    // Logitech : en mode « logiciel », la souris ignore sa mémoire interne.
    host: isLogitech(st) && !!x.onboard && st.deviceMode === 'Host',
  };
}

// ---- réglages ---------------------------------------------------------------

/** Chaque réglage rend le contrôle à refaire après relecture : (status) → vrai si gardé. */
const logi = async (client, st, values) => {
  await client.writeActiveProfile(values);
  // La souris n'utilise sa mémoire que dans ce mode ; G HUB la remet parfois en mode logiciel.
  if (st.deviceMode === 'Host') await client.setOnboardMode('Onboard');
};
const plan = (x, change) => {
  const p = x.onboard.profile;
  const list = p.dpiStages.filter((s) => s.x > 0).map((s) => ({ ...s }));
  const next = { stages: list, defaultIndex: Math.min(p.defaultDpiIndex ?? 0, list.length - 1) };
  change(next);
  return next;
};

const OPS = {
  async rate(c, st, x, hz) {
    if (!Number.isInteger(hz)) throw fail('valeur');
    if (x.onboard) {
      const wired = st.connectionType === 'Wired';
      try {
        await logi(c, st, wired ? { reportRateWiredHz: hz } : { reportRateWirelessHz: hz });
        return (_, y) => { const p = y.onboard?.profile; return !p || (wired ? p.reportRateWired : p.reportRateWireless) === hz; };
      } catch { /* format sans fréquence enregistrée : réglage direct */ }
    }
    await c.setPollingRate(hz);
    return (s) => s.pollingRateHz === hz;
  },
  async stage(c, st, x, { index, dpi }, env) {
    if (!Number.isFinite(dpi) || !dpiView(c, st, x, env.presets).stages[index]) throw fail('valeur');
    const v = fitDpi(st, x, dpi, index);
    const kind = dpiKind(c, st, x);
    if (kind === 'logitech') await logi(c, st, { dpiStages: plan(x, (p) => { Object.assign(p.stages[index], { x: v, y: v }); }) });
    else if (kind === 'egg') await c.setCpiStage(index, v, v);
    else if (kind === 'mouse') await c.setDpiStageValue(index, v);
    else {
      const next = env.presets.map((p, i) => (i === index ? v : p));
      env.savePresets(next);
      if (env.presets[index] === st.dpi) await c.setDpi(v);
    }
    return null;
  },
  async active(c, st, x, index, env) {
    if (!dpiView(c, st, x, env.presets).stages[index]) throw fail('valeur');
    const kind = dpiKind(c, st, x);
    if (kind === 'logitech') { await logi(c, st, { dpiStages: plan(x, (p) => { p.defaultIndex = index; }) }); return null; }
    if (kind === 'mouse') { await c.setActiveDpiStage(index); return (s) => s.activeDpiStage === undefined || s.activeDpiStage === index; }
    const v = fitDpi(st, x, env.presets[index], index);
    await c.setDpi(v);
    return (s) => Math.abs(s.dpi - v) <= dpiRange(st, x).step;
  },
  async count(c, st, x, n) {
    if (!Number.isInteger(n) || n < 1 || n > dpiView(c, st, x, []).limit) throw fail('valeur');
    const kind = dpiKind(c, st, x);
    if (kind === 'logitech') {
      await logi(c, st, { dpiStages: plan(x, (p) => {
        while (p.stages.length > n) p.stages.pop();
        while (p.stages.length < n) p.stages.push({ ...p.stages.at(-1), ...((v) => ({ x: v, y: v }))(fitDpi(st, x, p.stages.at(-1).x * 2)) });
        p.defaultIndex = Math.min(p.defaultIndex, n - 1);
      }) });
    } else if (kind === 'egg') await c.setCpiLevels(n);
    else await c.setDpiStageCount(n);
    return null;
  },
  async stageColor(c, st, x, { index, color }) { await c.setDpiStageColor(index, color); return null; },
  async lod(c, st, x, v) { await c.setLiftOffDistance(v); return (s) => s.liftOffDistance === v; },
  async ripple(c, st, x, v) { await c.setRippleControl(!!v); return (s) => s.rippleControl === !!v; },
  async snap(c, st, x, v) { await c.setAngleSnapping(!!v); return (s) => s.angleSnapping === !!v; },
  async motion(c, st, x, v) { await c.setMotionSync(!!v); return (s) => s.motionSync === !!v; },
  async angle(c, st, x, v) { await c.setAngleTuning(v); return (s) => s.angleTuning === v; },
  async debounce(c, st, x, v) { await c.setDebounceTime(v); return (s) => s.debounceMs === v; },
  async sleep(c, st, x, seconds) {
    const unit = sleepView(c, st, x).unit;
    await c.setSleepTimeout(Math.round(seconds / unit));
    return (s) => s.sleepTimeout === Math.round(seconds / unit);
  },
  async deep(c, st, x, v) { await c.setDeepSleepTimeout(v); return null; },
  async low(c, st, x, v) { await c.setLowPowerThreshold(v); return (s) => s.lowBatteryWarning === v; },
  async powerMode(c, st, x, v) { await c.setPowerMode(v); return null; },
  async perf(c, st, x, v) { await c.setPerformanceMode(!!v); return (s) => s.performanceMode === !!v; },
  async dongle(c, st, x, v) { await c.setDongleLed(!!v); return (s) => s.dongleLedEnabled === !!v; },
  async hyper(c, st, x, v) { await c.setLongRangeMode(!!v); return (s) => s.longRangeMode === !!v; },
  async profile(c, st, x, v) { await c.setProfile(v); return (s) => s.activeProfile === v; },
  async memory(c) { await c.setOnboardMode('Onboard'); return (s) => s.deviceMode === 'Onboard'; },
  async light(c, st, x, { zone, patch }) {
    const zones = st.lightingZones?.length ? st.lightingZones : [st.lighting];
    const now = zones.find((z) => z?.zone === zone);
    if (!now) throw fail('valeur');
    const next = { ...now };
    for (const k of ['mode', 'color', 'color2', 'speed', 'brightness']) if (patch[k] !== undefined) next[k] = patch[k];
    if (patch.moving !== undefined) next.lightsOffWhileMoving = !!patch.moving;
    if (!next.modes.includes(next.mode)) throw fail('valeur');
    // Un effet coloré sans couleur connue serait refusé.
    if (next.colorModes?.includes(next.mode)) next.color ??= '#ffffff';
    if (next.dualColorModes?.includes(next.mode)) { next.color ??= '#ff0000'; next.color2 ??= '#0000ff'; }
    if (next.reactiveModes?.includes(next.mode)) next.speed ??= next.speeds?.[0] ?? null;
    await c.setLighting(next);
    return null;
  },
  async lamp(c, st, x, patch) {
    if (patch.sleep !== undefined) { await c.setDpiLedSleepTimeout(patch.sleep); return null; }
    const h = st.ui.dpiLighting;
    await c.setDpiLighting(patch.mode ?? st.dpiLedMode, patch.brightness ?? st.dpiLedBrightness ?? h.brightness[0], patch.speed ?? st.dpiLedSpeed ?? h.speed[0]);
    return null;
  },
  async button(c, st, x, { id, action }) {
    const b = buttonsView(c, st, x);
    const now = b?.list.find((k) => k.id === id);
    if (!now || now.fixed || !b.options.includes(action)) throw fail('valeur');
    // Il doit toujours rester un clic gauche, sinon plus moyen de revenir en arrière.
    const left = (v) => /^left( click| button)?$/i.test(v);
    if (left(now.value) && !left(action) && b.list.filter((k) => left(k.value)).length < 2) throw fail('leftclick');
    if (x.onboard) await logi(c, st, { buttonAssignments: [{ layer: 'primary', button: +id, binding: action }] });
    else await c.setButtonMapping(id, action);
    return (s, y) => { const v = buttonsView(c, s, y)?.list.find((k) => k.id === id)?.value; return v === undefined || v === action; };
  },
  async resetButtons(c) { await c.resetButtonMappings(); return null; },
  async rt(c, st, x, { button, ...v }) {
    const r = rtView(c, st);
    const now = r.buttons[button];
    if (r.kind === 'analog') {
      const t = { actuation: v.point ?? now.point, rapidTrigger: v.rapid ?? now.rapid, haptics: v.haptics ?? now.haptics, rapidTriggerEnabled: v.on ?? now.on ?? undefined };
      await c.setAnalogButtonTuning(button, t);
      // Sans cette copie, la souris reviendrait à l'ancien réglage en se rallumant.
      if (x.onboard && has(c, 'persistAnalogButtonTuning')) await c.persistAnalogButtonTuning([{ button, ...t }]).catch(() => {});
      return null;
    }
    if (v.point !== undefined) await c.setMagneticTriggerPoint(button, v.point);
    if (v.on !== undefined || v.rapid !== undefined) await c.setMagneticRapidTrigger(button, v.on ?? now.on ?? true, v.rapid ?? now.rapid ?? r.rapid.min);
    return null;
  },
  async macro(c, st, x, { id, name, mode, steps }) {
    const m = macroKind(c, st, x);
    if (!m?.modes.includes(mode)) throw fail('valeur');
    const b = buttonsView(c, st, x)?.list.find((k) => k.id === id);
    if (!b) throw fail('valeur');
    if (/^left( click| button)?$/i.test(b.value) || id === 'left') throw fail('leftclick');
    await WRITE_MACRO[m.kind](c, st, x, { id, name: name.trim().slice(0, 15) || 'Macro', mode, steps: checkSteps(steps) });
    return null;
  },
};

// ---- macros -----------------------------------------------------------------

/** Étapes : [{ key: code HID, down, wait: ms avant l'étape suivante }]. Chaque touche appuyée doit être relâchée. */
function checkSteps(steps) {
  const ok = Array.isArray(steps) && steps.length >= 2 && steps.length <= 70
    && steps.every((s) => Number.isInteger(s.key) && ((s.key >= 4 && s.key <= 0x73) || (s.key >= 0xe0 && s.key <= 0xe7)) && typeof s.down === 'boolean' && Number.isInteger(s.wait) && s.wait >= 0 && s.wait <= 10000);
  if (!ok) throw fail('macrosteps');
  const held = new Set();
  for (const s of steps) {
    if (s.down === held.has(s.key)) throw fail('macrosteps');
    if (s.down) held.add(s.key); else held.delete(s.key);
  }
  if (held.size) throw fail('macrosteps');
  return steps;
}

const modifier = (key) => key >= 0xe0;

/** Logitech n'enregistre que des frappes entières, avec leurs touches Ctrl/Maj/Alt/Win. */
function chords(steps) {
  const out = [];
  let mods = 0;
  let open = null;
  let before = 0;
  for (const s of steps) {
    if (modifier(s.key)) {
      if (open) throw fail('macroover');
      mods = s.down ? mods | (1 << (s.key - 0xe0)) : mods & ~(1 << (s.key - 0xe0));
      if (out.length) out.at(-1).gapMs += s.wait; else before += s.wait;
    } else if (s.down) {
      if (open) throw fail('macroover');
      open = { key: s.key, modifiers: mods, delayMs: out.length ? 0 : before, holdMs: s.wait, gapMs: 0 };
    } else { open.gapMs = s.wait; out.push(open); open = null; }
  }
  if (!out.length) throw fail('macrosteps');
  return out;
}

const REPEAT = { once: 1, hold: 'hold', toggle: 'toggle' };
const areson = (method) => (c, st, x, { id, name, mode, steps }) => c[method](id, {
  name, repeat: REPEAT[mode],
  events: steps.map((s) => ({ kind: modifier(s.key) ? 'modifier' : 'key', code: modifier(s.key) ? 1 << ((s.key - 0xe0) % 4) : s.key, press: s.down, delayMs: Math.max(3, s.wait) })),
});

const WRITE_MACRO = {
  logitech: (c, st, x, { id, mode, steps }) => logi(c, st, { buttonMacros: [{ layer: 'primary', button: +id, steps: chords(steps), kind: mode }] }),
  m913: areson('setM913Macro'),
  areson: areson('setMacro'),
  async wlmouse(c, st, x, { id, name, mode, steps }) {
    const slot = Object.keys(st.buttonMappings).filter((k) => !/^left$/i.test(k)).indexOf(id) + 1;
    if (slot < 1 || slot > st.wlmouse.macroSlots) throw fail('macroslot');
    if (steps.some((s) => modifier(s.key))) throw fail('macromods');
    const events = steps.flatMap((s) => [{ type: s.down ? 'keyDown' : 'keyUp', keyCode: s.key }, ...(s.wait ? [{ type: 'delay', ms: s.wait }] : [])]);
    await c.saveMacro(slot, name, events);
    await c.setButtonBinding(id, { type: 'macro', mode: mode === 'once' ? 'times' : mode, macroId: slot, times: 1 });
  },
  async atk(c, st, x, { id, mode, steps }) {
    const lib = await import('@openmouse/protocol/atk');
    const index = ATK_BUTTONS.indexOf(id);
    const T = lib.ATK_R1_MACRO_START_TYPES;
    const startType = mode === 'toggle' ? T.repeatUntilTriggerPress : T.loopCount;
    await c.setR1ButtonMacro(index, steps.map((s) => ({ kind: s.down ? 'key-down' : 'key-up', keyCode: s.key, holdTime: s.wait })), { startType, runCount: 1, macroId: index });
  },
};

module.exports = { view, readExtra, OPS, checkSteps, chords, fitDpi, DEFAULT_STAGES, NOT_MICE, has };
