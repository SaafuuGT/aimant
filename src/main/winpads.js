'use strict';
/** Ce que Windows sait faire avec une manette : couper son Bluetooth, et la batterie des manettes Xbox. */
let bt = null;
let xi = null;

/** « a0b1c2d3e4f5 » : coupe la liaison Bluetooth classique (une manette s'éteint alors d'elle-même). L'appareil reste appairé. Vrai si Windows l'a fait. */
function disconnect(mac) {
  const hex = String(mac || '').replace(/[^0-9a-f]/gi, '');
  if (process.platform !== 'win32' || hex.length !== 12) return false;
  if (!bt) {
    const koffi = require('koffi');
    const api = koffi.load('bthprops.cpl');
    const k = koffi.load('kernel32.dll');
    bt = {
      first: api.func('intptr_t __stdcall BluetoothFindFirstRadio(uint8_t *params, _Out_ intptr_t *radio)'),
      next: api.func('bool __stdcall BluetoothFindNextRadio(intptr_t find, _Out_ intptr_t *radio)'),
      end: api.func('bool __stdcall BluetoothFindRadioClose(intptr_t find)'),
      ioctl: k.func('bool __stdcall DeviceIoControl(intptr_t h, uint32_t code, uint8_t *input, uint32_t n, void *out, uint32_t m, _Out_ uint32_t *got, void *overlapped)'),
      close: k.func('bool __stdcall CloseHandle(intptr_t h)'),
    };
  }
  const address = Buffer.alloc(8);
  Buffer.from(hex, 'hex').reverse().copy(address);
  const params = Buffer.from([4, 0, 0, 0]); // BLUETOOTH_FIND_RADIO_PARAMS : sa taille
  const radio = [0];
  const find = bt.first(params, radio);
  if (!find) return false;
  let done = false;
  try {
    do {
      done = bt.ioctl(radio[0], 0x41000c, address, 8, null, 0, [0], null); // IOCTL_BTH_DISCONNECT_DEVICE
      bt.close(radio[0]);
    } while (!done && bt.next(find, radio));
  } finally { bt.end(find); }
  return done;
}

const LEVELS = ['empty', 'low', 'medium', 'full'];
/** Manettes XInput : [{ index, wired, level }]. À n'appeler que si une est branchée : interroger une place vide coûte cher. */
function xbox() {
  if (process.platform !== 'win32') return [];
  if (!xi) xi = require('koffi').load('xinput1_4.dll').func('uint32_t __stdcall XInputGetBatteryInformation(uint32_t index, uint8_t type, _Out_ uint8_t *info)');
  const out = [];
  for (let index = 0; index < 4; index++) {
    const info = Buffer.alloc(2);
    if (xi(index, 0, info) !== 0 || info[0] === 0) continue;
    out.push({ index, wired: info[0] === 1, level: info[0] === 2 || info[0] === 3 ? LEVELS[info[1]] || null : null });
  }
  return out;
}

module.exports = { disconnect, xbox };
