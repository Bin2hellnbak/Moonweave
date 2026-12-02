const loaders = new Map();

function loadUnityLoader(build) {
  const url = new URL('loader.js', build).href;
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
  let instance;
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
    // GitHub Pages serves these as ordinary files, so they are gzipped parts of one file.
    // All parts download in parallel, and each is fed to the decompressor in order as soon
    // as it arrives, then dropped. This keeps memory low, and avoids building the result
    // with Blob.stream() and new Response(stream).blob(), which Safari on iOS handles
    // badly for large files (it uses a huge amount of memory and the game never starts).
    const downloads = Array.from({ length: count }, async (_, index) => {
      const part = String(index + 1).padStart(2, '0');
      const response = await fetch(new URL(`${name}-${part}.part`, build), { signal: abort.signal });
      if (!response.ok) throw new Error(`Could not load ${name} part ${part} (${response.status}).`);
      const bytes = await response.arrayBuffer();
      downloaded += bytes.byteLength;
      progress.value = 0.65 * downloaded / webBuild.downloadBytes;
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
    return new Blob(await output, { type: contentType });
  }

  async function start() {
    const urls = [];
    if (typeof DecompressionStream !== 'function') {
      showBanner(title + ' needs a newer browser. On iPhone or iPad, update to iOS 16.4 or later.', 'error');
      retry.hidden = true;
      return;
    }
    try {
      const [createUnityInstance, data, wasm] = await Promise.all([
        loadUnityLoader(build),
        loadBuildFile('data', webBuild.dataParts, 'application/octet-stream'),
        loadBuildFile('wasm', webBuild.wasmParts, 'application/wasm'),
      ]);
      if (abort.signal.aborted) return;
      urls.push(URL.createObjectURL(data), URL.createObjectURL(wasm));
      status.textContent = 'Starting ' + title + '…';
      instance = await createUnityInstance(canvas, {
        dataUrl: urls[0],
        codeUrl: urls[1],
        frameworkUrl: new URL(webBuild.framework, build).href,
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
      }, value => { progress.value = 0.65 + 0.35 * value; });
      loading.hidden = true;
    } catch (error) {
      if (abort.signal.aborted) return;
      console.error(error);
      showBanner(title + ' couldn’t start. Try reloading the game.', 'error');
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
