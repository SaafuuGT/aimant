'use strict';
const { contextBridge, ipcRenderer } = require('electron');
contextBridge.exposeInMainWorld('aimant', {
  do: (name, arg) => ipcRenderer.invoke('do', name, arg),
  on: (name, fn) => { if (['state', 'status', 'live', 'settings', 'max', 'update', 'mouse', 'mouseStatus', 'pads', 'padLive', 'batteries', 'goto'].includes(name)) ipcRenderer.on(name, (_e, d) => fn(d)); },
});
