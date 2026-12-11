/* Copies the game into desktop/game for the app to serve (v0.12.1, BIBLE
   §147): the page, its stylesheet, its scripts and its icon. The browser
   build's service worker is left out; the app does not use one.
   Run: node stage.js (npm start and npm run dist run it first). */
'use strict';
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const OUT = path.join(__dirname, 'game');
const PARTS = ['index.html', 'manifest.json', 'icon.svg', 'css', 'js'];

fs.rmSync(OUT, { recursive: true, force: true });
fs.mkdirSync(OUT, { recursive: true });
let files = 0;
for (const part of PARTS) {
  const from = path.join(ROOT, part);
  if (!fs.existsSync(from)) { console.error('stage: missing ' + part); process.exit(1); }
  fs.cpSync(from, path.join(OUT, part), { recursive: true });
}
(function count(d) { for (const f of fs.readdirSync(d, { withFileTypes: true })) f.isDirectory() ? count(path.join(d, f.name)) : files++; })(OUT);
const version = (fs.readFileSync(path.join(ROOT, 'js/engine/constants.js'), 'utf8').match(/VERSION: '([\d.]+)'/) || [])[1];
const pkg = require('./package.json').version;
if (version !== pkg) { console.error('stage: the game is v' + version + ' but desktop/package.json says ' + pkg); process.exit(1); }
console.log('staged v' + version + ': ' + files + ' files in desktop/game');
