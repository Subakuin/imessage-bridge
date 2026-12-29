// Light and dark appearance for the config center. Loaded in <head>, before the page paints, so the
// chosen colors are there from the first frame. styles.css reads data-theme; the choice stays in this browser.
(() => {
  const STORAGE_KEY = 'bridge.theme';
  const CHOICES = ['system', 'light', 'dark'];
  const root = document.documentElement;
  const systemDark = window.matchMedia('(prefers-color-scheme: dark)');
  let choice = 'system';

  function readChoice() {
    try {
      const saved = localStorage.getItem(STORAGE_KEY);
      return CHOICES.includes(saved) ? saved : 'system';
    } catch { return 'system'; /* Storage can be blocked; following the system still works. */ }
  }

  function markButtons() {
    document.querySelectorAll('[data-theme-choice]').forEach(button => button.setAttribute('aria-pressed', String(button.dataset.themeChoice === choice)));
  }

  function apply() {
    // Hover transitions would otherwise fade every control through a wrong color. Reading the layout
    // applies the new colors while transitions are off; a timer could expire before a hidden tab repaints.
    root.dataset.themeSwitching = '';
    root.dataset.theme = choice === 'system' ? (systemDark.matches ? 'dark' : 'light') : choice;
    markButtons();
    if (document.body) void document.body.offsetHeight;
    delete root.dataset.themeSwitching;
  }

  function setChoice(next) {
    if (!CHOICES.includes(next)) return;
    choice = next;
    try { localStorage.setItem(STORAGE_KEY, choice); } catch { /* The choice just won't be remembered. */ }
    apply();
  }

  choice = readChoice();
  apply();
  systemDark.addEventListener('change', apply);
  // Another config center tab changed it.
  window.addEventListener('storage', event => { if (event.key === STORAGE_KEY || event.key === null) { choice = readChoice(); apply(); } });
  document.addEventListener('DOMContentLoaded', markButtons);
  document.addEventListener('click', event => {
    const button = event.target.closest?.('[data-theme-choice]');
    if (button) setChoice(button.dataset.themeChoice);
  });
})();
