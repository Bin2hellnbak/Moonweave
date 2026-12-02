(() => {
  'use strict';

  const { defaultTheme, defaultAccent } = window.MOONWEAVE;
  const root = document.documentElement;
  const themeOptions = ['dark', 'light', 'system'];
  const accentOptions = ['purple', 'blue', 'rose'];
  const systemTheme = window.matchMedia('(prefers-color-scheme: light)');
  const storageKey = 'moonweave.appearance.v1';
  const toggle = document.querySelector('#appearance-toggle');
  const panel = document.querySelector('#appearance-panel');
  let theme;
  let accent;

  function applyAppearance() {
    root.dataset.theme = theme === 'system' ? (systemTheme.matches ? 'light' : 'dark') : theme;
    root.dataset.accent = accent;
    document.querySelectorAll('[data-theme-choice]').forEach(button => button.setAttribute('aria-pressed', String(button.dataset.themeChoice === theme)));
    document.querySelectorAll('[data-accent-choice]').forEach(button => button.setAttribute('aria-pressed', String(button.dataset.accentChoice === accent)));
    document.querySelector('meta[name="theme-color"]').content = getComputedStyle(root).getPropertyValue('--bg').trim();
  }

  function loadAppearance() {
    let saved = {};
    try { saved = JSON.parse(localStorage.getItem(storageKey) || '{}') || {}; } catch {}
    theme = themeOptions.includes(saved.theme) ? saved.theme : defaultTheme;
    accent = accentOptions.includes(saved.accent) ? saved.accent : defaultAccent;
    applyAppearance();
  }

  function saveAppearance() {
    try { localStorage.setItem(storageKey, JSON.stringify({ theme, accent })); } catch {}
    applyAppearance();
  }

  function showPanel(open) {
    panel.hidden = !open;
    toggle.setAttribute('aria-expanded', String(open));
  }

  toggle.addEventListener('click', () => showPanel(panel.hidden));
  document.addEventListener('click', event => {
    if (!panel.contains(event.target) && !toggle.contains(event.target)) showPanel(false);
  });
  document.addEventListener('keydown', event => {
    if (event.key === 'Escape' && !panel.hidden) {
      showPanel(false);
      toggle.focus();
    }
  });
  document.querySelectorAll('[data-theme-choice]').forEach(button => button.addEventListener('click', () => {
    theme = button.dataset.themeChoice;
    saveAppearance();
  }));
  document.querySelectorAll('[data-accent-choice]').forEach(button => button.addEventListener('click', () => {
    accent = button.dataset.accentChoice;
    saveAppearance();
  }));
  document.querySelector('#reset-appearance').addEventListener('click', () => {
    theme = defaultTheme;
    accent = defaultAccent;
    saveAppearance();
  });
  systemTheme.addEventListener('change', applyAppearance);
  window.addEventListener('pageshow', event => { if (event.persisted) loadAppearance(); });
  loadAppearance();
})();
