// Updates the site's cache version, rebuilds every game page from index.html, and writes the
// link preview tags (the card shown when a link is shared on Discord, WhatsApp, iMessage...).
//
// Run from the repo root after changing any file in css/ or js/, or after adding a game:
//   node tools/build-pages.mjs
//
// index.html is the only page you edit by hand. Each game in js/content.js that has a
// webBuild gets its own games/<name>/index.html: a copy of index.html with the game's
// title and link preview, so links straight to a game work and look good when shared.
// Don't edit those copies; they are overwritten.
//
// Preview images live in assets/previews/ (made by tools/make-previews.py): moonweave.jpg for
// the homepage and <name>.jpg per game. A game without one uses its cover (unless it's an SVG,
// which apps can't show), or else the homepage image.

import { createHash } from 'node:crypto';
import { existsSync, readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const read = file => readFileSync(join(root, file), 'utf8');

const sandbox = { window: {} };
vm.runInNewContext(read('js/content.js'), sandbox);
const site = sandbox.window.MOONWEAVE;

// The site's address, from the custom domain GitHub Pages serves it on.
const origin = 'https://' + read('CNAME').trim().replace(/^https?:\/\//, '').replace(/\/+$/, '');

const escape = text => String(text).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const slug = game => game.url.replace(/\/+$/, '').split('/').pop();
const withoutQuery = path => path.replace(/\?.*$/, '');

// A full image address, with a short fingerprint so apps fetch it again when the image changes.
function imageUrl(path) {
  const hash = createHash('sha1').update(readFileSync(join(root, path))).digest('hex').slice(0, 10);
  return `${origin}/${path}?v=${hash}`;
}

function previewImage(game) {
  const own = `assets/previews/${slug(game)}.jpg`;
  if (existsSync(join(root, own))) return own;
  const cover = game.cover && withoutQuery(game.cover);
  if (cover && !cover.endsWith('.svg') && existsSync(join(root, cover))) return cover;
  return 'assets/previews/moonweave.jpg';
}

// The block of tags between the "Link previews" comments in a page's <head>.
function previewTags({ title, description, path, image, imageAlt }) {
  const url = `${origin}/${path}`;
  const lines = [
    `<meta name="description" content="${escape(description)}">`,
    `<link rel="canonical" href="${url}">`,
    `<meta property="og:type" content="website">`,
    `<meta property="og:site_name" content="${escape(site.name)}">`,
    `<meta property="og:locale" content="en_GB">`,
    `<meta property="og:title" content="${escape(title)}">`,
    `<meta property="og:description" content="${escape(description)}">`,
    `<meta property="og:url" content="${url}">`,
    `<meta property="og:image" content="${imageUrl(image)}">`,
    `<meta property="og:image:type" content="image/${image.endsWith('.png') ? 'png' : image.endsWith('.webp') ? 'webp' : 'jpeg'}">`,
    ...(image.startsWith('assets/previews/') ? ['<meta property="og:image:width" content="1200">', '<meta property="og:image:height" content="630">'] : []),
    `<meta property="og:image:alt" content="${escape(imageAlt)}">`,
    `<meta name="twitter:card" content="summary_large_image">`,
    `<meta name="twitter:title" content="${escape(title)}">`,
    `<meta name="twitter:description" content="${escape(description)}">`,
    `<meta name="twitter:image" content="${imageUrl(image)}">`,
    `<meta name="twitter:image:alt" content="${escape(imageAlt)}">`,
  ];
  return '<!-- Link previews: written by tools/build-pages.mjs -->\n  ' + lines.join('\n  ') + '\n  <!-- /Link previews -->';
}

const PREVIEW_BLOCK = /<!-- Link previews: written by tools\/build-pages\.mjs -->[\s\S]*?<!-- \/Link previews -->/;
const setPreview = (html, tags) => {
  if (!PREVIEW_BLOCK.test(html)) throw new Error('A page is missing its "Link previews" comments.');
  return html.replace(PREVIEW_BLOCK, tags);
};

// One cache version for all of css/ and js/, e.g. 20261202-1745 (UTC).
const version = new Date().toISOString().slice(0, 16).replace(/[-:]/g, '').replace('T', '-');
const home = setPreview(
  read('index.html').replace(/((?:href|src)="(?:css|js)\/[\w-]+\.(?:css|js))(?:\?v=[^"]*)?"/g, `$1?v=${version}"`),
  previewTags({
    title: `${site.name} · A little space for games`,
    description: `${site.intro} Free to play in your browser, on your phone or computer.`,
    path: '',
    image: 'assets/previews/moonweave.jpg',
    imageAlt: `${site.name}: a little space for games, made to be played`,
  }));
writeFileSync(join(root, 'index.html'), home);

for (const game of site.games.filter(game => game.webBuild)) {
  const page = setPreview(home, previewTags({
    title: game.title,
    description: `${game.description} Free to play in your browser on ${site.name}.`,
    path: game.url,
    image: previewImage(game),
    imageAlt: `${game.title} cover art`,
  }))
    .replace('<html lang="en"', '<html lang="en" data-view="game"')
    .replace(/<title>[^<]*<\/title>/, `<title>${escape(game.title)} · ${escape(site.name)}</title>`);
  const file = join(root, game.url, 'index.html');
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, page);
  console.log(`Built ${game.url}index.html`);
}

const privacy = 'privacy/index.html';
writeFileSync(join(root, privacy), setPreview(read(privacy), previewTags({
  title: `Privacy · ${site.name}`,
  description: `What ${site.name} keeps when you play or sign in, and why. No adverts, no tracking, and you can delete your account at any time.`,
  path: 'privacy/',
  image: 'assets/previews/moonweave.jpg',
  imageAlt: `${site.name}: a little space for games, made to be played`,
})));
console.log(`Updated ${privacy}`);
console.log(`Cache version: ${version}`);
