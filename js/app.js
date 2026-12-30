'use strict';
const config = window.MOONWEAVE;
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
const genreLabels = new Map((config.genreTags || []).map(label => [label.toLowerCase(), label]));
function element(tag, className, text) { const node = document.createElement(tag); node.className = className; if (text) node.textContent = text; return node; }
// Keep the 16:9 frame, but don't paint a missing image icon or alt text.
function waitForArtwork(image) {
  image.hidden = true;
  image.addEventListener('load', () => { image.hidden = false; }, { once: true });
}

function addGameCard(game) {
  const url = new URL(game.url, document.baseURI);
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
    if (shot.src) image.src = shot.src;
    else waitForArtwork(image);
    image.alt = shot.alt; image.width = 1280; image.height = 720;
    image.decoding = 'async';
    image.setAttribute('aria-hidden', String(index !== 0));
    cover.append(image);
    return image;
  });
  const body = element('div', 'game-body');
  body.append(element('h3', 'game-title', game.title), element('p', 'game-description', game.description));
  const tagValues = Array.isArray(game.tags) ? game.tags : (game.category ? [game.category] : []);
  const tags = [...new Set(tagValues
    .filter(tag => typeof tag === 'string')
    .map(tag => tag.trim())
    .filter(Boolean)
    .map(tag => genreLabels.get(tag.toLowerCase()) || tag))];
  const actions = element('div', 'game-actions');
  const details = element('button', 'details-button', 'About');
  details.type = 'button';
  details.setAttribute('aria-label', `About ${game.title}`);
  details.setAttribute('aria-haspopup', 'dialog');
  details.addEventListener('click', () => {
    detailsDialog.querySelector('h2').textContent = game.title;
    detailsDialog.querySelector('.details-description').textContent = game.details?.description || game.description;
    const facts = detailsDialog.querySelector('dl');
    facts.replaceChildren();
    for (const [label, value] of [
      ['Players', game.details?.players],
      ['Platform', game.platform],
      ['Credits', game.details?.credit]
    ]) {
      if (value) facts.append(element('dt', '', label), element('dd', '', value));
    }
    stopDetailsSlideshow?.();
    const preview = cover.cloneNode(true);
    preview.classList.remove('is-fading');
    if (game.showPlatformBadge !== false) preview.append(element('span', 'cover-label', game.platform));
    const slides = [...preview.querySelectorAll('.cover-image')];
    slides.forEach((image, index) => {
      // Cloning copies the hidden flag but not the load listener.
      if (image.hidden) waitForArtwork(image);
      image.style.transform = '';
      image.classList.remove('is-adjacent');
      image.classList.toggle('is-active', index === 0 && slides.length > 1);
      image.setAttribute('aria-hidden', String(index !== 0));
    });
    detailsMedia.replaceChildren(preview);
    // Play straight from the details: the same link as the card's Play button. Close the
    // details first so the game (or the new tab) isn't hidden behind them.
    const play = link.cloneNode(true);
    play.classList.add('details-play');
    play.addEventListener('click', () => detailsDialog.close());
    detailsDialog.querySelector('.details-play-slot').replaceChildren(play);
    detailsTags.replaceChildren();
    if (tags.length) {
      const tagList = element('ul', 'game-tags');
      tagList.setAttribute('aria-label', `${game.title} tags`);
      tags.forEach(tag => tagList.append(element('li', 'game-tag', tag)));
      detailsTags.append(tagList);
    }
    stopDetailsSlideshow = slides.length > 1
      ? createSlideshow(detailsMedia, preview, slides, game.title)
      : undefined;
    detailsDialog.showModal();
    updateGameSlideshows();
  });
  actions.append(link, details);
  body.append(actions);
  if (external) body.append(element('span', 'platform-note', `Opens on ${game.platform}`));
  card.append(cover, body); grid.append(card);
  const entry = { card, tags, hasSlideshow: images.length > 1, slideshowActive: false };
  renderedGames.push(entry);
  if (entry.hasSlideshow) {
    entry.stopSlideshow = createSlideshow(card, cover, images, game.title, () => entry.slideshowActive);
    for (const type of ['pointerenter', 'pointerleave']) {
      card.addEventListener(type, event => {
        if (event.pointerType !== 'mouse') return;
        entry.hovered = type === 'pointerenter';
        updateGameSlideshows();
      });
    }
  }
  return entry;
}
config.games.forEach(addGameCard);

// A private card only exists during the session which fetched it.
document.addEventListener('moonweave:catalogue', ({ detail }) => {
  const current = document.querySelector('.game-filter[aria-pressed="true"]')?.firstChild?.textContent;
  const { file, signal, cover } = detail.webBuild.access;
  const gallery = Array.isArray(detail.gallery) ? detail.gallery : [];
  if (gallery.length) {
    detail.screenshots = [
      { src: detail.cover, alt: detail.title + ' game artwork' },
      ...gallery.map(shot => ({ alt: shot.alt }))
    ];
  }
  const entry = addGameCard(detail);
  if (!entry) return;
  const images = entry.card.querySelectorAll('.cover-image');
  const urls = [];
  function setImage(index, url) {
    if (!url || signal.aborted) return;
    images[index].src = url;
    if (detailsDialog.open && detailsDialog.querySelector('h2').textContent === detail.title) {
      const image = detailsMedia.querySelectorAll('.cover-image')[index];
      if (image) image.src = url;
    }
  }
  cover?.then(url => setImage(0, url));

  // Use the same verified session as the player. Skip downloads on direct game links.
  let observer;
  function loadGallery() {
    observer?.disconnect();
    gallery.forEach(async (shot, index) => {
      try {
        const bytes = await file(shot.file);
        if (signal.aborted) return;
        const url = URL.createObjectURL(new Blob([bytes], { type: 'image/webp' }));
        urls.push(url);
        setImage(index + 1, url);
      } catch {
        // A missing screenshot must leave the rest of the gallery playable.
      }
    });
  }
  if (gallery.length && 'IntersectionObserver' in window) {
    observer = new IntersectionObserver(entries => {
      if (entries.some(item => item.isIntersecting)) loadGallery();
    }, { rootMargin: '180px' });
    observer.observe(entry.card);
  } else if (gallery.length) loadGallery();
  createGameFilters(renderedGames);
  const buttons = [...document.querySelectorAll('.game-filter')];
  (buttons.find(item => item.firstChild.textContent === current) || buttons[0])?.click();
  signal.addEventListener('abort', () => {
    observer?.disconnect();
    entry.stopSlideshow?.();
    urls.forEach(url => URL.revokeObjectURL(url));
    entry.card.remove();
    renderedGames.splice(renderedGames.indexOf(entry), 1);
    if (detailsDialog.querySelector('h2').textContent === detail.title) {
      detailsDialog.close();
      detailsMedia.replaceChildren();
      detailsDialog.querySelector('h2').textContent = '';
      detailsDialog.querySelector('.details-description').textContent = '';
      detailsDialog.querySelector('dl').replaceChildren();
      detailsDialog.querySelector('.details-play-slot').replaceChildren();
      detailsTags.replaceChildren();
    }
    createGameFilters(renderedGames);
    document.querySelector('.game-filter')?.click();
  }, { once: true });
});

const updateGameSlideshows = watchGameSlideshows(renderedGames);
createGameFilters(renderedGames);
setupSiteStrips();

function setupSiteStrips() {
  const section = document.querySelector('#other-sites');
  const base = new URL('assets/site-covers/', document.baseURI).href;
  let catalog;

  function validGameLink(link, origin) {
    try {
      const url = new URL(link);
      return url.origin === origin && url.protocol === 'https:' && !url.username && !url.password && url.pathname !== '/';
    } catch { return false; }
  }

  async function loadStrip(strip) {
    const key = strip.dataset.covers;
    const site = strip.closest('.other-site-card').querySelector('.other-site-visit');
    catalog ??= fetch(base + 'current/index.json', { signal: AbortSignal.timeout?.(5000) })
      .then(response => response.json()).catch(() => ({}));
    const current = (await catalog)?.[key];
    let titles = strip.dataset.presets.split('|');
    let links = strip.dataset.links.split('|').map(path => new URL(path, site.href).href);
    let url = base + 'presets/' + key + '.webp';
    if (/^[a-f0-9]{16}$/.test(current?.version) && Array.isArray(current.titles) &&
        current.titles.length >= 2 && current.titles.length <= 12 &&
        current.titles.every(title => typeof title === 'string' && title.trim()) &&
        Array.isArray(current.links) && current.links.length === current.titles.length &&
        current.links.every(link => validGameLink(link, site.origin))) {
      const image = new Image();
      try {
        const response = await fetch(base + 'current/' + key + '.webp?v=' + current.version,
          { signal: AbortSignal.timeout?.(6000) });
        if (!response.ok) throw Error('Missing cover sheet');
        image.src = URL.createObjectURL(await response.blob());
        await image.decode();
        if (image.naturalWidth === current.titles.length * 240 && image.naturalHeight === 144) {
          titles = current.titles;
          links = current.links;
          url = image.src;
        }
      } catch { /* Keep the matching preset titles, links and sheet together. */ }
      if (image.src && url !== image.src) URL.revokeObjectURL(image.src);
    }
    const track = element('div', 'strip-track');
    const group = element('div', 'strip-group');
    group.style.setProperty('--covers', 'url("' + url + '")');
    group.style.setProperty('--count', titles.length);
    // Four slots cover the widest card, even if a site's catalogue shrinks.
    const slots = Math.ceil(4 / titles.length) * titles.length;
    for (let i = 0; i < slots; i++) {
      const index = i % titles.length;
      const title = titles[index];
      const item = element('a', 'strip-game', title.split(': ')[0]);
      item.href = links[index];
      item.setAttribute('aria-label', 'Play ' + title);
      if (i >= titles.length) {
        item.tabIndex = -1;
        item.setAttribute('aria-hidden', 'true');
      }
      item.style.setProperty('--position', (100 * index / (titles.length - 1)) + '%');
      group.append(item);
    }
    const copy = group.cloneNode(true);
    copy.setAttribute('aria-hidden', 'true');
    for (const link of copy.children) link.tabIndex = -1;
    track.append(group, copy);
    track.style.animationDuration = (slots * 10) + 's';
    if (navigator.maxTouchPoints) {
      // Native horizontal scrolling needs room to coast in either direction.
      // Seven sets share the same image. The extra end copy fills the CSS loop.
      const buffer = element('div', 'strip-buffer');
      for (let i = 0; i < 6; i++) track.append(copy.cloneNode(true));
      buffer.append(track);
      strip.classList.add('native-strip');
      strip.append(buffer);
    } else {
      strip.append(track);
    }
    enableStripControls(strip, track);
    strip.addEventListener('focusin', event => {
      if (event.target.matches('.strip-game:focus-visible')) {
        event.target.scrollIntoView({ block: 'nearest', inline: 'center', behavior: 'instant' });
      }
    });
  }

  // Only request sheets near the viewport. CSS handles every frame of the loop.
  const observer = new IntersectionObserver(entries => {
    for (const { target, isIntersecting } of entries) {
      target.classList.toggle('in-range', isIntersecting);
      if (isIntersecting && !target.dataset.started) {
        target.dataset.started = 'true';
        loadStrip(target);
      }
    }
  }, { rootMargin: '160px 0px' });
  section.querySelectorAll('.site-strip').forEach(strip => observer.observe(strip));
}

function enableStripControls(strip, track) {
  let press;
  let resumeTimer;
  let dragged = false;

  function hold() {
    clearTimeout(resumeTimer);
    strip.classList.add('manual');
  }
  function release() {
    clearTimeout(resumeTimer);
    resumeTimer = setTimeout(() => strip.classList.remove('manual'), 5000);
  }
  if (strip.classList.contains('native-strip')) {
    let touching = false;
    let movedSideways = false;
    let lastLeft = 0;
    let settleTimer;
    // Reposition by whole sets only when the browser has finished gliding.
    // This leaves the visible covers and the CSS animation phase unchanged.
    function center() {
      if (touching || !track.lastElementChild.offsetWidth) return;
      const width = track.firstElementChild.offsetWidth;
      strip.scrollLeft = 3 * width + (strip.scrollLeft % width);
      lastLeft = strip.scrollLeft;
    }
    function settle() {
      clearTimeout(settleTimer);
      settleTimer = setTimeout(center, 200);
      release();
    }
    strip.addEventListener('scroll', () => {
      if (strip.scrollLeft === lastLeft || !track.lastElementChild.offsetWidth) return;
      lastLeft = strip.scrollLeft;
      hold();
      if (touching) movedSideways = true;
      else settle();
    }, { passive: true });
    strip.addEventListener('touchstart', () => {
      touching = true;
    }, { passive: true });
    function endTouch(event) {
      touching = event.touches.length > 0;
      if (!touching && movedSideways) {
        movedSideways = false;
        settle();
      }
    }
    strip.addEventListener('touchend', endTouch, { passive: true });
    strip.addEventListener('touchcancel', endTouch, { passive: true });
    strip.addEventListener('focusout', () => requestAnimationFrame(center));
    matchMedia('(prefers-reduced-motion: reduce)').addEventListener('change', center);
    center();
  }
  // Seek the existing CSS loop, including backwards across its seam. With
  // reduced motion or keyboard focus, there is just one scrollable set.
  function move(pixels) {
    const animation = track.getAnimations()[0];
    if (!animation) {
      strip.scrollLeft += pixels;
      return;
    }
    const duration = animation.effect.getTiming().duration;
    const distance = track.firstElementChild.offsetWidth;
    const time = animation.currentTime + pixels * duration / distance;
    animation.currentTime = ((time % duration) + duration) % duration;
  }

  strip.addEventListener('pointerdown', event => {
    if (!event.isPrimary || event.button !== 0) return;
    dragged = false;
    if (event.pointerType === 'touch') return;
    press = { id: event.pointerId, x: event.clientX };
    // Capture on the original link so a tap still activates that exact game.
    event.target.setPointerCapture(event.pointerId);
  });
  strip.addEventListener('pointermove', event => {
    if (press?.id !== event.pointerId) return;
    const dx = press.x - event.clientX;
    if (!dragged && Math.abs(dx) < 6) return;
    if (!dragged) hold();
    dragged = true;
    strip.classList.add('dragging');
    move(dx);
    press.x = event.clientX;
  });
  function endPress(event) {
    if (press?.id !== event.pointerId) return;
    press = null;
    strip.classList.remove('dragging');
    if (dragged) release();
  }
  strip.addEventListener('pointerup', endPress);
  strip.addEventListener('pointercancel', endPress);
  strip.addEventListener('lostpointercapture', endPress);
  strip.addEventListener('dragstart', event => event.preventDefault());
  strip.addEventListener('click', event => {
    if (dragged && event.detail > 0) event.preventDefault();
  });
  if (strip.classList.contains('native-strip')) return;
  strip.addEventListener('wheel', event => {
    if (event.ctrlKey || event.metaKey || !event.cancelable) return;
    const delta = Math.abs(event.deltaX) > Math.abs(event.deltaY) ? event.deltaX : event.deltaY;
    if (!delta) return;
    event.preventDefault();
    hold();
    move(delta * (event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? strip.clientWidth : 1));
    if (!press) release();
  }, { passive: false });
}

function watchGameSlideshows(cards) {
  const touchViewport = window.matchMedia('(hover: none) and (pointer: coarse)');
  let frame = null;

  function update() {
    const games = cards.filter(game => game.hasSlideshow);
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
      } else {
        activeGame = games.find(game => game.hovered && !game.card.hidden);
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
  // Core to niche: what a game is (genres) first, then how you play it, then where.
  // Within each group, tags on more games come first, then A to Z.
  const lower = list => (Array.isArray(list) ? list : []).map(tag => String(tag).toLowerCase());
  const playStyles = lower(window.MOONWEAVE.playStyleTags), platforms = lower(window.MOONWEAVE.platformTags);
  const group = key => platforms.includes(key) ? 2 : playStyles.includes(key) ? 1 : 0;
  const used = key => games.filter(game => game.tags.some(tag => tag.toLowerCase() === key)).length;
  const filters = [
    { key: null, label: 'All games' },
    ...[...labels].map(([key, label]) => ({ key, label }))
      .sort((a, b) => group(a.key) - group(b.key) || used(b.key) - used(a.key) || a.label.localeCompare(b.label))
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

  function neighbor(direction) {
    for (let i = 1; i < images.length; i++) {
      const index = (current + i * direction + images.length) % images.length;
      if (images[index].complete && images[index].naturalWidth) return index;
    }
    return current;
  }

  function show(index, fade = true) {
    cover.classList.toggle('is-fading', fade);
    current = index;
    images.forEach((image, i) => {
      image.classList.toggle('is-active', i === current);
      image.setAttribute('aria-hidden', String(i !== current));
    });
  }

  function schedule() {
    clearTimeout(timer);
    if (images[0].hidden || !canPlay() || reducedMotion.matches || document.hidden || card.hidden || gesture?.dragging) return;
    timer = setTimeout(() => {
      show(neighbor(1));
      schedule();
    }, Math.max(interval, holdUntil - Date.now()));
  }

  function navigate(direction) {
    if (!canPlay() || gesture?.dragging) return;
    resetSlide();
    show(neighbor(direction));
    holdUntil = Date.now() + manualDelay;
    schedule();
  }

  // Keep just the selected image and its loaded neighbor moving together.
  // Distances are in slide widths, so a resize can't separate the two.
  let offset = 0;
  let adjacent = null;
  let frame = null;

  function position(value) {
    const direction = Math.sign(value);
    const other = direction ? images[neighbor(-direction)] : null;
    if (other === images[current]) return;
    if (other !== adjacent) {
      if (adjacent) {
        adjacent.classList.remove('is-adjacent');
        adjacent.style.transform = '';
      }
      adjacent = other;
      adjacent?.classList.add('is-adjacent');
    }
    offset = value;
    images[current].style.transform = value ? `translate3d(${value * 100}%, 0, 0)` : '';
    if (adjacent) adjacent.style.transform = `translate3d(${(value - direction) * 100}%, 0, 0)`;
  }

  function resetSlide() {
    cancelAnimationFrame(frame);
    frame = null;
    position(0);
  }

  function settle(advance, speed) {
    if (advance) {
      // Rebase on the destination without moving either image on screen.
      const next = images.indexOf(adjacent);
      images[current].style.transform = '';
      show(next, false);
      position(offset - Math.sign(offset));
    }
    if (!offset || reducedMotion.matches) return resetSlide();
    const from = offset;
    const start = performance.now();
    const duration = Math.max(130, (150 + 190 * Math.abs(from)) / (1 + speed * .35));
    function glide(now) {
      const progress = Math.min(1, Math.max(0, (now - start) / duration));
      if (progress === 1) return resetSlide();
      position(from * (1 - progress) ** 3);
      frame = requestAnimationFrame(glide);
    }
    frame = requestAnimationFrame(glide);
  }

  cover.addEventListener('pointerdown', event => {
    if (event.pointerType !== 'touch' || !event.isPrimary) return;
    gesture = { id: event.pointerId, x: event.clientX, y: event.clientY,
      lastX: event.clientX, lastTime: event.timeStamp, velocity: 0 };
    cover.setPointerCapture(event.pointerId);
  });

  cover.addEventListener('pointermove', event => {
    const drag = gesture;
    if (!drag || drag.id !== event.pointerId) return;
    const dx = event.clientX - drag.x;
    if (!drag.dragging) {
      const dy = event.clientY - drag.y;
      if (Math.max(Math.abs(dx), Math.abs(dy)) < 6) return;
      if (Math.abs(dx) <= Math.abs(dy) || neighbor(1) === current) {
        gesture = null;
        return;
      }
      // Autoplay may be mid-fade. Grab the more visible slide.
      if (cover.classList.contains('is-fading')) {
        const visible = images.findIndex(image => parseFloat(getComputedStyle(image).opacity) > .5);
        show(visible < 0 ? current : visible, false);
      }
      clearTimeout(timer);
      cancelAnimationFrame(frame);
      drag.dragging = true;
      drag.width = cover.getBoundingClientRect().width;
      drag.start = offset;
    }
    const dt = event.timeStamp - drag.lastTime;
    if (dt > 0) {
      const speed = (event.clientX - drag.lastX) / dt;
      drag.velocity = dt > 80 ? 0 : .65 * speed + .35 * drag.velocity;
      drag.lastX = event.clientX;
      drag.lastTime = event.timeStamp;
    }
    position(Math.max(-1, Math.min(1, drag.start + dx / drag.width)));
  });

  function release(event) {
    const drag = gesture;
    if (!drag || drag.id !== event.pointerId) return;
    gesture = null;
    if (!drag.dragging) return;
    const velocity = event.timeStamp - drag.lastTime < 90 ? drag.velocity : 0;
    const flick = Math.abs(velocity) > .4 && Math.abs(offset * drag.width) > 12;
    const advance = flick ? Math.sign(velocity) === Math.sign(offset) : Math.abs(offset) >= .23;
    settle(event.type === 'pointerup' && adjacent && advance, Math.abs(velocity));
    holdUntil = Date.now() + manualDelay;
    schedule();
  }
  cover.addEventListener('pointerup', release);
  cover.addEventListener('pointercancel', release);
  cover.addEventListener('lostpointercapture', release);

  function refresh() {
    if (!canPlay() || document.hidden || reducedMotion.matches) {
      gesture = null;
      resetSlide();
      if (!canPlay() && current !== 0) show(0);
      if (!canPlay()) holdUntil = 0;
    }
    schedule();
  }
  // Start the first autoplay interval only once the session cover is visible.
  if (images[0].hidden) images[0].addEventListener('load', schedule, { once: true });
  reducedMotion.addEventListener('change', refresh);
  document.addEventListener('visibilitychange', refresh);
  card.addEventListener('slideshowvisibilitychange', refresh);
  schedule();
  return () => {
    gesture = null;
    resetSlide();
    clearTimeout(timer);
    images[0].removeEventListener('load', schedule);
    reducedMotion.removeEventListener('change', refresh);
    document.removeEventListener('visibilitychange', refresh);
    card.removeEventListener('slideshowvisibilitychange', refresh);
  };
}
