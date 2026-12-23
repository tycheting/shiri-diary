// 外觀設定。放在 <head> 先執行，畫面出現前就套用，避免閃一下。
(() => {
  const KEY = 'shiri-prefs', root = document.documentElement;
  const DEFAULTS = { theme: 'auto', font: 'sans', weight: 'normal', size: 'm', links: 'on', hand: 'a', tape: 'mint', paper: 'lines', bsize: 'm', mark: 'marker' };
  const OK = { theme: ['auto', 'light', 'dark'], font: ['sans', 'serif', 'own'], weight: ['normal', 'bold'], size: ['s', 'm', 'l'], links: ['on', 'off'],
    hand: ['a', 'b', 'own', 'same'], tape: ['mint', 'butter', 'rose', 'sky', 'lilac', 'kraft'], paper: ['lines', 'dots', 'plain'], bsize: ['s', 'm', 'l'], mark: ['marker', 'line'] };
  const dark = matchMedia('(prefers-color-scheme: dark)');
  const prefs = { ...DEFAULTS };
  try { const saved = JSON.parse(localStorage.getItem(KEY)) || {}; for (const k in OK) if (OK[k].includes(saved[k])) prefs[k] = saved[k]; } catch {}
  function apply() {
    for (const k in prefs) root.dataset[k] = prefs[k];
    const isDark = prefs.theme === 'dark' || (prefs.theme === 'auto' && dark.matches);
    document.querySelector('meta[name=theme-color]').content = isDark ? '#1d1d1b' : '#f8f8f5';
  }
  dark.addEventListener('change', apply);
  apply();
  window.prefs = { get: k => prefs[k], set(k, v) { prefs[k] = v; localStorage.setItem(KEY, JSON.stringify(prefs)); apply(); } };
})();
