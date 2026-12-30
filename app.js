import * as S from './store.js';
S.setDayStart(+prefs.get('daystart'));

/* ---------- 小工具 ---------- */
const $ = s => document.querySelector(s);
/** 建立元素。文字一律走 textContent，使用者內容不會被當成 HTML。 */
function h(tag, props = {}, ...kids) {
  const [name, ...cls] = tag.split('.');
  const el = document.createElement(name);
  if (cls.length) el.className = cls.join(' ');
  for (const [k, v] of Object.entries(props)) {
    if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else if (k in el && typeof v !== 'string') el[k] = v;
    else if (v != null) el.setAttribute(k, v);
  }
  if (name === 'button' && !props.type) el.type = 'button';
  el.append(...kids.flat().filter(k => k != null && k !== false && k !== ''));
  return el;
}
function icon(id) {
  const ns = 'http://www.w3.org/2000/svg', s = document.createElementNS(ns, 'svg'), u = document.createElementNS(ns, 'use');
  u.setAttribute('href', '#i-' + id); s.append(u); return s;
}
const iconBtn = (id, label, onclick, extra = {}) => h('button.icon', { 'aria-label': label, onclick, ...extra }, icon(id));
function pic(id, kind = 'thumb', alt = '') {
  const el = h('img', { alt, draggable: false }), now = S.photoNow(id, kind);
  if (now) el.src = now;
  else S.photoUrl(id, kind).then(u => { el.className += ' late'; el.src = u; }, () => { el.alt = '照片讀取失敗'; });
  return el;
}
const WEEK = '日一二三四五六';
const clock = ts => new Date(ts).toLocaleTimeString('zh-TW', { hour: 'numeric', minute: '2-digit' });
function dayLabel(key) {
  const d = S.dateOf(key), t = S.today();
  if (key === t) return '今天';
  if (key === S.addDays(t, -1)) return '昨天';
  const y = d.getFullYear() === new Date().getFullYear() ? '' : `${d.getFullYear()}年`;
  return `${y}${d.getMonth() + 1}月${d.getDate()}日 週${WEEK[d.getDay()]}`;
}
function grow(t) { t.style.height = 'auto'; t.style.height = t.scrollHeight + 'px'; }

const calm = matchMedia('(prefers-reduced-motion: reduce)');
const EASE = 'cubic-bezier(.32,.72,0,1)';
const anim = (el, from, ms = 260) => { if (!calm.matches) el.animate([from, {}], { duration: ms, easing: EASE }); };
document.addEventListener('touchstart', () => {}, { passive: true }); // iOS 要有這個，:active 才會生效

/** 日記本打開時，iPhone 狀態列那一條也換成紙的顏色。 */
function reading(on) { document.documentElement.classList.toggle('reading', on); prefs.apply(); }
/** 收合動畫播完才真正關閉。需要立刻關閉時直接呼叫 dialog.close()。 */
function dismiss(d) {
  if (!d.open || d.classList.contains('closing')) return;
  d.classList.add('closing');
  if (d.id === 'book') reading(false);
  setTimeout(() => { if (d.classList.contains('closing')) d.close(); }, calm.matches ? 0 : 270);
}
function present(d) {
  d.classList.remove('closing'); d.style.transform = '';
  if (d.open) return;
  // 先收起鍵盤，否則對話框關掉時焦點會回到輸入框，鍵盤又自己彈出來。選歌例外：選完要接著打字
  if (d.id !== 'songs' && document.activeElement?.matches('input, textarea')) document.activeElement.blur();
  d.showModal();
  if (locked() && d.id !== 'lock') raiseLock();
}
for (const d of document.querySelectorAll('dialog')) {
  d.addEventListener('cancel', e => { if (e.target === d) { e.preventDefault(); if (d.id !== 'lock' || !locked()) dismiss(d); } });
  d.addEventListener('close', () => { d.classList.remove('closing'); d.style.transform = ''; });
}

/**
 * 單指手勢。begin 回傳 true 才接手，否則交還給瀏覽器捲動。
 * end 的速度單位是 px/ms。
 */
function gesture(el, { begin, move, end }) {
  let s = null;
  el.addEventListener('touchstart', e => {
    const t = e.touches[0];
    s = e.touches.length === 1 ? { x: t.clientX, y: t.clientY, own: null, log: [] } : null;
  }, { passive: true });
  el.addEventListener('touchmove', e => {
    if (!s) return;
    const t = e.touches[0], dx = t.clientX - s.x, dy = t.clientY - s.y;
    if (s.own === null) {
      if (Math.hypot(dx, dy) < 4) return;
      s.own = e.cancelable && e.touches.length === 1 && begin(dx, dy, s, e);
    }
    if (!s.own) return;
    e.preventDefault();
    s.log.push([e.timeStamp, dx, dy]);
    if (s.log.length > 5) s.log.shift();
    move(dx, dy);
  }, { passive: false });
  const done = e => {
    if (s?.own && s.log.length) {
      const [t0, x0, y0] = s.log[0], [t1, x1, y1] = s.log.at(-1);
      const dt = e.timeStamp - t1 > 80 ? Infinity : Math.max(1, t1 - t0); // 停住再放手就沒有速度
      end(x1, y1, (x1 - x0) / dt, (y1 - y0) / dt);
    }
    s = null;
  };
  el.addEventListener('touchend', done);
  el.addEventListener('touchcancel', done);
}
/**
 * 長按（觸控）或按右鍵（滑鼠）觸發 fn。手指移動就取消，才不會妨礙捲動；
 * 觸發後放手不會再算一次點擊。
 */
function hold(el, fn) {
  let timer, x, y, fired = false, touching = false;
  const stop = () => { clearTimeout(timer); el.classList.remove('held'); };
  const fire = () => { stop(); fired = touching; fn(); };
  el.classList.add('holdable');
  el.addEventListener('touchstart', e => {
    stop(); fired = false; touching = true;
    if (e.touches.length > 1) return;
    ({ clientX: x, clientY: y } = e.touches[0]);
    el.classList.add('held');
    timer = setTimeout(fire, 480);
  }, { passive: true });
  el.addEventListener('touchmove', e => { if (Math.hypot(e.touches[0].clientX - x, e.touches[0].clientY - y) > 10) stop(); }, { passive: true });
  el.addEventListener('touchend', e => { stop(); touching = false; if (fired && e.cancelable) e.preventDefault(); setTimeout(() => { fired = false; }, 400); });
  el.addEventListener('touchcancel', () => { stop(); touching = fired = false; });
  el.addEventListener('contextmenu', e => { e.preventDefault(); if (!fired) fire(); });
  el.addEventListener('click', e => { if (fired) { fired = false; e.preventDefault(); e.stopPropagation(); } }, true);
  return el;
}
/** 往下拉（面板）或從左緣往右滑（整頁）來關閉，畫面跟著手指走。 */
function dragToClose(d, axis) {
  const horizontal = axis === 'x';
  gesture(d, {
    begin(dx, dy, s, e) {
      if (horizontal) return s.x < 28 && dx > Math.abs(dy);
      for (let n = e.target; n && n !== d.parentNode; n = n.parentElement) if (n.scrollTop > 0) return false;
      return dy > Math.abs(dx) && !e.target.closest('textarea, input');
    },
    move(dx, dy) { d.style.transition = 'none'; d.style.transform = horizontal ? `translateX(${Math.max(0, dx)}px)` : `translateY(${Math.max(0, dy)}px)`; },
    end(dx, dy, vx, vy) {
      const dist = horizontal ? dx : dy, v = horizontal ? vx : vy, full = horizontal ? d.clientWidth : d.clientHeight;
      d.style.transition = '';
      if (v > .5 || (dist > full * .35 && v > -.2)) return dismiss(d);
      const from = d.style.transform; d.style.transform = '';
      anim(d, { transform: from }, 320);
    },
  });
}
for (const [id, axis] of [['#settings', 'y'], ['#songs', 'y'], ['#sheet', 'y'], ['#viewer', 'y'], ['#day', 'x'], ['#search', 'x']]) dragToClose($(id), axis);

const toastBox = $('#toast');
let toastTimer;
function toast(text, action, fn) {
  const t = toastBox;
  // 對話框開著時，框外的東西都點不到。放進最上面的對話框，「復原」才按得到
  const host = [...document.querySelectorAll('dialog[open]:not(.closing)')].at(-1) || document.body;
  if (t.parentNode !== host) host.append(t);
  clearTimeout(toastTimer);
  t.replaceChildren(text, action ? h('button', { onclick: () => { t.hidePopover(); fn(); } }, action) : '');
  if (t.matches(':popover-open')) t.hidePopover(); // 重新開啟才會疊在最上層的對話框之上
  // 聊天時浮在輸入列（含等待送出的照片、歌曲）上方，不蓋住它
  if ($('#book').open && !$('#cut').open) t.style.setProperty('--lift', `${$('#book .tray2').hidden ? 84 : 172}px`);
  else t.style.setProperty('--lift', tab === 'chat' && !document.querySelector('dialog[open]:not(.closing)') ? `${$('#composer').offsetHeight + 6}px` : 'calc(84px + var(--bottom))');
  t.showPopover();
  toastTimer = setTimeout(() => t.hidePopover(), action ? 3500 : 2200);
}
const fail = e => { console.error(e); toast(e?.name === 'QuotaExceededError' ? '儲存空間不足，沒有存進去' : `出了點問題：${e?.message || e}`); };

/** 收起鍵盤，等畫面真的回到原本的高度。 */
async function keyboardDown() {
  if (!document.documentElement.classList.contains('keyboard')) return;
  document.activeElement?.blur();
  const until = performance.now() + 700;
  while (vv && tallest - vv.height > 120 && performance.now() < until) await new Promise(r => setTimeout(r, 30));
  await new Promise(r => setTimeout(r, 60));
}
/** 底部選單。鍵盤開著時先等它收好再出現，否則會先冒在半空中再掉到底部。 */
let sheetTurn = 0;
async function sheet(...kids) {
  const turn = ++sheetTurn;
  await keyboardDown();
  if (turn !== sheetTurn) return;
  const d = $('#sheet');
  d.replaceChildren(...kids.filter(Boolean));
  present(d);
}
const closeSheet = () => dismiss($('#sheet'));
const option = (label, fn, cls = '') => h('button' + cls, { onclick: () => { closeSheet(); fn(); } }, label);
for (const id of ['#sheet', '#viewer', '#settings', '#songs']) $(id).addEventListener('click', e => {
  if (e.target !== e.currentTarget) return;
  const r = e.currentTarget.getBoundingClientRect();
  if (id === '#viewer' || e.clientY < r.top || e.clientX < r.left || e.clientX > r.right) dismiss(e.currentTarget);
});

/* ---------- 分頁 ---------- */
let tab = 'chat';
function show(next) {
  const from = tab;
  tab = next;
  $('.tabs').dataset.tab = tab;
  for (const t of ['chat', 'log']) {
    $('#view-' + t).hidden = t !== tab;
    $('#tab-' + t).setAttribute('aria-selected', t === tab);
  }
  if (tab === 'chat') { back = null; renderChat(true); }
  else if (back && back.size === S.msgs.size) { renderLog(); $('#cards').scrollTop = back.top; } // 剛從記錄跳過來，回去時停在原本的地方
  else renderLog('auto');
  if (from !== tab) anim($('#view-' + tab), { opacity: 0, transform: `translateX(${tab === 'log' ? 18 : -18}px)` });
}
$('#tab-chat').onclick = () => show('chat');
/** 從記錄跳到聊天裡的那一則：停在畫面中間，底色閃一下。 */
let back = null;
const away = () => tab === 'log' || $('#day').open || $('#book').open; // 現在看的不是聊天
function jump(m) {
  if (!m || !S.msgs.has(m.id)) return;
  const from = tab === 'log' && { top: $('#cards').scrollTop, size: S.msgs.size };
  for (const id of ['#viewer', '#day', '#book']) if ($(id).open) $(id).close();
  const all = S.sorted(), feed = $('#feed');
  limit = Math.max(limit, all.length - all.findIndex(x => x.id === m.id) + 30); // 很久以前的也要先載入
  show('chat'); back = from || null;
  const el = feed.querySelector(`[data-id="${CSS.escape(m.id)}"]`), box = feed.getBoundingClientRect(), r = el.getBoundingClientRect();
  feed.scrollTop += r.top - box.top - Math.max(60, (box.height - r.height) / 2);
  el.classList.add('here'); setTimeout(() => el.classList.remove('here'), 1900);
}
$('#tab-log').onclick = () => show('log');
function refresh() {
  tab === 'chat' ? renderChat() : renderLog();
  if ($('#day').open && !$('#day').contains(document.activeElement?.closest('textarea'))) renderDay(); // 正在寫的時候不重畫，免得游標跑掉
  if ($('#book').open) renderBook();
}

/* ---------- 歌曲卡片與試聽 ---------- */
const player = new Audio();
player.preload = 'none';
let playing = null; // 正在試聽的歌曲 id
function paintPlayer() {
  for (const el of document.querySelectorAll('.disc')) {
    const on = el.dataset.song === playing;
    el.classList.toggle('on', on);
    el.setAttribute('aria-label', `${on ? '暫停' : '試聽'} ${el.dataset.name}`);
    el.querySelector('use')?.setAttribute('href', on ? '#i-pause' : '#i-play');
  }
}
function stopSong() { playing = null; player.pause(); paintPlayer(); }
async function toggleSong(song) {
  if (playing === song.id) return stopSong();
  playing = song.id;
  document.documentElement.style.setProperty('--t', 0);
  paintPlayer();
  try {
    if (!song.preview) throw new Error('這首歌沒有試聽');
    player.src = song.preview;
    await player.play();
  } catch (e) {
    if (e.name === 'AbortError' || playing !== song.id) return; // 換了別首
    try {
      // 試聽網址可能過期，重新查一次
      const again = navigator.onLine && await S.lookupSong(song.id);
      if (playing !== song.id) return;
      if (!again?.preview || again.preview === song.preview) throw e;
      player.src = again.preview; await player.play();
    } catch { stopSong(); toast(navigator.onLine ? '這首歌目前不能試聽' : '試聽需要網路'); }
  }
}
player.addEventListener('timeupdate', () => document.documentElement.style.setProperty('--t', player.duration ? player.currentTime / player.duration : 0));
player.addEventListener('ended', stopSong);
player.addEventListener('pause', () => { if (playing && !player.ended && player.currentTime > 0 && document.hidden) stopSong(); });

function songArt(song) {
  if (song.cover) return pic(song.cover);
  const el = h('img', { alt: '', draggable: false, referrerpolicy: 'no-referrer', loading: 'lazy' });
  if (song.art) el.src = song.art;
  return el;
}
/** 點封面試聽；點歌名時，有給 onpick 就選這首，否則開 Apple Music。 */
function songCard(song, { onpick, cls = '' } = {}) {
  const on = playing === song.id;
  return h('div.song' + cls, {},
    h('button.disc' + (on ? '.on' : ''), { 'data-song': song.id, 'data-name': song.name, 'aria-label': `${on ? '暫停' : '試聽'} ${song.name}`, onclick: () => toggleSong(song) }, songArt(song), h('span', {}, icon(on ? 'pause' : 'play'))),
    h(onpick || !song.url ? 'button.meta' : 'a.meta', onpick ? { onclick: onpick, 'aria-label': `選 ${song.name}，${song.artist}` } : song.url ? { href: song.url, target: '_blank', rel: 'noopener', draggable: false, onclick: stopSong } : {},
      h('b', {}, song.name), h('small', {}, song.artist)));
}
/** 黑膠樣式，日記本和記錄裡的日記都用：封面後面露出一截唱片。點封面播放，唱片滑出來轉，圓心是專輯封面；再點一次停。 */
function vinylCard(song) {
  const on = playing === song.id;
  return h('div.song.vinyl', {},
    h('button.disc.sleeve' + (on ? '.on' : ''), { 'data-song': song.id, 'data-name': song.name, 'aria-label': `${on ? '暫停' : '試聽'} ${song.name}`, onclick: () => toggleSong(song) }, h('i.record', {}, h('i', {}, songArt(song))), songArt(song)),
    h(song.url ? 'a.meta' : 'div.meta', song.url ? { href: song.url, target: '_blank', rel: 'noopener', draggable: false, onclick: stopSong } : {}, h('b', {}, song.name), h('small', {}, song.artist)));
}
const songOf = m => hold(songCard(m.song), () => msgMenu(m)); // 記錄的「音樂」：長按跳選單
const recordOf = m => hold(vinylCard(m.song), () => msgMenu(m)); // 日記裡的歌

/* ---------- 連結卡片 ---------- */
const hostOf = url => new URL(url).hostname.replace(/^www\./, '');
function linkCard(l) {
  const n = parseInt(l.color.slice(1), 16), light = !l.color || ((n >> 16) * .299 + (n >> 8 & 255) * .587 + (n & 255) * .114) > 150;
  const wait = !l.done && l.tries < 3 && !failed.has(l.url) && navigator.onLine && prefs.get('links') === 'on';
  return h('a.link' + (l.color ? '.tone' : '') + (light ? '' : '.deep'), { href: l.url, target: '_blank', rel: 'noopener noreferrer', draggable: false, style: l.color ? `--c:${l.color}` : null },
    h('span', {}, h('b', {}, l.title || hostOf(l.url)), (l.desc || wait) && h('small', {}, l.desc || '讀取中…'), l.title && h('small', {}, hostOf(l.url))),
    l.image ? pic(l.image) : h('i', {}, icon('link')));
}
/** 把還沒讀到標題的連結補齊，一次一個。失敗的下次開啟再試，最多三次。 */
let filling = false;
const tried = new Set(), failed = new Set(); // 這次開啟期間試過的、失敗的
async function fillLinks() {
  if (filling || !navigator.onLine || prefs.get('links') !== 'on') return;
  filling = true;
  try {
    for (;;) {
      const url = S.sorted().reverse().flatMap(m => m.links || []).find(l => !l.done && l.tries < 3 && !tried.has(l.url))?.url;
      if (!url) break;
      tried.add(url);
      const got = await S.lookLink(url).catch(() => null);
      if (!got) failed.add(url);
      if (!got && !navigator.onLine) break;
      // 等待期間訊息可能被改過或刪掉，所以重新找一次再寫入
      for (const m of S.sorted().filter(m => m.links?.some(l => l.url === url && !l.done))) {
        await S.saveMsg({ ...m, links: m.links.map(l => l.url !== url || l.done ? l : got ? got.link : { ...l, tries: l.tries + 1 }) }, got?.photo ? [got.photo] : []);
      }
      refresh();
    }
  } catch (e) { console.error(e); }
  filling = false;
}
addEventListener('online', () => { tried.clear(); failed.clear(); fillLinks(); });

/* ---------- 選歌 ---------- */
let picked = null; // { song, cover: Promise }，等著跟下一則訊息一起送出
function attachSong(song) {
  stopSong();
  const { cover, ...rest } = song;
  picked = { song: rest, cover: cover ? Promise.resolve({ id: cover, kept: true }) : song.art ? S.songCover(song).catch(() => null) : Promise.resolve(null) };
  renderTray(); syncComposer(); dismiss($('#songs'));
}
function pickSong() {
  const box = h('input.find', { type: 'search', placeholder: '歌名或歌手', 'aria-label': '搜尋歌曲', autocomplete: 'off', enterkeyhint: 'search' });
  const out = h('div.found');
  const list = songs => songs.map(x => h('div.pickrow', {}, songCard(x, { onpick: () => attachSong(x) })));
  const recent = [...new Map(S.sorted().filter(m => m.song).reverse().map(m => [m.song.id, m.song])).values()].slice(0, 12);
  const idle = () => out.replaceChildren(...recent.length ? [h('h2', {}, '最近選過'), ...list(recent)] : [h('p.empty', {}, '今天在聽什麼？')]);
  let timer, ctl, asked = '';
  const run = async () => {
    clearTimeout(timer);
    const term = box.value.trim();
    if (term === asked) return;
    asked = term; ctl?.abort();
    if (!term) return idle();
    const mine = ctl = new AbortController();
    out.classList.add('wait');
    try {
      const found = await S.searchSongs(term, mine.signal);
      if (mine === ctl) out.replaceChildren(...found.length ? list(found) : [h('p.empty', {}, '找不到這首歌，換個關鍵字試試')]);
    } catch (e) {
      if (e.name === 'AbortError' || mine !== ctl) return;
      asked = '';
      out.replaceChildren(h('p.empty', {}, navigator.onLine ? (e instanceof TypeError ? '連不上歌曲搜尋，請再試一次' : e.message) : '搜尋歌曲需要網路'));
    } finally { if (mine === ctl) out.classList.remove('wait'); }
  };
  box.addEventListener('input', e => { clearTimeout(timer); if (!e.isComposing) timer = setTimeout(run, 450); });
  box.addEventListener('compositionend', () => { clearTimeout(timer); timer = setTimeout(run, 450); });
  box.addEventListener('keydown', e => { if (e.key === 'Enter' && !e.isComposing && e.keyCode !== 229) { e.preventDefault(); run(); box.blur(); } });
  const dlg = $('#songs');
  dlg.replaceChildren(h('header', {}, h('h1', {}, '選一首歌'), iconBtn('x', '關閉', () => dismiss(dlg))),
    h('div.findbar', {}, box), h('div.scroll', {}, out, h('p.fine', {}, '歌曲資料與 30 秒試聽由 Apple 提供。搜尋的字會送到 Apple，日記內容不會。')));
  idle(); present(dlg); box.focus({ preventScroll: true });
}
$('#btn-song').onclick = pickSong;
$('#songs').addEventListener('close', stopSong);

/* ---------- 聊天 ---------- */
const PROMPTS = ['今天過得怎麼樣？', '現在在做什麼？', '今天吃了什麼？', '有什麼想記下來的嗎？', '今天遇到了誰？', '剛剛在想什麼？', '今天有什麼小事？'];
const PAGE = 120;
let limit = PAGE, backfill = null, tray = [], linked = []; // tray、linked：等著送出的照片和連結

function renderChat(toBottom = false) {
  const feed = $('#feed'), all = S.sorted(), list = all.slice(-limit);
  const near = feed.scrollHeight - feed.scrollTop - feed.clientHeight < 80, top = feed.scrollTop;
  const out = [];
  if (!all.length) out.push(h('div.hello', {}, h('h1', {}, '隨手傳，就是日記'), h('p', {}, '把今天的事傳給自己，文字或照片都可以。每天會自動排成一篇。')));
  if (all.length > list.length) out.push(h('button.more', { onclick: () => {
    const before = feed.scrollHeight - feed.scrollTop;
    limit += PAGE; renderChat(); feed.scrollTop = feed.scrollHeight - before;
  } }, '看更早的訊息'));
  let day;
  for (const m of list) {
    if (m.day !== day) out.push(h('div.sep', {}, dayLabel(day = m.day)));
    out.push(h('div.msg' + (m.id === editing?.m.id ? '.editing' : ''), { 'data-id': m.id }, h('time', {}, clock(m.ts)), hold(h('div.stack', {},
      m.photos.length > 0 && shots(m.photos, p => h('button', { 'aria-label': '看照片', onclick: () => view(p, m.photos.map(x => [x, m])) }, pic(p)), { caps: [190, 120, 94, 70] }),
      m.song && songCard(m.song, { cls: '.mine' }),
      ...(m.links || []).map(linkCard),
      m.text && h('button.bubble', { 'aria-haspopup': 'dialog', onclick: e => { if (e.detail === 0) msgMenu(m); /* 鍵盤操作 */ } }, m.text)), () => msgMenu(m))));
  }
  feed.replaceChildren(...out);
  feed.scrollTop = toBottom || near ? feed.scrollHeight : top;
  $('#text').placeholder = backfill ? '那天發生了什麼？' : PROMPTS[S.dateOf(S.today()).getDate() % PROMPTS.length];
}

/** 照片列（聊天用）：完整顯示、不裁切。caps 是每列 1、2、3、4 張時的最大高度。 */
function shots(photos, make, { caps }) {
  const n = photos.length, rows = Math.ceil(n / caps.length), base = Math.floor(n / rows), small = rows - n % rows, out = [];
  for (let r = 0, i = 0; r < rows; r++) {
    const k = r < small ? base : base + 1;
    out.push(h('div', {}, photos.slice(i, i += k).map(p => {
      const el = make(p), ratio = S.ratio(p);
      el.style.flexBasis = `${caps[k - 1] * ratio}px`; el.style.aspectRatio = ratio;
      return el;
    })));
  }
  return h('div.shots', {}, out);
}
/** 單排橫滑（記錄與日記頁用）：等高、不裁切，超出畫面就往右滑。 */
function strip(photos, make, height) {
  return h('div.strip', { style: `--h:${height}px` }, photos.map(p => {
    const el = make(p);
    el.style.setProperty('--r', S.ratio(p));
    return el;
  }));
}

function msgMenu(m) {
  sheet(
    option('編輯', () => editMsg(m)),
    option('改時間', () => editTime(m)),
    m.text && option('設為當天摘句', () => S.saveDay(m.day, { quote: m.text }).then(() => { refresh(); toast('已設為摘句'); }).catch(fail)),
    m.text && option('複製文字', () => navigator.clipboard.writeText(m.text).then(() => toast('已複製'), fail)),
    m.links?.length > 0 && option('複製連結', () => navigator.clipboard.writeText(m.links.map(l => l.url).join('\n')).then(() => toast('已複製連結'), fail)),
    away() && option('跳到聊天的這則', () => jump(m)),
    option('看這天的日記', () => openDay(m.day)),
    m.song && (m.text || m.photos.length > 0 || m.links?.length > 0) && option('移除歌曲', () => { const { song, ...rest } = m; S.saveMsg(rest).then(() => { endEdit(m); refresh(); toast('已移除歌曲', '復原', () => S.saveMsg(m).then(refresh, fail)); }).catch(fail); }, '.danger'),
    option('刪除', () => removeMsg(m), '.danger'));
}
async function removeMsg(m) {
  try {
    await S.deleteMsg(m.id); endEdit(m); refresh();
    toast('已刪除', '復原', () => S.saveMsg(m).then(refresh, fail));
  } catch (e) { fail(e); }
}
function editTime(m) {
  const old = new Date(m.ts - new Date(m.ts).getTimezoneOffset() * 60000).toISOString().slice(0, 16);
  const time = h('input', { type: 'datetime-local' }); time.value = old;
  sheet(h('label', {}, '時間', time),
    h('div.links', {}, h('button.pill.main', { onclick: async () => {
      if (!time.value || time.value === old) return closeSheet();
      const ts = new Date(time.value).getTime();
      if (ts > Date.now() + 60000) return toast('時間不能在未來');
      try { await S.saveMsg({ ...m, ts, day: S.dayOfTs(ts) }); endEdit(m); closeSheet(); refresh(); } catch (e) { fail(e); }
    } }, '儲存'), h('button.pill', { onclick: closeSheet }, '取消')));
}

/* 在輸入列裡編輯：訊息的文字、照片、歌曲放回輸入列，原本打到一半的內容先收著，結束後放回來 */
let editing = null; // { m, stash }
function editMsg(m) {
  if (busy) return toast('等目前的內容處理完再編輯');
  document.querySelectorAll('dialog[open]').forEach(d => d.close()); // 不等動畫，鍵盤才能直接打開
  const stash = editing ? editing.stash : { text: input.value, tray, picked, linked };
  editing = { m, stash };
  input.value = m.text;
  tray = m.photos.map(id => ({ id, kept: true }));
  linked = [...m.links || []];
  picked = m.song ? { song: m.song, cover: Promise.resolve(m.song.cover ? { id: m.song.cover, kept: true } : null) } : null;
  const all = S.sorted(), at = all.findIndex(x => x.id === m.id);
  limit = Math.max(limit, all.length - at + 10);
  $('#editing small').textContent = m.text.replace(/\s+/g, ' ').slice(0, 80) || (m.photos.length ? `${m.photos.length} 張照片` : m.song?.name || m.links?.[0]?.title || m.links?.[0]?.url || '');
  if (tab !== 'chat') show('chat');
  paintEdit();
  input.focus({ preventScroll: true }); input.setSelectionRange(input.value.length, input.value.length);
  follow();
}
/** 結束編輯。給了 m 就只在正好編輯那則時結束（例如它被刪除或從別處改過）。 */
function endEdit(m) {
  if (!editing || (m && editing.m.id !== m.id)) return;
  ({ text: input.value, tray, picked, linked } = editing.stash);
  editing = null; paintEdit();
}
function paintEdit() {
  $('#editing').hidden = !editing;
  $('#backfill').hidden = !!editing || !backfill;
  $('#btn-send').setAttribute('aria-label', editing ? '儲存修改' : '送出');
  $('#btn-send use').setAttribute('href', editing ? '#i-check' : '#i-send');
  for (const el of document.querySelectorAll('.msg')) el.classList.toggle('editing', el.dataset.id === editing?.m.id);
  renderTray(); syncComposer();
}
/** 鍵盤彈出或輸入列變高時，讓正在看的地方留在畫面上：編輯時是那則訊息，平常是最底下。 */
function follow() {
  const el = editing && $('.msg.editing');
  el ? el.scrollIntoView({ block: 'nearest' }) : $('#feed').scrollTop = $('#feed').scrollHeight;
}
$('#editing button').addEventListener('click', () => endEdit());

const input = $('#text');
let busy = false;
const DRAFT = 'shiri-draft';
function syncComposer() {
  // 一行放不下時，文字用整排寬度，按鈕排到下面一列。永遠用窄的寬度判斷，才不會兩種排法來回跳
  const row = input.parentNode, feed = $('#feed'), low = feed.scrollHeight - feed.scrollTop - feed.clientHeight < 4;
  row.classList.remove('tall'); grow(input);
  if (input.scrollHeight > 46) { row.classList.add('tall'); grow(input); }
  if (low) feed.scrollTop = feed.scrollHeight;
  $('#btn-send').disabled = busy || (!input.value.trim() && !tray.length && !picked && !linked.length);
}
function keepDraft() { if (!editing) localStorage.setItem(DRAFT, [input.value, ...linked.map(l => l.url)].filter(Boolean).join('\n')); }
input.oninput = () => { keepDraft(); syncComposer(); };
/** 把輸入框裡的網址收成卡片，文字裡不留網址。 */
function takeLinks() {
  const { text, urls } = S.findLinks(input.value);
  if (!urls.length) return;
  input.value = text;
  for (const url of urls) if (!linked.some(l => l.url === url)) {
    linked = [...linked, S.newLink(url)];
    if (navigator.onLine && prefs.get('links') === 'on') S.lookLink(url).then(() => { if (linked.some(l => l.url === url)) renderTray(); }, () => {});
  }
  keepDraft(); renderTray(); syncComposer();
}
input.addEventListener('paste', () => setTimeout(takeLinks));
input.onkeydown = e => {
  if (e.key === 'Escape' && editing && !e.isComposing) return endEdit();
  // 電腦上 Enter 送出；手機上 Enter 換行。注音、拼音選字中的 Enter 不算
  if (e.key === 'Enter' && !e.shiftKey && !e.isComposing && e.keyCode !== 229 && matchMedia('(pointer: fine)').matches) {
    e.preventDefault(); $('#composer').requestSubmit();
  }
};
$('#composer').onsubmit = async e => {
  e.preventDefault();
  if (busy) return;
  takeLinks();
  const text = input.value.trim(), waiting = linked, photos = tray, choice = picked, ed = editing;
  if (!text && !photos.length && !choice && !waiting.length) return;
  busy = true; syncComposer();
  const ts = backfill ? S.tsOnDay(backfill) : Date.now();
  try {
    // 封面存進手機，離線和備份都看得到；太慢就先用網路上的圖
    const cover = choice && await Promise.race([choice.cover, new Promise(r => setTimeout(r, 5000, null))]);
    const added = photos.filter(p => !p.kept);
    if (cover && !cover.kept) added.push(cover);
    // 已經讀好的直接帶上標題和縮圖，還沒好的先送出，讀到再補
    const links = waiting.map(l => { const got = !l.done && S.linkReady(l.url); if (got?.photo) added.push(got.photo); return got ? got.link : l; });
    if (ed) {
      // 時間、日期、建立時間都照舊
      const { song, links: old, ...rest } = ed.m;
      await S.saveMsg({ ...rest, text, photos: photos.map(p => p.id), ...(choice && { song: { ...choice.song, cover: cover?.id || null } }), ...(links.length && { links }) }, added);
      if (editing === ed) endEdit();
      busy = false; syncComposer(); renderChat();
      return void fillLinks();
    }
    await S.saveMsg({
      id: S.uid(), ts, day: backfill || S.dayOfTs(ts), text, photos: photos.map(p => p.id),
      ...(choice && { song: { ...choice.song, cover: cover?.id || null } }), ...(links.length && { links }), created: Date.now(),
    }, added);
    if (picked === choice) picked = null;
    if (input.value.trim() === text) input.value = '';
    tray = tray.filter(p => !photos.includes(p)); linked = linked.filter(l => !waiting.includes(l)); keepDraft(); renderTray();
    const back = backfill;
    renderChat(!back);
    if (!back) $('#feed').lastElementChild?.classList.add('new');
    if (back) toast(`已補到${dayLabel(back)}`);
    navigator.storage?.persist?.();
    fillLinks();
  } catch (err) { fail(err); }
  busy = false; syncComposer();
};
$('#btn-send').addEventListener('pointerdown', e => e.preventDefault()); // 送出後鍵盤不收起
$('#btn-photo').onclick = () => $('#file').click();
$('#file').onchange = async e => {
  const files = [...e.target.files]; e.target.value = '';
  busy = true; syncComposer();
  for (const f of files) {
    try { const p = await S.makePhoto(f); tray = [...tray, p]; renderTray(); }
    catch (err) { console.error(err); toast('有照片無法讀取，已略過'); }
  }
  busy = false; syncComposer();
};
let trayUrls = [];
function renderTray() {
  trayUrls.forEach(URL.revokeObjectURL); trayUrls = [];
  $('#tray').hidden = !tray.length && !picked && !linked.length;
  $('#tray').replaceChildren(...tray.map(p => {
    const src = p.kept ? '' : URL.createObjectURL(new Blob([p.thumb], { type: p.type }));
    if (src) trayUrls.push(src);
    return h('div', {}, p.kept ? pic(p.id, 'thumb', '訊息裡的照片') : h('img', { src, alt: '待送出的照片' }),
      h('button.icon.small', { 'aria-label': '移除照片', onclick: () => { tray = tray.filter(x => x !== p); renderTray(); syncComposer(); } }, icon('x')));
  }), ...picked ? [h('div.chip', {}, songArt(picked.song), h('p', {}, h('b', {}, picked.song.name), h('small', {}, picked.song.artist)),
    h('button.icon.small', { 'aria-label': '移除歌曲', onclick: () => { picked = null; renderTray(); syncComposer(); } }, icon('x')))] : [], ...linked.map(l => {
    const got = S.linkReady(l.url), x = l.done ? l : got?.link || l;
    const img = x.image && (l.done ? pic(x.image) : h('img', { src: trayUrls[trayUrls.push(URL.createObjectURL(new Blob([got.photo.thumb], { type: got.photo.type }))) - 1], alt: '' }));
    return h('div.chip', {}, img || h('i', {}, icon('link')), h('p', {}, h('b', {}, x.title || hostOf(x.url)), h('small', {}, hostOf(x.url))),
      h('button.icon.small', { 'aria-label': '移除連結', onclick: () => { linked = linked.filter(o => o !== l); keepDraft(); renderTray(); syncComposer(); } }, icon('x')));
  }));
}
function setBackfill(day) {
  backfill = day && day !== S.today() ? day : null;
  $('#backfill').hidden = !!editing || !backfill;
  if (backfill) $('#backfill span').textContent = `補記 ${dayLabel(backfill)}`;
}
$('#backfill button').onclick = () => { setBackfill(null); renderChat(); };
function writeFor(day) { document.querySelectorAll('dialog[open]').forEach(d => d.close()); /* 不等動畫，鍵盤才能直接打開 */ endEdit(); setBackfill(day); show('chat'); input.focus(); }

/* ---------- 記錄 ---------- */
const CAL = 'shiri-calendar';
// calSize：月曆的大小，0 是一週（預設）、1 是兩週、2 是整個月
let anchor, guessed = false, pinned = !!localStorage.getItem(CAL), calSize = { open: 2, 1: 1, 2: 2 }[localStorage.getItem(CAL)] || 0;
const monthOf = k => k.slice(0, 7);
let mode = 'diary'; // 或 'music'
[...$('#dock').children].forEach((b, i, all) => b.addEventListener('click', () => {
  const next = ['diary', 'music'][i];
  if (mode === next) return;
  mode = next;
  $('#dock').style.setProperty('--i', i);
  all.forEach(x => x.setAttribute('aria-checked', x === b));
  renderLog('auto');
  for (const el of [$('.weeks'), $('#cards')]) anim(el, { opacity: 0 }, 260);
}));

function renderLog(scroll = false, hop = false) {
  const music = mode === 'music', t = S.today();
  const all = music ? new Map([...S.entries()].filter(([, e]) => e.songs.length)) : S.entries();
  if (scroll === 'auto' && guessed) anchor = t; // 上次是自動挑的日子，重新挑
  if (scroll) guessed = false;
  anchor ??= t;
  const d = S.dateOf(anchor), first = monthOf(anchor) + '-01';
  const last = new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate(), lead = (S.dateOf(first).getDay() + 6) % 7;
  const rows = Math.ceil((lead + last) / 7), row = Math.floor((lead + d.getDate() - 1) / 7);
  const month = [...all.values()].filter(e => monthOf(e.day) === monthOf(anchor)).sort((a, b) => a.day < b.day ? -1 : 1);

  const grid = h('div.grid', {}, Array.from({ length: rows * 7 }, (_, i) => {
    const n = i - lead + 1;
    if (n < 1 || n > last) return h('span.cell');
    const k = S.addDays(first, n - 1), e = all.get(k);
    const cls = ['cell', e && 'has', n === 1 && 'first', k === t && 'today', k === anchor && 'sel', k === anchor && hop && 'hop'].filter(Boolean).join('.');
    return h('button.' + cls, { disabled: k > t, 'aria-label': `${dayLabel(k)}${e ? (music ? '，有歌曲' : '，有日記') : ''}`, 'aria-pressed': String(k === anchor), onclick: () => { anchor = k; guessed = false; renderLog('smooth', true); } },
      e && (music ? songArt(e.songs.at(-1)) : e.cover && pic(e.cover)), h('span', {}, n === 1 ? `${d.getMonth() + 1}月` : String(n)));
  }));
  const toggle = h('button', { 'aria-label': `${d.getFullYear()}年${d.getMonth() + 1}月，展開或收合月曆`, onclick: () => cal.toggle() },
    h('b', {}, `${d.getMonth() + 1}月`), String(d.getFullYear()), icon('down'));
  const pin = h('button.pin', { 'aria-pressed': String(pinned), onclick: () => {
    pinned = !pinned; keepCalendar();
    pin.setAttribute('aria-pressed', pinned); pin.lastChild.textContent = pinned ? '已固定' : '固定';
    toast(pinned ? '月曆會維持現在的大小' : '捲動日記時，月曆會自動收起');
  } }, icon('pin'), h('span', {}, pinned ? '已固定' : '固定'));

  $('#calendar').replaceChildren(
    h('div.month', {}, h('h1', {}, toggle),
      h('span', {}, `${d.getMonth() + 1}月 ` + (music
        ? (month.length ? `${month.reduce((n, e) => n + e.songs.length, 0)} 首歌` : '還沒有歌')
        : (month.length ? `日記 ${month.length} 篇` : '沒有日記'))),
      iconBtn('left', '上個月', () => moveMonth(-1)),
      iconBtn('right', '下個月', () => moveMonth(1), { disabled: monthOf(anchor) >= monthOf(t) })),
    h('div.grid.names', {}, [...'一二三四五六日'].map(w => h('span', {}, '週' + w))),
    h('div.weeks', {}, grid),
    h('div.foot', {}, h('button.handle', { 'aria-label': '展開或收合月曆', onclick: () => cal.toggle() }), pin));
  const thisWeek = () => Math.floor((lead + S.dateOf(t).getDate() - 1) / 7); // 自動停在舊日記時，月曆還是顯示這一週
  cal.measure(rows, guessed ? thisWeek() : row);

  // 今天和選取的日子就算沒有內容，也留一列可以直接寫
  const have = new Set(month.map(e => e.day)), list = month.map(e => [e.day, music ? musicCard(e) : card(e)]);
  for (const k of new Set([t, anchor])) if (!have.has(k) && monthOf(k) === monthOf(anchor)) list.push([k, blank(k)]);
  list.sort((a, b) => a[0] < b[0] ? -1 : 1);
  // 重畫後保留每一天照片列滑到的位置
  const slid = [...document.querySelectorAll('#cards .strip')].map(s => [s.closest('[id]').id, s.scrollLeft]).filter(s => s[1]);
  $('#cards').replaceChildren(...list.map(r => r[1]));
  for (const [id, x] of slid) { const s = document.getElementById(id)?.querySelector('.strip'); if (s) s.scrollLeft = x; }
  if (!scroll) return;
  const box = $('#cards'), el = document.getElementById('c' + anchor);
  const bottom = box.lastElementChild.getBoundingClientRect().bottom, fits = bottom - box.firstElementChild.getBoundingClientRect().top + 96 <= box.clientHeight;
  if (!el || fits) return box.style.removeProperty('--tail'); // 一個畫面放得下就不用移動
  // 今天還沒寫，就停在這個月最新有內容的那天
  if (scroll === 'auto' && anchor === t && !have.has(t) && month.length) {
    anchor = month.at(-1).day;
    renderLog(scroll);
    guessed = true; cal.measure(rows, thisWeek());
    return;
  }
  // 後面的內容不夠長時補一點空白，那天的標題才能停在最上面，不會切到前一天
  const tail = Math.max(0, box.clientHeight - (bottom - el.getBoundingClientRect().top)), old = parseFloat(box.style.getPropertyValue('--tail')) || 0;
  box.style.setProperty('--tail', `${scroll === 'smooth' ? Math.max(tail, old) : tail}px`); // 滑動時不縮短，畫面才不會先跳一下
  el.scrollIntoView({ block: 'start', behavior: calm.matches ? 'auto' : scroll });
}
const keepCalendar = () => pinned ? localStorage.setItem(CAL, calSize) : localStorage.removeItem(CAL);

function moveMonth(n) {
  const d = S.dateOf(anchor), t = S.today(), m = S.keyOf(new Date(d.getFullYear(), d.getMonth() + n, 1, 12));
  if (monthOf(m) > monthOf(t)) return;
  guessed = false;
  // 停在那個月最後一篇日記；沒有日記就停在月底
  const end = S.keyOf(new Date(d.getFullYear(), d.getMonth() + n + 1, 0, 12));
  anchor = monthOf(m) === monthOf(t) ? t : [...S.entries().keys()].filter(k => monthOf(k) === monthOf(m)).sort().at(-1) || end;
  renderLog('auto');
  for (const el of [$('.weeks'), $('#cards')]) anim(el, { opacity: 0, transform: `translateX(${n * 36}px)` }, 300);
}

/** 月曆的展開程度：y 是比一週多露出幾 px，stops 是一週、兩週、整個月各停在哪裡。手指拖多少就展開多少，放手後用彈簧收尾。 */
const cal = {
  y: 0, raf: 0,
  measure(rows, row) {
    const box = $('.weeks'), step = box.querySelector('.cell').getBoundingClientRect().height + 8;
    // tops：每種大小時，最上面露出的是第幾列。選取的那一週一直都看得到
    Object.assign(this, { box, inner: box.firstChild, step, rows, row, stops: [0, step, (rows - 1) * step], tops: [row, Math.min(Math.max(row - 1, 0), rows - 2), 0] });
    cancelAnimationFrame(this.raf);
    this.set(this.stops[calSize]);
  },
  set(y) {
    this.y = y;
    const [, mid, max] = this.stops, q = y < 0 ? y * .12 : y > max ? max + (y - max) * .12 : y, at = Math.min(max, Math.max(0, y)); // 拉過頭時有阻力
    const i = at < mid ? 0 : 1, t = (at - this.stops[i]) / (this.stops[i + 1] - this.stops[i]);
    this.box.style.height = `${this.step - 8 + q}px`;
    this.inner.style.transform = `translateY(${-(this.tops[i] + (this.tops[i + 1] - this.tops[i]) * t) * this.step}px)`;
    $('#calendar').style.setProperty('--p', Math.max(0, (at - mid) / (max - mid))); // 箭頭只在展開成整個月時轉向
  },
  /** 放手時該停在哪一段：甩一下就往那個方向走一段，否則停在最近的。v 的單位是 px/ms */
  near(v) {
    const s = this.stops;
    if (v > .25) return this.y < s[1] ? 1 : 2;
    if (v < -.25) return this.y > s[1] ? 1 : 0;
    return s.reduce((best, x, i) => Math.abs(x - this.y) < Math.abs(s[best] - this.y) ? i : best, 0);
  },
  settle(n, v = 0) {
    cancelAnimationFrame(this.raf);
    if (calSize !== n) { calSize = n; if (pinned) keepCalendar(); }
    const to = this.stops[n];
    if (calm.matches) return this.set(to);
    let x = this.y - to, last = performance.now();
    v *= 1000;
    const tick = now => {
      for (let dt = Math.min(.05, (now - last) / 1000); dt > 0; dt -= .004) { const h = Math.min(dt, .004); v += (-320 * x - 33 * v) * h; x += v * h; }
      last = now;
      if (Math.abs(x) < .2 && Math.abs(v) < 2) return this.set(to);
      this.set(to + x);
      this.raf = requestAnimationFrame(tick);
    };
    this.raf = requestAnimationFrame(tick);
  },
  /** 點一下：一週 → 兩週 → 整個月 → 一週 */
  toggle() { this.settle((calSize + 1) % 3); },
};
{
  let mode, y0;
  const pull = {
    move(dx, dy) { cal.set(y0 + dy); },
    end(dx, dy, vx, vy) { cal.settle(cal.near(vy), vy); },
  };
  const grab = () => { cancelAnimationFrame(cal.raf); y0 = cal.y; return true; };
  // 在月曆上：上下拖曳展開或收合，左右滑換月份
  gesture($('#calendar'), {
    begin(dx, dy) { mode = Math.abs(dx) > Math.abs(dy) ? 'x' : 'y'; return grab(); },
    move(dx, dy) {
      if (mode === 'y') return pull.move(dx, dy);
      const stuck = dx < 0 && monthOf(anchor) >= monthOf(S.today());
      cal.box.style.translate = `${dx * (stuck ? .15 : .6)}px`; cal.box.style.opacity = 1 - Math.min(.6, Math.abs(dx) / 400);
    },
    end(dx, dy, vx, vy) {
      if (mode === 'y') return pull.end(dx, dy, vx, vy);
      const n = dx < 0 ? 1 : -1, stuck = n > 0 && monthOf(anchor) >= monthOf(S.today());
      if (!stuck && (Math.abs(dx) > 70 || Math.abs(vx) > .35)) return moveMonth(n);
      const from = { translate: cal.box.style.translate, opacity: cal.box.style.opacity };
      cal.box.style.translate = cal.box.style.opacity = '';
      anim(cal.box, from, 300);
    },
  });
  // 在日記列表上：到頂後往下拉會展開月曆；往上捲會先收回一週（固定時不會）
  gesture($('#cards'), {
    begin(dx, dy) {
      if (Math.abs(dx) > Math.abs(dy) || pinned) return false;
      return (dy > 0 ? calSize < 2 && $('#cards').scrollTop <= 0 : calSize > 0) && grab();
    },
    move: pull.move,
    end(dx, dy, vx, vy) { if (dy < 0 && vy < .25) cal.settle(dy < -24 || vy < -.25 ? 0 : cal.near(vy), vy); else pull.end(dx, dy, vx, vy); },
  });
}
addEventListener('resize', () => { if (tab === 'log' && cal.box) cal.measure(cal.rows, cal.row); });
const dateMark = k => { const d = S.dateOf(k); return h('span.d', {}, h('b', {}, String(d.getDate())), `週${WEEK[d.getDay()]}`); };

/* 過了半夜還算前一天的，一律叫「凌晨」，排在那天最後 */
const period = ({ ts, day }) => { const d = new Date(ts), x = d.getHours(); return x < 4 || S.keyOf(d) > day ? '凌晨' : x < 11 ? '早上' : x < 13 ? '中午' : x < 18 ? '下午' : '晚上'; };
const hhmm = ts => { const d = new Date(ts); return [d.getHours(), d.getMinutes()].map(n => String(n).padStart(2, '0')).join(':'); };
/**
 * 把一天的訊息排成一則一則，回傳 [標籤, 訊息]；和前一則同一段時，標籤是空的。
 * 整天都在同一個時段就不標時間。相隔不到 10 分鐘的訊息算同一次；
 * 有兩個以上時段、而且某個時段寫了 3 次以上，整天就改用「時:分」。
 */
function parts(list) {
  const runs = [];
  for (const m of list) {
    const run = runs.at(-1);
    if (run && m.ts - run.at(-1).ts < 600000 && period(m) === period(run[0])) run.push(m); else runs.push([m]);
  }
  const by = Map.groupBy ? Map.groupBy(runs, x => period(x[0])) : runs.reduce((map, x) => map.set(period(x[0]), [...map.get(period(x[0])) || [], x]), new Map());
  const fine = [...by.values()].some(x => x.length >= 3);
  const groups = fine ? runs.map(x => [hhmm(x[0].ts), x]) : [...by].map(([k, x]) => [k, x.flat()]);
  const single = by.size < 2;
  return groups.flatMap(([label, x]) => x.map((m, i) => [single || i ? '' : label, m]));
}
const tidy = t => t.replace(/\n{2,}/g, '\n').trim();
/** 摘句在內文裡畫重點，只畫第一次出現的地方。hit() 回報內文裡有沒有找到。 */
function marker(quote) {
  let hit = false;
  return { hit: () => hit, words(text) {
    const at = quote && !hit ? text.indexOf(quote) : -1;
    if (at < 0) return [text];
    hit = true;
    return [text.slice(0, at), h('mark', {}, quote), text.slice(at + quote.length)];
  } };
}
/** 一天的內容，一則一段。自己改寫過的內文沒有時間，整篇當成一段。songs、links 是含有歌曲、連結的訊息。 */
function pieces(e) {
  const one = (id, label, text, photos, list) => ({ id: 'p' + id, ts: list[0]?.ts || 0, label, text: tidy(text), photos, songs: list.filter(m => m.song), links: list.filter(m => m.links?.length), from: list.length === 1 && !e.custom ? list : [] });
  const all = e.custom ? [one(e.day, '', e.body, e.photos, e.list)]
    : parts(e.list).map(([label, m]) => one(m.id, label, m.text, m.photos.filter(p => !e.hidden.has(p)), [m]));
  const out = [];
  for (const x of all) {
    if (!(x.text || x.photos.length || x.songs.length || x.links.length)) continue;
    // 十分鐘內接連傳的照片和文字當成同一則，照片才能一起排版
    const last = out.at(-1), bare = y => y.photos.length && !y.text && !y.songs.length && !y.links.length;
    if (last && !x.label && x.ts - last.ts < 600000 && (bare(x) || bare(last)) && !x.songs.length && !x.links.length && !last.songs.length && !last.links.length) {
      last.text = [last.text, x.text].filter(Boolean).join('\n'); last.photos = [...last.photos, ...x.photos]; last.from = [...last.from, ...x.from]; last.ts = x.ts;
    } else out.push(x);
  }
  return out;
}
function card(e) {
  const quote = tidy(e.quote), mark = marker(quote);
  // 標題開這天的日記，文字跳到聊天的那一則，照片看大圖，照片列才能順順地橫滑
  const open = (...kids) => h('button.open', { onclick: () => openDay(e.day) }, ...kids);
  const go = from => { const m = from.find(x => x.text) || from[0]; m ? jump(m) : openDay(e.day); }; // 自己改寫過內文的日子對不到訊息，就開日記
  const photo = p => h('button', { 'aria-label': '看照片', onclick: () => view(p, photosOf(e)) }, pic(p));
  const all = pieces(e), flush = all.filter(x => x.photos.length).length === 1 && all.filter(x => x.text).length < 2 && !all.some(x => x.label); // 整天只有一組照片配一段文字才靠最左邊，否則對齊文字
  /** 兩張並排同高；三張左邊一大、右邊兩小；四張以上單排橫滑。都照原比例，不裁切。 */
  const album = photos => {
    const n = photos.length, R = photos.map(S.ratio), made = () => photos.map((p, i) => { const b = photo(p); b.style.aspectRatio = R[i]; return b; });
    if (n === 1) return h('div.single', { style: `max-width:${Math.round(Math.min(300, 230 * R[0]))}px` }, made());
    if (n > 3) return strip(photos, photo, 150);
    if (n === 2) { const b = made(); b.forEach((x, i) => { x.style.flex = `${R[i]} 1 0`; }); return h('div.duo', { style: `max-width:${Math.round(250 * (R[0] + R[1]) + 6)}px` }, b); }
    // 解出高度 h，讓左邊那張和右邊兩張疊起來剛好一樣高、寬度剛好填滿
    const W = Math.max(200, $('#cards').clientWidth - 32 - (flush ? 0 : 58)), g = 6, k = 1 / R[1] + 1 / R[2];
    const hgt = Math.min(340, (W - g + g / k) / (R[0] + 1 / k)), a = hgt * R[0], b = (hgt - g) / k, [x, y, z] = made();
    return h('div.trio', { style: `max-width:${(a + b + g).toFixed(1)}px;grid-template-columns:${a.toFixed(1)}fr ${b.toFixed(1)}fr` }, x, h('div', {}, y, z));
  };
  const solo = p => { const b = photo(p), q = S.ratio(p); b.style.aspectRatio = q; b.style.width = `min(${q > 1.15 ? 50 : 42}%, ${Math.round(230 * q)}px)`; return b; };
  const body = all.map(({ id, label, text, photos, songs, links, from }) => h('div.part' + (photos.length === 1 && text ? '.solo' : '') + (flush && photos.length ? '.flush' : '') + (text ? '' : '.bare') + (label ? '' : '.cont'), { id },
    photos.length === 1 && text ? [label && h('span.when', {}, label), solo(photos[0]), h('div.around', { role: 'button', tabindex: '0', onclick: () => go(from), onkeydown: ev => { if (ev.key === 'Enter') go(from); } }, h('p.body', {}, ...mark.words(text)))]
      : [(label || text) && h('button.open', { onclick: () => go(from) }, label && h('span.when', {}, label), text && h('p.body', {}, ...mark.words(text))), photos.length > 0 && album(photos)],
    // 歌名太長就不擠在照片旁邊，整排移到照片下面
    songs.length > 0 && h('div.songs' + (songs.some(m => [...m.song.name].reduce((n, c) => n + (c > '\u2e80' ? 1 : .55), 0) > 11) ? '.wide' : ''), {}, songs.map(recordOf)),
    links.length > 0 && h('div.urls', {}, linksIn(links))));
  const title = tidy(e.title) || quote;
  const sum = [e.list.length && `${e.list.length} 則`, e.photos.length && `${e.photos.length} 張照片`, e.songs.length && `${e.songs.length} 首歌`, e.links.length && `${e.links.length} 個連結`].filter(Boolean).join(' · ');
  return h('div.card', { id: 'c' + e.day },
    open(h('header', {}, dateMark(e.day), h('h2' + (title ? '' : '.sum'), {}, title || sum), icon('right')),
      quote && !mark.hit() && quote !== title && h('p.quote', {}, quote)),
    iconBtn('book', '以日記本閱讀', () => openBook(e.day)),
    ...body);
}
const linksIn = list => list.flatMap(m => (m.links || []).map(l => hold(linkCard(l), () => msgMenu(m))));
const songList = e => e.songs.length > 0 && h('div.songs', {}, e.list.filter(m => m.song).map(recordOf));
/** 一首歌和當時配的文字。 */
const tune = m => h('div.tune', {}, songOf(m), m.text && hold(h('button.open', { onclick: () => jump(m) }, h('p.body', {}, m.text.replace(/\n{2,}/g, '\n').trim())), () => msgMenu(m)));
function musicCard(e) {
  const [first, ...rest] = e.list.filter(m => m.song);
  return h('div.card.music', { id: 'c' + e.day }, h('header', {}, dateMark(e.day), tune(first)),
    rest.length > 0 && h('div.songs', {}, rest.map(tune)));
}
const photosOf = e => e.photos.map(p => [p, e.list.find(m => m.photos.includes(p))]);
function blank(k) {
  const now = k === S.today();
  if (mode === 'music') return h('div.card.blank', { id: 'c' + k },
    h('header', {}, dateMark(k), h('h2', {}, now ? '今天還沒有歌' : '這天沒有歌')),
    h('div.words', {}, h('p.body', {}, '選一首，讓這天有自己的聲音'),
      h('div.acts', {}, h('button.go', { onclick: () => { writeFor(k); pickSong(); } }, h('span', {}, icon('note')), '選一首歌'))));
  return h('div.card.blank', { id: 'c' + k },
    h('header', {}, dateMark(k), h('h2', {}, now ? '今天還沒有紀錄' : '這天沒有紀錄')),
    h('div.words', {}, h('p.body', {}, now ? '傳一則訊息，就會排進這裡' : '想起什麼，隨時可以補上'),
      h('div.acts', {}, now ? h('button', { onclick: pickPast }, '＋ 補寫過去的日子')
        : h('button.go', { onclick: () => writeFor(k) }, h('span', {}, icon('pen')), '補寫'))));
}
function pickPast() {
  const max = S.addDays(S.today(), -1), date = h('input', { type: 'date', max });
  date.value = max;
  sheet(h('label', {}, '要補寫哪一天？', date),
    h('div.links', {}, h('button.pill.main', { onclick: () => {
      if (!date.value || date.value > max) return toast('請選今天以前的日子');
      closeSheet(); writeFor(date.value);
    } }, '開始寫'), h('button.pill', { onclick: closeSheet }, '取消')));
}

/* ---------- 單日日記 ---------- */
let dayKey;
function openDay(k) { dayKey = k; renderDay(); const d = $('#day'); present(d); d.scrollTop = 0; d.querySelectorAll('textarea').forEach(grow); }
$('#day').addEventListener('close', () => { if (tab === 'log') { const top = $('#cards').scrollTop; renderLog(); $('#cards').scrollTop = top; } });

function renderDay() {
  const e = S.entryOf(dayKey), d = S.dateOf(dayKey), dlg = $('#day'), top = dlg.scrollTop;
  const title = h('textarea.title', { rows: '1', placeholder: '幫這天取個標題', 'aria-label': '標題', enterkeyhint: 'done' });
  title.value = e.title;
  title.oninput = () => { title.value = title.value.replace(/\n/g, ''); grow(title); S.saveDay(e.day, { title: title.value.trim() }).catch(fail); };
  title.onkeydown = ev => { if (ev.key === 'Enter' && !ev.isComposing && ev.keyCode !== 229) { ev.preventDefault(); title.blur(); } };
  const body = h('textarea.write', { placeholder: '這天還沒有文字', 'aria-label': '內文' });
  body.value = e.body;
  let custom = e.custom;
  const reset = h('button.pill', { hidden: !custom, onclick: () => {
    const old = { body: body.value, bodyAt: S.days.get(e.day).bodyAt };
    S.saveDay(e.day, { body: null, bodyAt: 0 }).then(() => { renderDay(); toast('已恢復自動整理', '復原', () => S.saveDay(e.day, old).then(renderDay, fail)); }).catch(fail);
  } }, '恢復自動整理');
  body.oninput = () => {
    grow(body);
    // bodyAt 只在第一次改寫時記錄，之後新增的訊息才能提示加入
    S.saveDay(e.day, custom ? { body: body.value } : { body: body.value, bodyAt: Date.now() }).catch(fail);
    custom = true; reset.hidden = false;
  };
  const merge = add => S.saveDay(e.day, { body: add ? [body.value.trim(), S.autoBody(e.fresh)].filter(Boolean).join('\n\n') : body.value, bodyAt: Date.now() }).then(renderDay).catch(fail);

  dlg.replaceChildren(
    h('div.bar', {}, iconBtn('left', '返回', () => dismiss(dlg)), h('span.end', {}, pieces(e).length > 0 && iconBtn('book', '以日記本閱讀', () => openBook(e.day)), h('button.pill', { onclick: () => writeFor(e.day) }, e.day === S.today() ? '再寫一則' : '補記'))),
    h('div.inner', {},
      h('p.date', {}, h('b', {}, String(d.getDate())), `${d.getFullYear()}年${d.getMonth() + 1}月　週${WEEK[d.getDay()]}`),
      title,
      (e.quote || e.list.some(m => m.text)) && h('button.quote.pick' + (e.quote ? '' : '.none'), { onclick: () => pickQuote(e) }, e.quote || '＋ 挑一句當摘句'),
      body,
      e.fresh.length > 0 && h('div.note', {}, `之後又傳了 ${e.fresh.length} 則訊息`, h('span', {}, h('button', { onclick: () => merge(true) }, '加進內文'), '　', h('button', { onclick: () => merge(false) }, '略過'))),
      e.all.length > 0 && h('div.album', {}, strip(e.all, p => h('button' + (e.hidden.has(p) ? '.off' : ''), { 'aria-label': '看照片', onclick: () => view(p, e.all.map(x => [x, e.list.find(m => m.photos.includes(x))])) },
        pic(p), e.hidden.has(p) ? h('span', {}, '已隱藏') : p === e.cover && h('span', {}, '封面')), 210)),
      songList(e),
      e.links.length > 0 && h('div.urls', {}, linksIn(e.list)),
      h('div.links', {}, reset)));
  if (dlg.open) { grow(title); grow(body); dlg.scrollTop = top; }
}
function pickQuote(e) {
  const lines = [...new Set(e.list.flatMap(m => m.text.split(/\n+|(?<=[。！？!?])/)).map(s => s.trim()).filter(Boolean))];
  const set = quote => S.saveDay(e.day, { quote }).then(refresh).catch(fail);
  sheet(h('h2', {}, '挑一句'), ...lines.map(l => option(l, () => set(l))), e.quote && option('不要摘句', () => set(''), '.danger'));
}

/* ---------- 日記本 ---------- */
// 一天一頁，左邊是書背。往左滑翻到後一天，往右滑翻回前一天
const book = { days: [], i: 0, leaf: null, turn: null };
/** 每張照片固定的「隨機」角度和膠帶位置，重開時不會變。n 取不同的數字。 */
const chance = (id, n) => { let x = 2166136261 ^ n; for (const c of id) x = Math.imul(x ^ c.charCodeAt(0), 16777619); return ((x ^ x >>> 13) >>> 0) % 1000 / 1000; };

/** 載入手寫字體的清單。要等它到了，瀏覽器才認得那些字體。 */
let handReady;
const loadHand = () => handReady ??= new Promise(done => { const l = h('link', { rel: 'stylesheet', href: 'hand.css', onload: done, onerror: () => { handReady = null; l.remove(); done(); } }); document.head.append(l); });
function openBook(day) {
  loadHand();
  book.days = [...S.entries().values()].filter(e => pieces(e).length).map(e => e.day).sort();
  book.i = Math.max(0, book.days.indexOf(day));
  const dlg = $('#book');
  dlg.classList.remove('boxed');
  dlg.replaceChildren(
    h('div.bar', {}, iconBtn('x', '關閉日記本', () => dismiss(dlg)), h('span.end', {}, iconBtn('sticker', '貼紙', stickerBox, { id: 'btn-stickers', 'aria-pressed': 'false' }), iconBtn('brush', '裝飾', decorate))),
    h('div.stage'),
    h('div.tray2', { hidden: true }),
    h('div.foot2', {}, h('p.bin'), h('button', { onclick: () => leafTo(-1) }, icon('left'), h('span')), h('button', { onclick: () => leafTo(1) }, h('span'), icon('right'))));
  dlg.classList.remove('quiet');
  grain(); present(dlg); reading(true);
  renderBook(true);
  keepHand();
  if (!localStorage.getItem('shiri-book-hint')) { localStorage.setItem('shiri-book-hint', '1'); setTimeout(() => dlg.open && toast('左右滑翻頁，長按照片或歌曲移動、長按文字編輯'), 900); }
}
/** 抹勻的雜點，四邊接得起來。rx、ry 是左右、上下抹開的半徑；回傳值平均是 0、標準差是 1。 */
function noise(W, H, rx, ry) {
  let v = Float32Array.from({ length: W * H }, Math.random);
  for (const [r, across] of [[rx, 1], [ry, 0], [rx, 1], [ry, 0]]) {
    if (!r) continue;
    const o = new Float32Array(v.length);
    for (let i = 0; i < o.length; i++) { const x = i % W, y = i / W | 0; for (let k = -r; k <= r; k++) o[i] += across ? v[y * W + (x + k + W) % W] : v[(y + k + H) % H * W + x]; }
    v = o;
  }
  const mean = v.reduce((t, x) => t + x, 0) / v.length, dev = Math.sqrt(v.reduce((t, x) => t + (x - mean) ** 2, 0) / v.length);
  return v.map(x => (x - mean) / dev);
}
/** 紙膠帶的紋路：和紙那種細細的粉狀顆粒，加上很淡的大片深淺和一點橫向纖維。只畫明暗，顏色由 --tape 決定。 */
function tapeGrain() {
  const W = 288, H = 96, c = document.createElement('canvas'); c.width = W; c.height = H;
  const g = c.getContext('2d'), d = g.createImageData(W, H), sum = new Float32Array(W * H);
  for (const [rx, ry, amp] of [[1, 1, .8], [2, 0, .45], [3, 2, .5], [14, 8, .6]]) noise(W, H, rx, ry).forEach((v, i) => { sum[i] += v * amp; });
  sum.forEach((s, i) => { d.data.set(s > 0 ? [255, 253, 248, Math.min(90, s * 22)] : [62, 50, 44, Math.min(90, -s * 17)], i * 4); });
  g.putImageData(d, 0, 0);
  document.documentElement.style.setProperty('--washi', `url(${c.toDataURL()})`);
}
/** 紙質感（畫成最明顯的樣子，深淺由樣式的 --g 決定）：做一小塊凹凸的紙面，從左上打光，再撒幾根很淡的纖維。四邊接得起來，可以一直重複。 */
function grain() {
  if (grain.done) return; grain.done = true;
  tapeGrain();
  const N = 512, c = document.createElement('canvas'); c.width = c.height = N;
  const g = c.getContext('2d'), d = g.createImageData(N, N), H = new Float32Array(N * N);
  // 一層細的、一層粗的雜點，各自抹勻成柔和的起伏
  for (const [r, amp] of [[1, 1], [3, .9]]) noise(N, N, r, r).forEach((v, i) => { H[i] += v * amp; });
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
    const s = H[y * N + x] - H[(y + 1) % N * N + (x + 1) % N], i = (y * N + x) * 4;
    d.data[i] = d.data[i + 1] = d.data[i + 2] = s > 0 ? 255 : 60; d.data[i + 3] = Math.min(50, Math.abs(s) * (s > 0 ? 38 : 14.5));
  }
  g.putImageData(d, 0, 0);
  g.lineCap = 'round';
  for (let k = 0; k < 22; k++) {
    const x = Math.random() * N, y = Math.random() * N, t = Math.random() * 7, l = 8 + Math.random() * 20, b = (Math.random() - .5) * 12;
    g.strokeStyle = k % 3 ? '#6b573a28' : '#ffffff7a'; g.lineWidth = .8 + Math.random() * .8;
    for (const ox of [0, -N, N]) for (const oy of [0, -N, N]) { g.beginPath(); g.moveTo(x + ox, y + oy); g.quadraticCurveTo(x + ox + Math.cos(t) * l / 2 + b, y + oy + Math.sin(t) * l / 2 - b, x + ox + Math.cos(t) * l, y + oy + Math.sin(t) * l); g.stroke(); }
  }
  document.documentElement.style.setProperty('--grain', `url(${c.toDataURL()})`);
}
setTimeout(grain, 1500); // 先做好，第一次打開日記本才不會頓一下
/** 背景把選用的手寫字體存完整，沒網路時才不會缺字。 */
const keepHand = () => {
  const say = t => { const i = $('#handinfo'); if (i) i.textContent = t; };
  const get = async f => {
    if ('abc'.includes(f)) await fetchFont(p => say(`下載中 ${Math.round(p * 100)}%`), 'hand.css', `hand-${f}-`, 'shiri-hand-' + f);
    else if (f === 'serif') await fetchFont(p => say(`下載宋體 ${Math.round(p * 100)}%`));
  };
  return get(prefs.get('hand')).then(() => get(prefs.get('slipfont'))).then(() => say(''), () => {});
};

function renderBook(fresh = false) {
  endTurn(); release(false);
  const old = book.days[book.i];
  if (!fresh) {
    book.days = [...S.entries().values()].filter(e => pieces(e).length).map(e => e.day).sort();
    if (!book.days.length) return $('#book').close();
    const at = book.days.indexOf(old); book.i = at < 0 ? Math.min(book.i, book.days.length - 1) : at;
  }
  const top = fresh ? 0 : book.leaf?.scroll.scrollTop || 0;
  $('#book .stage').replaceChildren();
  book.leaf = makeLeaf(book.days[book.i]);
  book.leaf.scroll.scrollTop = top;
  footer();
}
function footer() {
  const short = k => { if (!k) return ''; const d = S.dateOf(k); return `${d.getMonth() + 1}/${d.getDate()}`; };
  [...$('#book .foot2').querySelectorAll('button')].forEach((b, n) => {
    const k = book.days[book.i + (n ? 1 : -1)];
    b.style.visibility = k ? '' : 'hidden'; b.querySelector('span').textContent = short(k); b.setAttribute('aria-label', k ? `翻到${dayLabel(k)}` : '');
  });
  // 前後兩天的照片先讀好，翻過去才不會空白
  for (const n of [-1, 1]) if (book.days[book.i + n]) for (const p of S.entryOf(book.days[book.i + n]).photos.slice(0, 6)) S.photoUrl(p).catch(() => {});
}

/* 文字自己排：一行一行放，遇到照片和貼紙就繞開，所以照片可以拖到任何地方 */
const NO_START = /^[，。、！？；：」』）》〉…—～,.!?;:)\]}%]/, NO_END = /[「『（《〈([{]$/;
const graphemes = new Intl.Segmenter('zh', { granularity: 'grapheme' });
/** runs 是 [[文字, 樣式]]。英文和數字連成一個單位，不從中間斷開。 */
function tokens(runs) {
  const out = [];
  for (const [text, c] of runs) for (const { segment: g } of graphemes.segment(text)) {
    const last = out.at(-1), latin = /^[\w'’@/&+#%$À-ɏ.:-]$/.test(g);
    if (latin && last?.latin && last.c === c && last.s.length < 24) last.s += g; else out.push({ s: g, c, latin });
  }
  return out;
}
function makeLeaf(day) {
  const e = S.entryOf(day), d = S.dateOf(day), quote = tidy(e.quote), title = tidy(e.title), mark = marker(quote), list = pieces(e), after = prefs.get('place') === 'after';
  const silent = x => bare(x) || after && !x.text && !slipsOf(x).some(([k]) => showing(k)); // 照片放在文後時，只有照片的那一則不用寫時段
  const deco = { photos: { ...e.deco.photos }, slips: { ...e.deco.slips }, off: [...e.deco.off || []], stickers: (e.deco.stickers || []).map(x => ({ ...x })) };
  const vinyl = prefs.get('songlook') === 'vinyl';
  /** 歌曲和連結：[代號, 建立元素, 是不是連結]。 */
  const slipsOf = x => [...x.songs.map(m => [m.id + 's', () => (vinyl ? vinylCard : songCard)(m.song), false]), ...x.links.flatMap(m => m.links.map((l, i) => [m.id + 'l' + i, () => linkCard(l), true]))];
  const showing = k => !deco.off.includes(k), bare = x => !x.text && !x.photos.some(showing) && !slipsOf(x).some(([k]) => showing(k)); // 全部拿掉了
  const paper = h('div.paper'), scroll = h('div.turnable', {}, paper), el = h('div.leaf', {}, scroll, h('i.shade'));
  $('#book .stage').append(el);
  const cs = getComputedStyle(paper), W = paper.clientWidth - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight), lh = parseFloat(cs.lineHeight), fs = parseFloat(cs.fontSize);
  // 時段自己一行。「」裡的話和摘句一樣畫線
  const spoken = t => t.split(/(「[^」\n]+」)/).flatMap(x => /^「.+」$/.test(x) ? [['「', ''], [x.slice(1, -1), 'mark'], ['」', '']] : [[x, '']]).filter(x => x[0]);
  const runs = list.map(x => [...x.label && !silent(x) ? [[x.label, 'when'], ['\n', '']] : [], ...x.text ? mark.words(x.text).flatMap(n => typeof n === 'string' ? spoken(n) : [[n.textContent, 'mark']]) : []]);
  const head = h('div.head', {},
    h('header', {}, `${d.getFullYear() === new Date().getFullYear() ? '' : d.getFullYear() + '年'}${d.getMonth() + 1}月${d.getDate()}日　星期${WEEK[d.getDay()]}`),
    ...title ? [h('h1', {}, title)] : [], ...quote && !mark.hit() ? [h('p.q', {}, h('mark', {}, quote))] : []);
  const lines = h('div.lines'), field = h('div.field', {}, lines);
  paper.append(head, field);

  const items = new Map(); // 照片、貼紙、歌曲和連結的元素
  /** at：照片在文字的左邊 'l' 或右邊 'r'，膠帶貼外側的上角和內側的下角；並排時 'tl'、'tr' 只貼外側的上角。 */
  const print = (p, at) => {
    const kind = at === 'r' || at === 'tr' ? 3 : at === 'l' || at === 'tl' ? 1 : Math.floor(chance(p, 1) * 5), a = Math.round((chance(p, 3) - .5) * 16), tone = prefs.get('tape');
    const hue = n => tone === 'mix' ? ['kraft', 'sky', 'rose', 'mint', 'kraft'][Math.floor(chance(p, 5 + n) * 5)] : null;
    const bit = (corner, deg, n) => h('i.tape.' + corner, { style: `rotate:${deg}deg;--at:${-Math.round(chance(p, 8 + n) * 80)}px`, 'data-tape': hue(n) }), two = at !== 'tl' && at !== 'tr';
    // 小塊膠帶貼在角上，一半在照片、一半在紙上
    const tapes = tone === 'none' ? [] : kind === 0 ? [bit('top', a / 2, 0)] : kind < 3 ? [bit('tl', -40 + a, 0), ...two ? [bit('br', -42 + a / 2, 1)] : []] : [bit('tr', 40 + a, 0), ...two ? [bit('bl', 42 + a / 2, 1)] : []];
    return h('button.print', { 'aria-label': '看照片，長按可以移動', 'data-photo': p, onclick: () => view(p, photosOf(e)) }, pic(p), ...tapes);
  };
  const item = (key, make) => { if (!items.has(key)) { const x = make(); items.set(key, x); field.append(x); } return items.get(key); };
  const tiltOf = p => (chance(p, 2) - .5) * 3.4;
  /** 把元素放在中心點 (cx, cy)，回傳它佔的範圍。 */
  const put = (x, cx, cy, w, hgt, rot) => {
    Object.assign(x.style, { left: `${cx - w / 2}px`, top: `${cy - hgt / 2}px`, width: `${w}px`, height: `${hgt}px`, rotate: `${rot.toFixed(2)}deg` });
    x.at = { x: cx / W, y: cy / W, w: w / W, r: rot };
    const a = Math.abs(rot * Math.PI / 180), c = Math.abs(Math.cos(a)), n = Math.abs(Math.sin(a)), bw = w * c + hgt * n, bh = w * n + hgt * c;
    return { x: cx - bw / 2, y: cy - bh / 2, w: bw, h: bh };
  };
  const ctx = document.createElement('canvas').getContext('2d');
  let widths = new Map();
  const size = (c, text) => {
    const k = c + text; let v = widths.get(k);
    if (v === undefined) { ctx.font = `${cs.fontWeight} ${c === 'when' ? fs * .8 : fs}px ${cs.fontFamily}`; widths.set(k, v = ctx.measureText(text).width); }
    return v;
  };
  /** 接在前一個字後面要多寬。手寫字體的字會互相靠近，所以要兩個字一起量。 */
  const wide = (t, prev) => prev && prev.c === t.c ? size(t.c, prev.s + t.s) - size(t.c, prev.s) : size(t.c, t.s);
  const texts = runs.map(tokens);

  const slip = (k, make) => item(k, () => h('div.slip', { 'data-k': k }, make()));
  /** 沒有放大縮小、也沒有被擠窄時的寬度。 */
  const natural = (box, link, most) => { Object.assign(box.style, { width: link ? `${most}px` : '', maxWidth: `${most}px`, scale: '', rotate: '' }); return box.offsetWidth; };

  function lay() {
    for (const [k, x] of items) if (deco.off.includes(k)) { x.remove(); items.delete(k); }
    const solid = [], soft = []; // 其他照片要避開 solid；文字兩種都避開
    for (const x of deco.stickers) {
      const b = put(item(x.k, () => h('div.sticker', { 'data-k': x.k, role: 'img', 'aria-label': '貼紙' }, pic(x.id))), x.x * W, x.y * W, x.w * W, x.w * W / S.ratio(x.id), x.r);
      soft.push({ x: b.x + b.w * .05, y: b.y + b.h * .07, w: b.w * .9, h: b.h * .86 });
    }
    const shown = new Set(list.flatMap(x => x.photos).filter(showing));
    for (const [p, x] of Object.entries(deco.photos)) if (shown.has(p)) {
      const b = put(item(p, () => print(p, 'both')), x.x * W, x.y * W, x.w * W, x.w * W / S.ratio(p), x.r);
      solid.push({ x: b.x - 11, y: b.y - 4, w: b.w + 22, h: b.h + 8 });
    }
    for (const [k, make, link] of list.flatMap(slipsOf)) {
      const x = deco.slips[k]; if (!x || !showing(k)) continue;
      // 先照原本的樣子排好，再整個放大縮小，字和封面的比例才不會變
      const box = slip(k, make), full = natural(box, link, link ? Math.max(200, x.w * W) : W), hgt = box.offsetHeight, s = x.w * W / full;
      Object.assign(box.style, { width: `${full}px`, maxWidth: 'none', scale: s });
      const cx = x.x * W, cy = x.y * W; Object.assign(box.style, { left: `${cx - full / 2}px`, top: `${cy - hgt / 2}px`, rotate: `${x.r.toFixed(2)}deg` });
      box.at = { ...x };
      const t = Math.abs(x.r * Math.PI / 180), c = Math.abs(Math.cos(t)), n = Math.abs(Math.sin(t)), bw = (full * c + hgt * n) * s, bh = (full * n + hgt * c) * s;
      solid.push({ x: cx - bw / 2 - 9, y: cy - bh / 2 - 4, w: bw + 18, h: bh + 8 });
    }
    const hits = (list, x, y, w, hgt) => list.filter(b => b.x < x + w && b.x + b.w > x && b.y < y + hgt && b.y + b.h > y);
    /** 從 y 往下找第一個放得下的位置。 */
    const fit = (x, y, w, hgt) => { for (let b; (b = hits(solid, x, y, w, hgt)).length;) y = Math.min(...b.map(q => q.y + q.h)) + 1; return y; };
    /** 這一行最寬的空位。 */
    const room = y => {
      let best = { x: 0, w: 0 }, at = 0;
      for (const b of [...hits(solid, 0, y + 5, W, lh - 9), ...hits(soft, 0, y + 5, W, lh - 9)].sort((a, b) => a.x - b.x)) { if (b.x - at > best.w) best = { x: at, w: b.x - at }; at = Math.max(at, b.x + b.w); }
      return W - at > best.w ? { x: at, w: W - at } : best;
    };
    /** 從 y 開始排一段文字，只算不畫，回傳每一行和結束的位置。 */
    const flow = (row, from) => {
      const made = []; let y = from, first = 0; // first：這一段的第一行
      for (let i = 0, guard = 0; i < row.length && guard < 4000; guard++) {
        const gap = room(y);
        if (gap.w < Math.min(fs * 4.5, W)) { y += lh; continue; }
        const cur = []; let w = 0;
        while (i < row.length && row[i].s !== '\n') {
          const t = row[i], tw = wide(t, cur.at(-1));
          if (w + tw > gap.w && cur.length) {
            // 標點不放行首，開頭引號不放行尾：把前一個字一起帶到下一行
            if (NO_START.test(t.s) && cur.length > 2 && !NO_START.test(cur.at(-1).s)) { cur.pop(); i--; }
            else if (NO_START.test(t.s) && w + tw * .6 <= gap.w + fs * .5) { cur.push(t); i++; }
            while (cur.length > 1 && NO_END.test(cur.at(-1).s)) { cur.pop(); i--; }
            break;
          }
          if (!cur.length && t.s === ' ') { i++; continue; }
          cur.push(t); w += tw; i++;
        }
        const over = i >= row.length || row[i].s === '\n', prev = made.at(-1);
        // 一段的最後一行只剩一個字時，從上一行分幾個字下來
        if (over && made.length > first && prev.row.length > 6 && cur.filter(t => !NO_START.test(t.s)).length < 2)
          for (let k = 1; k < 5; k++) if (cur.length + k > 2 && !NO_START.test(prev.row.at(-k).s) && !NO_END.test(prev.row.at(-k - 1).s) && k + cur.filter(t => !NO_START.test(t.s)).length > 2) { cur.unshift(...prev.row.splice(-k)); break; }
        if (cur.length) made.push({ row: cur, x: gap.x, y });
        if (row[i]?.s === '\n') { i++; first = made.length; }
        y += lh;
      }
      return { made, y };
    };
    const snap = v => Math.ceil(v / lh - .02) * lh;
    let y = 0, side = false, floor = 0; // side：直的照片先靠右，再左右交替。floor：自動排的照片最低到哪裡
    const out = [];
    const write = (lines, n) => {
      for (const { row, x, y } of lines) {
        const parts = [];
        for (const t of row) { const last = parts.at(-1); if (last && last.c === t.c) last.s += t.s; else parts.push({ ...t }); }
        out.push(h('div', { 'data-n': n, style: `left:${x.toFixed(1)}px;top:${y}px` }, ...parts.map(t => t.c === 'mark' ? h('mark', {}, t.s) : t.c ? h('span.when', {}, t.s) : t.s)));
      }
    };
    /** 放一張自動排的照片，並記下它佔的地方。gapX 是左右要留給文字的距離。 */
    const paste = (p, at, left, top, w, gapX, turn = 1) => {
      const hgt = w / S.ratio(p), b = put(item(p, () => print(p, at)), left + w / 2, top + hgt / 2, w, hgt, tiltOf(p) * turn);
      solid.push({ x: b.x - gapX, y: b.y - 5, w: b.w + gapX * 2, h: b.h + 10 }); floor = Math.max(floor, b.y + b.h + 8);
    };
    /** 把一組照片排在 y 下面。旁邊有空位放歌的話，回傳歌的高度。 */
    const gallery = (free, songs) => {
      let songsAt = null;
      for (let i = 0; i < free.length;) {
        // 一次貼一、二或三張：三張是一大兩小，其餘兩張一組
        const rest = free.length - i, m = rest === 1 ? 1 : rest === 3 || rest > 4 ? 3 : 2, set = free.slice(i, i += m), R = set.map(S.ratio), g = 13;
        let boxes, tall;
        if (m === 1) {
          // 橫的放大置中；直的配很短的文字時，像貼在文字下面，稍微偏一邊
          const w = R[0] > 1.15 ? Math.min(W * .95, 330 * R[0]) : Math.min(W * .62, 300 * R[0]), left = R[0] > 1.15 ? (W - w) / 2 : side ? W * .03 : W * .97 - w;
          if (R[0] <= 1.15) side = !side;
          tall = w / R[0]; boxes = [[left, 0, w]];
        } else if (m === 2) {
          tall = Math.min(235, (W - g) / (R[0] + R[1])); const a = tall * R[0], left = (W - a - g - tall * R[1]) / 2, d = chance(set[0], 7) < .5 ? 5 : -5;
          boxes = [[left, 5 - d, a], [left + a + g, 5 + d, tall * R[1]]]; tall += 10; // 一高一低
        } else {
          const k = 1 / R[1] + 1 / R[2]; tall = Math.min(340, (W - g + g / k) / (R[0] + 1 / k));
          const a = tall * R[0], b = (tall - g) / k, left = (W - a - b - g) / 2, flip = chance(set[0], 7) < .5;
          boxes = flip ? [[left + b + g, 0, a], [left, 0, b], [left, b / R[1] + g, b]] : [[left, 0, a], [left + a + g, 0, b], [left + a + g, b / R[1] + g, b]];
        }
        const band = snap(tall + 28), top = fit(0, y + (band - tall) / 2, W, tall); // 上下留白一樣多
        boxes.forEach(([left, dy, w], q) => paste(set[q], m === 1 ? 'both' : left + w / 2 < W / 2 ? 'tl' : 'tr', left, top + dy, w, 10, m === 1 ? 1 : .8));
        if (m === 1 && songs && W - boxes[0][2] > 160) songsAt = top + tall * .5 - 30; // 旁邊的空位剛好放歌
        y = snap(top + tall + (band - tall) / 2);
      }
      return songsAt;
    };
    list.forEach((x, n) => {
      if (silent(x)) return;
      const free = after ? [] : x.photos.filter(p => showing(p) && !deco.photos[p]), slips = slipsOf(x).filter(([k]) => showing(k) && !deco.slips[k]), songs = slips.filter(q => !q[2]).length, row = texts[n];
      // 換時段空一行，而且從上一段的照片下面開始，才看得出照片是哪一段的
      if (y && x.label) y = Math.max(y + lh, snap(floor + 6)); else if (free.length && floor) y = Math.max(y, snap(floor + 4));
      let songsAt = null;
      const p = free[0], ratio = p && S.ratio(p);
      let beside = null;
      if (free.length === 1 && ratio <= 1.15 && x.text) {
        // 直的照片放在文字旁邊。照片大小配合文字長短，高度差不多才不會空一大塊
        const extra = songs * (vinyl ? 4 : 3);
        for (const share of [.54, .5, .46, .42, .38]) {
          const w = Math.min(W * share, 320 * ratio), hgt = w / ratio;
          solid.push(side ? { x: 0, y, w: w + 14, h: hgt + 12 } : { x: W - w - 14, y, w: w + 14, h: hgt + 12 });
          const t = flow(row, y); solid.pop();
          const tall = (t.y - y) + extra * lh;
          if (hgt <= tall + lh * 2.4) { beside = w; break; }
        }
        beside ??= Math.min(W * .46, 300 * ratio); // 只有一兩句話時，照片也不要太小
      }
      if (beside) {
        const right = !side, top = fit(right ? W - beside - 14 : 0, y + 5, beside + 14, beside / ratio);
        paste(p, right ? 'r' : 'l', right ? W - beside + 6 : -6, top, beside, 14); side = !side;
      }
      const t = flow(row, y);
      write(t.made, n); y = t.y;
      if (!beside && free.length) {
        songsAt = gallery(free, songs > 0);
      }
      // 歌曲和連結
      let low = y;
      for (const [key, make, link] of slips) {
        const box = slip(key, make);
        // 歌曲可以縮窄，跟文字一起待在照片旁邊；但歌名要能在兩三行內寫完，放不下就移到照片下面
        const full = natural(box, link, W); let hgt = box.offsetHeight, least = full;
        if (!link) {
          const [b, small] = box.querySelector('.meta').children, one = x => { x.style.whiteSpace = 'nowrap'; const g = document.createRange(); g.selectNodeContents(x); const v = g.getBoundingClientRect().width; x.style.whiteSpace = ''; return v; };
          least = Math.min(full, Math.max(vinyl ? 150 : 138, full - box.querySelector('.meta').offsetWidth + Math.max(one(b) / 3 + parseFloat(getComputedStyle(b).fontSize) * 1.5, Math.min(one(small), 110))));
          box.style.maxWidth = `${least}px`; hgt = Math.max(hgt, box.offsetHeight);
        }
        let gap, top = songsAt !== null && !link ? songsAt : low + 8;
        for (let g = 0; g < 200; g++) { const all = [top, top + hgt / 2, top + hgt - lh + 4].map(room); gap = { x: Math.max(...all.map(q => q.x)), end: Math.min(...all.map(q => q.x + q.w)) }; if (gap.end - gap.x >= least - 1) break; top += lh / 2; }
        const w = Math.min(full, gap.end - gap.x);
        Object.assign(box.style, { left: `${gap.x}px`, top: `${top}px`, maxWidth: `${w}px` });
        box.at = { x: Math.min(gap.x + full / 2, W - full / 2) / W, y: (top + hgt / 2) / W, w: full / W, r: 0 };
        solid.push({ x: gap.x - 6, y: top - 3, w: w + 12, h: hgt + 6 });
        if (songsAt !== null && !link) songsAt = top + hgt + 6;
        low = Math.max(low, snap(top + hgt + 2));
      }
      y = low;
    });
    const last = after ? list.flatMap(x => x.photos).filter(p => showing(p) && !deco.photos[p]) : [];
    if (last.length) { y = snap(y + (y ? lh * .8 : 0)); gallery(last, false); }
    lines.replaceChildren(...out);
    field.style.height = `${Math.max(y, ...solid.map(b => b.y + b.h), ...soft.map(b => b.y + b.h))}px`;
  }
  lay();
  // 看內容時按鈕收起來；點一下紙再叫出來
  scroll.addEventListener('scroll', () => { if (book.leaf === el && scroll.scrollTop > 30 && !book.turn && !grab) $('#book').classList.add('quiet'); }, { passive: true });
  paper.addEventListener('click', ev => { if (!ev.target.closest('.print, .slip, .sticker')) $('#book').classList.toggle('quiet'); });
  const leaf = Object.assign(el, { scroll, day, deco, lay, field, items, W, list });
  // 手寫字體是用到才下載，到齊後字寬會變，要重排一次
  loadHand().then(() => document.fonts.load(`${cs.fontWeight} ${fs}px ${cs.fontFamily}`, runs.flat().map(x => x[0]).join('') || '日')).then(f => { if (f.length && el.isConnected) { widths = new Map(); lay(); } }, () => {});
  // 歌曲和連結可以用別的字體，到齊後寬度也會變
  const slipText = [...field.querySelectorAll('.slip')].map(x => x.textContent).join('');
  if (slipText) loadHand().then(() => { const c = getComputedStyle(field.querySelector('.slip b') || field); return document.fonts.load(`${c.fontWeight} ${c.fontSize} ${c.fontFamily}`, slipText); }).then(f => { if (f.length && el.isConnected && !grab) lay(); }, () => {});
  return leaf;
}

/* ---------- 拖曳照片和貼紙 ---------- */
// 貼紙直接拖，照片、歌曲、連結長按再拖；兩指縮放、旋轉；拖到下面可以放回原位或拿掉
let press = null, grab = null, swallow = false;
const saveDeco = leaf => S.saveDay(leaf.day, { deco: structuredClone(leaf.deco) }).catch(fail);
const PLACE = { photo: 'photos', slip: 'slips' };
function lift(leaf, kind, key, touch) {
  const before = structuredClone(leaf.deco), box = leaf.items.get(key);
  let spot;
  if (PLACE[kind]) spot = leaf.deco[PLACE[kind]][key] ??= { ...box.at };
  else { spot = leaf.deco.stickers.find(x => x.k === key); leaf.deco.stickers = [...leaf.deco.stickers.filter(x => x !== spot), spot]; box.parentNode.append(box); } // 拿起來的疊到最上面
  grab = { leaf, kind, key, spot, box, before, x: touch.clientX, y: touch.clientY, moved: false };
  rebase([touch]);
  box.classList.add('lift');
  $('#book').classList.add('lifting');
  $('#book .bin').replaceChildren(...PLACE[kind] ? [h('span', { 'data-to': 'back' }, '放回原位'), h('span', { 'data-to': 'off' }, '拿掉')] : [h('span', { 'data-to': 'off' }, '拿掉貼紙')]);
  const frame = () => {
    if (!grab) return;
    const s = grab.leaf.scroll, r = s.getBoundingClientRect(), old = s.scrollTop;
    if (grab.moved && grab.y > r.bottom - 50 && grab.y < r.bottom) s.scrollTop += 7; else if (grab.moved && grab.y < r.top + 50) s.scrollTop -= 7;
    if (grab.dirty || s.scrollTop !== old) { grab.dirty = false; moveSpot(); grab.leaf.lay(); }
    grab.raf = requestAnimationFrame(frame);
  };
  grab.raf = requestAnimationFrame(frame);
}
const middle = t => t.length > 1 ? [(t[0].clientX + t[1].clientX) / 2, (t[0].clientY + t[1].clientY) / 2] : [t[0].clientX, t[0].clientY];
/** 手指數量改變時重新記錄起點，才不會跳動。 */
function rebase(t) {
  const [x, y] = middle(t);
  Object.assign(grab, { x, y, from: { x, y, top: grab.leaf.scroll.scrollTop, spot: { ...grab.spot } }, pinch: t.length > 1 ? { d: Math.hypot(t[1].clientX - t[0].clientX, t[1].clientY - t[0].clientY), a: Math.atan2(t[1].clientY - t[0].clientY, t[1].clientX - t[0].clientX) } : null });
}
function moveSpot() {
  const { from, spot, leaf } = grab;
  spot.x = Math.min(1.02, Math.max(-.02, from.spot.x + (grab.x - from.x) / leaf.W));
  spot.y = Math.max(-.12, from.spot.y + (grab.y - from.y + leaf.scroll.scrollTop - from.top) / leaf.W);
}
function dragTo(t) {
  const [x, y] = middle(t);
  if (Math.hypot(x - grab.from.x, y - grab.from.y) > 2) grab.moved = true;
  grab.x = x; grab.y = y; grab.dirty = true;
  if (grab.pinch && t.length > 1) {
    const p = grab.pinch, q = grab.from.spot;
    grab.spot.w = Math.min(1, Math.max(grab.kind === 'sticker' ? .09 : .2, q.w * Math.hypot(t[1].clientX - t[0].clientX, t[1].clientY - t[0].clientY) / p.d));
    grab.spot.r = ((q.r + (Math.atan2(t[1].clientY - t[0].clientY, t[1].clientX - t[0].clientX) - p.a) * 180 / Math.PI + 540) % 360) - 180;
    if (Math.abs(grab.spot.r) < 3) grab.spot.r = 0; // 快擺正時自動擺正
    grab.moved = true;
  }
  const bin = $('#book .bin'), low = y > bin.getBoundingClientRect().top, all = [...bin.children];
  grab.to = low ? all.length > 1 && x < innerWidth / 2 ? 'back' : 'off' : null;
  for (const b of all) b.classList.toggle('on', b.dataset.to === grab.to);
  $('#book').classList.toggle('over', low);
}
function release(keep = true) {
  const g = grab; if (!g) return;
  if (g.dirty) moveSpot();
  cancelAnimationFrame(g.raf); grab = null;
  $('#book').classList.remove('lifting', 'over'); g.box.classList.remove('lift');
  const { leaf } = g, restore = d => { Object.assign(leaf.deco, structuredClone(d)); saveDeco(leaf).then(() => { if ($('#book').open && book.leaf) renderBook(); }); };
  if (!keep || (!g.moved && !g.fresh)) { Object.assign(leaf.deco, g.before); redraw(leaf); return; }
  if (g.to) {
    const set = PLACE[g.kind];
    if (set) { delete leaf.deco[set][g.key]; if (g.to === 'off') leaf.deco.off.push(g.key); } else leaf.deco.stickers = leaf.deco.stickers.filter(x => x.k !== g.key);
    if (!g.fresh) toast(!set ? '已拿掉貼紙' : g.to === 'back' ? '已放回原本的位置' : '已從這頁拿掉，記錄裡還在', '復原', () => restore(g.before));
    if (set && g.to === 'off') { redraw(leaf); saveDeco(leaf).then(() => { if (book.leaf === leaf && !grab && !book.turn) renderBook(); }); return; }
  }
  redraw(leaf); saveDeco(leaf);
}
/** 依目前的位置重排，並清掉已經不在的貼紙。 */
function redraw(leaf) {
  const keep = new Set(leaf.deco.stickers.map(x => x.k));
  for (const [k, x] of leaf.items) if (x.classList.contains('sticker') && !keep.has(k)) { x.remove(); leaf.items.delete(k); }
  leaf.lay();
}
/** 在畫面座標 (px, py) 貼上一張貼紙。 */
function stick(id, px, py) {
  const leaf = book.leaf, r = leaf.field.getBoundingClientRect(), k = S.uid(), ratio = S.ratio(id);
  leaf.deco.stickers.push({ k, id, x: (px - r.left) / leaf.W, y: (py - r.top) / leaf.W, w: Math.min(.34, .34 * ratio), r: +((Math.random() - .5) * 10).toFixed(1) });
  leaf.lay();
  return k;
}
{
  const el = $('#book');
  el.addEventListener('touchstart', e => {
    if (grab) return rebase([...e.touches]);
    clearTimeout(press?.timer); press = null;
    if (e.touches.length !== 1 || book.turn) return;
    const t = e.touches[0], s = e.target.closest('.sticker'), p = e.target.closest('.print'), c = e.target.closest('.slip'), lib = e.target.closest('.lib'), text = e.target.closest('.lines > div');
    if (s) press = { kind: 'sticker', key: s.dataset.k };
    else if (p || c) { const kind = p ? 'photo' : 'slip'; press = { kind: 'photo', key: p ? p.dataset.photo : c.dataset.k, timer: setTimeout(() => { if (press) lift(book.leaf, kind, press.key, press.t); }, 380) }; }
    else if (lib) press = { kind: 'lib', key: lib.dataset.id };
    else if (text) press = { kind: 'photo', timer: setTimeout(() => { // 長按文字：編輯那則訊息
      const from = book.leaf.list[text.dataset.n]?.from || [], m = from.find(x => x.text) || from[0];
      press = null; swallow = true;
      if (m && S.msgs.has(m.id)) msgMenu(S.msgs.get(m.id)); else openDay(book.leaf.day);
    }, 480) };
    if (press) Object.assign(press, { t, x: t.clientX, y: t.clientY });
  }, { passive: true });
  el.addEventListener('touchmove', e => {
    if (grab) { e.preventDefault(); return dragTo([...e.touches]); }
    if (!press) return;
    const t = e.touches[0], dx = t.clientX - press.x, dy = t.clientY - press.y, far = Math.hypot(dx, dy);
    if (press.kind === 'sticker') { e.preventDefault(); if (far > 3) lift(book.leaf, 'sticker', press.key, t); }
    else if (press.kind === 'photo') { if (far > 8) { clearTimeout(press.timer); press = null; } else press.t = t; }
    else if (dy < -10 && -dy > Math.abs(dx)) { // 從貼紙盒往上拖到頁面
      e.preventDefault();
      const before = structuredClone(book.leaf.deco), k = stick(press.key, t.clientX, t.clientY - 40);
      lift(book.leaf, 'sticker', k, t); Object.assign(grab, { before, fresh: true, moved: true });
    } else if (Math.abs(dx) > 10) press = null;
  }, { passive: false });
  const up = e => {
    clearTimeout(press?.timer); press = null;
    if (swallow) { swallow = false; if (e.cancelable) e.preventDefault(); return; }
    if (!grab) return;
    if (e.cancelable) e.preventDefault(); // 放手不算點擊，才不會打開大圖
    if (e.touches.length && e.type === 'touchend') return rebase([...e.touches]);
    release(e.type === 'touchend');
  };
  el.addEventListener('touchend', up); el.addEventListener('touchcancel', up);
}

/* ---------- 貼紙盒與剪貼紙 ---------- */
function stickerBox() {
  const tray = $('#book .tray2');
  tray.hidden = !tray.hidden; $('#book').classList.toggle('boxed', !tray.hidden);
  $('#btn-stickers').setAttribute('aria-pressed', !tray.hidden);
  if (!tray.hidden) paintBox();
}
function paintBox() {
  const tray = $('#book .tray2'); if (!tray) return;
  const all = [...S.stickers.values()].sort((a, b) => b.created - a.created);
  tray.replaceChildren(
    h('button.tool', { onclick: pasteSticker }, icon('paste'), '貼上'),
    h('button.tool', { onclick: () => pickFile('image/*', false, f => cutFrom(f[0])) }, icon('cut'), '從照片'),
    ...all.map(x => hold(h('button.lib', { 'data-id': x.id, 'aria-label': '貼到日記裡', onclick: () => {
      const r = book.leaf.scroll.getBoundingClientRect();
      stick(x.id, r.left + r.width * (.35 + Math.random() * .3), r.top + r.height * (.35 + Math.random() * .2)); saveDeco(book.leaf);
    } }, pic(x.id)), () => sheet(option('從貼紙盒刪除', () => S.dropSticker(x.id).then(() => { paintBox(); toast('已從貼紙盒刪除，貼在日記裡的還在'); }, fail), '.danger')))),
    ...all.length ? [] : [h('p', {}, '選一張照片，會自動剪出主角')]);
}
function pickFile(accept, multiple, fn) {
  const f = h('input', { type: 'file', accept, multiple, hidden: true });
  f.addEventListener('change', () => { if (f.files.length) fn([...f.files]); f.remove(); });
  f.addEventListener('cancel', () => f.remove());
  document.body.append(f); f.click();
}
async function pasteSticker() {
  try {
    const all = await navigator.clipboard.read();
    for (const x of all) { const type = x.types.find(t => t.startsWith('image/')); if (type) return await cutFrom(await x.getType(type)); }
    toast('剪貼簿裡沒有圖片');
  } catch (e) { console.warn(e); toast(e.name === 'NotAllowedError' ? '沒有貼上。要按一下跳出來的「貼上」' : '讀不到剪貼簿的圖片'); }
}
/** 已經去背的圖直接做成貼紙；一般照片自動找出主角。src 是檔案或圖片網址。 */
async function cutFrom(src) {
  const url = typeof src === 'string' ? src : URL.createObjectURL(src);
  try {
    const img = new Image(); img.src = url; await img.decode();
    const k = Math.min(1, 1400 / Math.max(img.naturalWidth, img.naturalHeight)), c = document.createElement('canvas');
    c.width = Math.max(1, Math.round(img.naturalWidth * k)); c.height = Math.max(1, Math.round(img.naturalHeight * k));
    const g = c.getContext('2d', { willReadFrequently: true }); g.drawImage(img, 0, 0, c.width, c.height);
    const d = g.getImageData(0, 0, c.width, c.height).data; let clear = 0;
    for (let i = 3; i < d.length; i += 64) if (d[i] < 40) clear++;
    if (clear / (d.length / 64) > .01) await finishSticker(c); else findSubject(c);
  } catch (e) { console.warn(e); toast('這張圖讀不出來'); } finally { if (url !== src) URL.revokeObjectURL(url); }
}
/* 去背在另一個執行緒做，畫面才不會卡住。閒置兩分鐘就關掉，把記憶體還給手機 */
let cutter, cutIdle, cutJob = Promise.resolve();
function removeBackground(canvas, say) {
  const job = cutJob.catch(() => {}).then(async () => {
    clearTimeout(cutIdle);
    cutter ??= new Worker('cutout/worker.js', { type: 'module' });
    const bitmap = await createImageBitmap(canvas), w = cutter;
    try {
      return await new Promise((ok, no) => {
        w.onmessage = ({ data }) => data.error ? no(new Error(data.error)) : data.bitmap ? ok(data) : say(data);
        w.onerror = e => no(new Error(e.message || '去背工具打不開'));
        w.postMessage(bitmap, [bitmap]);
      });
    } catch (e) { w.terminate(); cutter = null; throw e; } finally { cutIdle = setTimeout(() => { cutter?.terminate(); cutter = null; }, 120000); }
  });
  cutJob = job;
  return job;
}
const CUT = 'shiri-cutout';
/** 自動剪出主角，先給使用者看結果。不滿意可以自己圈。 */
let cutTurn = 0;
async function findSubject(src, from = src) {
  const turn = ++cutTurn, dlg = $('#cut'), here = () => turn === cutTurn && dlg.open && !dlg.classList.contains('closing');
  const area = h('div.cutarea.finding', {}, src), note = h('p.cutnote', { role: 'status' }, '正在找主角…');
  const save = h('button.pill.main', { disabled: true }, '做成貼紙');
  dlg.replaceChildren(h('div.bar', {}, iconBtn('x', '取消', () => dismiss(dlg)), h('h1', {}, '做成貼紙'), h('i')), area, note,
    h('div.links', {}, h('button.pill', { onclick: () => scissors(from) }, '自己圈'), save));
  present(dlg);
  const first = !localStorage.getItem(CUT);
  try {
    const { bitmap, found } = await removeBackground(src, m => { if (here()) note.textContent = m.ready ? '正在找主角…' : `${first ? '第一次使用，下載' : '準備'}去背工具 ${Math.round(m.progress * 100)}%`; });
    // 有離線快取在運作時，下載過的工具才會留下
    if (navigator.serviceWorker?.controller) localStorage.setItem(CUT, '1');
    if (!here()) return;
    const c = document.createElement('canvas'); c.width = bitmap.width; c.height = bitmap.height; c.getContext('2d').drawImage(bitmap, 0, 0);
    const made = found && outline(c);
    if (!made) { note.textContent = '找不到明顯的主角，可以自己圈出來'; area.classList.remove('finding'); return; }
    area.classList.remove('finding'); area.classList.add('found'); area.replaceChildren(made);
    anim(made, { opacity: 0, transform: 'scale(.92)' }, 380);
    note.textContent = '剪得不對的話，可以自己圈出範圍';
    save.disabled = false; save.onclick = () => { dlg.close(); keepSticker(made); };
  } catch (e) {
    console.warn(e); if (!here()) return;
    area.classList.remove('finding'); note.textContent = navigator.onLine ? '自動去背沒有成功，可以自己圈' : '第一次使用要連上網路，現在可以先自己圈';
  }
}
/** 裁掉透明的邊，加上白邊。太小就回傳 null。 */
function outline(c) {
  const g = c.getContext('2d'), { data: d } = g.getImageData(0, 0, c.width, c.height);
  let x0 = c.width, y0 = c.height, x1 = -1, y1 = -1;
  for (let y = 0; y < c.height; y++) for (let x = 0; x < c.width; x++) if (d[(y * c.width + x) * 4 + 3] > 24) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
  if (x1 - x0 < 8 || y1 - y0 < 8) return null;
  const w = x1 - x0 + 1, hgt = y1 - y0 + 1, k = Math.min(1, 520 / Math.max(w, hgt)), W = Math.round(w * k), H = Math.round(hgt * k), b = Math.max(4, Math.round(Math.max(W, H) * .02));
  const make = () => { const o = document.createElement('canvas'); o.width = W + b * 2 + 2; o.height = H + b * 2 + 2; return [o, o.getContext('2d')]; };
  const [edge, q] = make(), [out, p] = make();
  for (let a = 0; a < 28; a++) q.drawImage(c, x0, y0, w, hgt, b + 1 + Math.cos(a / 14 * Math.PI) * b, b + 1 + Math.sin(a / 14 * Math.PI) * b, W, H);
  q.globalCompositeOperation = 'source-in'; q.fillStyle = '#fff'; q.fillRect(0, 0, edge.width, edge.height);
  p.drawImage(edge, 0, 0); p.drawImage(c, x0, y0, w, hgt, b + 1, b + 1, W, H);
  return out;
}
function finishSticker(c) { const out = outline(c); return out ? keepSticker(out) : toast('剪下來的範圍太小了'); }
/** 存進貼紙盒，日記本開著就貼到頁面上。 */
async function keepSticker(out) {
  const blob = await new Promise(r => out.toBlob(r, 'image/png')), full = await blob.arrayBuffer(), id = S.uid();
  try { await S.addSticker({ id, type: 'image/png', w: out.width, h: out.height, full, thumb: full.slice(0) }); } catch (e) { return fail(e); }
  if (!$('#book').open) return toast('已放進日記本的貼紙盒');
  paintBox();
  const r = book.leaf.scroll.getBoundingClientRect();
  stick(id, r.left + r.width / 2, r.top + r.height * .42); saveDeco(book.leaf);
  toast('貼好了，可以拖曳，兩指縮放');
}
function scissors(src) {
  const dlg = $('#cut'), cv = h('canvas'), area = h('div.cutarea', {}, cv), g = cv.getContext('2d');
  let path = [], drawing = false;
  const trace = (q, k) => {
    q.beginPath(); path.forEach(([x, y], i) => { const n = path[(i + 1) % path.length]; const mx = (x + n[0]) / 2 * k, my = (y + n[1]) / 2 * k; i ? q.quadraticCurveTo(x * k, y * k, mx, my) : q.moveTo(mx, my); });
    if (!drawing) q.closePath();
  };
  const paint = () => {
    cv.width = src.width; cv.height = src.height; g.drawImage(src, 0, 0);
    if (path.length < 3) return;
    if (!drawing) { g.save(); g.fillStyle = '#0009'; trace(g, 1); g.rect(0, 0, cv.width, cv.height); g.fill('evenodd'); g.restore(); }
    trace(g, 1); g.lineWidth = src.width / 110; g.lineJoin = g.lineCap = 'round'; g.strokeStyle = '#fff'; g.stroke();
  };
  const at = e => { const r = cv.getBoundingClientRect(); return [Math.min(src.width, Math.max(0, (e.clientX - r.left) * src.width / r.width)), Math.min(src.height, Math.max(0, (e.clientY - r.top) * src.height / r.height))]; };
  // 圈起來之後：照圈的形狀剪，或只留圈裡的主角
  const pick = h('button.pill', { disabled: true, onclick: () => {
    const X = path.map(p => p[0]), Y = path.map(p => p[1]), x = Math.floor(Math.min(...X)), y = Math.floor(Math.min(...Y)), w = Math.ceil(Math.max(...X)) - x, hgt = Math.ceil(Math.max(...Y)) - y;
    if (w < 24 || hgt < 24) return toast('剪下來的範圍太小了');
    const o = document.createElement('canvas'); o.width = w; o.height = hgt; o.getContext('2d').drawImage(src, -x, -y); findSubject(o, src);
  } }, '只留主角');
  const done = h('button.pill.main', { disabled: true, onclick: async () => {
    const o = document.createElement('canvas'); o.width = src.width; o.height = src.height;
    const q = o.getContext('2d'); trace(q, 1); q.clip(); q.drawImage(src, 0, 0);
    dlg.close(); await finishSticker(o);
  } }, '剪下');
  cv.addEventListener('pointerdown', e => { cv.setPointerCapture(e.pointerId); drawing = true; path = [at(e)]; done.disabled = pick.disabled = true; paint(); });
  cv.addEventListener('pointermove', e => { if (!drawing) return; const p = at(e), l = path.at(-1); if (Math.hypot(p[0] - l[0], p[1] - l[1]) > src.width / 160) { path.push(p); paint(); } });
  const stop = () => { if (!drawing) return; drawing = false; done.disabled = pick.disabled = path.length < 8; if (path.length < 8) path = []; paint(); };
  cv.addEventListener('pointerup', stop); cv.addEventListener('pointercancel', stop);
  dlg.replaceChildren(h('div.bar', {}, iconBtn('x', '取消', () => dismiss(dlg)), h('h1', {}, '沿著邊緣圈起來'), h('i')), area,
    h('div.links', {}, h('button.pill', { onclick: () => { dlg.close(); finishSticker(src); } }, '用整張'), pick, done));
  cutTurn++; paint(); present(dlg);
}

/* 翻頁：turn = { dir, page, under, other, p }，p 從 0 到 1 */
function startTurn(dir) {
  endTurn(book.turn?.done); // 上一頁還在翻就先翻完
  const day = book.days[book.i + dir];
  if (!day) return false;
  const other = makeLeaf(day), page = dir > 0 ? book.leaf : other;
  page.classList.add('moving'); (dir > 0 ? other : book.leaf).classList.add('under');
  $('#book').classList.add('quiet');
  book.turn = { dir, other, page, under: dir > 0 ? other : book.leaf, p: 0 };
  setTurn(0);
  return true;
}
/**
 * 紙從右下角斜斜捲起：沿著一條摺線把頁面剪開，摺線右邊的部分鏡射到左邊，就是翻起來的紙背。
 * page 是被捲起的那一頁，under 是露出來的那一頁。
 */
function setTurn(p) {
  const t = book.turn; t.p = Math.min(1, Math.max(0, p));
  const open = t.dir > 0 ? t.p : 1 - t.p, W = t.page.clientWidth, H = t.page.clientHeight;
  if (!t.back) {
    // 紙背隱約透出正面的內容
    const ghost = t.page.scroll.cloneNode(true); ghost.scrollTop = 0;
    t.back = h('div.back', {}, h('div.ghost', {}, ghost), h('i.fold')); t.cast = h('i.cast');
    t.page.after(t.back); t.under.append(t.cast);
    ghost.scrollTop = t.page.scroll.scrollTop;
  }
  const a = .22 - open * .1, tan = Math.tan(a), reach = H / 2 * tan + 24, c = W + reach - open * (W + reach * 2), x = y => c - (y - H / 2) * tan;
  const T = -2, B = H + 2, xt = x(T).toFixed(1), xb = x(B).toFixed(1);
  t.page.style.clipPath = `polygon(-2px ${T}px, ${xt}px ${T}px, ${xb}px ${B}px, -2px ${B}px)`;
  // 對摺線鏡射
  const ux = -Math.sin(a), uy = Math.cos(a), m = 2 * ux * ux - 1, n = 2 * ux * uy, q = 2 * uy * uy - 1, cy = H / 2;
  t.back.style.transform = `matrix(${m},${n},${n},${q},${c - m * c - n * cy},${cy - n * c - q * cy})`;
  t.back.style.clipPath = `polygon(${xt}px ${T}px, ${W + 2}px ${T}px, ${W + 2}px ${B}px, ${xb}px ${B}px)`;
  const strip = `translate(${c}px, ${cy}px) rotate(${a}rad)`;
  t.back.querySelector('.fold').style.transform = strip; t.cast.style.transform = strip;
}
/** 結束翻頁並清理。done：真的翻過去了。 */
function endTurn(done = false) {
  const t = book.turn; if (!t) return;
  cancelAnimationFrame(t.raf); book.turn = null;
  t.back?.remove(); t.cast?.remove();
  if (done) { book.leaf.remove(); book.leaf = t.other; book.i += t.dir; } else t.other.remove();
  book.leaf.classList.remove('moving', 'under'); book.leaf.style.clipPath = '';
  if (done) footer();
}
function settleTurn(done, v = 0) {
  const t = book.turn; if (!t) return;
  t.done = done;
  if (calm.matches) return endTurn(done);
  const from = t.p, to = done ? 1 : 0, ms = Math.max(200, Math.min(620, Math.abs(to - from) * 640 / (1 + Math.abs(v) * 1.2))), t0 = performance.now();
  const tick = now => {
    if (book.turn !== t) return;
    const k = Math.min(1, Math.max(0, (now - t0) / ms)), ease = from < .05 ? (k < .5 ? 2 * k * k : 1 - (2 - 2 * k) ** 2 / 2) : 1 - (1 - k) ** 3;
    setTurn(from + (to - from) * ease);
    if (k < 1) t.raf = requestAnimationFrame(tick); else endTurn(done);
  };
  t.raf = requestAnimationFrame(tick);
}
function leafTo(dir) { if (startTurn(dir)) settleTurn(true); }
gesture($('#book'), {
  begin(dx, dy, s, e) { return !grab && press?.kind !== 'sticker' && press?.kind !== 'lib' && Math.abs(dx) > Math.abs(dy) * 1.2 && !!e.target.closest('.stage') && startTurn(dx < 0 ? 1 : -1); },
  move(dx) { if (book.turn) setTurn(-dx * book.turn.dir / ($('#book .stage').clientWidth * .85)); },
  end(dx, dy, vx) { const t = book.turn; if (t) { const v = -vx * t.dir; settleTurn(v > .3 || (t.p > .4 && v > -.3), v); } },
});
$('#book').addEventListener('keydown', e => { if (e.key === 'ArrowRight') leafTo(1); if (e.key === 'ArrowLeft') leafTo(-1); });
$('#book').addEventListener('close', () => {
  if ($('#book').open) return; // 又馬上打開了
  reading(false);
  endTurn(); release(false); stopSong();
  const day = book.leaf?.day;
  $('#book').replaceChildren(); book.leaf = null;
  // 回到記錄時，停在剛剛翻到的那一天
  if (day && tab === 'log' && mode === 'diary' && !$('#day').open && anchor !== day) { anchor = day; guessed = false; renderLog('auto'); }
});
let bookWide = 0;
addEventListener('resize', () => { if ($('#book').open && bookWide !== innerWidth) renderBook(); bookWide = innerWidth; });

/** 選項比較多時用的：文字加箭頭，點下去是系統的選單。 */
function choose(label, key, options, onpick = () => {}) {
  const text = h('span', {}), say = () => { text.textContent = (options.find(o => o[0] === prefs.get(key)) || options[0])[1]; };
  const pick = h('select', { 'aria-label': label, onchange: e => { prefs.set(key, e.target.value); say(); onpick(e.target.value); } }, ...options.map(([v, name]) => h('option', { value: v }, name)));
  pick.value = prefs.get(key); say();
  return h('span.choose', {}, text, icon('down'), pick);
}
/** 裝飾面板：字、照片、紙張三頁，邊調邊看得到日記本。 */
let decoTab = 'type';
function decorate() {
  const again = () => { if (book.leaf) renderBook(); }, dlg = $('#sheet');
  const row = (name, el, sub) => h('div.line', {}, h('div', {}, h('b', {}, name), sub), el);
  const block = (name, el) => [h('h3', {}, name), el];
  const sizes = (label, key) => segment(label, key, [['xs', '', 12, '最小'], ['s', '', 13.5, '小'], ['m', '預設', 15.5, '預設'], ['l', '', 17.5, '大'], ['xl', '', 20, '最大']].map(([v, sub, px, name]) => [v, sub && h('small', {}, sub), h('i.zi', { style: `font-size:${px}px` }, '字'), name]), again);
  const weights = (label, key) => segment(label, key, [['thin', '細'], ['normal', '標準'], ['bold', '粗']], again);
  const TAPES = [['kraft', '牛皮紙'], ['butter', '奶油'], ['rose', '玫瑰'], ['mint', '薄荷'], ['sky', '天空'], ['lilac', '丁香'], ['mix', '混搭'], ['none', '不用膠帶']];
  const tapeName = h('small', {}), sayTape = () => { tapeName.textContent = TAPES.find(t => t[0] === prefs.get('tape'))[1]; };
  const PAGES = {
    type: () => [
      ...block('字體', segment('日記本字體', 'hand', [['b', '落雁'], ['c', '清松'], ['a', '芫荽'], ['own', '自訂'], ['same', '同記錄']], () => { again(); keepHand(); }, v => ownFirst(v, () => { prefs.set('hand', 'own'); again(); decorate(); }))), h('small.fine', { id: 'handinfo' }),
      ...block('標題大小', sizes('標題大小', 'tsize')), ...block('標題粗細', weights('標題粗細', 'tweight')),
      ...block('內文大小', sizes('內文大小', 'bsize')), ...block('內文粗細', weights('內文粗細', 'bweight')),
      h('div.group', {}, row('行距', segment('行距', 'lead', [['tight', '緊密'], ['normal', '適中'], ['loose', '寬鬆']], again)),
        row('摘句', segment('摘句樣式', 'mark', [['line', h('span.eg-line', {}, '底線')], ['marker', h('span.eg-mark', {}, '螢光筆')]]))),
      h('h3', {}, '歌曲和連結'),
      h('div.group', {}, row('歌曲樣式', segment('歌曲樣式', 'songlook', [['photo', '小照片'], ['vinyl', '黑膠']], again)),
        row('字體', choose('歌曲和連結的字體', 'slipfont', [['hand', '同內文'], ['b', '落雁'], ['c', '清松'], ['a', '芫荽'], ['sans', '黑體'], ['serif', '宋體'], ...localStorage.getItem(OWN) ? [['own', '自訂']] : []], v => { if (v === 'own') loadOwn(); again(); keepHand(); })),
        row('大小', segment('歌曲和連結的字的大小', 'slipsize', [['s', '小'], ['m', '標準'], ['l', '大']], again)))],
    photo: () => {
      sayTape();
      const day = book.leaf?.day, d = book.leaf?.deco, moved = !!d && (Object.keys(d.photos).length + Object.keys(d.slips).length + d.off.length > 0);
      return [h('div.group', {}, row('照片位置', segment('照片位置', 'place', [['among', '穿插文中'], ['after', '放在文後']], again)),
        h('div.line.wide', {}, h('div', {}, h('b', {}, '紙膠帶'), tapeName), segment('紙膠帶', 'tape', TAPES.map(([v, name]) => [v, '', h('i.bit', { 'data-tape': v }), name]), () => { sayTape(); again(); }))),
        h('button.group.reset', { disabled: !moved, onclick: () => {
          const { photos, slips, off } = structuredClone(book.leaf.deco);
          const put = x => S.saveDay(day, { deco: { stickers: S.entryOf(day).deco.stickers || [], ...x } }).then(() => { if (book.leaf) renderBook(); }, fail);
          put({ photos: {}, slips: {}, off: [] }); closeSheet(); toast('這天排回原本的樣子了', '復原', () => put({ photos, slips, off }));
        } }, h('b', {}, '還原這天的排列'), h('small', {}, moved ? '移動、縮放或拿掉的照片、歌曲和連結都會回來，貼紙不會動。' : '這天的照片、歌曲和連結都在原本的位置。'))];
    },
    paper: () => [h('div.group', {}, row('紙色', segment('紙的顏色', 'tone', [['auto', '自動'], ['cream', '米色'], ['white', '白'], ['black', '黑']])),
      row('格線', segment('格線', 'paper', [['dots', '點點'], ['lines', '橫線'], ['plain', '空白']])),
      row('紙紋', h('label.slide', {}, h('span', {}, '無'), h('span.rail', {}, h('input', { type: 'range', min: 0, max: 100, step: 25, value: +prefs.get('grain'), 'aria-label': '紙紋深淺', oninput: e => prefs.set('grain', e.target.value) })), h('span', {}, '明顯'))))],
  };
  const pane = h('div.pane'), fill = () => pane.replaceChildren(...PAGES[decoTab]());
  const tabs = segment('裝飾類別', { get: () => decoTab, set: v => { decoTab = v; } }, [['type', '字'], ['photo', '照片'], ['paper', '紙張']], () => {
    const from = dlg.offsetHeight; fill(); pane.scrollTop = 0; const to = dlg.offsetHeight;
    if (!calm.matches && from !== to) dlg.animate([{ height: from + 'px' }, { height: to + 'px' }], { duration: 320, easing: EASE });
  });
  fill();
  dlg.classList.add('deco'); $('#book').classList.add('quiet');
  sheet(h('h2', {}, '日記本裝飾'), tabs, pane);
}
$('#sheet').addEventListener('close', e => { const d = e.currentTarget; if (d.open || !d.classList.contains('deco')) return; d.classList.remove('deco'); $('#book').classList.remove('quiet'); });

/* ---------- 看照片 ---------- */
// list 是 [照片, 所屬訊息]，左右滑可以看同一天的其他照片
let viewing, viewList = [];
function view(id, list = viewList) {
  if (viewing && viewing !== id) S.releaseFull(viewing);
  viewing = id; viewList = list;
  const at = list.findIndex(x => x[0] === id), m = list[at][1];
  const e = S.entryOf(m.day), dlg = $('#viewer'), hid = e.hidden.has(id);
  const act = (label, patch) => h('button.pill', { onclick: () => S.saveDay(m.day, patch).then(() => { dismiss(dlg); refresh(); }).catch(fail) }, label);
  dlg.replaceChildren(
    h('div.bar', {}, iconBtn('x', '關閉', () => dismiss(dlg)), list.length > 1 && h('span', {}, `${at + 1} / ${list.length}`), away() ? h('button.pill', { onclick: () => jump(m) }, '看聊天') : h('i')),
    pic(id, 'full', `${dayLabel(m.day)}的照片`),
    h('div.links', {},
      !hid && id !== e.cover && act('設為封面', { cover: id }),
      act(hid ? '顯示在日記' : '從日記隱藏', { hidden: hid ? [...e.hidden].filter(x => x !== id) : [...e.hidden, id] }),
      h('button.pill', { onclick: async () => { const u = await S.photoUrl(id, 'full').catch(() => null); if (!u) return toast('這張圖讀不出來'); await cutFrom(u); dlg.close(); } }, '做成貼紙'),
      h('button.pill', { onclick: () => { dlg.close(); removePhoto(id, m); } }, '刪除')));
  present(dlg);
}
function flip(n) {
  const next = viewList[viewList.findIndex(x => x[0] === viewing) + n];
  if (!next) return false;
  view(next[0]);
  anim($('#viewer > img'), { opacity: 0, transform: `translateX(${n * 60}px)` }, 280);
  return true;
}
gesture($('#viewer'), {
  begin: (dx, dy) => Math.abs(dx) > Math.abs(dy) && viewList.length > 1,
  move(dx) { $('#viewer > img').style.transform = `translateX(${dx}px)`; },
  end(dx, dy, vx) {
    if ((Math.abs(dx) > 70 || Math.abs(vx) > .35) && flip(dx < 0 ? 1 : -1)) return;
    const img = $('#viewer > img'), from = img.style.transform;
    img.style.transform = ''; anim(img, { transform: from }, 280);
  },
});
$('#viewer').addEventListener('keydown', e => { if (e.key === 'ArrowRight') flip(1); if (e.key === 'ArrowLeft') flip(-1); });
$('#viewer').addEventListener('close', () => { S.releaseFull(viewing); viewing = null; });
async function removePhoto(id, m) {
  const photos = m.photos.filter(p => p !== id);
  if (!photos.length && !m.text && !m.song && !m.links?.length) return removeMsg(m);
  try { await S.saveMsg({ ...m, photos }); endEdit(m); refresh(); toast('已刪除照片', '復原', () => S.saveMsg(m).then(refresh, fail)); } catch (e) { fail(e); }
}

/* ---------- 搜尋 ---------- */
$('#btn-search').onclick = () => {
  const box = h('input.find', { type: 'search', placeholder: '搜尋日記', 'aria-label': '搜尋日記', autocomplete: 'off', enterkeyhint: 'search' });
  const out = h('div.inner', {});
  const all = [...S.entries().values()].sort((a, b) => a.day < b.day ? 1 : -1);
  box.oninput = () => {
    const words = box.value.toLowerCase().split(/\s+/).filter(Boolean);
    if (!words.length) return out.replaceChildren();
    const hits = [];
    for (const e of all) {
      const texts = [e.title, e.quote, e.body, ...e.list.map(m => m.text), ...e.songs.map(x => `${x.name}　${x.artist}`), ...e.links.map(x => [x.title, hostOf(x.url), x.desc].filter(Boolean).join('　'))].filter(Boolean);
      const joined = texts.join('\n').toLowerCase();
      if (words.every(w => joined.includes(w))) hits.push([e, texts.find(t => t.toLowerCase().includes(words[0]))]);
    }
    out.replaceChildren(...hits.length ? [h('p.date', {}, `${hits.length} 天`), ...hits.slice(0, 200).map(([e, t]) =>
      h('button.hit', { onclick: () => openDay(e.day) }, h('small', {}, `${dayLabel(e.day)}${e.title ? '　' + e.title : ''}`), ...snippet(t, words)))]
      : [h('p.empty', {}, '找不到相關的日記')]);
  };
  $('#search').replaceChildren(h('div.bar', {}, iconBtn('left', '返回', () => dismiss($('#search'))), box), out);
  present($('#search')); box.focus({ preventScroll: true });
};
function snippet(text, words) {
  const at = Math.max(0, text.toLowerCase().indexOf(words[0]) - 20);
  const cut = (at ? '…' : '') + text.slice(at, at + 90) + (text.length > at + 90 ? '…' : '');
  const re = new RegExp(`(${words.map(w => w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|')})`, 'gi');
  return cut.split(re).map((s, i) => i % 2 ? h('mark', {}, s) : s);
}

/* ---------- 設定與備份 ---------- */
const BACKUP = 'shiri-last-backup', FONT = 'shiri-font-ready';

/* 自己的字體：檔案只存在這台裝置，不會上傳，也不進備份 */
const OWN = 'shiri-own-font';
/** 讀字型檔裡的粗細（OS/2 表的 usWeightClass）。讀不到就看檔名。 */
function weightOf(buf, name) {
  try {
    const v = new DataView(buf), n = v.getUint16(4);
    for (let i = 0; i < n; i++) if (v.getUint32(12 + i * 16) === 0x4f532f32) return v.getUint16(v.getUint32(12 + i * 16 + 8) + 4);
  } catch {}
  return /粗|bold|heavy|black/i.test(name) ? 700 : 400;
}
let ownReady;
function loadOwn(again = false) {
  if (!localStorage.getItem(OWN)) return Promise.resolve();
  if (again) ownReady = null;
  return ownReady ??= (async () => {
    const list = await S.loadFonts();
    for (const f of [...document.fonts]) if (f.family.replace(/"/g, '') === 'Diary Own') document.fonts.delete(f);
    for (const f of list) document.fonts.add(await new FontFace('Diary Own', f.data, { weight: list.length < 2 ? '100 900' : f.id === 'b' ? '600 900' : '100 500' }).load());
    document.documentElement.toggleAttribute('data-pair', list.length > 1);
    // 手寫字體的字常常比較小，量一個字的寬度來補大小
    const g = document.createElement('canvas').getContext('2d'); g.font = '100px "Diary Own"';
    document.documentElement.style.setProperty('--ownz', Math.min(1.25, Math.max(.9, 94 / (g.measureText('我').width || 94))).toFixed(3));
    syncComposer(); if ($('#book').open) renderBook();
  })().catch(e => { ownReady = null; console.error(e); });
}
function pickOwn(then) {
  pickFile('.ttf,.otf,.woff,.woff2,font/ttf,font/otf', true, async files => {
    try {
      const got = [];
      for (const f of files) { const data = await f.arrayBuffer(); await new FontFace('test', data.slice(0)).load(); got.push({ data, w: weightOf(data, f.name), name: f.name.replace(/\.\w+$/, '') }); }
      got.sort((a, b) => a.w - b.w);
      const pair = got.length > 1 ? [got[0], got.at(-1)] : got;
      await S.saveFonts(pair.map((f, i) => ({ id: i ? 'b' : 'n', data: f.data })));
      localStorage.setItem(OWN, pair[0].name.replace(/[（(].*?[)）]/g, '').trim() || '自訂字體');
      await loadOwn(true); toast(pair.length > 1 ? '字體匯入好了，含粗體' : '字體匯入好了'); then();
    } catch (e) { console.warn(e); toast(e?.name === 'QuotaExceededError' ? '儲存空間不足，沒有存進去' : '這個檔案不是可以用的字體'); }
  });
}
/** 選「自訂」但還沒匯入時，先挑檔案。回傳能不能直接切換。 */
const ownFirst = (v, then) => v !== 'own' || !!localStorage.getItem(OWN) && (loadOwn(), true) || (pickOwn(then), false);

/** 分段選項：滑塊會滑到選取的項目。options 是 [值, 文字, 圖示元素, 朗讀名稱]，key 是設定名稱或 { get, set } */
function segment(label, key, options, onpick = () => {}, allow = () => true) {
  const box = typeof key === 'string' ? { get: () => prefs.get(key), set: v => prefs.set(key, v) } : key;
  const at = () => options.findIndex(o => o[0] === box.get());
  const el = h('div.seg', { role: 'radiogroup', 'aria-label': label, style: `--n:${options.length};--i:${at()}` });
  const pick = i => {
    if (!allow(options[i][0])) return;
    box.set(options[i][0]); el.style.setProperty('--i', i); mark(); onpick(options[i][0]);
  };
  const mark = () => [...el.children].forEach((b, i) => { b.setAttribute('aria-checked', i === at()); b.tabIndex = i === at() ? 0 : -1; });
  el.append(...options.map(([, text, mark, name], i) => h('button', { role: 'radio', 'aria-label': name, onclick: () => pick(i) }, mark, text)));
  el.addEventListener('keydown', e => {
    const step = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[e.key];
    if (step) { e.preventDefault(); const i = (at() + step + options.length) % options.length; pick(i); el.children[i].focus(); }
  });
  mark();
  return el;
}

/** 把整套宋體先存起來，沒網路時才不會有字缺漏。 */
const fontJobs = {};
function fetchFont(onProgress = () => {}, css = 'font.css', only = '', done1 = FONT) {
  if (localStorage.getItem(done1)) return Promise.resolve();
  return fontJobs[done1] ??= (async () => {
    const files = [...(await (await fetch(css)).text()).matchAll(/url\((fonts\/[^)]+)\)/g)].map(m => m[1]).filter(f => f.includes(only));
    let done = 0;
    const work = async () => { for (let f; (f = files.pop());) { const r = await fetch(f); if (!r.ok) throw new Error('字體下載失敗'); await r.arrayBuffer(); onProgress(++done / (done + files.length)); } };
    await Promise.all(Array.from({ length: 6 }, work));
    // 只有離線快取在運作時，下載過的檔案才會留下
    if (navigator.serviceWorker?.controller) localStorage.setItem(done1, '1');
  })().finally(() => { delete fontJobs[done1]; });
}

$('#settings').addEventListener('close', () => syncComposer()); // 字級可能變了，重算輸入框高度
$('#btn-settings').onclick = async () => {
  const dlg = $('#settings'), last = Number(localStorage.getItem(BACKUP));
  const row = (title, sub, ...right) => h('div.line', {}, h('div', {}, h('b', {}, title), sub), ...right);

  // 備份
  const info = h('small', {}, last ? `上次備份：${new Date(last).toLocaleDateString('zh-TW')}` : '還沒有備份過');
  const bar = h('i'), meter = h('div.meter', { hidden: true }, bar);
  const progress = (i, n) => { meter.hidden = false; bar.style.width = `${n ? i / n * 100 : 100}%`; };
  const make = h('button.pill', { onclick: async () => {
    make.disabled = true; info.textContent = '正在整理…'; progress(0, 1);
    try {
      const file = await S.exportBackup(progress);
      progress(1, 1);
      info.textContent = `備份檔準備好了，${size(file.size)}`;
      // 分享面板必須由點擊直接觸發，所以先準備好檔案，再讓使用者按一次
      make.replaceWith(h('button.pill', { onclick: async () => {
        try {
          if (matchMedia('(pointer: coarse)').matches && navigator.canShare?.({ files: [file] })) await navigator.share({ files: [file] });
          else {
            const a = h('a', { href: URL.createObjectURL(file), download: file.name }); a.click();
            setTimeout(() => URL.revokeObjectURL(a.href), 60000);
          }
          localStorage.setItem(BACKUP, Date.now());
          info.textContent = '備份檔已交給你保存'; meter.hidden = true;
        } catch (e) { if (e.name !== 'AbortError') fail(e); }
      } }, '儲存'));
    } catch (e) { fail(e); make.disabled = false; meter.hidden = true; info.textContent = '備份沒有完成'; }
  } }, '備份');

  // 還原
  const pick = h('input', { type: 'file', accept: '.zip,application/zip', hidden: true });
  const loadInfo = h('small', {}, '合併進來，現有的日記不會被刪除');
  const load = h('button.line', { onclick: () => pick.click() }, h('div', {}, h('b', {}, '從備份還原'), loadInfo), icon('right'));
  pick.onchange = async () => {
    const f = pick.files[0], text = loadInfo.textContent; pick.value = '';
    if (!f) return;
    load.disabled = true; loadInfo.textContent = '匯入中…';
    try {
      const r = await S.importBackup(f, (i, n) => { loadInfo.textContent = `匯入照片 ${i}/${n}`; });
      refresh(); toast(r.msgs ? `已匯入 ${r.msgs} 則訊息、${r.photos} 張照片` : '沒有新的訊息需要匯入');
    } catch (e) { fail(e); }
    load.disabled = false; loadInfo.textContent = text;
  };

  // 字體
  const fontInfo = h('small', {}, prefs.get('font') === 'serif' && localStorage.getItem(FONT) ? '宋體已下載，離線也能用' : '宋體需下載約 6 MB');
  const chooseFont = v => {
    if (v !== 'serif' || localStorage.getItem(FONT)) return;
    fetchFont(p => { fontInfo.textContent = `下載宋體 ${Math.round(p * 100)}%`; })
      .then(() => { fontInfo.textContent = '宋體已下載'; }, () => { fontInfo.textContent = '宋體沒有下載完，連上網路後會再試一次'; });
  };
  // 密碼鎖
  const again = () => { const top = dlg.querySelector('.scroll').scrollTop; $('#btn-settings').onclick(); dlg.querySelector('.scroll').scrollTop = top; };
  const lock = lockInfo(), lockAfter = { get: () => String(lockInfo()?.after ?? 60), set: v => saveLock({ ...lockInfo(), after: +v }) };
  const lockRows = lock ? [
    row('密碼鎖', h('small', {}, '已開啟'), h('button.pill', { onclick: () => confirmCode('輸入密碼來關閉', () => { localStorage.removeItem(LOCK); dismiss($('#lock')); again(); toast('密碼鎖關掉了'); }) }, '關閉')),
    row('離開多久後上鎖', null, segment('離開多久後上鎖', lockAfter, [['0', '馬上'], ['60', '1 分'], ['300', '5 分']])),
    h('button.line', { onclick: () => confirmCode('輸入現在的密碼', () => newCode(() => { again(); toast('密碼改好了'); })) }, h('div', {}, h('b', {}, '更改密碼')), icon('right')),
  ] : [row('密碼鎖', h('small', {}, '打開 app 時要輸入密碼'), h('button.pill', { onclick: () => newCode(() => { again(); toast('密碼鎖開好了'); }) }, '設定'))];
  // 換日時間
  const dayName = n => n === 0 ? '半夜 12:00' : n === 6 ? '早上 6:00' : `凌晨 ${n}:00`, dayNote = h('small', {}), dayText = h('span', {});
  const sayDay = () => { const n = +prefs.get('daystart'); dayText.textContent = dayName(n); dayNote.textContent = n ? '在這之前寫的，算在前一天' : '過了 12 點就是新的一天'; };
  const dayPick = h('select', { 'aria-label': '換日時間', onchange: e => {
    const old = S.today();
    prefs.set('daystart', e.target.value); S.setDayStart(+e.target.value); sayDay();
    if (S.today() !== old) { if (anchor === old) anchor = null; seen = S.today(); if (backfill === seen) setBackfill(null); }
    refresh(); toast('換日時間改好了，之後寫的會照新的時間算');
  } }, ...[0, 1, 2, 3, 4, 5, 6].map(n => h('option', { value: String(n) }, dayName(n))));
  dayPick.value = prefs.get('daystart'); sayDay();
  const used = h('span', {}, '計算中'), count = S.entries().size;

  dlg.replaceChildren(
    h('header', {}, h('h1', {}, '設定'), iconBtn('x', '關閉', () => dismiss(dlg))),
    h('div.scroll', {},
      h('div.group', {}, row('備份日記', info, make), meter, load, pick),
      count > 0 && h('p.streak', {}, icon('sun'), `已經記下 ${count} 天`),
      h('h2', {}, '外觀'),
      h('div.group', {}, segment('外觀', 'theme', [['auto', '自動', h('i.dot.auto')], ['light', '淺色', h('i.dot.light')], ['dark', '深色', h('i.dot')]])),
      h('h2', {}, '文字'),
      h('div.group', {},
        row('字體', fontInfo, segment('字體', 'font', [['sans', '黑體'], ['serif', '宋體'], ['own', '自訂']], chooseFont, v => ownFirst(v, () => { prefs.set('font', 'own'); $('#btn-settings').onclick(); }))),
        h('button.line', { onclick: () => pickOwn(() => { prefs.set('font', 'own'); $('#btn-settings').onclick(); }) }, h('div', {}, h('b', {}, '匯入自己的字體'), h('small', {}, localStorage.getItem(OWN) ? `現在是「${localStorage.getItem(OWN)}」` : '可以一次選一般和粗體兩個檔案')), icon('right')),
        row('粗細', null, segment('粗細', 'weight', [['normal', '正常'], ['bold', '粗體']])),
        row('大小', null, segment('大小', 'size', [['s', '小'], ['m', '標準'], ['l', '大']])),
        h('div.sample', { 'aria-hidden': 'true' }, h('b', {}, '傍晚的風很舒服'), h('p', {}, '多繞了一條沒走過的巷子，發現一間還亮著燈的書店。'))),
      h('h2', {}, '隱私'),
      h('div.group', {}, ...lockRows),
      h('p.fine', {}, '密碼鎖用來擋住拿到手機的人。日記和備份檔本身沒有加密，備份檔請收好。'),
      h('h2', {}, '連結'),
      h('div.group', {}, row('顯示標題和縮圖', h('small', {}, '關掉後，網址不會送出去'), segment('顯示連結的標題和縮圖', 'links', [['on', '開'], ['off', '關']], v => { if (v === 'on') { tried.clear(); failed.clear(); fillLinks(); } }))),
      h('p.fine', {}, '開著時，貼上的網址會送到 Jina（r.jina.ai）讀取標題，縮圖經由 wsrv.nl 下載。日記的文字和照片不會送出。'),
      h('h2', {}, '資料'),
      h('div.group', {}, row('換日時間', dayNote, h('span.choose', {}, dayText, icon('down'), dayPick)), row('已使用空間', null, used)),
      h('p.fine', {}, '日記只存在這台裝置裡，不會上傳。刪除主畫面的 app 或清除網站資料，日記會一起消失，請記得備份。'),
      h('p.fine', {}, `拾日　第 ${BUILD} 版`)));
  present(dlg);
  const est = await navigator.storage?.estimate?.().catch(() => null);
  used.textContent = est?.usage ? size(est.usage) : '無法取得';
};
const BUILD = 39; // 跟 sw.js 的 VERSION 一起加一，才看得出手機跑的是哪一版
const size = n => n < 1e6 ? `${Math.max(1, Math.round(n / 1e3))} KB` : `${(n / 1e6).toFixed(1)} MB`;

/* ---------- 密碼鎖 ---------- */
// 只擋住畫面，資料本身沒有加密。存的是密碼的雜湊值，不存密碼
const LOCK = 'shiri-lock', DAY = 864e5;
const lockInfo = () => { try { return JSON.parse(localStorage.getItem(LOCK)); } catch { return null; } };
const saveLock = x => localStorage.setItem(LOCK, JSON.stringify(x));
function locked() { return document.documentElement.classList.contains('locked'); }
async function digest(code, salt) {
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(code), 'PBKDF2', false, ['deriveBits']);
  const bits = await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', iterations: 150000, salt: Uint8Array.from(atob(salt), c => c.charCodeAt(0)) }, key, 256);
  return btoa(String.fromCharCode(...new Uint8Array(bits)));
}
async function setCode(code) {
  const salt = btoa(String.fromCharCode(...crypto.getRandomValues(new Uint8Array(16))));
  saveLock({ after: 60, ...lockInfo(), salt, hash: await digest(code, salt), wrong: 0, until: 0, forgot: 0 });
}
/** 對了回傳 true。連續錯五次開始要等，越錯等越久。 */
async function tryCode(code) {
  const x = lockInfo();
  if (Date.now() < x.until) return false;
  if (await digest(code, x.salt) === x.hash) { saveLock({ ...x, wrong: 0, until: 0, forgot: 0 }); return true; }
  const wrong = x.wrong + 1;
  saveLock({ ...x, wrong, until: wrong >= 5 ? Date.now() + [30, 60, 300, 900][Math.min(3, wrong - 5)] * 1000 : 0 });
  return false;
}
let padKey = null, padTick;
/** 數字鍵盤。enter(code) 回傳 true 表示通過，回傳文字表示要顯示的錯誤，false 是密碼不對。 */
function keypad({ title, note = '', enter, cancel, forgot }) {
  const dlg = $('#lock'), dots = h('div.pins', { role: 'img', 'aria-label': '已輸入 0 位' }, ...Array.from({ length: 4 }, () => h('i')));
  const say = h('p', { role: 'status' }, note); let code = '', busy = false;
  const paint = () => { [...dots.children].forEach((d, i) => d.classList.toggle('on', i < code.length)); dots.setAttribute('aria-label', `已輸入 ${code.length} 位`); };
  const waiting = () => { const x = lockInfo(), s = x ? Math.ceil((x.until - Date.now()) / 1000) : 0; return s > 0 ? s : 0; };
  const tick = () => {
    clearTimeout(padTick); const s = waiting();
    dlg.classList.toggle('waiting', s > 0);
    if (s) { say.textContent = `錯太多次了，${s > 90 ? Math.ceil(s / 60) + ' 分鐘' : s + ' 秒'}後再試`; padTick = setTimeout(tick, 500); } else if (say.textContent.startsWith('錯太多次')) say.textContent = note;
  };
  const press = async k => {
    if (busy || waiting()) return;
    code = k === 'back' ? code.slice(0, -1) : (code + k).slice(0, 4); paint();
    if (code.length < 4) return;
    busy = true;
    const r = await enter(code).catch(e => { console.error(e); return '出了點問題，再試一次'; });
    if (r === true) return;
    say.textContent = r || '密碼不對';
    if (!calm.matches) dots.animate([0, -10, 9, -6, 4, 0].map(x => ({ transform: `translateX(${x}px)` })), { duration: 380 });
    await new Promise(ok => setTimeout(ok, 260)); code = ''; paint(); busy = false; tick();
  };
  padKey = e => { if (/^\d$/.test(e.key)) press(e.key); else if (e.key === 'Backspace') press('back'); };
  const key = n => h('button.key', { onclick: () => press(String(n)) }, String(n));
  dlg.replaceChildren(
    h('div.top', {}, cancel && iconBtn('x', '取消', () => dismiss(dlg))),
    h('div.ask', {}, h('h1', {}, title), dots, say),
    h('div.keys', {}, ...[1, 2, 3, 4, 5, 6, 7, 8, 9].map(key), forgot ? h('button.key.word', { onclick: forgot }, '忘記密碼') : h('i'), key(0), h('button.key.word', { 'aria-label': '刪除一位', onclick: () => press('back') }, '刪除')));
  tick();
}
$('#lock').addEventListener('keydown', e => padKey?.(e));
$('#lock').addEventListener('close', () => { if ($('#lock').open) return; if (locked()) raiseLock(); else { padKey = null; clearTimeout(padTick); $('#lock').replaceChildren(); } });
/** 鎖定畫面要蓋在所有對話框上面。 */
function raiseLock() { const d = $('#lock'); if (d.open) d.close(); d.classList.remove('closing'); d.showModal(); }
function unlock() { document.documentElement.classList.remove('locked', 'veiled'); if ($('#book').open) reading(true); dismiss($('#lock')); }
function askCode() { keypad({ title: '輸入密碼', note: lockInfo().forgot ? '已申請重設密碼，輸入正確密碼就會取消' : '', forgot: forgotCode, enter: async code => (await tryCode(code)) && (unlock(), true) }); }
function lockNow() {
  if (!lockInfo() || locked()) return;
  document.activeElement?.blur(); stopSong(); if (toastBox.matches(':popover-open')) toastBox.hidePopover();
  document.documentElement.classList.add('locked'); reading(false); askCode(); raiseLock();
}
/** 忘記密碼：等一天才能重設，別人拿到手機也沒辦法馬上打開。 */
function forgotCode() {
  const x = lockInfo(), dlg = $('#lock'), left = x.forgot ? x.forgot + DAY - Date.now() : DAY; padKey = null; clearTimeout(padTick);
  const back = h('button.pill', { onclick: askCode }, '返回');
  const page = (title, text, ...btns) => dlg.replaceChildren(h('div.top', {}), h('div.ask.long', {}, h('h1', {}, title), h('p', {}, text), h('div.links', {}, ...btns)));
  if (x.forgot && left <= 0) return page('可以重設密碼了', '日記都還在。按下去會先關掉密碼鎖，之後可以到設定重新設一組。', back, h('button.pill.main', { onclick: () => { localStorage.removeItem(LOCK); unlock(); toast('密碼鎖關掉了，可以到設定重新設定'); } }, '關掉密碼鎖'));
  if (x.forgot) return page('等候重設中', `${new Date(x.forgot + DAY).toLocaleString('zh-TW', { month: 'numeric', day: 'numeric', hour: 'numeric', minute: '2-digit' })}之後回到這裡，就能關掉密碼鎖。中間想起密碼，直接輸入就好。`, back);
  page('忘記密碼', '日記都還在。為了不讓別人直接打開，要等 24 小時才能關掉密碼鎖。', back, h('button.pill.main', { onclick: () => { saveLock({ ...lockInfo(), forgot: Date.now() }); forgotCode(); } }, '開始等候'));
}
/** 設定裡用的：先確認舊密碼，再做事。 */
const confirmCode = (title, then) => { keypad({ title, cancel: true, enter: async code => (await tryCode(code)) && (then(), true) }); present($('#lock')); };
function newCode(then) {
  let first = '';
  const ask = note => { keypad({ title: first ? '再輸入一次' : '設定 4 位數密碼', note, cancel: true, enter: async code => {
    if (!first) { first = code; ask(''); return true; }
    if (code !== first) { first = ''; ask('兩次不一樣，重新設定'); return true; }
    await setCode(code); dismiss($('#lock')); then(); return true;
  } }); };
  ask(''); present($('#lock'));
}
let leftAt = 0;
document.addEventListener('visibilitychange', () => {
  const x = lockInfo(); if (!x || locked()) return;
  if (document.hidden) { leftAt = Date.now(); if (x.after) document.documentElement.classList.add('veiled'); else lockNow(); return; }
  if (Date.now() - leftAt >= x.after * 1000) lockNow();
  document.documentElement.classList.remove('veiled');
});

/* ---------- 啟動 ---------- */
if (locked()) { if (lockInfo()) { askCode(); raiseLock(); } else unlock(); }
// iPhone 會在點小於 16px 的輸入框時放大畫面；這個設定只關掉自動放大，仍可用手指縮放
if (/iP(hone|ad|od)/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1)) $('meta[name=viewport]').content += ', maximum-scale=1';
const vv = window.visualViewport;
// 主畫面 app 裡，鍵盤彈出時 innerHeight 也可能一起變小，所以改跟「同寬度下看過的最大高度」比
let tallest = 0, wide = 0;
function fit() {
  if (wide !== innerWidth) { wide = innerWidth; tallest = 0; }
  tallest = Math.max(tallest, innerHeight, vv.height);
  const kb = tallest - vv.height > 120 && !!document.activeElement?.matches('input, textarea');
  document.documentElement.style.setProperty('--vt', vv.offsetTop + 'px');
  $('#app').style.top = vv.offsetTop + 'px';
  document.documentElement.style.setProperty('--vh', vv.height + 'px');
  document.documentElement.classList.toggle('keyboard', kb);
  if (tab === 'chat' && document.activeElement === input) follow();
}
if (vv) { vv.addEventListener('resize', fit); vv.addEventListener('scroll', () => { $('#app').style.top = vv.offsetTop + 'px'; document.documentElement.style.setProperty('--vt', vv.offsetTop + 'px'); }); document.addEventListener('focusin', fit); document.addEventListener('focusout', () => setTimeout(fit)); fit(); }

let seen = S.today();
document.addEventListener('visibilitychange', () => {
  if (!document.hidden && seen !== S.today()) { if (anchor === seen) anchor = null; seen = S.today(); refresh(); }
});

try {
  await S.init();
  input.value = localStorage.getItem(DRAFT) || '';
  show('chat'); takeLinks(); syncComposer(); fillLinks();
  if (prefs.get('font') === 'serif') fetchFont().catch(() => {});
  if ([prefs.get('font'), prefs.get('hand'), prefs.get('slipfont')].includes('own')) loadOwn();
} catch (e) {
  console.error(e);
  $('#feed').replaceChildren(h('div.hello', {}, h('h1', {}, '打不開日記'), h('p', {}, '瀏覽器不允許儲存資料。如果正在使用私密瀏覽，請改用一般視窗。')));
}
// 本機開發時不啟用離線快取，避免看到舊版；加上 ?sw 可以測試
if ('serviceWorker' in navigator && (location.hostname !== 'localhost' || location.search === '?sw')) navigator.serviceWorker.register('sw.js').catch(console.error);
