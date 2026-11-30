(() => {
  const button = document.getElementById('music-toggle');
  const status = document.getElementById('music-status');
  const tracks = ['assets/music/midnight-archive.mp3', 'assets/music/midnight-archive-2.mp3'];
  const preferenceKey = 'moonweave-music-enabled';
  const audio = new Audio();
  const musicVolume = 0.5;
  audio.preload = 'none';

  let audioContext;
  let musicGain;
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

  function fadeForVisibility() {
    if (!musicGain) return;

    const now = audioContext.currentTime;
    const volume = document.hidden ? 0 : musicVolume;
    musicGain.cancelScheduledValues(now);
    musicGain.setTargetAtTime(volume, now, 0.12);
    musicGain.setValueAtTime(volume, now + 0.65);
  }

  async function playMusic(fromMusicButton = false) {
    status.textContent = '';
    if (!audio.hasAttribute('src')) audio.src = tracks[trackIndex];
    try {
      if (!audioContext) {
        audioContext = new AudioContext();
        const gain = audioContext.createGain();
        gain.gain.value = document.hidden ? 0 : musicVolume;
        audioContext.createMediaElementSource(audio).connect(gain);
        gain.connect(audioContext.destination);
        musicGain = gain.gain;
      }

      if (audioContext.state === 'suspended' && !fromMusicButton) {
        status.textContent = 'Select the music button to start playback.';
        return;
      }

      if (fromMusicButton && audioContext.state !== 'running') {
        await Promise.all([audioContext.resume(), audio.play()]);
      } else {
        await audio.play();
      }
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
      void playMusic(true);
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

  document.addEventListener('visibilitychange', fadeForVisibility);

  button.hidden = false;
  if (readPreference()) void playMusic();
})();
