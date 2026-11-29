(() => {
  const button = document.getElementById('music-toggle');
  const status = document.getElementById('music-status');
  const tracks = ['assets/midnight-archive.mp3', 'assets/midnight-archive-2.mp3'];
  const preferenceKey = 'moonweave-music-enabled';
  const audio = new Audio();
  audio.volume = 0.5;
  audio.preload = 'none';

  let trackIndex = Math.floor(Math.random() * tracks.length);

  function readPreference() {
    try {
      return localStorage.getItem(preferenceKey) === 'true';
    } catch {
      return false;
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

  async function playMusic() {
    status.textContent = '';
    if (!audio.hasAttribute('src')) audio.src = tracks[trackIndex];
    try {
      await audio.play();
    } catch (error) {
      if (error.name === 'NotAllowedError') {
        status.textContent = 'Select the music button to start playback.';
      } else if (error.name !== 'AbortError') {
        status.textContent = 'Could not play background music.';
      }
    }
    updateButton();
  }

  button.addEventListener('click', () => {
    if (audio.paused || audio.ended) {
      savePreference(true);
      void playMusic();
    } else {
      savePreference(false);
      audio.pause();
    }
  });

  audio.addEventListener('playing', updateButton);
  audio.addEventListener('pause', updateButton);
  audio.addEventListener('ended', () => {
    trackIndex = (trackIndex + 1) % tracks.length;
    audio.src = tracks[trackIndex];
    void playMusic();
  });

  button.hidden = false;
  if (readPreference()) void playMusic();
})();
