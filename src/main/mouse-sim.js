'use strict';
/** Une souris qui n'existe qu'en mémoire, avec tout ce qu'Aimant sait régler : mode démo et tests. */
class DemoMouse {
  constructor() {
    this.s = {
      brand: 'Démo', name: 'Souris de démo', ui: { family: 'demo', dpiStageEditor: { maxStages: 6, minDpi: 50, maxDpi: 26000, stepDpi: 50 } },
      batteryPercent: 72, batteryState: 'Discharging', dpi: 800, pollingRateHz: 1000, supportedPollingRates: [125, 250, 500, 1000, 2000, 4000, 8000],
      dpiStages: [400, 800, 1600, 3200], dpiStageColors: ['#ff5a4f', '#4c9bff', '#33d17a', '#f5c542'], activeDpiStage: 1, activeProfile: 1, profileCount: 3,
      liftOffDistance: 'Low', supportedLiftOffDistances: ['Low', 'Medium', 'High'], debounceMs: 4, sleepTimeout: 300, angleTuning: 0,
      motionSync: true, angleSnapping: false, rippleControl: false, performanceMode: false, dongleLedEnabled: true, connectionType: 'Wireless', firmware: ['1.0'],
      buttonMappings: { Left: 'Left Click', Right: 'Right Click', Middle: 'Middle Click', Back: 'Back', Forward: 'Forward' },
      buttonOptions: ['Left Click', 'Right Click', 'Middle Click', 'Back', 'Forward', 'DPI Cycle', 'Play/Pause', 'Volume Up', 'Volume Down', 'Mute', 'Macro', 'Disabled'],
      defaultButtonMappings: { Left: 'Left Click', Right: 'Right Click', Middle: 'Middle Click', Back: 'Back', Forward: 'Forward' },
      lighting: {
        zone: 'Logo', modes: ['Off', 'Static', 'Breathing single', 'Wave', 'Spectrum'], mode: 'Static', color: '#4c9bff', color2: null, colorModes: ['Static', 'Breathing single'],
        dualColorModes: [], reactiveModes: ['Breathing single', 'Wave'], speeds: [1, 2, 3, 4, 5], speed: 3, brightness: 80, brightnessLevels: [20, 40, 60, 80, 100],
      },
      magneticButtons: {
        buttons: [0, 1].map(() => ({ switchType: null, triggerPoint: 5, rapidTrigger: 3, rapidTriggerEnabled: true })),
        triggerPointRange: { min: 1, max: 10 }, rapidTriggerRange: { min: 1, max: 5 }, rapidTriggerUnit: 'level', rapidTriggerSwitch: true, canChooseSwitchType: false, calibration: null, liveDepth: false,
      },
    };
    this.macros = {};
  }
  async open() {}
  async close() {}
  async readStatus() { return structuredClone(this.s); }
  getDpiOptions() { return Array.from({ length: 520 }, (_, i) => 50 * (i + 1)); }
  getSleepOptions() { return [30, 60, 120, 300, 600, 900, 1800]; }
  getDebounceOptions() { return [0, 1, 2, 4, 8, 12]; }
  async setPollingRate(hz) { this.s.pollingRateHz = hz; return hz; }
  async setDpi(dpi) { this.s.dpi = dpi; return dpi; }
  async setDpiStageValue(stage, dpi) { this.s.dpiStages[stage] = dpi; if (stage === this.s.activeDpiStage) this.s.dpi = dpi; return dpi; }
  async setActiveDpiStage(stage) { this.s.activeDpiStage = stage; this.s.dpi = this.s.dpiStages[stage]; return stage; }
  async setDpiStageCount(n) { const d = this.s.dpiStages; while (d.length < n) d.push(d.at(-1) * 2); d.length = n; if (this.s.activeDpiStage >= n) await this.setActiveDpiStage(n - 1); return n; }
  async setDpiStageColor(stage, color) { this.s.dpiStageColors[stage] = color; return color; }
  async setLiftOffDistance(v) { this.s.liftOffDistance = v; return v; }
  async setDebounceTime(v) { this.s.debounceMs = v; return v; }
  async setSleepTimeout(v) { this.s.sleepTimeout = v; return v; }
  async setAngleTuning(v) { this.s.angleTuning = v; return v; }
  async setMotionSync(v) { this.s.motionSync = v; return v; }
  async setAngleSnapping(v) { this.s.angleSnapping = v; return v; }
  async setRippleControl(v) { this.s.rippleControl = v; return v; }
  async setPerformanceMode(v) { this.s.performanceMode = v; return v; }
  async setDongleLed(v) { this.s.dongleLedEnabled = v; return v; }
  async setProfile(v) { this.s.activeProfile = v; return v; }
  async setButtonMapping(b, a) { this.s.buttonMappings[b] = a; }
  async resetButtonMappings() { this.s.buttonMappings = { ...this.s.defaultButtonMappings }; }
  async setLighting(l) { this.s.lighting = structuredClone(l); return l; }
  async setMagneticTriggerPoint(b, v) { this.s.magneticButtons.buttons[b].triggerPoint = v; return v; }
  async setMagneticRapidTrigger(b, enabled, level) { Object.assign(this.s.magneticButtons.buttons[b], { rapidTriggerEnabled: enabled, rapidTrigger: level }); return { enabled, level }; }
  async setM913Macro(b, m) { this.macros[b] = m; this.s.buttonMappings[b] = 'Macro'; }
}
module.exports = { DemoMouse };
