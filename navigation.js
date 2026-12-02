(() => {
  'use strict';

  const root = document.documentElement;
  const home = document.querySelector('#home-page');
  const footer = document.querySelector('#home-footer');
  const template = document.querySelector('#darts-player-template');
  const homeUrl = new URL(document.baseURI);
  const gameUrl = new URL('games/darts-together/', homeUrl);
  const homeTitle = document.title;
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

  function setView(view) {
    root.dataset.view = view;
    home.hidden = footer.hidden = view === 'game';
    document.title = view === 'game' ? 'Darts Together! · Moonweave' : homeTitle;
    document.dispatchEvent(new Event('moonweave:viewchange'));
  }

  function showGame(audio) {
    if (game) { closeAudio(audio?.context); return; }
    homeScroll = window.scrollY;
    const page = template.content.firstElementChild.cloneNode(true);
    game = { page, audio };
    const current = game;
    footer.before(page);
    setView('game');
    window.scrollTo(0, 0);

    const moduleUrl = new URL('games/darts-together/player.js?v=20261202-fullscreen-keyboard', homeUrl);
    Promise.all([import(moduleUrl.href), teardown]).then(([module]) => {
      if (game !== current) return;
      current.stop = module.mountDartsPlayer(page, gameUrl, audio);
    }).catch(error => {
      if (game !== current) return;
      console.error(error);
      closeAudio(audio?.context);
      page.querySelector('#status').textContent = 'Darts Together! couldn’t start. Try reloading the page.';
      page.querySelector('#progress').hidden = true;
    });
  }

  function showHome(restoreScroll) {
    if (game) {
      const previous = game;
      game = undefined;
      if (previous.stop) teardown = previous.stop();
      else closeAudio(previous.audio?.context);
      previous.page.remove();
    }
    setView('home');
    if (location.hash === '#games') document.querySelector('#games').scrollIntoView();
    else window.scrollTo(0, restoreScroll ? homeScroll : 0);
  }

  function isGame(url) {
    return url.pathname === gameUrl.pathname || url.pathname === gameUrl.pathname.slice(0, -1);
  }

  document.addEventListener('click', event => {
    if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    const link = event.target.closest('a[href]');
    if (!link || (link.target && link.target !== '_self') || link.hasAttribute('download')) return;
    const url = new URL(link.href);
    if (url.origin !== homeUrl.origin) return;
    if (isGame(url)) {
      event.preventDefault();
      if (game) return;
      const audio = unlockGameAudio();
      history.pushState(null, '', url);
      showGame(audio);
    } else if (game && url.pathname === homeUrl.pathname && link.classList.contains('brand')) {
      event.preventDefault();
      history.pushState(null, '', url);
      showHome(false);
    }
  });

  window.addEventListener('popstate', () => {
    if (isGame(new URL(location.href))) showGame();
    else if (game) showHome(true);
  });

  if (isGame(new URL(location.href))) showGame();
})();
