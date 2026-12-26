// 外觀設定。放在 <head> 先執行，畫面出現前就套用，避免閃一下。
(() => {
  const KEY = 'shiri-prefs', root = document.documentElement;
  const DEFAULTS = { theme: 'auto', font: 'sans', weight: 'normal', size: 'm', links: 'on', hand: 'b', tape: 'kraft', paper: 'dots', bsize: 'm', mark: 'line', look: '4', tone: 'auto', tsize: 'm', tweight: 'bold', bweight: 'normal', lead: 'normal', place: 'among', grain: '50', daystart: '4', slipfont: 'hand', slipsize: 'm', songlook: 'photo' };
  const OK = { theme: ['auto', 'light', 'dark'], font: ['sans', 'serif', 'own'], weight: ['normal', 'bold'], size: ['s', 'm', 'l'], links: ['on', 'off'],
    hand: ['a', 'b', 'c', 'own', 'same'], tape: ['mint', 'butter', 'rose', 'sky', 'lilac', 'kraft', 'mix', 'none'], tone: ['auto', 'cream', 'white', 'black'], look: ['4'], paper: ['lines', 'dots', 'plain'], bsize: ['xs', 's', 'm', 'l', 'xl'],
    tsize: ['xs', 's', 'm', 'l', 'xl'], tweight: ['thin', 'normal', 'bold'], bweight: ['thin', 'normal', 'bold'], lead: ['tight', 'normal', 'loose'], place: ['among', 'after'], slipfont: ['hand', 'a', 'b', 'c', 'sans', 'serif', 'own'], slipsize: ['s', 'm', 'l'], songlook: ['photo', 'vinyl'], daystart: ['0', '1', '2', '3', '4', '5', '6'], grain: ['0', '25', '50', '75', '100'], mark: ['marker', 'line'] };
  const dark = matchMedia('(prefers-color-scheme: dark)');
  const prefs = { ...DEFAULTS };
  try { const saved = JSON.parse(localStorage.getItem(KEY)) || {}; if (saved.grain) saved.grain = String(Math.round(saved.grain / 25) * 25); if (saved.look !== '4' && saved.bsize === 'l') saved.bsize = 'xl'; /* 字的大小多了兩級 */ if (!['3', '4'].includes(saved.look)) for (const [k, v] of saved.look ? [['hand', 'a']] : [['tape', 'mint'], ['paper', 'lines'], ['mark', 'marker'], ['hand', 'a']]) if (saved[k] === v) delete saved[k]; /* 日記本換了新樣式，沒改過的設定跟著換 */ for (const k in OK) if (OK[k].includes(saved[k])) prefs[k] = saved[k]; } catch {}
  function apply() {
    for (const k in prefs) root.dataset[k] = prefs[k];
    root.style.setProperty('--g', prefs.grain);
    const isDark = prefs.theme === 'dark' || (prefs.theme === 'auto' && dark.matches);
    document.querySelector('meta[name=theme-color]').content = root.classList.contains('reading') ? getComputedStyle(document.body).backgroundColor : isDark ? '#1d1d1b' : '#f8f8f5';
  }
  // 有設密碼鎖就先遮住畫面，輸入密碼後才顯示
  if (localStorage.getItem('shiri-lock')) root.classList.add('locked');
  dark.addEventListener('change', apply);
  apply();
  window.prefs = { apply, get: k => prefs[k], set(k, v) { prefs[k] = v; localStorage.setItem(KEY, JSON.stringify(prefs)); apply(); } };
})();
