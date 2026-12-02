'use strict';
const config = window.MOONWEAVE;
const root = document.documentElement;
const themeOptions = ['dark', 'light', 'system'];
const accentOptions = ['purple', 'blue', 'rose'];
const systemTheme = window.matchMedia('(prefers-color-scheme: light)');
const storageKey = 'moonweave.appearance.v1';
let saved = {};
try { saved = JSON.parse(localStorage.getItem(storageKey) || '{}') || {}; } catch {}
let theme = themeOptions.includes(saved.theme) ? saved.theme : config.defaultTheme;
let accent = accentOptions.includes(saved.accent) ? saved.accent : config.defaultAccent;
function applyAppearance() {
  root.dataset.theme = theme === 'system' ? (systemTheme.matches ? 'light' : 'dark') : theme;
  root.dataset.accent = accent;
  document.querySelectorAll('[data-theme-choice]').forEach(button => button.setAttribute('aria-pressed', String(button.dataset.themeChoice === theme)));
  document.querySelectorAll('[data-accent-choice]').forEach(button => button.setAttribute('aria-pressed', String(button.dataset.accentChoice === accent)));
  document.querySelector('meta[name="theme-color"]').content = root.dataset.theme === 'dark' ? '#100e18' : '#f7f5fc';
}
function saveAppearance() { try { localStorage.setItem(storageKey, JSON.stringify({theme, accent})); } catch {} }
applyAppearance();
systemTheme.addEventListener('change', applyAppearance);
document.querySelectorAll('[data-theme-choice]').forEach(button => button.addEventListener('click', () => { theme = button.dataset.themeChoice; applyAppearance(); saveAppearance(); }));
document.querySelectorAll('[data-accent-choice]').forEach(button => button.addEventListener('click', () => { accent = button.dataset.accentChoice; applyAppearance(); saveAppearance(); }));
document.querySelector('#reset-appearance').addEventListener('click', () => { theme = config.defaultTheme; accent = config.defaultAccent; applyAppearance(); saveAppearance(); });
const toggle = document.querySelector('#appearance-toggle');
const panel = document.querySelector('#appearance-panel');
function closePanel() { panel.hidden = true; toggle.setAttribute('aria-expanded', 'false'); }
toggle.addEventListener('click', () => { panel.hidden = !panel.hidden; toggle.setAttribute('aria-expanded', String(!panel.hidden)); });
document.addEventListener('click', event => { if (!panel.contains(event.target) && !toggle.contains(event.target)) closePanel(); });
document.addEventListener('keydown', event => { if (event.key === 'Escape' && !panel.hidden) { closePanel(); toggle.focus(); } });
document.querySelectorAll('[data-site-name]').forEach(element => { element.textContent = config.name; });
document.title = `${config.name} · A little space for games`;
document.querySelector('#site-intro').textContent = config.intro;
document.querySelector('#copyright').textContent = `© ${new Date().getFullYear()} ${config.name}`;
const grid = document.querySelector('#game-grid');
const detailsDialog = document.querySelector('#game-details');
const detailsMedia = detailsDialog.querySelector('.details-media');
const detailsTags = detailsDialog.querySelector('.details-tags');
let stopDetailsSlideshow;
function isDetailsBackdrop(event) {
  const box = detailsDialog.getBoundingClientRect();
  return event.target === detailsDialog &&
    (event.clientX < box.left || event.clientX >= box.right ||
     event.clientY < box.top || event.clientY >= box.bottom);
}

let startedOnDetailsBackdrop = false;
detailsDialog.addEventListener('pointerdown', event => {
  startedOnDetailsBackdrop = isDetailsBackdrop(event);
});
detailsDialog.addEventListener('click', event => {
  if (startedOnDetailsBackdrop && isDetailsBackdrop(event)) detailsDialog.close();
  startedOnDetailsBackdrop = false;
});
detailsDialog.addEventListener('close', () => {
  if (!detailsDialog.open) stopDetailsSlideshow?.();
  updateGameSlideshows();
});
const renderedGames = [];
function element(tag, className, text) { const node = document.createElement(tag); node.className = className; if (text) node.textContent = text; return node; }
config.games.forEach(game => {
  const url = new URL(game.url, location.href);
  if (!['https:', 'http:'].includes(url.protocol)) return;
  const card = element('article', 'game-card');
  const link = element('a', 'play-button', '▷  Play now');
  const external = url.origin !== location.origin;
  link.href = url.href;
  if (external) {
    link.target = '_blank';
    link.rel = 'noopener noreferrer';
  }
  link.setAttribute('aria-label', external ? `Play ${game.title} on ${game.platform} (opens in a new tab)` : `Play ${game.title}`);
  const cover = element('div', 'game-cover');
  const screenshots = game.screenshots?.length ? game.screenshots : [{ src: game.cover, alt: `${game.title} game artwork` }];
  const images = screenshots.map((shot, index) => {
    const image = element('img', 'cover-image' + (screenshots.length > 1 ? ' slideshow-slide' + (index === 0 ? ' is-active' : '') : ''));
    image.src = shot.src; image.alt = shot.alt; image.width = 1280; image.height = 720;
    image.decoding = 'async';
    image.setAttribute('aria-hidden', String(index !== 0));
    cover.append(image);
    return image;
  });
  cover.append(element('span', 'cover-label', game.platform));
  const body = element('div', 'game-body');
  body.append(element('h3', 'game-title', game.title), element('p', 'game-description', game.description));
  const tagValues = Array.isArray(game.tags) ? game.tags : (game.category ? [game.category] : []);
  const tags = [...new Set(tagValues.filter(tag => typeof tag === 'string').map(tag => tag.trim()).filter(Boolean))];
  if (tags.length) {
    const tagList = element('ul', 'game-tags');
    tagList.setAttribute('aria-label', `${game.title} tags`);
    tags.forEach(tag => tagList.append(element('li', 'game-tag', tag)));
    body.append(tagList);
  }
  const bottom = element('div', 'card-bottom');
  const actions = element('div', 'game-actions');
  actions.append(link);
  const details = element('button', 'details-button', 'Details');
  details.type = 'button';
  details.setAttribute('aria-label', `Details about ${game.title}`);
  details.setAttribute('aria-haspopup', 'dialog');
  details.addEventListener('click', () => {
    detailsDialog.querySelector('h2').textContent = game.title;
    detailsDialog.querySelector('.details-description').textContent = game.details?.description || game.description;
    const facts = detailsDialog.querySelector('dl');
    facts.replaceChildren();
    for (const [label, value] of [
      ['Players', game.details?.players],
      ['Platform', game.platform]
    ]) {
      if (value) facts.append(element('dt', '', label), element('dd', '', value));
    }
    stopDetailsSlideshow?.();
    const preview = cover.cloneNode(true);
    const slides = [...preview.querySelectorAll('.cover-image')];
    slides.forEach((image, index) => {
      image.classList.toggle('is-active', index === 0 && slides.length > 1);
      image.setAttribute('aria-hidden', String(index !== 0));
    });
    detailsMedia.replaceChildren(preview);
    const tagList = body.querySelector('.game-tags');
    detailsTags.replaceChildren(...(tagList ? [tagList.cloneNode(true)] : []));
    stopDetailsSlideshow = slides.length > 1
      ? createSlideshow(detailsMedia, preview, slides, game.title)
      : undefined;
    detailsDialog.showModal();
    updateGameSlideshows();
  });
  actions.append(details);
  bottom.append(actions, element('span', 'platform-note', external ? `Opens on ${game.platform}` : 'Play in browser'));
  body.append(bottom); card.append(cover, body); grid.append(card);
  const entry = { card, tags, hasSlideshow: images.length > 1, slideshowActive: false };
  renderedGames.push(entry);
  if (entry.hasSlideshow) {
    createSlideshow(card, cover, images, game.title, () => entry.slideshowActive);
  }
});

const updateGameSlideshows = watchGameSlideshows(renderedGames.filter(game => game.hasSlideshow));
createGameFilters(renderedGames);

function watchGameSlideshows(games) {
  const touchViewport = window.matchMedia('(hover: none) and (pointer: coarse)');
  let hoveredGame;
  let frame = null;

  function update() {
    let activeGame;
    if (!document.hidden && !detailsDialog.open) {
      if (touchViewport.matches) {
        const viewport = document.documentElement;
        const width = viewport.clientWidth;
        const height = viewport.clientHeight;
        let closestDistance = Infinity;
        for (const game of games) {
          if (game.card.hidden) continue;
          const box = game.card.getBoundingClientRect();
          if (box.bottom <= 0 || box.top >= height || box.right <= 0 || box.left >= width) continue;
          const dx = (box.left + box.right - width) / 2;
          const dy = (box.top + box.bottom - height) / 2;
          const distance = dx * dx + dy * dy;
          if (distance < closestDistance) {
            activeGame = game;
            closestDistance = distance;
          }
        }
      } else if (hoveredGame && !hoveredGame.card.hidden) {
        activeGame = hoveredGame;
      }
    }
    for (const game of games) {
      const active = game === activeGame;
      if (game.slideshowActive === active) continue;
      game.slideshowActive = active;
      game.card.dispatchEvent(new Event('slideshowvisibilitychange'));
    }
  }

  function updateOnFrame() {
    if (frame !== null) return;
    frame = requestAnimationFrame(() => {
      frame = null;
      update();
    });
  }

  for (const game of games) {
    game.card.addEventListener('pointerenter', event => {
      if (event.pointerType !== 'mouse') return;
      hoveredGame = game;
      update();
    });
    game.card.addEventListener('pointerleave', event => {
      if (event.pointerType !== 'mouse' || hoveredGame !== game) return;
      hoveredGame = undefined;
      update();
    });
  }
  window.addEventListener('scroll', updateOnFrame, { passive: true });
  window.addEventListener('resize', updateOnFrame);
  window.addEventListener('load', updateOnFrame);
  touchViewport.addEventListener('change', update);
  document.addEventListener('visibilitychange', update);
  update();
  return update;
}

function createGameFilters(games) {
  const row = document.querySelector('#game-filters');
  const status = document.querySelector('#filter-status');
  const labels = new Map();
  games.forEach(game => game.tags.forEach(tag => {
    const key = tag.toLowerCase();
    if (!labels.has(key)) labels.set(key, tag);
  }));
  const filters = [
    { key: null, label: 'All games' },
    ...[...labels].map(([key, label]) => ({ key, label })).sort((a, b) => a.label.localeCompare(b.label))
  ];
  row.replaceChildren();
  const matches = (game, key) => key === null || game.tags.some(tag => tag.toLowerCase() === key);
  const buttons = filters.map(filter => {
    const button = element('button', 'game-filter');
    button.type = 'button';
    button.setAttribute('aria-controls', 'game-grid');
    button.setAttribute('aria-pressed', String(filter.key === null));
    const count = games.filter(game => matches(game, filter.key)).length;
    const badge = element('span', 'filter-count', String(count));
    if (filter.key === null) badge.id = 'filter-count';
    button.append(document.createTextNode(filter.label + ' '), badge);
    button.addEventListener('click', () => {
      games.forEach(game => {
        game.card.hidden = !matches(game, filter.key);
      });
      updateGameSlideshows();
      buttons.forEach((item, index) => item.setAttribute('aria-pressed', String(filters[index].key === filter.key)));
      status.textContent = filter.key === null
        ? `Showing all ${count} ${count === 1 ? 'game' : 'games'}.`
        : `Showing ${count} ${count === 1 ? 'game' : 'games'} tagged ${filter.label}.`;
    });
    row.append(button);
    return button;
  });
}

function createSlideshow(card, cover, images, title, canPlay = () => true) {
  const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
  const interval = 4500;
  const manualDelay = 10000;
  let current = 0;
  let timer = null;
  let holdUntil = 0;
  let gesture = null;
  card.classList.add('has-slideshow');
  images.forEach(image => { image.draggable = false; });

  const controls = element('div', 'slideshow-controls');
  controls.setAttribute('role', 'group');
  controls.setAttribute('aria-label', `${title} screenshots`);
  for (const [direction, label, glyph] of [[-1, 'Previous', '‹'], [1, 'Next', '›']]) {
    const button = element('button', 'slideshow-arrow ' + (direction < 0 ? 'slideshow-prev' : 'slideshow-next'), glyph);
    button.type = 'button';
    button.setAttribute('aria-label', `${label} ${title} screenshot`);
    button.addEventListener('click', () => navigate(direction));
    controls.append(button);
  }
  // Screenshot navigation is separate from the Play now link.
  card.append(controls);

  function show(index, reset = false) {
    const next = (index + images.length) % images.length;
    if (!reset && (!images[next].complete || !images[next].naturalWidth)) return;
    current = next;
    images.forEach((image, i) => {
      image.classList.toggle('is-active', i === current);
      image.setAttribute('aria-hidden', String(i !== current));
    });
  }
  function schedule() {
    clearTimeout(timer);
    timer = null;
    if (!canPlay()) {
      holdUntil = 0;
      gesture = null;
      if (current !== 0) show(0, true);
      return;
    }
    if (reducedMotion.matches || document.hidden || card.hidden || gesture) return;
    timer = setTimeout(() => {
      show(current + 1);
      schedule();
    }, Math.max(interval, holdUntil - Date.now()));
  }
  function navigate(direction) {
    if (!canPlay()) return;
    show(current + direction);
    holdUntil = Date.now() + manualDelay;
    schedule();
  }
  cover.addEventListener('pointerdown', event => {
    if (!canPlay() || event.pointerType !== 'touch' || !event.isPrimary) return;
    gesture = { id: event.pointerId, x: event.clientX, y: event.clientY };
    cover.setPointerCapture(event.pointerId);
    schedule();
  });
  cover.addEventListener('pointerup', event => {
    if (!gesture || gesture.id !== event.pointerId) return;
    const dx = event.clientX - gesture.x;
    const dy = event.clientY - gesture.y;
    gesture = null;
    if (Math.abs(dx) >= 40 && Math.abs(dx) > Math.abs(dy) * 1.2) {
      event.preventDefault();
      navigate(dx < 0 ? 1 : -1);
    } else schedule();
  });
  cover.addEventListener('pointercancel', () => { gesture = null; schedule(); });
  reducedMotion.addEventListener('change', schedule);
  document.addEventListener('visibilitychange', schedule);
  card.addEventListener('slideshowvisibilitychange', schedule);
  schedule();
  return () => {
    clearTimeout(timer);
    reducedMotion.removeEventListener('change', schedule);
    document.removeEventListener('visibilitychange', schedule);
    card.removeEventListener('slideshowvisibilitychange', schedule);
  };
}
