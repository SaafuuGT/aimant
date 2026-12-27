'use strict';
/** Nom du programme au premier plan (Windows). On lit seulement le nom du
 *  fichier .exe : rien n'est injecté ni lu dans les jeux. */
const { execFile } = require('node:child_process');
const path = require('node:path');

let api = null;
function load() {
  if (api !== null) return api;
  try {
    if (process.platform !== 'win32') throw new Error('Windows seulement');
    const koffi = require('koffi');
    const user32 = koffi.load('user32.dll');
    const kernel32 = koffi.load('kernel32.dll');
    api = {
      // Les paramètres vides sont ignorés en 64 bits. Ils réservent la place que Wine relit sur la pile.
      window: user32.func('__stdcall', 'GetForegroundWindow', 'intptr_t', new Array(8).fill('int')),
      isWindow: user32.func('bool __stdcall IsWindow(intptr_t hwnd)'),
      pid: user32.func('uint32_t __stdcall GetWindowThreadProcessId(intptr_t hwnd, _Out_ uint32_t *pid)'),
      open: kernel32.func('intptr_t __stdcall OpenProcess(uint32_t access, bool inherit, uint32_t pid)'),
      name: kernel32.func('bool __stdcall QueryFullProcessImageNameW(intptr_t process, uint32_t flags, _Out_ uint8_t *name, _Inout_ uint32_t *size)'),
      close: kernel32.func('bool __stdcall CloseHandle(intptr_t handle)'),
    };
  } catch (e) { api = false; module.exports.error = e.message; }
  return api;
}

function current() {
  const w = load();
  if (!w) return null;
  const hwnd = w.window(0, 0, 0, 0, 0, 0, 0, 0);
  if (!hwnd || !w.isWindow(hwnd)) return null;
  const pid = [0];
  w.pid(hwnd, pid);
  if (!pid[0]) return null;
  if (pid[0] === process.pid) return { self: true };
  const h = w.open(0x1000, false, pid[0]); // PROCESS_QUERY_LIMITED_INFORMATION
  if (!h) return null;
  try {
    const buf = Buffer.alloc(2048);
    const size = [1024];
    if (!w.name(h, 0, buf, size)) return null;
    const full = buf.toString('utf16le', 0, size[0] * 2);
    return { exe: path.win32.basename(full).toLowerCase(), path: full };
  } finally { w.close(h); }
}

/** Programmes ouverts qui ont une fenêtre, pour choisir un jeu dans une liste. */
function openApps() {
  if (process.platform !== 'win32') return Promise.resolve([]);
  const script = "[Console]::OutputEncoding=[Text.Encoding]::UTF8; Get-Process | Where-Object {$_.MainWindowHandle -ne 0 -and $_.MainWindowTitle} | Select-Object ProcessName,MainWindowTitle | ConvertTo-Json -Compress";
  return new Promise((resolve) => {
    execFile('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', script], { windowsHide: true, timeout: 12000, encoding: 'utf8' }, (err, out) => {
      if (err) return resolve([]);
      try {
        const list = [].concat(JSON.parse(out || '[]'));
        const skip = new Set(['aimant', 'explorer', 'textinputhost', 'applicationframehost', 'systemsettings']);
        const seen = new Map();
        for (const p of list) {
          const exe = `${p.ProcessName}.exe`.toLowerCase();
          if (!skip.has(p.ProcessName.toLowerCase()) && !seen.has(exe)) seen.set(exe, { exe, title: p.MainWindowTitle });
        }
        resolve([...seen.values()].sort((a, b) => a.title.localeCompare(b.title)));
      } catch { resolve([]); }
    });
  });
}

/**
 * Décide du profil à activer. `rules` : [{ exe, profile, on }].
 * Quand le jeu passe à l'arrière-plan, on revient au profil d'avant.
 */
class AutoProfile {
  constructor() { this.before = null; this.applied = null; }
  /** Renvoie le numéro du profil à activer, ou null s'il n'y a rien à faire. */
  decide(app, rules, profile) {
    if (!app || app.self) return null; // dans Aimant, on garde le profil qu'on est en train de régler
    const rule = rules.find((r) => r.on !== false && r.exe.toLowerCase() === app.exe);
    if (rule) {
      if (this.applied === app.exe) return null; // l'utilisateur peut changer à la main sans être contredit
      if (this.before === null) this.before = profile;
      this.applied = app.exe;
      return rule.profile === profile ? null : rule.profile;
    }
    if (this.before === null) return null;
    const back = this.before;
    this.before = null;
    this.applied = null;
    return back === profile ? null : back;
  }
}

module.exports = { current, openApps, AutoProfile, error: null };
