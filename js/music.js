(() => {
  const button = document.getElementById('music-toggle');
  const status = document.getElementById('music-status');
  const tracks = ['assets/music/midnight-archive.mp3', 'assets/music/midnight-archive-2.mp3'];
  const preferenceKey = 'moonweave-music-enabled';
  const audio = new Audio();
  const musicVolume = 0.5;
  audio.preload = 'none';
  audio.volume = musicVolume;
  audio.muted = document.hidden;

  let audioContext;
  let musicGain;
  let trackIndex = Math.floor(Math.random() * tracks.length);
  // Music is off unless the visitor turned it on before. Only the visitor changes this:
  // the music button, or pausing from the phone's lock screen or Control Center.
  let enabled = readPreference() ?? false;
  let pausingForPage = false;

  function isHome() {
    return document.documentElement.dataset.view !== 'game';
  }

  function readPreference() {
    try {
      return localStorage.getItem(preferenceKey) === 'true';
    } catch {
      return null;
    }
  }

  function savePreference(enabled) {
    try {
      localStorage.setItem(preferenceKey, String(enabled));
    } catch {
      // Playback still works when browser storage is unavailable.
    }
  }

  function updateButton() {
    const isPlaying = !audio.paused && !audio.ended;
    button.setAttribute('aria-pressed', String(isPlaying));
    button.title = isPlaying ? 'Pause music' : 'Play music';
  }

  function fadeForVisibility() {
    if (!musicGain) {
      audio.muted = document.hidden;
      return;
    }

    const now = audioContext.currentTime;
    const volume = document.hidden ? 0 : musicVolume;
    musicGain.cancelScheduledValues(now);
    musicGain.setTargetAtTime(volume, now, 0.12);
    musicGain.setValueAtTime(volume, now + 0.65);
  }

  async function connectVisibilityFade() {
    try {
      audioContext ??= new AudioContext();
      if (audioContext.state !== 'running') await audioContext.resume();
      if (musicGain) return;
      const gain = audioContext.createGain();
      gain.gain.value = document.hidden ? 0 : musicVolume;
      gain.connect(audioContext.destination);
      audioContext.createMediaElementSource(audio).connect(gain);
      musicGain = gain.gain;
      audio.volume = 1;
      audio.muted = false;
    } catch {
      // The native audio element can still play without a Web Audio connection.
    }
  }

  async function playMusic() {
    if (!enabled || document.hidden || !isHome()) return;
    status.textContent = '';
    if (!audio.hasAttribute('src')) audio.src = tracks[trackIndex];
    try {
      await audio.play();
    } catch (error) {
      if (error.name === 'NotAllowedError') {
        status.textContent = 'Music will resume when you interact with the page.';
      } else if (error.name !== 'AbortError') {
        status.textContent = 'Could not play background music.';
      }
    }
    updateButton();
  }

  // A pause the site makes (leaving the home page, closing the tab), not the visitor.
  function pauseForPage() {
    if (audio.paused) return;
    pausingForPage = true;
    audio.pause();
  }

  function setEnabled(on) {
    enabled = on;
    savePreference(on);
    if (on) {
      void playMusic();
      void connectVisibilityFade();
    } else {
      audio.pause();
    }
  }

  button.addEventListener('click', () => setEnabled(audio.paused || audio.ended));

  // Pause and play from the lock screen, Control Center or headphones count as the visitor's
  // choice. Otherwise the site would still think music is on and restart it later.
  if ('mediaSession' in navigator) {
    for (const [action, on] of [['play', true], ['pause', false], ['stop', false]]) {
      try { navigator.mediaSession.setActionHandler(action, () => setEnabled(on)); } catch {}
    }
  }

  function resumeOnInteraction(event) {
    if (!enabled || !isHome() || button.contains(event.target)) return;
    if (audio.paused || audio.ended) void playMusic();
    void connectVisibilityFade();
  }

  document.addEventListener('click', resumeOnInteraction);
  document.addEventListener('keydown', resumeOnInteraction);
  audio.addEventListener('playing', updateButton);
  audio.addEventListener('pause', () => {
    // Paused by something other than the site while the page was showing (for example a
    // browser's own media controls): treat it as the visitor turning music off. A blocked
    // autoplay can also report a pause; it never played, so it doesn't count.
    if (pausingForPage) pausingForPage = false;
    else if (enabled && audio.currentTime > 0 && !audio.ended && !document.hidden) {
      enabled = false;
      savePreference(false);
    }
    updateButton();
  });
  audio.addEventListener('ended', () => {
    trackIndex = (trackIndex + 1) % tracks.length;
    audio.src = tracks[trackIndex];
    void playMusic();
  });

  document.addEventListener('visibilitychange', () => {
    fadeForVisibility();
    if (!document.hidden && audio.paused) void playMusic();
  });
  document.addEventListener('moonweave:viewchange', () => {
    if (isHome()) {
      if (enabled && musicGain && audioContext.state !== 'running') void connectVisibilityFade();
      if (audio.paused) void playMusic();
    } else pauseForPage();
  });
  window.addEventListener('pagehide', pauseForPage);
  window.addEventListener('pageshow', event => {
    if (event.persisted) enabled = readPreference() ?? enabled;
    fadeForVisibility();
    if (enabled && musicGain && audioContext.state !== 'running') void connectVisibilityFade();
    if (audio.paused) void playMusic();
  });

  button.hidden = false;
})();
