/* The bridge between the game's page and the app (v0.12.1, BIBLE §147).
   The page gets `kpDesktop` and nothing else of Electron: the saves, read
   and written as files through the main process, and a way to open their
   folder. The calls are synchronous so the engine's saves stay as they
   were in the browser: a save is done when the call returns. */
'use strict';
const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('kpDesktop', {
  platform: process.platform,
  store: {
    get: key => ipcRenderer.sendSync('store:get', String(key)),
    set: (key, value) => ipcRenderer.sendSync('store:set', String(key), String(value)),
    remove: key => ipcRenderer.sendSync('store:remove', String(key)),
    where: () => ipcRenderer.sendSync('store:where'),
  },
  openSaves: () => ipcRenderer.invoke('store:open'),
});
