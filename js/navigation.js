(() => {
  'use strict';

  const root = document.documentElement;
  const home = document.querySelector('#home-page');
  const footer = document.querySelector('#home-footer');
  const template = document.querySelector('#game-player-template');
  const homeUrl = new URL(document.baseURI);
  const hostedGames = window.MOONWEAVE.games.filter(game => game.webBuild)
    .map(config => ({ config, url: new URL(config.url, homeUrl) }));
  const homeTitle = document.title;
  // Reuse this script's ?v= cache tag so the player updates together with the rest of the site.
  const version = new URL(document.currentScript.src).search;
  let game;
  let teardown = Promise.resolve();
  let homeScroll = window.scrollY;

  function closeAudio(context) {
    if (context && context.state !== 'closed') void context.close().catch(() => {});
  }

  function unlockGameAudio() {
    // Unity streams longer clips through media elements on some browsers.
    // Start those same elements during the Play click so they can play later.
    const elements = window.chrome ? [] : Array.from({ length: 4 }, () => {
      const element = new Audio('data:audio/wav;base64,UklGRrQBAABXQVZFZm10IBAAAAABAAEAQB8AAEAfAAABAAgAZGF0YZABAACAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICA');
      void element.play().catch(() => {});
      return element;
    });
    const Context = window.AudioContext || window.webkitAudioContext;
    if (!Context) return { elements };
    let context;
    try {
      context = new Context();
      void context.resume().catch(() => {});
      const signal = context.createBufferSource();
      signal.buffer = context.createBuffer(1, 1, context.sampleRate);
      signal.connect(context.destination);
      signal.start();
      return { context, elements };
    } catch {
      closeAudio(context);
      return { elements };
    }
  }

  function setView(view, title = homeTitle) {
    root.dataset.view = view;
    home.hidden = footer.hidden = view === 'game';
    document.title = title;
    document.dispatchEvent(new Event('moonweave:viewchange'));
  }

  function stopGame() {
    if (!game) return;
    const previous = game;
    game = undefined;
    if (previous.stop) teardown = previous.stop();
    else closeAudio(previous.audio?.context);
    previous.page.remove();
  }

  function showGame(entry, audio) {
    if (game?.entry === entry) { closeAudio(audio?.context); return; }
    if (!game) homeScroll = window.scrollY;
    stopGame();
    const { config, url } = entry;
    const page = template.content.firstElementChild.cloneNode(true);
    page.querySelector('#game-title').textContent = config.title;
    page.querySelector('#canvas').setAttribute('aria-label', `${config.title} game`);
    page.querySelector('#status').textContent = `Loading ${config.title}…`;
    game = { page, audio, entry };
    const current = game;

    // Reuse the catalogue artwork. Private covers arrive with the authorized session.
    const { access } = config.webBuild;
    const loading = page.querySelector('#loading');
    const showCover = src => {
      if (!src || game !== current || loading.hidden || access?.signal.aborted) return;
      const image = new Image();
      image.className = 'loading-cover';
      image.alt = '';
      image.decoding = 'async';
      image.onload = () => {
        if (game === current && !loading.hidden && !access?.signal.aborted) loading.prepend(image);
      };
      image.src = src;
    };
    if (access) access.cover?.then(showCover);
    else showCover(config.cover || config.screenshots?.[0]?.src);

    footer.before(page);
    setView('game', `${config.title} · ${window.MOONWEAVE.name}`);
    window.scrollTo(0, 0);

    const moduleUrl = new URL(`js/unity-player.js${version}`, homeUrl);
    Promise.all([import(moduleUrl.href), teardown]).then(([module]) => {
      if (game !== current) return;
      current.stop = module.mountUnityPlayer(page, url, config, audio);
    }).catch(error => {
      if (game !== current) return;
      console.error(error);
      closeAudio(audio?.context);
      page.querySelector('#status').textContent = 'The game couldn’t start. Try reloading the page.';
      page.querySelector('#progress').hidden = true;
    });
  }

  function showHome(restoreScroll) {
    stopGame();
    setView('home');
    if (location.hash === '#games') document.querySelector('#games').scrollIntoView();
    else window.scrollTo(0, restoreScroll ? homeScroll : 0);
  }

  const previews = new Map();
  document.addEventListener('moonweave:catalogue', ({ detail: config }) => {
    const entry = { config, url: new URL(config.url, homeUrl) };
    previews.set(entry.url.hash, entry);
    config.webBuild.access.signal.addEventListener('abort', () => {
      if (previews.get(entry.url.hash) === entry) previews.delete(entry.url.hash);
      if (game?.entry !== entry) return;
      history.replaceState(null, '', homeUrl);
      showHome(false);
      if (config.webBuild.access.signal.reason !== 'delete') location.reload();
    }, { once: true });
    if (findGame(new URL(location.href)) === entry) showGame(entry);
  });

  function findGame(url) {
    const preview = previews.get(url.hash);
    if (preview && url.origin === preview.url.origin && url.pathname === preview.url.pathname) return preview;
    return hostedGames.find(game => url.origin === game.url.origin &&
      url.pathname.replace(/\/$/, '') === game.url.pathname.replace(/\/$/, ''));
  }

  document.addEventListener('click', event => {
    if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    const link = event.target.closest('a[href]');
    if (!link || (link.target && link.target !== '_self') || link.hasAttribute('download')) return;
    const url = new URL(link.href);
    if (url.origin !== homeUrl.origin) return;
    const entry = findGame(url);
    if (entry) {
      event.preventDefault();
      if (game?.entry === entry) return;
      const audio = unlockGameAudio();
      history.pushState(null, '', url);
      showGame(entry, audio);
    } else if (game && url.pathname === homeUrl.pathname && link.classList.contains('brand')) {
      event.preventDefault();
      history.pushState(null, '', url);
      showHome(false);
    }
  });

  window.addEventListener('popstate', () => {
    const entry = findGame(new URL(location.href));
    if (entry) showGame(entry);
    else if (game) showHome(true);
  });

  const entry = findGame(new URL(location.href));
  if (entry) showGame(entry);
})();
