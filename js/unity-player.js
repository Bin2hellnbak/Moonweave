const loaders = new Map();

function loadUnityLoader(build, url = new URL('loader.js', build).href) {
  if (!loaders.has(url)) {
    const ready = new Promise((resolve, reject) => {
      const script = document.createElement('script');
      script.src = url;
      script.onload = () => {
        if (typeof window.createUnityInstance === 'function') resolve(window.createUnityInstance);
        else reject(new Error('The Unity loader did not initialize.'));
        script.remove();
      };
      script.onerror = () => {
        script.remove();
        reject(new Error('The Unity loader did not load.'));
      };
      document.head.append(script);
    }).catch(error => {
      loaders.delete(url);
      throw error;
    });
    loaders.set(url, ready);
  }
  return loaders.get(url);
}

// Game builds are saved on the device so repeat visits skip the download. Each build lives
// in its own folder (build/<date>/) and is never changed after upload, so a saved copy is
// either the right files or is replaced. Upload every new build to a NEW folder.
const SAVED_BUILDS = 'moonweave-game-builds';

function openSavedBuilds() {
  if (typeof caches === 'undefined') return Promise.resolve(null); // e.g. some private windows
  return caches.open(SAVED_BUILDS).catch(() => null);
}

function savedMarker(build, name) {
  return new URL(`${name}.saved`, build).href;
}

async function isSaved(cache, build, name, label) {
  try {
    const marker = await cache.match(savedMarker(build, name));
    return Boolean(marker) && await marker.text() === label;
  } catch {
    return false;
  }
}

async function forgetSaved(cache, build, name, count) {
  const urls = [savedMarker(build, name)];
  for (let index = 1; index <= count; index++) {
    urls.push(new URL(`${name}-${String(index).padStart(2, '0')}.part`, build).href);
  }
  await Promise.all(urls.map(url => cache.delete(url).catch(() => {})));
}

async function forgetOlderBuilds(cache, build) {
  // Remove saved copies of this game's previous builds: same build/ folder, different date.
  const builds = new URL('../', build).href;
  try {
    const old = (await cache.keys()).filter(request =>
      request.url.startsWith(builds) && !request.url.startsWith(build.href));
    await Promise.all(old.map(request => cache.delete(request)));
  } catch {
    // Not important: it will be tried again next time.
  }
}

// Tell players once how their progress is kept, so nobody loses it without knowing.
// Games that don't use Moonweave account saves keep it in this browser only (Unity uses IndexedDB),
// so clearing website data erases it. Games that do (webBuild.accountSaves) are safe once you're
// signed in, so there's nothing to say then; signed out, the note suggests signing in.
const PROGRESS_NOTICE_KEY = 'moonweave-progress-notice';
const ACCOUNT_NOTICE_KEY = 'moonweave-account-saves-notice';

function noticeSeen(key) {
  try {
    return localStorage.getItem(key) === 'seen';
  } catch {
    return false; // Storage blocked: show the notice, since saving progress may not work either.
  }
}

function browserWarnings(onAppleMobile) {
  const desktopSafari = !onAppleMobile && /Safari/.test(navigator.userAgent) &&
    !/Chrome|Chromium|CriOS|Edg|OPR|Firefox|FxiOS/.test(navigator.userAgent);
  if (onAppleMobile) {
    return ' On iPhone and iPad, saves can also be cleared if you don’t play for about a week. ' +
      'Adding Moonweave to your Home Screen helps keep them safe.';
  }
  return desktopSafari ? ' Safari can also clear saves if you don’t play for about a week.' : '';
}

function buildNotice(heading, text, buttons) {
  const notice = document.createElement('aside');
  notice.className = 'progress-notice';
  notice.setAttribute('aria-labelledby', 'progress-notice-title');
  notice.innerHTML = '<svg class="progress-notice-icon" viewBox="0 0 24 24" aria-hidden="true">' +
    '<path d="M5 4.5h11.5L19.5 7.5V19a.5.5 0 0 1-.5.5H5a.5.5 0 0 1-.5-.5V5a.5.5 0 0 1 .5-.5Z"/>' +
    '<path d="M8 4.5v4.5h7V4.5M8 19.5v-5.5h8v5.5"/></svg>' +
    '<div><h2 id="progress-notice-title"></h2><p></p></div>' +
    '<div class="progress-notice-actions"></div>';
  notice.querySelector('h2').textContent = heading;
  notice.querySelector('p').textContent = text;
  for (const { label, secondary, action } of buttons) {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'progress-notice-button' + (secondary ? ' secondary' : '');
    button.textContent = label;
    button.addEventListener('click', action);
    notice.querySelector('.progress-notice-actions').append(button);
  }
  return notice;
}

function showProgressNotice(page, onAppleMobile, accountSaves, signal) {
  const player = page.querySelector('#player');
  const dismiss = (key, notice) => {
    try { localStorage.setItem(key, 'seen'); } catch {}
    notice.remove();
  };

  if (!accountSaves) {
    if (noticeSeen(PROGRESS_NOTICE_KEY)) return;
    const notice = buildNotice('Your progress is saved in this browser',
      'It’s kept on this device only. Clearing your browser history or website data, ' +
      'or playing in a private window, will erase it.' + browserWarnings(onAppleMobile),
      [{ label: 'Got it', action: () => dismiss(PROGRESS_NOTICE_KEY, notice) }]);
    player.after(notice);
    return;
  }

  let notice;
  const update = () => {
    const signedIn = Boolean(window.Moonweave?.account?.user);
    if (signedIn || noticeSeen(ACCOUNT_NOTICE_KEY)) {
      notice?.remove();
      notice = undefined;
      return;
    }
    if (notice) return;
    notice = buildNotice('Sign in to keep your progress',
      'Right now it’s saved in this browser only, so clearing your website data or playing in a ' +
      'private window will erase it. Sign in and it’s kept in your account, ready on any device.' +
      browserWarnings(onAppleMobile),
      [
        { label: 'Sign in', action: () => {
          const toggle = document.querySelector('#account-toggle');
          window.scrollTo({ top: 0, behavior: 'smooth' });
          // Open the menu after this tap, or the menu would treat the tap as a click outside it and close.
          setTimeout(() => { if (toggle?.getAttribute('aria-expanded') !== 'true') toggle?.click(); });
        } },
        { label: 'Not now', secondary: true, action: () => { dismiss(ACCOUNT_NOTICE_KEY, notice); notice = undefined; } },
      ]);
    player.after(notice);
  };
  // Wait to know whether they're signed in, so a signed-in player never sees it flash up.
  const ready = window.Moonweave?.account?.ready ?? Promise.resolve();
  Promise.race([ready, new Promise(resolve => setTimeout(resolve, 3000))]).then(() => {
    if (!signal.aborted) update();
  });
  window.addEventListener('moonweave:accountchange', update, { signal });
}

// Paint the back half first, then the opaque crescent, then the near half.
// The head, halo and each piece of the tail belong to their own depth plane.
function createOrbitPainter(canvas) {
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    canvas.hidden = true;
    return null;
  }
  const pi = Math.PI;
  const turn = 2 * pi;
  const moon = new Path2D('M-9 -34 C-48 -23 -42 28 -10 35 C9 40 27 30 34 14 C5 24 -20 -3 -9 -34Z');
  const spark = new Path2D('M0 -1 Q.09 -.1 .82 0 Q.09 .1 0 1 Q-.09 .1 -.82 0 Q-.09 -.1 0 -1Z');
  ctx.setTransform(2, 0, 0, 2, 320, 160);
  ctx.lineCap = 'round';
  const pearl = ctx.createLinearGradient(-30, -31, 24, 39);
  pearl.addColorStop(0, '#fff');
  pearl.addColorStop(.46, '#dfceff');
  pearl.addColorStop(1, '#b598ff');

  function glow(radius, color) {
    const gradient = ctx.createRadialGradient(0, 0, 0, 0, 0, radius);
    gradient.addColorStop(0, color);
    gradient.addColorStop(1, color.slice(0, 7) + '00');
    return gradient;
  }
  const moonGlow = glow(77, '#b28bff55');
  const starGlow = glow(13, '#a4daffdc');
  const finishGlow = glow(79, '#e0caffcd');
  const dust = Array.from({ length: 32 }, (_, i) => {
    const a = i * 2.4, r = .55 + .45 * Math.abs(Math.sin(i * 7.3));
    return [137 * r * Math.cos(a), 69 * r * Math.sin(a)];
  });

  function star(x, y, size, color) {
    ctx.save();
    ctx.translate(x, y);
    ctx.scale(size, size);
    ctx.fillStyle = color;
    ctx.fill(spark);
    ctx.restore();
  }

  return function draw(t, fraction, burst) {
    const head = fraction * turn;
    const tilt = -.38;
    const pulse = Math.sin(pi * burst);
    ctx.clearRect(-160, -80, 320, 160);
    ctx.fillStyle = moonGlow;
    ctx.fillRect(-78, -78, 156, 156);
    if (pulse > 0) {
      ctx.globalAlpha = pulse;
      ctx.fillStyle = finishGlow;
      ctx.fillRect(-80, -80, 160, 160);
    }
    dust.forEach(([x, y], i) => {
      const brightness = .52 + .32 * Math.sin(t * 1.6 + i);
      ctx.globalAlpha = brightness;
      if (i % 6 === 0) star(x, y, 2 + 2 * brightness, '#decfff');
      else {
        ctx.fillStyle = '#fff';
        ctx.beginPath();
        ctx.arc(x, y, .8, 0, turn);
        ctx.fill();
      }
    });
    ctx.globalAlpha = 1;
    function half(front) {
      const start = front ? 0 : pi, end = start + pi;
      ctx.save();
      ctx.rotate(tilt);
      function ring(to, width, color) {
        if (to <= start) return;
        ctx.beginPath();
        ctx.ellipse(0, 0, 100, 19, 0, start, Math.min(end, to));
        ctx.strokeStyle = color;
        ctx.lineWidth = width;
        ctx.stroke();
      }
      ring(end, 1, '#d5caff44');
      ring(head, 1.45 + pulse, '#c5aeffcc');
      // Split the tail at the two ends of the ellipse, even when it spans both halves.
      for (let i = 27; i >= 0; i--) {
        const a = head - (i + .5) * .035;
        if (a < 0) continue;
        if ((a < pi) !== front) continue;
        const strength = 1 - i / 28;
        ctx.globalAlpha = strength * strength;
        ctx.lineWidth = 2.3 * strength;
        ctx.strokeStyle = '#c0e5ff';
        ctx.beginPath();
        ctx.ellipse(0, 0, 100, 19, 0, a - .018, a + .018);
        ctx.stroke();
      }
      ctx.globalAlpha = 1;
      if ((head < pi) === front) {
        ctx.translate(100 * Math.cos(head), 19 * Math.sin(head));
        ctx.rotate(-tilt);
        ctx.scale(1 + pulse * .85, 1 + pulse * .85);
        ctx.fillStyle = starGlow;
        ctx.fillRect(-13, -13, 26, 26);
        star(0, 0, 8 + Math.sin(3 * t), '#fff');
        ctx.fillStyle = '#fff';
        ctx.beginPath();
        ctx.arc(0, 0, 1.8, 0, turn);
        ctx.fill();
      }
      ctx.restore();
    }

    half(false);
    ctx.save();
    ctx.translate(0, 1.7 * Math.sin(t * 1.6));
    ctx.scale(1 + .08 * pulse, 1 + .08 * pulse);
    ctx.fillStyle = pearl;
    ctx.shadowColor = '#bb9cff88';
    ctx.shadowBlur = 18 + 24 * pulse;
    ctx.fill(moon);
    ctx.shadowBlur = 0;
    if (pulse > 0) {
      ctx.fillStyle = '#fff';
      ctx.globalAlpha = pulse * .8;
      ctx.fill(moon);
      ctx.globalAlpha = 1;
    }
    star(14, -16, 12 + 1.8 * Math.sin(2.4 * t), '#fff');
    star(30, -31, 4.4, '#bc9dff');
    ctx.restore();
    half(true);
    if (pulse > 0) {
      const radius = 40 + 68 * burst;
      ctx.globalAlpha = pulse;
      for (let i = 0; i < 14; i++) {
        const a = turn * i / 14;
        star(radius * Math.cos(a), radius * .66 * Math.sin(a), 4 * pulse, '#eee7ff');
      }
      ctx.globalAlpha = 1;
    }
  };
}

// Follow the player's reported progress. Only a resolved Unity instance can finish the lap.
function startStarOrbit(loading, progress, signal) {
  const draw = createOrbitPainter(loading.querySelector('.star-orbit'));
  const percentage = loading.querySelector('.loading-percent');
  const motion = matchMedia('(prefers-reduced-motion: reduce)');
  const start = performance.now();
  let last = start, shown = 0, frame, finish, stopped = false;

  function stop() {
    stopped = true;
    cancelAnimationFrame(frame);
    motion.removeEventListener('change', refresh);
    signal.removeEventListener('abort', stop);
    loading.style.removeProperty('opacity');
  }

  function reveal() {
    loading.hidden = true;
    stop();
  }

  function paint(now) {
    if (stopped) return;
    const still = motion.matches || !draw;
    const dt = Math.max(0, now - last);
    last = now;
    let burst = 0;
    if (finish) {
      if (still || document.hidden) return reveal();
      const ms = now - finish.start;
      const travel = Math.min(1, Math.max(0, ms / finish.duration));
      shown = finish.from + (1 - finish.from) * (1 - (1 - travel) ** 2);
      const afterLap = ms - finish.duration;
      if (afterLap >= 540) return reveal();
      if (afterLap >= 0) {
        shown = 1;
        burst = afterLap / 540;
        // Let the glow peak before blending into the running game.
        if (afterLap > 250) loading.style.opacity = String((540 - afterLap) / 290);
      }
    } else {
      const remaining = progress.value - shown;
      // Smooth chunked downloads without inventing progress during a stall.
      if (still || remaining < .0005) shown = progress.value;
      else shown += Math.min(dt / 600, remaining * (1 - Math.exp(-dt / 70)));
    }
    const label = Math.floor(shown * 100) + '%';
    if (percentage.textContent !== label) percentage.textContent = label;
    draw?.(still ? 0 : (now - start) / 1000, shown, burst);
    if (!still) frame = requestAnimationFrame(paint);
  }

  function refresh() {
    cancelAnimationFrame(frame);
    paint(performance.now());
  }
  signal.addEventListener('abort', stop, { once: true });
  motion.addEventListener('change', refresh);
  refresh();
  return {
    stop,
    report(value) {
      if (stopped || finish || !Number.isFinite(value)) return;
      progress.value = Math.min(.99, Math.max(progress.value, value));
      if (motion.matches || !draw) refresh();
    },
    complete() {
      if (stopped) return;
      progress.value = 1;
      if (motion.matches || !draw || document.hidden) return reveal();
      finish = { start: performance.now(), from: shown, duration: 130 + 400 * (1 - shown) };
    }
  };
}

export function mountUnityPlayer(page, gameUrl, { title, webBuild }, { context: audioContext, elements: audioElements } = {}) {
  const canvas = page.querySelector('#canvas');
  const player = page.querySelector('#player');
  const fullscreen = page.querySelector('#fullscreen');
  const loading = page.querySelector('#loading');
  const status = page.querySelector('#status');
  const progress = page.querySelector('#progress');
  const retry = page.querySelector('#retry');
  const warning = page.querySelector('#warning');
  const build = new URL(webBuild.folder, gameUrl);
  const abort = new AbortController();
  const access = webBuild.access;
  // In expanded mode the exit button floats over the canvas. Leave room for top-right controls.
  if (access || webBuild.insetExit) player.querySelector('.player-bar').style.right = 'calc(22% + env(safe-area-inset-right))';
  const savedBuilds = access ? Promise.resolve(null) : openSavedBuilds();
  let instance;
  let downloaded = 0;

  const viewport = window.visualViewport;
  function dockKeyboardInput() {
    const editor = document.querySelector('.unity-mobile-input');
    if (!editor || !viewport) return;
    const inset = Math.max(0, window.innerHeight - viewport.height - viewport.offsetTop);
    editor.style.bottom = Math.round(inset) + 'px';
  }
  // Unity listens for keys on the whole window and swallows them, so the page's own text boxes
  // (the account menu's email, password and username) couldn't be typed into while a game was
  // open. Keys typed into one of those go to the box only. Registered before the game starts, so
  // this runs first; the game's own on-screen text box (.unity-mobile-input) still gets its keys.
  const pageTyping = event => {
    const target = event.target;
    if (!(target instanceof Element) || target === canvas || target.closest('.unity-mobile-input')) return;
    if (/^(INPUT|TEXTAREA|SELECT)$/.test(target.tagName) || target.isContentEditable) event.stopImmediatePropagation();
  };
  for (const type of ['keydown', 'keypress', 'keyup']) {
    window.addEventListener(type, pageTyping, { capture: true, signal: abort.signal });
  }

  viewport?.addEventListener('resize', dockKeyboardInput, { signal: abort.signal });
  viewport?.addEventListener('scroll', dockKeyboardInput, { signal: abort.signal });
  document.addEventListener('fullscreenchange', dockKeyboardInput, { signal: abort.signal });

  // Real fullscreen where the browser allows it. iPhone Safari doesn't let pages make an
  // element fullscreen, so there (and if a request fails) the player instead fills the
  // whole browser window, and the button stays on screen to exit.
  const canFullscreen = document.fullscreenEnabled && typeof player.requestFullscreen === 'function';
  const canWebkitFullscreen = !canFullscreen && document.webkitFullscreenEnabled &&
    typeof player.webkitRequestFullscreen === 'function'; // older iPadOS
  const viewportMeta = document.querySelector('meta[name="viewport"]');
  const normalViewport = viewportMeta?.content;
  const enterIcon = 'M9 4H4v5m11-5h5v5M4 15v5h5m11-5v5h-5';
  const exitIcon = 'M4 9h5V4m6 0v5h5M4 15h5v5m11-5h-5v5';
  let expanded = false;

  function setFullscreenButton(exit) {
    const label = exit ? 'Exit fullscreen' : 'Enter fullscreen';
    fullscreen.setAttribute('aria-label', label);
    fullscreen.title = label;
    fullscreen.querySelector('path').setAttribute('d', exit ? exitIcon : enterIcon);
  }

  function setExpanded(on) {
    if (expanded === on) return;
    expanded = on;
    player.classList.toggle('is-expanded', on);
    document.documentElement.classList.toggle('player-expanded', on);
    // Let the game reach under the notch and home bar while it fills the screen.
    if (viewportMeta) viewportMeta.content = on ? normalViewport + ', viewport-fit=cover' : normalViewport;
    if (on) window.scrollTo(0, 0);
    setFullscreenButton(on);
    window.dispatchEvent(new Event('resize'));
    requestAnimationFrame(dockKeyboardInput);
  }

  fullscreen.hidden = false;
  fullscreen.addEventListener('click', async () => {
    if (expanded) return setExpanded(false);
    try {
      if (canFullscreen) return await player.requestFullscreen({ navigationUI: 'hide' });
      if (canWebkitFullscreen) {
        // This older version gives no result, so check that fullscreen really started.
        player.webkitRequestFullscreen();
        await new Promise(resolve => setTimeout(resolve, 400));
        if (document.webkitFullscreenElement) return;
      }
    } catch {
      // Fall back to filling the window below.
    }
    setExpanded(true);
  });
  document.addEventListener('keydown', event => {
    if (expanded && event.key === 'Escape') setExpanded(false);
  }, { signal: abort.signal });
  abort.signal.addEventListener('abort', () => setExpanded(false));
  retry.addEventListener('click', () => location.reload());

  // Games that save through Moonweave keep the account's progress, so after signing in or out
  // the running game still has the old account's progress until it's reloaded.
  window.__moonweaveGameUsesSaves = false; // Set by the game's Moonweave Unity plugin.
  window.addEventListener('moonweave:accountchange', () => {
    if (window.__moonweaveGameUsesSaves) showBanner(`Your account changed. Reload ${title} to use the right progress.`, 'warning');
  }, { signal: abort.signal });

  const orbit = startStarOrbit(loading, progress, abort.signal);

  const onAppleMobile = /iPad|iPhone|iPod/.test(navigator.userAgent) ||
    (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1); // iPadOS reports as a Mac
  const note = document.createElement('div');
  note.className = 'loading-note';
  note.setAttribute('role', 'note');
  note.hidden = true;
  loading.querySelector('.loading-caption').after(note);
  showProgressNotice(page, onAppleMobile, Boolean(webBuild.accountSaves), abort.signal);

  function showNote(heading, text) {
    const icon = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    icon.setAttribute('class', 'loading-note-icon');
    icon.setAttribute('viewBox', '0 0 24 24');
    icon.setAttribute('aria-hidden', 'true');
    icon.innerHTML = '<path d="M12 3.5 13.8 9l5.7.2-4.5 3.5 1.6 5.5L12 15l-4.6 3.2L9 12.7 4.5 9.2l5.7-.2Z"/>';
    const words = document.createElement('div');
    const label = document.createElement('strong');
    label.textContent = heading;
    const body = document.createElement('span');
    body.className = 'sr-only';
    body.textContent = text;
    words.append(label, body);
    note.replaceChildren(icon, words);
    note.hidden = false;
  }

  async function explainLoading() {
    const cache = await savedBuilds;
    const saved = cache && (await Promise.all([
      isSaved(cache, build, 'data', savedLabel(webBuild.dataParts)),
      isSaved(cache, build, 'wasm', savedLabel(webBuild.wasmParts)),
    ])).every(Boolean);
    if (saved) {
      status.textContent = `Loading ${title} from your device…`;
      if (onAppleMobile) showNote('Almost ready', 'On iPhone and iPad, starting the game can take a little longer.');
    } else if (cache) {
      showNote('First load takes a little longer',
        `${title} is being saved on your device, so next time it starts much faster.` +
        (onAppleMobile ? ' On iPhone and iPad, the last step can take a little extra time.' : ''));
    } else if (onAppleMobile) {
      showNote('This can take a little while', 'On iPhone and iPad, games take a little longer to load.');
    }
  }

  function showBanner(message, type) {
    if (type === 'error') {
      status.textContent = message;
      orbit.stop();
      progress.hidden = true;
      retry.hidden = false;
      note.hidden = true;
      loading.hidden = false;
    } else {
      warning.textContent = message;
      warning.hidden = false;
    }
  }

  async function loadBuildFile(name, count, contentType) {
    // Use the copy saved on this device by an earlier visit, if there is a complete one.
    // If it turns out to be damaged, forget it and download the file again.
    const cache = await savedBuilds;
    if (cache && await isSaved(cache, build, name, savedLabel(count))) {
      const counted = { bytes: 0 };
      try {
        return await unpackBuildFile(name, count, contentType, cache, true, counted);
      } catch (error) {
        if (abort.signal.aborted) throw error;
        console.warn(`The saved copy of ${title} ${name} was damaged, so it will be downloaded again.`, error);
        downloaded -= counted.bytes;
        await forgetSaved(cache, build, name, count);
      }
    }
    return unpackBuildFile(name, count, contentType, cache, false, { bytes: 0 });
  }

  function savedLabel(count) {
    // Stored with a complete saved copy. If a build is ever replaced in the same folder,
    // its part count or size will almost always differ, so the old copy isn't used.
    return `${count}:${webBuild.downloadBytes}`;
  }

  async function unpackBuildFile(name, count, contentType, cache, useSaved, counted) {
    // GitHub Pages serves these as ordinary files, so they are gzipped parts of one file.
    // All parts download in parallel, and each is fed to the decompressor in order as soon
    // as it arrives, then dropped. This keeps memory low, and avoids building the result
    // with Blob.stream() and new Response(stream).blob(), which Safari on iOS handles
    // badly for large files (it uses a huge amount of memory and the game never starts).
    let saving = cache && !useSaved;
    const saves = [];
    const downloads = Array.from({ length: count }, async (_, index) => {
      const part = String(index + 1).padStart(2, '0');
      const url = new URL(`${name}-${part}.part`, build).href;
      let response = useSaved ? await cache.match(url) : undefined;
      if (!response) {
        if (useSaved) throw new Error(`The saved copy is missing ${name} part ${part}.`);
        response = access
          ? new Response(await access.file(name + '-' + part + '.part', abort.signal))
          : await fetch(url, { signal: abort.signal });
        if (!response.ok) throw new Error(`Could not load ${name} part ${part} (${response.status}).`);
      }
      const bytes = await response.arrayBuffer();
      if (saving) saves.push(cache.put(url, new Response(bytes)).catch(() => { saving = false; }));
      counted.bytes += bytes.byteLength;
      downloaded += bytes.byteLength;
      orbit.report(0.65 * Math.min(1, downloaded / webBuild.downloadBytes));
      return bytes;
    });
    downloads.forEach(download => download.catch(() => {})); // Failures are reported below.

    const decompressor = new DecompressionStream('gzip');
    const writer = decompressor.writable.getWriter();
    const reader = decompressor.readable.getReader();
    const output = (async () => {
      const chunks = [];
      for (;;) {
        const { done, value } = await reader.read();
        if (done) return chunks;
        chunks.push(value);
      }
    })();
    output.catch(() => {}); // Failures are reported below.

    try {
      for (let index = 0; index < count; index++) {
        const bytes = await downloads[index];
        downloads[index] = null;
        await writer.write(new Uint8Array(bytes));
      }
      await writer.close();
    } catch (error) {
      writer.abort(error).catch(() => {});
      throw error;
    }
    const file = new Blob(await output, { type: contentType });

    // The decompressor checks the gzip checksum, so reaching here means every part was
    // correct. Only now mark the saved copy as complete. This runs in the background so it
    // doesn't hold up the game; if saving failed (for example, storage is full), the
    // partial copy is removed and the next visit downloads it again.
    if (cache && !useSaved) {
      void Promise.all(saves).then(() => saving
        ? cache.put(savedMarker(build, name), new Response(savedLabel(count)))
        : Promise.reject(new Error('Saving failed.')))
        .catch(() => forgetSaved(cache, build, name, count));
    }
    return file;
  }

  async function start() {
    const urls = [];
    if (typeof DecompressionStream !== 'function') {
      showBanner(title + ' needs a newer browser. On iPhone or iPad, update to iOS 16.4 or later.', 'error');
      retry.hidden = true;
      return;
    }
    await explainLoading().catch(() => {});
    if (abort.signal.aborted) return;
    let stage = 'downloading the player';
    try {
      let loader, framework;
      if (access) {
        const files = await Promise.all(['loader.js', webBuild.framework].map(name => access.file(name, abort.signal)));
        if (abort.signal.aborted || access.signal.aborted) return;
        [loader, framework] = files.map(bytes => URL.createObjectURL(new Blob([bytes], { type: 'text/javascript' })));
        urls.push(loader, framework);
      }
      stage = 'loading the game files';
      const [createUnityInstance, data, wasm] = await Promise.all([
        loadUnityLoader(build, loader),
        loadBuildFile('data', webBuild.dataParts, 'application/octet-stream'),
        loadBuildFile('wasm', webBuild.wasmParts, 'application/wasm'),
      ]);
      if (abort.signal.aborted) return;
      urls.unshift(URL.createObjectURL(data), URL.createObjectURL(wasm));
      status.textContent = 'Starting ' + title + '…';
      if (onAppleMobile) showNote('Almost there', 'iPhone and iPad take a little longer to start the game. Hang tight!');
      stage = 'starting Unity';
      instance = await createUnityInstance(canvas, {
        dataUrl: urls[0],
        codeUrl: urls[1],
        frameworkUrl: framework || new URL(webBuild.framework, build).href,
        streamingAssetsUrl: new URL('StreamingAssets', gameUrl).href,
        moonweaveAudioContext: audioContext,
        moonweaveAudioElements: audioElements,
        fullscreenElementID: 'player',
        companyName: 'DefaultCompany',
        productName: title,
        productVersion: '0.1.0',
        // The standalone build's mobile recovery pins the canvas to the whole viewport.
        // Moonweave's embedded player sizes the canvas itself.
        [webBuild.viewportRecoveryFlag]: true,
        cacheControl: () => 'no-store',
        showBanner,
      }, value => orbit.report(0.65 + 0.35 * value));
      orbit.complete();
      savedBuilds.then(cache => cache && forgetOlderBuilds(cache, build));
    } catch (error) {
      if (abort.signal.aborted) return;
      console.error(error);
      const message = access && (error?.playerMessage || ('Something went wrong while ' + stage + '. Please try again.'));
      showBanner(message || (title + ' couldn’t start. Try reloading the game.'), 'error');
    } finally {
      urls.forEach(url => { loaders.delete(url); URL.revokeObjectURL(url); });
    }
  }

  const startup = start();
  return async function stop() {
    abort.abort();
    document.querySelector('.unity-mobile-input')?.remove();
    if (audioContext?.state === 'running') void audioContext.suspend().catch(() => {});
    try {
      await startup;
      if (instance) await instance.Quit();
    } catch (error) {
      console.error(error);
    } finally {
      if (audioContext && audioContext.state !== 'closed') void audioContext.close().catch(() => {});
    }
  };
}
