'use strict';
/** L'icône de batterie près de l'horloge et sa petite fenêtre. */
const { BrowserWindow, Tray, Menu, nativeImage, nativeTheme, screen } = require('electron');
const path = require('node:path');
const { draw, toBitmap, sizeFor, place, WIDTH } = require('./battery-icon');

class BatteryTray {
  constructor({ batteries, text, onOpen, onQuit, onHide }) {
    Object.assign(this, { batteries, text, onOpen, onQuit, onHide });
    this.height = 260;
    this.closedAt = 0;
    nativeTheme.on('updated', () => this.update());
    screen.on('display-metrics-changed', () => this.update());
  }

  get dark() { return nativeTheme.shouldUseDarkColorsForSystemIntegratedUI ?? nativeTheme.shouldUseDarkColors; }

  /** Montre, met à jour ou retire l'icône. */
  update(show = this.shown) {
    this.shown = show;
    if (!show) { this.tray?.destroy(); this.tray = null; this.key = null; this.win?.destroy(); this.win = null; return; }
    const d = this.batteries.lowest();
    const low = !!d && !d.charging && d.percent <= (this.batteries.options.alert || 15);
    const size = sizeFor(screen.getPrimaryDisplay().scaleFactor);
    const key = [d?.percent, low, size, this.dark].join();
    if (key !== this.key) {
      this.key = key;
      const image = nativeImage.createFromBitmap(toBitmap(draw({ percent: d ? d.percent : null, size, dark: this.dark, low })), { width: size, height: size });
      if (this.tray) this.tray.setImage(image);
      else {
        this.tray = new Tray(image);
        this.tray.on('click', () => this.toggle());
        this.tray.on('right-click', () => this.tray.popUpContextMenu(Menu.buildFromTemplate([
          { label: this.text('open'), click: this.onOpen }, { label: this.text('hideIcon'), click: this.onHide }, { type: 'separator' }, { label: this.text('quit'), click: this.onQuit },
        ])));
      }
    }
    this.tray.setToolTip(d ? `${d.name} : ${d.percent} %` : this.text('noBattery'));
  }

  toggle() {
    // Le clic sur l'icône a déjà fermé la fenêtre en lui retirant le focus : on ne la rouvre pas.
    if (this.win?.isVisible() || Date.now() - this.closedAt < 250) { this.win?.hide(); return; }
    this.batteries.refresh();
    if (!this.win || this.win.isDestroyed()) {
      this.win = new BrowserWindow({
        width: WIDTH, height: this.height, show: false, frame: false, resizable: false, movable: false, minimizable: false, maximizable: false, fullscreenable: false, skipTaskbar: true, alwaysOnTop: true,
        backgroundColor: '#1b2029', title: 'Aimant',
        webPreferences: { preload: path.join(__dirname, '..', 'preload.js'), contextIsolation: true, sandbox: true, nodeIntegration: false, spellcheck: false },
      });
      this.win.removeMenu();
      this.win.setAlwaysOnTop(true, 'pop-up-menu');
      this.win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
      this.win.webContents.on('will-navigate', (e) => e.preventDefault());
      this.win.on('blur', () => { if (!this.menu) this.hide(); });
      this.win.on('close', (e) => { if (!this.quitting) { e.preventDefault(); this.hide(); } });
      this.wanted = true;
      this.win.loadFile(path.join(__dirname, '..', 'renderer', 'battery.html'));
    } else this.show();
  }

  show() { this.wanted = false; this.#fit(); this.win.show(); this.win.focus(); }
  hide() { if (this.win?.isVisible()) { this.closedAt = Date.now(); this.win.hide(); } }

  /** La page donne la hauteur de son contenu ; la première fois, c'est aussi le signal qu'elle est prête. */
  size(height) {
    this.height = Math.max(90, Math.min(1200, Math.round(height) || 0));
    if (this.wanted) this.show(); else if (this.win?.isVisible()) this.#fit();
  }

  #fit() {
    let icon = this.tray?.getBounds();
    if (!icon?.width) icon = { ...screen.getCursorScreenPoint(), width: 0, height: 0 };
    this.win.setBounds(place(icon, screen.getDisplayNearestPoint({ x: icon.x, y: icon.y }).workArea, this.height));
  }

  /** Clic droit sur un appareil. */
  popup(id) {
    const d = this.batteries.devices.get(id);
    if (!d || !this.win) return;
    const can = this.batteries.can(d);
    const live = can === 'cut' || can === 'join';
    this.menu = true;
    Menu.buildFromTemplate([
      { label: this.text(live ? can : `no_${can}`), enabled: live, click: () => (can === 'cut' ? this.batteries.disconnect(id) : this.batteries.connect(id)) },
      { type: 'separator' },
      { label: this.text('hideDevice'), click: () => this.batteries.set({ hidden: [...this.batteries.options.hidden, id] }) },
    ]).popup({ window: this.win, callback: () => { this.menu = false; if (!this.win?.isFocused()) this.hide(); } });
  }

  send(channel, data) { if (this.win && !this.win.isDestroyed()) this.win.webContents.send(channel, data); }
  owns(sender) { return !!this.win && !this.win.isDestroyed() && sender === this.win.webContents; }
}

module.exports = { BatteryTray };
