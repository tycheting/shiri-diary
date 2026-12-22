import * as S from './store.js';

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
  const el = h('img', { alt, draggable: false });
  S.photoUrl(id, kind).then(u => { el.src = u; }, () => { el.alt = '照片讀取失敗'; });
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

let toastTimer;
function toast(text, action, fn) {
  const t = $('#toast');
  clearTimeout(toastTimer);
  t.replaceChildren(text, action ? h('button', { onclick: () => { t.hidePopover(); fn(); } }, action) : '');
  if (t.matches(':popover-open')) t.hidePopover(); // 重新開啟才會疊在最上層的對話框之上
  t.showPopover();
  toastTimer = setTimeout(() => t.hidePopover(), action ? 6000 : 2600);
}
const fail = e => { console.error(e); toast(e?.name === 'QuotaExceededError' ? '儲存空間不足，沒有存進去' : `出了點問題：${e?.message || e}`); };

function sheet(...kids) {
  const d = $('#sheet');
  d.replaceChildren(...kids);
  if (!d.open) d.showModal();
}
const closeSheet = () => $('#sheet').close();
const option = (label, fn, cls = '') => h('button' + cls, { onclick: () => { closeSheet(); fn(); } }, label);
for (const id of ['#sheet', '#viewer']) $(id).addEventListener('click', e => { if (e.target === e.currentTarget) e.currentTarget.close(); });

/* ---------- 分頁 ---------- */
let tab = 'chat';
function show(next) {
  tab = next;
  for (const t of ['chat', 'log']) {
    $('#view-' + t).hidden = t !== tab;
    $('#tab-' + t).setAttribute('aria-selected', t === tab);
  }
  tab === 'chat' ? renderChat(true) : renderLog();
}
$('#tab-chat').onclick = () => show('chat');
$('#tab-log').onclick = () => show('log');
function refresh() {
  tab === 'chat' ? renderChat() : renderLog();
  if ($('#day').open) renderDay();
}

/* ---------- 聊天 ---------- */
const PROMPTS = ['今天過得怎麼樣？', '現在在做什麼？', '今天吃了什麼？', '有什麼想記下來的嗎？', '今天遇到了誰？', '剛剛在想什麼？', '今天有什麼小事？'];
const PAGE = 120;
let limit = PAGE, backfill = null, tray = [];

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
    out.push(h('div.msg', {}, h('time', {}, clock(m.ts)), h('div.stack', {},
      m.photos.length > 0 && h('div.pics', {}, m.photos.map(p => h('button', { 'aria-label': '看照片', onclick: () => view(p, m) }, pic(p)))),
      m.text && h('button.bubble', { 'aria-haspopup': 'dialog', onclick: () => msgMenu(m) }, m.text))));
  }
  feed.replaceChildren(...out);
  feed.scrollTop = toBottom || near ? feed.scrollHeight : top;
  $('#text').placeholder = backfill ? '那天發生了什麼？' : PROMPTS[S.dateOf(S.today()).getDate() % PROMPTS.length];
}

function msgMenu(m) {
  sheet(
    option('編輯', () => editMsg(m)),
    m.text && option('設為當天摘句', () => S.saveDay(m.day, { quote: m.text }).then(() => { refresh(); toast('已設為摘句'); }).catch(fail)),
    m.text && option('複製文字', () => navigator.clipboard.writeText(m.text).then(() => toast('已複製'), fail)),
    option('看這天的日記', () => openDay(m.day)),
    option('刪除', () => removeMsg(m), '.danger'));
}
async function removeMsg(m) {
  try {
    await S.deleteMsg(m.id); refresh();
    toast('已刪除', '復原', () => S.saveMsg(m).then(refresh, fail));
  } catch (e) { fail(e); }
}
function editMsg(m) {
  const d = new Date(m.ts - new Date(m.ts).getTimezoneOffset() * 60000);
  const text = h('textarea', { rows: '5' }); text.value = m.text;
  const time = h('input', { type: 'datetime-local' }); time.value = d.toISOString().slice(0, 16);
  sheet(h('label', {}, '內容', text), h('label', {}, '時間', time),
    h('div.links', {}, h('button.pill.main', { onclick: async () => {
      const t = text.value.trim();
      if (!t && !m.photos.length) return toast('內容不能是空的');
      let { ts, day } = m;
      if (time.value && time.value !== d.toISOString().slice(0, 16)) { ts = new Date(time.value).getTime(); day = S.dayOfTs(ts); }
      if (ts > Date.now() + 60000) return toast('時間不能在未來');
      try { await S.saveMsg({ ...m, text: t, ts, day }); closeSheet(); refresh(); } catch (e) { fail(e); }
    } }, '儲存'), h('button.pill', { onclick: closeSheet }, '取消')));
}

const input = $('#text');
let busy = false;
const DRAFT = 'shiri-draft';
function syncComposer() {
  grow(input);
  $('#btn-send').disabled = busy || (!input.value.trim() && !tray.length);
}
input.oninput = () => { localStorage.setItem(DRAFT, input.value); syncComposer(); };
input.onkeydown = e => {
  // 電腦上 Enter 送出；手機上 Enter 換行。注音、拼音選字中的 Enter 不算
  if (e.key === 'Enter' && !e.shiftKey && !e.isComposing && e.keyCode !== 229 && matchMedia('(pointer: fine)').matches) {
    e.preventDefault(); $('#composer').requestSubmit();
  }
};
$('#composer').onsubmit = async e => {
  e.preventDefault();
  const text = input.value.trim(), photos = tray;
  if (busy || (!text && !photos.length)) return;
  busy = true; syncComposer();
  const ts = backfill ? S.tsOnDay(backfill) : Date.now();
  try {
    await S.saveMsg({ id: S.uid(), ts, day: backfill || S.dayOfTs(ts), text, photos: photos.map(p => p.id), created: Date.now() }, photos);
    if (input.value.trim() === text) { input.value = ''; localStorage.removeItem(DRAFT); }
    tray = tray.filter(p => !photos.includes(p)); renderTray();
    const back = backfill;
    renderChat(!back);
    if (back) toast(`已補到${dayLabel(back)}`);
    navigator.storage?.persist?.();
  } catch (err) { fail(err); }
  busy = false; syncComposer();
};
$('#btn-send').addEventListener('pointerdown', e => e.preventDefault()); // 送出後鍵盤不收起
$('#btn-photo').onclick = () => $('#file').click();
$('#file').onchange = async e => {
  const files = [...e.target.files]; e.target.value = '';
  busy = true; syncComposer();
  for (const f of files) {
    try { tray = [...tray, await S.makePhoto(f)]; renderTray(); }
    catch (err) { console.error(err); toast('有照片無法讀取，已略過'); }
  }
  busy = false; syncComposer();
};
let trayUrls = [];
function renderTray() {
  trayUrls.forEach(URL.revokeObjectURL); trayUrls = [];
  $('#tray').hidden = !tray.length;
  $('#tray').replaceChildren(...tray.map(p => {
    const src = URL.createObjectURL(new Blob([p.thumb], { type: p.type })); trayUrls.push(src);
    return h('div', {}, h('img', { src, alt: '待送出的照片' }),
      h('button.icon.small', { 'aria-label': '移除照片', onclick: () => { tray = tray.filter(x => x !== p); renderTray(); syncComposer(); } }, icon('x')));
  }));
}
function setBackfill(day) {
  backfill = day && day !== S.today() ? day : null;
  $('#backfill').hidden = !backfill;
  if (backfill) $('#backfill span').textContent = `補記 ${dayLabel(backfill)}`;
}
$('#backfill button').onclick = () => { setBackfill(null); renderChat(); };
function writeFor(day) { document.querySelectorAll('dialog[open]').forEach(d => d.close()); setBackfill(day); show('chat'); input.focus(); }

/* ---------- 記錄 ---------- */
let anchor, expanded = false;
const monthOf = k => k.slice(0, 7);
const monday = k => S.addDays(k, -((S.dateOf(k).getDay() + 6) % 7));

function renderLog(scroll = false) {
  const all = S.entries(), t = S.today();
  anchor ??= t;
  const d = S.dateOf(anchor), first = monthOf(anchor) + '-01';
  const start = monday(expanded ? first : anchor);
  let count = 7;
  if (expanded) { const last = new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate(); count = Math.ceil((((S.dateOf(first).getDay() + 6) % 7) + last) / 7) * 7; }
  const month = [...all.values()].filter(e => monthOf(e.day) === monthOf(anchor)).sort((a, b) => a.day < b.day ? 1 : -1);
  const move = n => {
    let k;
    if (expanded) { const x = new Date(d.getFullYear(), d.getMonth() + n, 1, 12); k = S.keyOf(x); if (monthOf(k) === monthOf(t)) k = t; }
    else k = S.addDays(anchor, 7 * n);
    anchor = k > t ? t : k; renderLog(true);
  };
  const lastShown = S.addDays(start, count - 1);

  $('#calendar').replaceChildren(
    h('div.month', {},
      h('h1', {}, h('button', { 'aria-expanded': String(expanded), 'aria-label': `${d.getFullYear()}年${d.getMonth() + 1}月，${expanded ? '收合成一週' : '展開整個月'}`, onclick: () => { expanded = !expanded; renderLog(); } },
        h('b', {}, `${d.getMonth() + 1}月`), String(d.getFullYear()), icon('down'))),
      h('span', {}, `${month.length} 篇`),
      iconBtn('left', expanded ? '上個月' : '上一週', () => move(-1)),
      iconBtn('right', expanded ? '下個月' : '下一週', () => move(1), { disabled: expanded ? monthOf(anchor) >= monthOf(t) : lastShown >= t })),
    h('div.grid' + (expanded ? '.full' : ''), {},
      [...'一二三四五六日'].map(w => h('i', {}, w)),
      Array.from({ length: count }, (_, i) => {
        const k = S.addDays(start, i), e = all.get(k);
        const cls = ['cell', e && 'has', k === t && 'today', k === anchor && 'sel', monthOf(k) !== monthOf(anchor) && 'out'].filter(Boolean).join('.');
        return h('button.' + cls, { disabled: k > t, 'aria-label': `${dayLabel(k)}${e ? '，有日記' : ''}`, 'aria-pressed': String(k === anchor), onclick: () => { anchor = k; renderLog(true); if (!e) offerWrite(k); } },
          e?.cover && pic(e.cover), h('span', {}, String(S.dateOf(k).getDate())));
      })));

  $('#cards').replaceChildren(...month.length ? month.map(card)
    : [h('div.empty', {}, h('p', {}, '這個月還沒有日記'), h('div.links', { style: 'justify-content:center' }, h('button.pill', { onclick: () => writeFor(anchor) }, anchor === t ? '寫今天' : '補記這天')))]);
  if (scroll) document.getElementById('c' + anchor)?.scrollIntoView({ block: 'start', behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
}
const offerWrite = k => toast(`${dayLabel(k)}沒有紀錄`, k === S.today() ? '寫一則' : '補記', () => writeFor(k));

function card(e) {
  const d = S.dateOf(e.day), n = Math.min(3, e.photos.length);
  return h('button.card', { id: 'c' + e.day, onclick: () => openDay(e.day) },
    h('header', {}, h('span.d', {}, h('b', {}, String(d.getDate())), `週${WEEK[d.getDay()]}`), e.title && h('h2', {}, e.title)),
    e.quote && h('p.quote', {}, e.quote),
    e.body && h('p.body', {}, e.body.replace(/\n{2,}/g, '\n')),
    n > 0 && h('div.collage.n' + n, {}, e.photos.slice(0, 3).map((p, i) => h('div', {}, pic(p), i === 2 && e.photos.length > 3 && h('em', {}, `+${e.photos.length - 3}`)))));
}

/* ---------- 單日日記 ---------- */
let dayKey;
function openDay(k) { dayKey = k; renderDay(); const d = $('#day'); if (!d.open) d.showModal(); d.scrollTop = 0; d.querySelectorAll('textarea').forEach(grow); }
$('#day').addEventListener('close', () => { if (tab === 'log') renderLog(); });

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
    h('div.bar', {}, iconBtn('left', '返回', () => dlg.close()), h('button.pill', { onclick: () => writeFor(e.day) }, e.day === S.today() ? '再寫一則' : '補記')),
    h('div.inner', {},
      h('p.date', {}, h('b', {}, String(d.getDate())), `${d.getFullYear()}年${d.getMonth() + 1}月　週${WEEK[d.getDay()]}`),
      title,
      (e.quote || e.list.some(m => m.text)) && h('button.quote.pick' + (e.quote ? '' : '.none'), { onclick: () => pickQuote(e) }, e.quote || '＋ 挑一句當摘句'),
      body,
      e.fresh.length > 0 && h('div.note', {}, `之後又傳了 ${e.fresh.length} 則訊息`, h('span', {}, h('button', { onclick: () => merge(true) }, '加進內文'), '　', h('button', { onclick: () => merge(false) }, '略過'))),
      e.all.length > 0 && h('div.album', {}, e.all.map(p => h('button' + (e.hidden.has(p) ? '.off' : ''), { 'aria-label': '看照片', onclick: () => view(p, e.list.find(m => m.photos.includes(p))) },
        pic(p), e.hidden.has(p) ? h('span', {}, '已隱藏') : p === e.cover && h('span', {}, '封面')))),
      h('div.links', {}, reset)));
  if (dlg.open) { grow(title); grow(body); dlg.scrollTop = top; }
}
function pickQuote(e) {
  const lines = [...new Set(e.list.flatMap(m => m.text.split(/\n+|(?<=[。！？!?])/)).map(s => s.trim()).filter(Boolean))];
  const set = quote => S.saveDay(e.day, { quote }).then(refresh).catch(fail);
  sheet(h('h2', {}, '挑一句'), ...lines.map(l => option(l, () => set(l))), e.quote && option('不要摘句', () => set(''), '.danger'));
}

/* ---------- 看照片 ---------- */
let viewing;
function view(id, m) {
  const e = S.entryOf(m.day), dlg = $('#viewer'), hid = e.hidden.has(id);
  viewing = id;
  const act = (label, patch) => h('button.pill', { onclick: () => S.saveDay(m.day, patch).then(() => { dlg.close(); refresh(); }).catch(fail) }, label);
  dlg.replaceChildren(
    h('div.bar', {}, iconBtn('x', '關閉', () => dlg.close())),
    pic(id, 'full', `${dayLabel(m.day)}的照片`),
    h('div.links', {},
      !hid && id !== e.cover && act('設為封面', { cover: id }),
      act(hid ? '顯示在日記' : '從日記隱藏', { hidden: hid ? [...e.hidden].filter(x => x !== id) : [...e.hidden, id] }),
      h('button.pill', { onclick: () => { dlg.close(); removePhoto(id, m); } }, '刪除')));
  if (!dlg.open) dlg.showModal();
}
$('#viewer').addEventListener('close', () => S.releaseFull(viewing));
async function removePhoto(id, m) {
  const photos = m.photos.filter(p => p !== id);
  if (!photos.length && !m.text) return removeMsg(m);
  try { await S.saveMsg({ ...m, photos }); refresh(); toast('已刪除照片', '復原', () => S.saveMsg(m).then(refresh, fail)); } catch (e) { fail(e); }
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
      const texts = [e.title, e.quote, e.body, ...e.list.map(m => m.text)].filter(Boolean);
      const joined = texts.join('\n').toLowerCase();
      if (words.every(w => joined.includes(w))) hits.push([e, texts.find(t => t.toLowerCase().includes(words[0]))]);
    }
    out.replaceChildren(...hits.length ? [h('p.date', {}, `${hits.length} 天`), ...hits.slice(0, 200).map(([e, t]) =>
      h('button.hit', { onclick: () => openDay(e.day) }, h('small', {}, `${dayLabel(e.day)}${e.title ? '　' + e.title : ''}`), ...snippet(t, words)))]
      : [h('p.empty', {}, '找不到相關的日記')]);
  };
  $('#search').replaceChildren(h('div.bar', {}, iconBtn('left', '返回', () => $('#search').close()), box), out);
  $('#search').showModal(); box.focus();
};
function snippet(text, words) {
  const at = Math.max(0, text.toLowerCase().indexOf(words[0]) - 20);
  const cut = (at ? '…' : '') + text.slice(at, at + 90) + (text.length > at + 90 ? '…' : '');
  const re = new RegExp(`(${words.map(w => w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|')})`, 'gi');
  return cut.split(re).map((s, i) => i % 2 ? h('mark', {}, s) : s);
}

/* ---------- 設定與備份 ---------- */
const BACKUP = 'shiri-last-backup';
$('#btn-settings').onclick = async () => {
  const dlg = $('#settings');
  const last = Number(localStorage.getItem(BACKUP));
  const info = h('p', {}, last ? `上次備份：${new Date(last).toLocaleDateString('zh-TW')}` : '還沒有備份過。');
  const make = h('button.pill.main', { onclick: async () => {
    make.disabled = true;
    try {
      const file = await S.exportBackup((i, n) => { make.textContent = `整理照片 ${i}/${n}`; });
      // 分享面板必須由點擊直接觸發，所以先準備好檔案，再讓使用者按一次
      const save = h('button.pill.main', { onclick: async () => {
        try {
          if (matchMedia('(pointer: coarse)').matches && navigator.canShare?.({ files: [file] })) await navigator.share({ files: [file] });
          else {
            const a = h('a', { href: URL.createObjectURL(file), download: file.name }); a.click();
            setTimeout(() => URL.revokeObjectURL(a.href), 60000);
          }
          localStorage.setItem(BACKUP, Date.now());
          info.textContent = '備份檔已交給你保存。';
        } catch (e) { if (e.name !== 'AbortError') fail(e); }
      } }, `儲存備份檔（${size(file.size)}）`);
      make.replaceWith(save);
    } catch (e) { fail(e); make.disabled = false; make.textContent = '建立備份'; }
  } }, '建立備份');
  const pick = h('input', { type: 'file', accept: '.zip,application/zip', hidden: true });
  const load = h('button.pill', { onclick: () => pick.click() }, '選擇備份檔');
  pick.onchange = async () => {
    const f = pick.files[0]; pick.value = '';
    if (!f) return;
    load.disabled = true; load.textContent = '匯入中…';
    try {
      const r = await S.importBackup(f, (i, n) => { load.textContent = `匯入照片 ${i}/${n}`; });
      refresh(); toast(r.msgs ? `已匯入 ${r.msgs} 則訊息、${r.photos} 張照片` : '沒有新的訊息需要匯入');
    } catch (e) { fail(e); }
    load.disabled = false; load.textContent = '選擇備份檔';
  };
  const usage = h('p', {}, '日記只存在這台裝置的這個瀏覽器裡，不會上傳。刪除主畫面的 app 或清除網站資料，日記會一起消失。');
  dlg.replaceChildren(
    h('div.bar', {}, iconBtn('left', '返回', () => dlg.close()), h('h1', {}, '設定'), h('span.icon', {})),
    h('div.inner', {},
      h('section.set', {}, h('h2', {}, '備份'), info, make),
      h('section.set', {}, h('h2', {}, '還原'), h('p', {}, '把備份檔合併進來，現有的日記不會被刪除。'), load, pick),
      h('section.set', {}, h('h2', {}, '資料存放'), usage),
      h('section.set', {}, h('h2', {}, '換日時間'), h('p', {}, '凌晨 4 點前寫的內容，算在前一天。'))));
  dlg.showModal();
  const est = await navigator.storage?.estimate?.().catch(() => null);
  if (est?.usage) usage.append(` 目前約用了 ${size(est.usage)}。`);
};
const size = n => n < 1e6 ? `${Math.max(1, Math.round(n / 1e3))} KB` : `${(n / 1e6).toFixed(1)} MB`;

/* ---------- 啟動 ---------- */
const vv = window.visualViewport;
function fit() {
  const kb = window.innerHeight - vv.height > 120;
  document.documentElement.style.setProperty('--vh', vv.height + 'px');
  document.documentElement.classList.toggle('keyboard', kb);
  $('#app').style.top = vv.offsetTop + 'px';
  if (tab === 'chat' && document.activeElement === input) $('#feed').scrollTop = $('#feed').scrollHeight;
}
if (vv) { vv.addEventListener('resize', fit); vv.addEventListener('scroll', () => { $('#app').style.top = vv.offsetTop + 'px'; }); fit(); }

let seen = S.today();
document.addEventListener('visibilitychange', () => {
  if (!document.hidden && seen !== S.today()) { if (anchor === seen) anchor = null; seen = S.today(); refresh(); }
});

try {
  await S.init();
  input.value = localStorage.getItem(DRAFT) || '';
  show('chat'); syncComposer();
} catch (e) {
  console.error(e);
  $('#feed').replaceChildren(h('div.hello', {}, h('h1', {}, '打不開日記'), h('p', {}, '瀏覽器不允許儲存資料。如果正在使用私密瀏覽，請改用一般視窗。')));
}
// 本機開發時不啟用離線快取，避免看到舊版；加上 ?sw 可以測試
if ('serviceWorker' in navigator && (location.hostname !== 'localhost' || location.search === '?sw')) navigator.serviceWorker.register('sw.js').catch(console.error);
