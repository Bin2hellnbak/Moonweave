// Run with Node 22+, playwright-core and Chrome. Only update the current set,
// never the offline presets. The WebP, titles and play links share one order.
import { chromium } from 'playwright-core';
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync, existsSync, mkdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';

const directory = fileURLToPath(new URL('../assets/site-covers/current/', import.meta.url));
mkdirSync(directory, { recursive: true });
const manifest = join(directory, 'index.json');
const catalog = existsSync(manifest) ? JSON.parse(readFileSync(manifest, 'utf8')) : {};
const sources = {
  eon: ['https://eongames.co.uk/', '#rail .tile', '.tile-name', 'img'],
  pockets: ['https://mrpocketsgames.com/', '.collection .game-card', 'h3', 'img.cover'],
  bracket: ['https://bracketgames.co.uk/', '.game-list .game-card', 'h3', '.card-art img']
};

async function download(base, path, limit) {
  const url = new URL(path, base);
  if (url.origin !== new URL(base).origin) throw Error('Off-site asset');
  const response = await fetch(url, { redirect: 'error', signal: AbortSignal.timeout(20000) });
  if (!response.ok) throw Error('HTTP ' + response.status);
  const parts = [];
  for await (const part of response.body) {
    limit -= part.length;
    if (limit < 0) throw Error('Download too large');
    parts.push(part);
  }
  return { bytes: Buffer.concat(parts), type: response.headers.get('content-type')?.split(';')[0] };
}

async function refresh(page, key, [base, cards, title, cover]) {
  const html = (await download(base, '/', 1_000_000)).bytes.toString();
  // Parse inert markup. Do not navigate to site pages or run their scripts.
  const games = await page.evaluate(([html, cards, title, cover]) => {
    const doc = new DOMParser().parseFromString(html, 'text/html');
    return Array.from(doc.querySelectorAll(cards)).slice(0, 12).map(card => ({
      name: card.querySelector(title)?.textContent.trim().replace(/\s+/g, ' '),
      path: card.querySelector(cover)?.getAttribute('src'),
      // The cover links to the player. The heading can link to a separate info page.
      play: card.querySelector(cover)?.closest('a[href]')?.getAttribute('href')
    }));
  }, [html, cards, title, cover]);
  if (games.length < 2 || games.some(g => !g.name || g.name.length > 100 || !g.path || !g.play))
    throw Error('Missing game listings');
  const titles = games.map(g => g.name);
  const links = games.map(game => {
    const url = new URL(game.play, base);
    if (url.origin !== new URL(base).origin || url.username || url.password || url.pathname === '/')
      throw Error('Invalid game link');
    return url.href;
  });
  if (new Set(titles).size !== titles.length || new Set(links).size !== links.length)
    throw Error('Duplicate listings');
  const hash = createHash('sha256').update(JSON.stringify(titles));
  const pictures = [];
  for (const game of games) {
    const { bytes, type } = await download(base, game.path, 6_000_000);
    if (!/^image\/(jpeg|png|webp|avif|svg\+xml|gif)$/.test(type)) throw Error('Unexpected cover format');
    hash.update(bytes);
    pictures.push('data:' + type + ';base64,' + bytes.toString('base64'));
  }
  const version = hash.digest('hex').slice(0, 16);
  const file = join(directory, key + '.webp');
  if (catalog[key]?.version === version && existsSync(file)) {
    // A game can move without the artwork or title changing.
    console.log(key, JSON.stringify(catalog[key].links) === JSON.stringify(links) ? 'unchanged' : 'links updated');
    catalog[key] = { version, titles, links };
    return;
  }

  // Capture one compact row per site. Fail the whole row if any cover is broken.
  await page.setViewportSize({ width: games.length * 240, height: 144 });
  await page.evaluate(async urls => {
    document.body.style.cssText = 'margin:0;display:flex;background:#191622';
    document.body.replaceChildren();
    await Promise.all(urls.map(async url => {
      const image = new Image(240, 144);
      image.style.objectFit = 'cover';
      image.src = url;
      document.body.append(image);
      await image.decode();
      if (image.naturalWidth < 80 || image.naturalHeight < 45) throw Error('Invalid cover dimensions');
    }));
    await new Promise(done => requestAnimationFrame(() => requestAnimationFrame(done)));
  }, pictures);
  const session = await page.context().newCDPSession(page);
  const { data } = await session.send('Page.captureScreenshot', { format: 'webp', quality: 76 });
  await session.detach();
  const sheet = Buffer.from(data, 'base64');
  if (sheet.length < 1000 || sheet.length > 200_000) throw Error('Unexpected strip size');
  writeFileSync(file, sheet);
  catalog[key] = { version, titles, links };
  console.log(key, titles.length, 'covers,', sheet.length, 'bytes');
}

const browser = await chromium.launch({ channel: process.platform === 'win32' ? 'msedge' : 'chrome' });
try {
  for (const [key, source] of Object.entries(sources)) {
    const page = await browser.newPage();
    await page.route('**/*', route => route.abort());
    try {
      await refresh(page, key, source);
    } catch (error) {
      console.warn('::warning::' + key + ' kept its previous covers. ' + error.message.split('\n')[0]);
    } finally {
      await page.close();
    }
  }
  if (!Object.keys(catalog).length) throw Error('No usable cover sets');
  writeFileSync(manifest, JSON.stringify(catalog, null, 2) + '\n');
} finally {
  await browser.close();
}
