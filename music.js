(() => {
  const button = document.getElementById('music-toggle');
  const status = document.getElementById('music-status');
  const tracks = ['assets/midnight-archive.mp3', 'assets/midnight-archive-2.mp3'];
  const audio = new Audio();
  audio.volume = 0.5;
  audio.preload = 'none';

  let trackIndex = Math.floor(Math.random() * tracks.length);

  function updateButton() {
    const isPlaying = !audio.paused && !audio.ended;
    button.setAttribute('aria-pressed', String(isPlaying));
    button.title = isPlaying ? 'Pause music' : 'Play music';
  }

  async function playMusic() {
    status.textContent = '';
    try {
      await audio.play();
    } catch (error) {
      if (error.name !== 'AbortError') {
        status.textContent = 'Could not play background music.';
      }
    }
    updateButton();
  }

  button.addEventListener('click', () => {
    if (audio.paused || audio.ended) {
      if (!audio.hasAttribute('src')) audio.src = tracks[trackIndex];
      void playMusic();
    } else {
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
})();
