// 資料層：IndexedDB。文字全部載入記憶體，照片需要時才讀。
//
// msgs   { id, ts, day, text, photos:[photoId], song?, links?, created, upd }
//        song { id, name, artist, album, art, preview, url, cover:photoId|null }
//        links [{ url, title, desc, site, image:photoId|null, color, done, tries }]
// days   { day, title, quote, body, bodyAt, cover, hidden:[photoId], upd }
//        body 為 null 代表自動由訊息整理；bodyAt 是使用者改寫內文的時間
//        deco { photos:{ photoId:{x,y,w,r} }, slips:{ 歌曲或連結代號:{x,y,w,r} }, off:[ 拿掉的代號 ], stickers:[{k,id,x,y,w,r}] }：日記本裡拖曳過的位置，x、y 是中心點，都以頁寬為 1
// stickers { id, created }：貼紙盒，圖檔在 photos；fonts { id:'n'|'b', data }：使用者匯入的字體，不進備份
// photos { id, type, w, h, full:ArrayBuffer, thumb:ArrayBuffer }

let dayStart = 4; // 幾點換日，可以在設定裡改。每則訊息存檔時就記下屬於哪一天，改了只影響之後寫的
export const setDayStart = h => { dayStart = h; };

const DB_NAME = 'shiri-diary';
const STORES = ['msgs', 'days', 'photos', 'stickers', 'fonts'];
let db;

export const msgs = new Map();
export const days = new Map();
export const stickers = new Map();

/** 訊息用到的所有圖檔，包含歌曲封面和連結縮圖。 */
const filesOf = m => [...m.photos, m.song?.cover, ...(m.links || []).map(l => l.image)].filter(Boolean);

export const uid = () =>
  Date.now().toString(36) + '-' + [...crypto.getRandomValues(new Uint8Array(6))].map(b => b.toString(16).padStart(2, '0')).join('');

/* ---------- 日期 ---------- */
const pad = n => String(n).padStart(2, '0');
export const keyOf = d => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
export const dateOf = key => { const [y, m, d] = key.split('-').map(Number); return new Date(y, m - 1, d, 12); };
export function dayOfTs(ts) {
  const d = new Date(ts);
  if (d.getHours() < dayStart) d.setDate(d.getDate() - 1);
  return keyOf(d);
}
export const today = () => dayOfTs(Date.now());
export function addDays(key, n) { const d = dateOf(key); d.setDate(d.getDate() + n); return keyOf(d); }
/** 把「現在的時刻」放到指定的日子上，凌晨時段屬於前一天。 */
export function tsOnDay(key, now = new Date()) {
  const d = dateOf(key);
  if (now.getHours() < dayStart) d.setDate(d.getDate() + 1);
  d.setHours(now.getHours(), now.getMinutes(), now.getSeconds(), now.getMilliseconds());
  return d.getTime();
}

/* ---------- IndexedDB ---------- */
function open() {
  return new Promise((res, rej) => {
    const r = indexedDB.open(DB_NAME, 2);
    r.onupgradeneeded = () => {
      for (const s of STORES) if (!r.result.objectStoreNames.contains(s)) r.result.createObjectStore(s, { keyPath: s === 'days' ? 'day' : 'id' });
    };
    r.onsuccess = () => { r.result.onversionchange = () => r.result.close(); res(r.result); };
    r.onerror = () => rej(r.error);
  });
}
const req = r => new Promise((res, rej) => { r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); });
function write(fn) {
  return new Promise((res, rej) => {
    const t = db.transaction(STORES, 'readwrite');
    t.oncomplete = () => res();
    t.onabort = t.onerror = () => rej(t.error || new Error('寫入失敗'));
    fn(n => t.objectStore(n));
  });
}
const read = store => db.transaction(store).objectStore(store);

export async function init() {
  db = await open();
  await reload();
  // 清掉沒有人引用的圖檔（刪除訊息或貼紙後留下的）
  const used = new Set(allFiles());
  await write(s => { s('photos').getAllKeys().onsuccess = k => { for (const id of k.target.result) if (!used.has(id)) s('photos').delete(id); }; });
  await loadSizes();
}
const allFiles = () => [...[...msgs.values()].flatMap(filesOf), ...stickers.keys(), ...[...days.values()].flatMap(d => (d.deco?.stickers || []).map(x => x.id))];
async function reload() {
  msgs.clear(); days.clear(); stickers.clear();
  for (const x of await req(read('stickers').getAll())) stickers.set(x.id, x);
  for (const m of await req(read('msgs').getAll())) msgs.set(m.id, m);
  for (const d of await req(read('days').getAll())) days.set(d.day, d);
}

export async function saveMsg(m, newPhotos = []) {
  m.upd = Date.now();
  await write(s => {
    for (const p of newPhotos) s('photos').put(p);
    s('msgs').put(m);
  });
  for (const p of newPhotos) setSize(p);
  msgs.set(m.id, m);
}
export async function deleteMsg(id) {
  await write(s => s('msgs').delete(id));
  msgs.delete(id);
}
export async function addSticker(photo) {
  const x = { id: photo.id, created: Date.now() };
  await write(s => { s('photos').put(photo); s('stickers').put(x); });
  setSize(photo); stickers.set(x.id, x);
}
/** 只從貼紙盒拿掉；已經貼在日記裡的還會留著。 */
export async function dropSticker(id) { await write(s => s('stickers').delete(id)); stickers.delete(id); }
export const saveFonts = list => write(s => { s('fonts').clear(); for (const f of list) s('fonts').put(f); });
export const loadFonts = () => req(read('fonts').getAll());
export async function saveDay(day, patch) {
  const cur = days.get(day) || { day, title: '', quote: '', body: null, bodyAt: 0, cover: null, hidden: [] };
  const next = { ...cur, ...patch, upd: Date.now() };
  days.set(day, next); // 先更新記憶體，連續輸入時後一次存檔才不會蓋掉前一次
  await write(s => s('days').put(next));
}

/* ---------- 查詢 ---------- */
export const sorted = () => [...msgs.values()].sort((a, b) => a.ts - b.ts || a.created - b.created);

/** 所有日記，依日期分組。 */
export function entries() {
  const map = new Map();
  for (const m of sorted()) {
    if (!map.has(m.day)) map.set(m.day, []);
    map.get(m.day).push(m);
  }
  // 訊息刪光了，但有手寫內容的日子仍要保留
  for (const [k, d] of days) if (!map.has(k) && (d.title || d.quote || d.body)) map.set(k, []);
  return new Map([...map].map(([k, list]) => [k, entryOf(k, list)]));
}
export const autoBody = list => list.map(m => m.text).filter(Boolean).join('\n\n');
export function entryOf(key, list = sorted().filter(m => m.day === key)) {
  const d = days.get(key) || {};
  const all = list.flatMap(m => m.photos);
  const hidden = new Set(d.hidden || []);
  const shown = all.filter(p => !hidden.has(p));
  const cover = shown.includes(d.cover) ? d.cover : shown[0] || null;
  const custom = typeof d.body === 'string';
  return {
    day: key, list, title: d.title || '', quote: d.quote || '', custom,
    body: custom ? d.body : autoBody(list),
    fresh: custom ? list.filter(m => m.text && m.created > d.bodyAt) : [],
    all, hidden, cover, deco: d.deco || {},
    songs: list.filter(m => m.song).map(m => m.song),
    links: list.flatMap(m => m.links || []),
    photos: cover ? [cover, ...shown.filter(p => p !== cover)] : [],
  };
}

/* ---------- 照片 ---------- */
// 長寬比要在畫面排版前就知道，照片才能完整顯示又不跳動。只是快取，遺失會重建
const SIZES = 'shiri-ratios', ratios = new Map();
function setSize(p) { if (p.w && p.h) { ratios.set(p.id, +(p.w / p.h).toFixed(3)); clearTimeout(setSize.t); setSize.t = setTimeout(keepSizes, 300); } }
function keepSizes() { try { localStorage.setItem(SIZES, JSON.stringify([...ratios])); } catch {} }
export const ratio = id => ratios.get(id) || 1;
async function loadSizes() {
  try { for (const [k, v] of JSON.parse(localStorage.getItem(SIZES)) || []) ratios.set(k, v); } catch {}
  const used = new Set(allFiles());
  for (const k of ratios.keys()) if (!used.has(k)) ratios.delete(k);
  for (const id of used) if (!ratios.has(id)) { const p = await req(read('photos').get(id)); if (p) setSize(p); }
}

const urls = new Map(), ready = new Map();
/** 已經載入過的網址，可以立刻顯示，重畫時不會閃。 */
export const photoNow = (id, kind = 'thumb') => ready.get(kind + id);
export function photoUrl(id, kind = 'thumb') {
  const k = kind + id;
  if (!urls.has(k)) urls.set(k, req(read('photos').get(id)).then(p => {
    if (!p) throw new Error('找不到照片');
    const u = URL.createObjectURL(new Blob([p[kind]], { type: p.type }));
    ready.set(k, u);
    return u;
  }));
  return urls.get(k);
}
export function releaseFull(id) {
  const u = urls.get('full' + id);
  if (u) { urls.delete('full' + id); ready.delete('full' + id); u.then(x => setTimeout(() => URL.revokeObjectURL(x), 1000), () => {}); }
}
export async function makePhoto(file) {
  const src = URL.createObjectURL(file);
  try {
    const img = new Image();
    img.src = src;
    await img.decode();
    const shrink = async (max, q) => {
      const k = Math.min(1, max / Math.max(img.naturalWidth, img.naturalHeight));
      const c = document.createElement('canvas');
      c.width = Math.max(1, Math.round(img.naturalWidth * k));
      c.height = Math.max(1, Math.round(img.naturalHeight * k));
      const g = c.getContext('2d');
      g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height);
      g.drawImage(img, 0, 0, c.width, c.height);
      const blob = await new Promise(r => c.toBlob(r, 'image/jpeg', q));
      if (!blob) throw new Error('照片轉換失敗');
      return { buf: await blob.arrayBuffer(), w: c.width, h: c.height };
    };
    const full = await shrink(1800, 0.85);
    const thumb = await shrink(640, 0.8);
    return { id: uid(), type: 'image/jpeg', w: full.w, h: full.h, full: full.buf, thumb: thumb.buf };
  } finally { URL.revokeObjectURL(src); }
}

/* ---------- 歌曲（Apple 的公開搜尋） ---------- */
const songFrom = r => songOf({ id: r.trackId, name: r.trackName, artist: r.artistName, album: r.collectionName, art: (r.artworkUrl100 || '').replace('100x100bb', '400x400bb'), preview: r.previewUrl, url: r.trackViewUrl });
async function itunes(path, signal) {
  const r = await fetch(`https://itunes.apple.com/${path}&country=TW`, { signal, referrerPolicy: 'no-referrer' });
  if (!r.ok) throw new Error(r.status === 403 || r.status === 429 ? '搜尋太頻繁，請稍等一下' : '歌曲搜尋暫時不能用');
  return (await r.json()).results.map(songFrom).filter(Boolean);
}
// 不能加 media=music：在 iPhone 上 Apple 會把它轉去開 app，網頁就拿不到結果
export const searchSongs = (term, signal) => itunes(`search?entity=song&limit=30&term=${encodeURIComponent(term)}`, signal);
export const lookupSong = async id => (await itunes(`lookup?id=${encodeURIComponent(id)}`))[0];
export async function songCover(song) {
  const r = await fetch(song.art, { referrerPolicy: 'no-referrer' });
  if (!r.ok) throw new Error('封面下載失敗');
  return makePhoto(await r.blob());
}

/* ---------- 連結 ---------- */
/** 從文字裡取出網址。整行只有網址的行會拿掉，其他文字原樣保留。 */
export function findLinks(text) {
  const urls = [], alone = text.trim();
  // 單獨貼上的網址可以含中文；夾在句子裡的只取英數符號，才不會把後面的中文吃進去
  if (/^https?:\/\/\S+$/i.test(alone) && !/https?:/i.test(alone.slice(5)) && linkUrl(alone)) return { text: '', urls: [linkUrl(alone)] };
  const lines = text.split('\n').map(line => {
    let hit = false;
    const out = line.replace(/([ \t]*)(https?:\/\/[!#-;=?-~]+)([ \t]*)/gi, (all, a, raw, b) => {
      const tail = /[.,;:!?'\])}]*$/.exec(raw)[0], keep = tail.startsWith(')') && raw.includes('(') ? ')' : '';
      const url = linkUrl(raw.slice(0, raw.length - tail.length) + keep);
      if (!url) return all;
      hit = true; urls.push(url);
      return (tail.slice(keep.length)) + (a || b ? ' ' : '');
    });
    return hit ? out.replace(/\(\)|（）|「」|<>/g, '').replace(/ +(?=[，。！？、；：）」』),.!?])/g, '').trim() || null : line;
  });
  return { text: urls.length ? lines.filter(l => l !== null).join('\n').trim() : text, urls: [...new Set(urls)] };
}
function linkUrl(x) {
  try { const u = new URL(x); return /^https?:$/.test(u.protocol) && u.hostname.includes('.') && !u.username ? u.href : ''; } catch { return ''; }
}
export const newLink = url => ({ url, title: '', desc: '', site: '', image: null, color: '', done: false, tries: 0 });

const unesc = s => new DOMParser().parseFromString(s, 'text/html').documentElement.textContent.trim();
function readHead(s) {
  const og = {};
  for (const [tag] of s.matchAll(/<meta\s[^>]*>/gi)) {
    const k = /(?:property|name)=["']?([\w:]+)/i.exec(tag)?.[1].toLowerCase(), v = /content="([^"]*)"|content='([^']*)'/i.exec(tag);
    if (k && v) og[k] ??= unesc(v[1] ?? v[2]);
  }
  let title = og['og:title'] || og['twitter:title'] || unesc(/<title[^>]*>([^<]*)/i.exec(s)?.[1] || '');
  let desc = og['og:description'] || og.description || '', site = og['og:site_name'] || '', image = og['og:image'] || og['twitter:image'] || '';
  if (/^Google (Maps|地圖)$/.test(title)) {
    // Google 地圖的標題是通用的，店名要從預先載入的查詢裡拿
    const q = /\/maps\/preview\/place\?[^"]*?[?&;]q=([^&"]+)/.exec(s)?.[1];
    let full = ''; try { full = q ? decodeURIComponent(q.replace(/\+/g, ' ')) : ''; } catch {}
    const i = full.search(/[,，]/);
    title = i > 0 ? full.slice(0, i) : full; desc = i > 0 ? full.slice(i + 1).trim() : ''; site = 'Google 地圖';
    if (!(Number(/[?&]zoom=(\d+)/.exec(image)?.[1]) >= 12)) image = ''; // 找不到確切位置時給的是不相干的大範圍地圖
  }
  return { title: title.slice(0, 300), desc: desc.slice(0, 300), site: site.slice(0, 80), image };
}
/** 卡片底色：取縮圖的主要顏色，再調到文字看得清楚的深淺。 */
async function mainColor(photo) {
  const bmp = await createImageBitmap(new Blob([photo.thumb], { type: photo.type })), c = document.createElement('canvas');
  c.width = c.height = 16;
  const g = c.getContext('2d'); g.drawImage(bmp, 0, 0, 16, 16);
  const d = g.getImageData(0, 0, 16, 16).data; let R = 0, G = 0, B = 0, W = 0;
  for (let i = 0; i < d.length; i += 4) { const w = 8 + Math.max(d[i], d[i + 1], d[i + 2]) - Math.min(d[i], d[i + 1], d[i + 2]); R += d[i] * w; G += d[i + 1] * w; B += d[i + 2] * w; W += w; }
  const [r, gr, b] = [R, G, B].map(x => x / W / 255), hi = Math.max(r, gr, b), lo = Math.min(r, gr, b), l = (hi + lo) / 2, k = hi - lo;
  const s = k ? k / (1 - Math.abs(2 * l - 1)) : 0, light = l > .62 && k < .14, L = light ? .82 : Math.min(.42, Math.max(.28, l)), S = Math.min(.45, s);
  const x = (1 - Math.abs(2 * L - 1)) * S, m = L - x / 2;
  return '#' + [r, gr, b].map(v => Math.round((m + (k ? (v - lo) / k : 0) * x) * 255).toString(16).padStart(2, '0')).join('');
}
const looked = new Map(), found = new Map();
/** 已經讀好的連結，{ link, photo }。 */
export const linkReady = url => found.get(url);
/**
 * 讀取連結的標題和縮圖。瀏覽器不能直接讀別的網站，所以網址會經過 r.jina.ai，縮圖經過 wsrv.nl。
 * 失敗會丟出錯誤，下次呼叫會重試。
 */
export function lookLink(url) {
  if (!looked.has(url)) looked.set(url, (async () => {
    const ctl = new AbortController(), timer = setTimeout(() => ctl.abort(), 25000);
    try {
      const r = await fetch('https://r.jina.ai/' + url, { signal: ctl.signal, referrerPolicy: 'no-referrer', headers: { 'X-Return-Format': 'html', 'X-Locale': 'zh-TW', DNT: '1' } });
      if (!r.ok) throw new Error('連結讀取失敗 ' + r.status);
      // 邊收邊看，拿到需要的就停，不必下載整頁
      const rd = r.body.getReader(), td = new TextDecoder(); let s = '', n = 0;
      for (;;) {
        const { done, value } = await rd.read();
        if (done) break;
        n += value.length; s += td.decode(value, { stream: true });
        if (n > 1500000 || /<\/head>/i.test(s.slice(-value.length - 10)) || ['title', 'image', 'description'].every(k => s.includes('og:' + k + '"'))) { rd.cancel().catch(() => {}); break; }
      }
      const { image, ...info } = readHead(s);
      let photo = null, color = '';
      if (image) try {
        const src = new URL(image, url).href;
        const p = await fetch(`https://wsrv.nl/?url=${encodeURIComponent(src)}&w=240&h=240&fit=cover&output=jpg`, { signal: ctl.signal, referrerPolicy: 'no-referrer' });
        if (p.ok) { photo = await makePhoto(await p.blob()); color = await mainColor(photo); }
      } catch (e) { console.warn('連結縮圖讀取失敗', e); }
      const out = { link: { ...newLink(url), ...info, image: photo?.id || null, color, done: true }, photo };
      found.set(url, out);
      return out;
    } finally { clearTimeout(timer); }
  })().catch(e => { looked.delete(url); throw e; }));
  return looked.get(url);
}

/* ---------- 備份（標準 ZIP，不壓縮，電腦上可直接解開看） ---------- */
const CRC = new Uint32Array(256).map((_, n) => { for (let k = 0; k < 8; k++) n = n & 1 ? 0xedb88320 ^ (n >>> 1) : n >>> 1; return n; });
function crc32(u8) { let c = ~0; for (let i = 0; i < u8.length; i++) c = CRC[(c ^ u8[i]) & 255] ^ (c >>> 8); return ~c >>> 0; }

class Zip {
  parts = []; dir = []; pos = 0;
  add(name, data) {
    const u8 = typeof data === 'string' ? new TextEncoder().encode(data) : new Uint8Array(data);
    const nm = new TextEncoder().encode(name), crc = crc32(u8);
    const head = (sig, central) => {
      const v = new DataView(new ArrayBuffer(central ? 46 : 30));
      let o = 0; const w2 = x => { v.setUint16(o, x, true); o += 2; }, w4 = x => { v.setUint32(o, x, true); o += 4; };
      w4(sig); if (central) w2(20);
      w2(20); w2(0x0800); w2(0); w2(0); w2(0x21); w4(crc); w4(u8.length); w4(u8.length); w2(nm.length); w2(0);
      if (central) { w2(0); w2(0); w2(0); w4(0); w4(this.pos); }
      return v.buffer;
    };
    this.dir.push(head(0x02014b50, true), nm);
    const local = head(0x04034b50, false);
    // 包成 Blob 讓瀏覽器可以放到磁碟，不必全部佔用記憶體
    this.parts.push(new Blob([local, nm, u8]));
    this.pos += 30 + nm.length + u8.length;
  }
  finish() {
    const dir = new Blob(this.dir), v = new DataView(new ArrayBuffer(22)), n = this.dir.length / 2;
    if (n > 65535 || this.pos + dir.size > 0xffffffff) throw new Error('資料超過備份檔上限');
    v.setUint32(0, 0x06054b50, true); v.setUint16(8, n, true); v.setUint16(10, n, true);
    v.setUint32(12, dir.size, true); v.setUint32(16, this.pos, true);
    return new Blob([...this.parts, dir, v.buffer], { type: 'application/zip' });
  }
}

export async function exportBackup(onProgress = () => {}) {
  const zip = new Zip();
  const used = [...new Set(allFiles())];
  const meta = [];
  for (let i = 0; i < used.length; i++) {
    const p = await req(read('photos').get(used[i]));
    if (p) {
      meta.push({ id: p.id, type: p.type, w: p.w, h: p.h });
      if (p.type === 'image/png') zip.add(`photos/${p.id}.png`, p.full); // 貼紙
      else { zip.add(`photos/${p.id}.jpg`, p.full); zip.add(`thumbs/${p.id}.jpg`, p.thumb); }
    }
    onProgress(i + 1, used.length);
  }
  const text = [...entries().values()].sort((a, b) => a.day < b.day ? -1 : 1)
    .map(e => [`# ${e.day}${e.title ? ' ' + e.title : ''}`, e.quote && `> ${e.quote}`, e.body, ...e.songs.map(x => `♪ ${x.name}　${x.artist}`), ...e.links.map(x => `[${(x.title || x.url).replace(/[[\]]/g, '')}](${x.url})`), ...e.photos.map(p => `![](photos/${p}.jpg)`)].filter(Boolean).join('\n\n')).join('\n\n---\n\n');
  zip.add('日記.md', text);
  zip.add('data.json', JSON.stringify({ app: 'shiri', version: 1, exported: Date.now(), msgs: [...msgs.values()], days: [...days.values()], stickers: [...stickers.values()], photos: meta }));
  return new File([zip.finish()], `拾日備份-${keyOf(new Date())}.zip`, { type: 'application/zip' });
}

async function readZip(file) {
  const buf = async (a, b) => new DataView(await file.slice(a, b).arrayBuffer());
  const tailAt = Math.max(0, file.size - 65557), tail = await buf(tailAt, file.size);
  let e = tail.byteLength - 22;
  while (e >= 0 && tail.getUint32(e, true) !== 0x06054b50) e--;
  if (e < 0) throw new Error('這不是備份檔');
  const n = tail.getUint16(e + 10, true), size = tail.getUint32(e + 12, true), at = tail.getUint32(e + 16, true);
  const dir = await buf(at, at + size), files = new Map();
  for (let i = 0, o = 0; i < n; i++) {
    const nl = dir.getUint16(o + 28, true);
    const name = new TextDecoder().decode(new Uint8Array(dir.buffer, o + 46, nl));
    files.set(name, { method: dir.getUint16(o + 10, true), crc: dir.getUint32(o + 16, true), size: dir.getUint32(o + 20, true), at: dir.getUint32(o + 42, true) });
    o += 46 + nl + dir.getUint16(o + 30, true) + dir.getUint16(o + 32, true);
  }
  return async name => {
    const f = files.get(name);
    if (!f) return null;
    const h = await buf(f.at, f.at + 30), start = f.at + 30 + h.getUint16(26, true) + h.getUint16(28, true);
    let blob = file.slice(start, start + f.size);
    // 使用者若解開後重新壓縮，內容會是 deflate
    if (f.method === 8) blob = await new Response(blob.stream().pipeThrough(new DecompressionStream('deflate-raw'))).blob();
    const out = await blob.arrayBuffer();
    if (crc32(new Uint8Array(out)) !== f.crc) throw new Error('備份檔已損壞');
    return out;
  };
}

const isDay = x => typeof x === 'string' && /^\d{4}-\d\d-\d\d$/.test(x);
const isId = x => typeof x === 'string' && /^[\w-]{1,64}$/.test(x);
const str = x => typeof x === 'string' ? x : '';
const num = x => Number.isFinite(x) ? x : 0;
const ids = x => Array.isArray(x) ? x.filter(isId) : [];

// 網址只接受 Apple 的，避免動過手腳的備份檔塞進別的連結
const appleUrl = x => typeof x === 'string' && /^https:\/\/([\w-]+\.)*(apple\.com|mzstatic\.com)\//.test(x) ? x : '';
const songOf = x => x && isId(String(x.id)) && str(x.name) ? { id: String(x.id), name: x.name, artist: str(x.artist), album: str(x.album), art: appleUrl(x.art), preview: appleUrl(x.preview), url: appleUrl(x.url), cover: isId(x.cover) ? x.cover : null } : null;

const linkOf = x => x && linkUrl(str(x.url)) ? { ...newLink(linkUrl(x.url)), title: str(x.title), desc: str(x.desc), site: str(x.site), image: isId(x.image) ? x.image : null, color: /^#[0-9a-f]{6}$/.test(x.color) ? x.color : '', done: !!x.done, tries: num(x.tries) } : null;

const spot = x => x && [x.x, x.y, x.w, x.r].every(Number.isFinite) ? { x: x.x, y: x.y, w: Math.min(1.2, Math.max(.05, x.w)), r: x.r } : null;
function decoOf(x) {
  if (!x || typeof x !== 'object') return null;
  const spots = o => Object.fromEntries(Object.entries(o || {}).filter(([k, v]) => isId(k) && spot(v)).map(([k, v]) => [k, spot(v)]));
  return { photos: spots(x.photos), slips: spots(x.slips), off: ids(x.off), stickers: (Array.isArray(x.stickers) ? x.stickers : []).filter(s => isId(s?.k) && isId(s.id) && spot(s)).map(s => ({ k: s.k, id: s.id, ...spot(s) })) };
}

/** 合併匯入：不會刪除現有內容；同一筆資料保留較新的版本。 */
export async function importBackup(file, onProgress = () => {}) {
  const get = await readZip(file);
  const raw = await get('data.json');
  if (!raw) throw new Error('這不是拾日的備份檔');
  const data = JSON.parse(new TextDecoder().decode(raw));
  if (data.app !== 'shiri' || data.version !== 1) throw new Error('不支援這個備份檔的版本');

  const newMsgs = (data.msgs || []).filter(m => isId(m.id) && isDay(m.day) && Number.isFinite(m.ts) && !(msgs.get(m.id)?.upd >= m.upd))
    .map(m => ({ id: m.id, ts: m.ts, day: m.day, text: str(m.text), photos: ids(m.photos), ...(songOf(m.song) && { song: songOf(m.song) }), ...(Array.isArray(m.links) && { links: m.links.map(linkOf).filter(Boolean) }), created: num(m.created) || m.ts, upd: num(m.upd) }));
  const newDays = (data.days || []).filter(d => isDay(d.day) && !(days.get(d.day)?.upd >= d.upd))
    .map(d => ({ day: d.day, title: str(d.title), quote: str(d.quote), body: typeof d.body === 'string' ? d.body : null, bodyAt: num(d.bodyAt), cover: isId(d.cover) ? d.cover : null, hidden: ids(d.hidden), ...(decoOf(d.deco) && { deco: decoOf(d.deco) }), upd: num(d.upd) }));
  const newStickers = (Array.isArray(data.stickers) ? data.stickers : []).filter(x => isId(x?.id) && !stickers.has(x.id)).map(x => ({ id: x.id, created: num(x.created) }));

  const have = new Set(await req(read('photos').getAllKeys()));
  const need = new Set([...newMsgs.flatMap(filesOf), ...newStickers.map(x => x.id), ...newDays.flatMap(d => (d.deco?.stickers || []).map(x => x.id))]);
  const todo = (data.photos || []).filter(p => isId(p.id) && need.has(p.id) && !have.has(p.id));
  // 照片先寫入，訊息最後寫：中途失敗時不會留下缺照片的訊息
  for (let i = 0; i < todo.length; i++) {
    const { id, w, h } = todo[i];
    const png = todo[i].type === 'image/png', full = await get(`photos/${id}.${png ? 'png' : 'jpg'}`);
    if (!full) throw new Error('備份檔缺少照片');
    const thumb = await get(`thumbs/${id}.jpg`) || full;
    await write(s => s('photos').put({ id, type: png ? 'image/png' : 'image/jpeg', w: num(w), h: num(h), full, thumb }));
    onProgress(i + 1, todo.length);
  }
  await write(s => {
    for (const m of newMsgs) s('msgs').put(m);
    for (const d of newDays) s('days').put(d);
    for (const x of newStickers) s('stickers').put(x);
  });
  await reload();
  await loadSizes();
  return { msgs: newMsgs.length, photos: todo.length };
}
