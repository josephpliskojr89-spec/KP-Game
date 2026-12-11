/* The desktop app's saves (v0.12.1, BIBLE §147): one file per key in a
   folder, with no cap. The page reaches it through the preload's
   `kpDesktop.store` and the engine's storage door (KP.store in save.js).
   A key is a plain name: anything that could reach outside the folder is
   refused. A write lands whole or not at all: it goes to a temporary file
   first, which then takes the save's name. Plain Node, so the battery
   tests it without Electron. */
'use strict';
const fs = require('fs');
const path = require('path');

const KEY = /^[A-Za-z0-9_-][A-Za-z0-9_.-]{0,119}$/;

function createStore(dir) {
  const fileOf = key => {
    key = String(key);
    if (!KEY.test(key) || key.includes('..')) throw new Error('not a save name: ' + JSON.stringify(key));
    return path.join(dir, key + '.json');
  };
  let seq = 0;
  return {
    dir,
    // the save under this name, or null when there is none or it cannot be read
    get(key) {
      try { return fs.readFileSync(fileOf(key), 'utf8'); }
      catch (e) { return null; }
    },
    // true when the save is on disk whole; false when it is not, and the save before it stands
    set(key, value) {
      let tmp = null;
      try {
        const file = fileOf(key);
        fs.mkdirSync(dir, { recursive: true });
        tmp = file + '.' + process.pid + '.' + (++seq) + '.tmp';
        fs.writeFileSync(tmp, String(value), 'utf8');
        fs.renameSync(tmp, file);
        return true;
      } catch (e) {
        if (tmp) { try { fs.rmSync(tmp, { force: true }); } catch (e2) { /* nothing left to do */ } }
        return false;
      }
    },
    remove(key) {
      try { fs.rmSync(fileOf(key), { force: true }); return true; }
      catch (e) { return false; }
    },
  };
}

module.exports = { createStore, KEY };
