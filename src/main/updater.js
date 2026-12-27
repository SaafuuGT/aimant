'use strict';
/**
 * Mises à jour depuis les « Releases » du dépôt GitHub (electron-updater).
 * Téléchargement en arrière-plan ; l'installation se fait quand la fenêtre est
 * fermée et qu'aucun jeu réglé dans Aimant n'est devant, ou sur demande.
 */
const EVERY = 4 * 3600 * 1000;

class Updater {
  /**
   * `lib` : autoUpdater d'electron-updater, ou null (démo, développement).
   * `canInstall()` : vrai si on peut redémarrer sans déranger.
   * `beforeInstall()` : dernière chance d'enregistrer quelque chose.
   */
  constructor({ lib, canInstall, beforeInstall = () => {}, onChange = () => {} }) {
    this.lib = lib;
    this.canInstall = canInstall;
    this.beforeInstall = beforeInstall;
    this.onChange = onChange;
    this.status = { state: lib ? 'idle' : 'off' };
    if (!lib) return;
    lib.autoDownload = true;
    lib.autoInstallOnAppQuit = true;
    lib.logger = null;
    lib.on('checking-for-update', () => { if (this.status.state !== 'ready') this.#set({ state: 'checking' }); });
    lib.on('update-not-available', () => { if (this.status.state !== 'ready') this.#set({ state: 'latest' }); });
    lib.on('update-available', (i) => this.#set({ state: 'downloading', version: i.version, percent: 0 }));
    lib.on('download-progress', (p) => {
      const percent = Math.floor(p.percent);
      if (this.status.state === 'downloading' && percent !== this.status.percent) this.#set({ ...this.status, percent });
    });
    lib.on('update-downloaded', (i) => { this.#set({ state: 'ready', version: i.version }); this.tryInstall(); });
    lib.on('error', () => { if (this.status.state !== 'ready') this.#set({ state: 'error' }); });
  }

  #set(status) { this.status = status; this.onChange(status); }

  start() {
    if (!this.lib) return;
    this.check();
    this.timers = [setInterval(() => this.check(), EVERY), setInterval(() => this.tryInstall(), 60000)];
  }

  stop() { this.timers?.forEach(clearInterval); }

  async check() {
    if (!this.lib || ['checking', 'downloading', 'ready'].includes(this.status.state)) return;
    try { await this.lib.checkForUpdates(); } catch { /* signalé par l'événement « error » */ }
  }

  tryInstall() { if (this.status.state === 'ready' && this.canInstall()) this.install(false); }

  /** `shown` : la fenêtre doit revenir après l'installation. */
  install(shown = true) {
    if (this.status.state !== 'ready') return;
    this.stop();
    this.beforeInstall(shown);
    this.lib.quitAndInstall(true, true); // sans fenêtre d'installation, puis relance
  }
}

module.exports = { Updater };
