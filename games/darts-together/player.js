'use strict';

const canvas = document.querySelector('#canvas');
const player = document.querySelector('#player');
const fullscreen = document.querySelector('#fullscreen');
const loading = document.querySelector('#loading');
const status = document.querySelector('#status');
const progress = document.querySelector('#progress');
const retry = document.querySelector('#retry');
const warning = document.querySelector('#warning');
const build = new URL('./build/20261202/', location.href);
const totalBytes = 28989656;
let downloaded = 0;

const root = document.documentElement;
const systemTheme = window.matchMedia('(prefers-color-scheme: light)');
let appearance = {};
try { appearance = JSON.parse(localStorage.getItem('moonweave.appearance.v1') || '{}') || {}; } catch {}

function applyAppearance() {
  const { theme, accent } = appearance;
  root.dataset.theme = ['dark', 'light'].includes(theme) ? theme : (systemTheme.matches ? 'light' : 'dark');
  root.dataset.accent = ['blue', 'rose'].includes(accent) ? accent : 'purple';
  document.querySelector('meta[name="theme-color"]').content = getComputedStyle(root).getPropertyValue('--bg').trim();
}

applyAppearance();
systemTheme.addEventListener('change', applyAppearance);

const siteHeader = document.querySelector('.play-site-header');
let expanded = false;

function updateFullscreenLabel() {
  const label = document.fullscreenElement || expanded ? 'Exit fullscreen' : 'Enter fullscreen';
  fullscreen.setAttribute('aria-label', label);
  fullscreen.title = label;
}

function expandInWindow(active) {
  expanded = active;
  player.classList.toggle('is-expanded', active);
  document.body.classList.toggle('player-expanded', active);
  siteHeader.inert = active;
  updateFullscreenLabel();
  document.dispatchEvent(new Event('moonweave:player-view-change'));
}

fullscreen.hidden = false;
fullscreen.addEventListener('click', async () => {
  if (expanded) {
    expandInWindow(false);
  } else if (document.fullscreenElement) {
    await document.exitFullscreen();
  } else if (document.fullscreenEnabled) {
    try {
      await player.requestFullscreen();
    } catch {
      expandInWindow(true);
    }
  } else {
    expandInWindow(true);
  }
});
document.addEventListener('fullscreenchange', updateFullscreenLabel);
document.addEventListener('keydown', event => {
  if (event.key === 'Escape' && expanded) {
    expandInWindow(false);
    fullscreen.focus();
  }
});
retry.addEventListener('click', () => location.reload());

function showBanner(message, type) {
  if (type === 'error') {
    status.textContent = message;
    progress.hidden = true;
    retry.hidden = false;
    loading.hidden = false;
  } else {
    warning.textContent = message;
    warning.hidden = false;
  }
}

async function loadBuildFile(name, count, contentType) {
  // GitHub Pages serves these as ordinary files. Join them in order and
  // decompress explicitly so Unity receives the original, uncompressed bytes.
  const parts = await Promise.all(Array.from({ length: count }, async (_, index) => {
    const part = String(index + 1).padStart(2, '0');
    const response = await fetch(new URL(`${name}-${part}.part`, build));
    if (!response.ok) throw new Error(`Could not load ${name} part ${part} (${response.status}).`);
    const bytes = await response.arrayBuffer();
    downloaded += bytes.byteLength;
    progress.value = 0.65 * downloaded / totalBytes;
    return bytes;
  }));
  const stream = new Blob(parts).stream().pipeThrough(new DecompressionStream('gzip'));
  return new Response(stream, { headers: { 'Content-Type': contentType } }).blob();
}

async function start() {
  const urls = [];
  try {
    if (typeof createUnityInstance !== 'function') throw new Error('The Unity loader did not load.');
    const files = await Promise.all([
      loadBuildFile('data', 21, 'application/octet-stream'),
      loadBuildFile('wasm', 13, 'application/wasm'),
    ]);
    urls.push(...files.map(file => URL.createObjectURL(file)));
    status.textContent = 'Starting Darts Together!…';
    await createUnityInstance(canvas, {
      dataUrl: urls[0],
      codeUrl: urls[1],
      frameworkUrl: new URL('framework.js', build).href,
      streamingAssetsUrl: new URL('./StreamingAssets', location.href).href,
      fullscreenElementID: 'player',
      companyName: 'DefaultCompany',
      productName: 'Darts Together!',
      productVersion: '0.1.0',
      cacheControl: () => 'no-store',
      showBanner,
    }, value => { progress.value = 0.65 + 0.35 * value; });
    loading.hidden = true;
  } catch (error) {
    console.error(error);
    showBanner('Darts Together! couldn’t start. Try reloading the game.', 'error');
  } finally {
    urls.forEach(url => URL.revokeObjectURL(url));
  }
}

start();
