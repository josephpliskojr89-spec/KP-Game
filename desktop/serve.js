/* Which file the app serves for an address (v0.12.1, BIBLE §147). The
   game lives at app://game/; an address there names a file inside the
   game's folder, and its ?v= cache-buster is ignored. Anything else, an
   other host or a path that climbs out of the folder however it is
   spelled, is refused with null. Plain Node, so the battery tests it
   without Electron. */
'use strict';
const path = require('path');

const MIME = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png', '.ico': 'image/x-icon',
};

function resolveGameFile(root, address) {
  let url, rel;
  try { url = new URL(address); } catch (e) { return null; }
  if (url.protocol !== 'app:' || url.host !== 'game') return null;
  try { rel = decodeURIComponent(url.pathname); } catch (e) { return null; }
  if (rel.includes('\0')) return null;
  if (rel === '/' || rel === '') rel = '/index.html';
  root = path.resolve(root);
  const file = path.resolve(root, '.' + rel.replace(/\\/g, '/'));
  return file.startsWith(root + path.sep) ? file : null;
}

function mimeOf(file) { return MIME[path.extname(file).toLowerCase()] || 'application/octet-stream'; }

module.exports = { resolveGameFile, mimeOf, MIME };
