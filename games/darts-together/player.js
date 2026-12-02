let loader;

function loadUnityLoader(build) {
  loader ??= new Promise((resolve, reject) => {
    const script = document.createElement('script');
    script.src = new URL('loader.js', build).href;
    script.onload = () => {
      if (typeof window.createUnityInstance === 'function') resolve(window.createUnityInstance);
      else reject(new Error('The Unity loader did not initialize.'));
    };
    script.onerror = () => reject(new Error('The Unity loader did not load.'));
    document.head.append(script);
  }).catch(error => {
    loader = undefined;
    throw error;
  });
  return loader;
}

export function mountDartsPlayer(page, gameUrl, { context: audioContext, elements: audioElements } = {}) {
  const canvas = page.querySelector('#canvas');
  const player = page.querySelector('#player');
  const fullscreen = page.querySelector('#fullscreen');
  const loading = page.querySelector('#loading');
  const status = page.querySelector('#status');
  const progress = page.querySelector('#progress');
  const retry = page.querySelector('#retry');
  const warning = page.querySelector('#warning');
  const build = new URL('build/20261202/', gameUrl);
  const abort = new AbortController();
  let instance;
  const totalBytes = 28989656;
  let downloaded = 0;

  const viewport = window.visualViewport;
  function dockKeyboardInput() {
    const editor = document.querySelector('.unity-mobile-input');
    if (!editor || !viewport) return;
    const inset = Math.max(0, window.innerHeight - viewport.height - viewport.offsetTop);
    editor.style.bottom = Math.round(inset) + 'px';
  }
  viewport?.addEventListener('resize', dockKeyboardInput, { signal: abort.signal });
  viewport?.addEventListener('scroll', dockKeyboardInput, { signal: abort.signal });
  document.addEventListener('fullscreenchange', dockKeyboardInput, { signal: abort.signal });

  fullscreen.hidden = !document.fullscreenEnabled || typeof player.requestFullscreen !== 'function';
  fullscreen.addEventListener('click', async () => {
    try {
      await player.requestFullscreen({ navigationUI: 'hide' });
    } catch {
      showBanner('Fullscreen is unavailable in this browser window.', 'warning');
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
      const response = await fetch(new URL(`${name}-${part}.part`, build), { signal: abort.signal });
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
      const [createUnityInstance, data, wasm] = await Promise.all([
        loadUnityLoader(build),
        loadBuildFile('data', 21, 'application/octet-stream'),
        loadBuildFile('wasm', 13, 'application/wasm'),
      ]);
      if (abort.signal.aborted) return;
      urls.push(URL.createObjectURL(data), URL.createObjectURL(wasm));
      status.textContent = 'Starting Darts Together!…';
      instance = await createUnityInstance(canvas, {
        dataUrl: urls[0],
        codeUrl: urls[1],
        frameworkUrl: new URL('framework-audio.js?v=20261202-fullscreen-keyboard', build).href,
        streamingAssetsUrl: new URL('StreamingAssets', gameUrl).href,
        moonweaveAudioContext: audioContext,
        moonweaveAudioElements: audioElements,
        fullscreenElementID: 'player',
        companyName: 'DefaultCompany',
        productName: 'Darts Together!',
        productVersion: '0.1.0',
        // The standalone build's mobile recovery pins the canvas to the whole viewport.
        // Moonweave's embedded player sizes the canvas itself.
        dartsTogetherViewportRecovery: true,
        cacheControl: () => 'no-store',
        showBanner,
      }, value => { progress.value = 0.65 + 0.35 * value; });
      loading.hidden = true;
    } catch (error) {
      if (abort.signal.aborted) return;
      console.error(error);
      showBanner('Darts Together! couldn’t start. Try reloading the game.', 'error');
    } finally {
      urls.forEach(url => URL.revokeObjectURL(url));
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
