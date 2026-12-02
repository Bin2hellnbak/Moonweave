// Updates the site's cache version and rebuilds every game page from index.html.
//
// Run from the repo root after changing any file in css/ or js/, or after adding a game:
//   node tools/build-pages.mjs
//
// index.html is the only page you edit by hand. Each game in js/content.js that has a
// webBuild gets its own games/<name>/index.html: a copy of index.html with the game's
// title, so links straight to a game work. Don't edit those copies; they are overwritten.

import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const read = file => readFileSync(join(root, file), 'utf8');

// One cache version for all of css/ and js/, e.g. 20261202-1745 (UTC).
const version = new Date().toISOString().slice(0, 16).replace(/[-:]/g, '').replace('T', '-');
const home = read('index.html')
  .replace(/((?:href|src)="(?:css|js)\/[\w-]+\.(?:css|js))(?:\?v=[^"]*)?"/g, `$1?v=${version}"`);
writeFileSync(join(root, 'index.html'), home);

const sandbox = { window: {} };
vm.runInNewContext(read('js/content.js'), sandbox);
const site = sandbox.window.MOONWEAVE;

const escape = text => text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

for (const game of site.games.filter(game => game.webBuild)) {
  const page = home
    .replace('<html lang="en"', '<html lang="en" data-view="game"')
    .replace(/<title>[^<]*<\/title>/, `<title>${escape(game.title)} · ${escape(site.name)}</title>`);
  const file = join(root, game.url, 'index.html');
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, page);
  console.log(`Built ${game.url}index.html`);
}
console.log(`Cache version: ${version}`);
