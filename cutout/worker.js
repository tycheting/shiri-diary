// 自動去背：在手機上執行 U²-Netp 模型找出照片的主角，照片不會離開裝置。
// ort.mjs、ort.wasm 是 onnxruntime-web 1.31.1（MIT）；u2netp.onnx 來自 U-2-Net（Apache-2.0）。
import * as ort from './ort.mjs';

const FILES = [['ort.wasm', 14848852], ['u2netp.onnx', 4574861]], N = 320;
async function load() {
  const got = [0, 0], all = FILES[0][1] + FILES[1][1];
  const [wasm, model] = await Promise.all(FILES.map(async ([name, total], i) => {
    const r = await fetch(new URL(name, import.meta.url));
    if (!r.ok) throw new Error('下載失敗');
    const out = new Uint8Array(total), reader = r.body.getReader(); let at = 0;
    for (;;) { const { done, value } = await reader.read(); if (done) break; out.set(value, at); got[i] = at += value.length; postMessage({ progress: (got[0] + got[1]) / all }); }
    if (at !== total) throw new Error('下載不完整');
    return out;
  }));
  ort.env.wasm.numThreads = 1; ort.env.wasm.wasmBinary = wasm.buffer;
  return ort.InferenceSession.create(model, { executionProviders: ['wasm'] });
}
let session;

/** 邊長 2r+1 的平均，越界的地方只算有的格子。 */
function blur(src, w, h, r) {
  const mid = new Float32Array(w * h), out = new Float32Array(w * h);
  for (let y = 0; y < h; y++) {
    let sum = 0, n = 0; const o = y * w;
    for (let x = 0; x < Math.min(r, w); x++) { sum += src[o + x]; n++; }
    for (let x = 0; x < w; x++) { if (x + r < w) { sum += src[o + x + r]; n++; } if (x - r - 1 >= 0) { sum -= src[o + x - r - 1]; n--; } mid[o + x] = sum / n; }
  }
  for (let x = 0; x < w; x++) {
    let sum = 0, n = 0;
    for (let y = 0; y < Math.min(r, h); y++) { sum += mid[y * w + x]; n++; }
    for (let y = 0; y < h; y++) { if (y + r < h) { sum += mid[(y + r) * w + x]; n++; } if (y - r - 1 >= 0) { sum -= mid[(y - r - 1) * w + x]; n--; } out[y * w + x] = sum / n; }
  }
  return out;
}
/** 把模糊的遮罩貼齊照片裡的邊緣（guided filter）。 */
function hug(mask, gray, w, h, r, eps) {
  const mul = (a, b) => a.map((v, i) => v * b[i]), mI = blur(gray, w, h, r), mP = blur(mask, w, h, r), II = blur(mul(gray, gray), w, h, r), IP = blur(mul(gray, mask), w, h, r);
  const a = new Float32Array(w * h), b = new Float32Array(w * h);
  for (let i = 0; i < a.length; i++) { a[i] = (IP[i] - mI[i] * mP[i]) / (II[i] - mI[i] * mI[i] + eps); b[i] = mP[i] - a[i] * mI[i]; }
  const A = blur(a, w, h, r), B = blur(b, w, h, r);
  return gray.map((v, i) => A[i] * v + B[i]);
}
/** 只留夠大的區塊，去掉零星的小點；主角裡面的小洞補起來。 */
function tidy(m, w, h) {
  const seen = new Uint8Array(w * h), stack = [];
  const walk = (start, on) => {
    const list = [start]; seen[start] = 1; stack.push(start); let edge = false;
    while (stack.length) {
      const i = stack.pop(), x = i % w, y = i / w | 0;
      if (!x || !y || x === w - 1 || y === h - 1) edge = true;
      for (const j of [x && i - 1, x < w - 1 && i + 1, y && i - w, y < h - 1 && i + w]) if (j !== false && j >= 0 && !seen[j] && (m[j] > .5) === on && (j !== 0 || i === 1 || i === w)) { seen[j] = 1; stack.push(j); list.push(j); }
    }
    return { list, edge };
  };
  const parts = [], holes = [];
  for (let i = 0; i < m.length; i++) if (!seen[i]) (m[i] > .5 ? parts : holes).push(walk(i, m[i] > .5));
  const big = Math.max(0, ...parts.map(p => p.list.length));
  for (const p of parts) if (p.list.length < big * .12) for (const i of p.list) m[i] = 0;
  for (const p of holes) if (!p.edge && p.list.length < big * .02) for (const i of p.list) m[i] = 1;
  return big / m.length;
}
async function cut(bitmap) {
  const c = new OffscreenCanvas(N, N), g = c.getContext('2d', { willReadFrequently: true });
  g.imageSmoothingQuality = 'high'; g.fillStyle = '#fff'; g.fillRect(0, 0, N, N); g.drawImage(bitmap, 0, 0, N, N);
  const d = g.getImageData(0, 0, N, N).data, x = new Float32Array(3 * N * N); let top = 1;
  for (let i = 0; i < d.length; i += 4) top = Math.max(top, d[i], d[i + 1], d[i + 2]);
  for (let i = 0; i < N * N; i++) { x[i] = (d[i * 4] / top - .485) / .229; x[i + N * N] = (d[i * 4 + 1] / top - .456) / .224; x[i + 2 * N * N] = (d[i * 4 + 2] / top - .406) / .225; }
  const s = await session, out = await s.run({ [s.inputNames[0]]: new ort.Tensor('float32', x, [1, 3, N, N]) }), p = out[s.outputNames[0]].data;
  let lo = 1, hi = 0; for (const v of p) { if (v < lo) lo = v; if (v > hi) hi = v; }
  const peak = hi; // 沒有明顯主角的照片，最高分也不高

  // 在中等大小上修邊，再放大成原圖的遮罩
  const k = Math.min(1, 720 / Math.max(bitmap.width, bitmap.height)), w = Math.max(1, Math.round(bitmap.width * k)), h = Math.max(1, Math.round(bitmap.height * k));
  const small = new OffscreenCanvas(w, h), q = small.getContext('2d', { willReadFrequently: true }); q.imageSmoothingQuality = 'high'; q.drawImage(bitmap, 0, 0, w, h);
  const px = q.getImageData(0, 0, w, h), gray = new Float32Array(w * h), mask = new Float32Array(w * h);
  for (let i = 0; i < gray.length; i++) gray[i] = (px.data[i * 4] * .3 + px.data[i * 4 + 1] * .59 + px.data[i * 4 + 2] * .11) / 255;
  for (let y = 0; y < h; y++) for (let xx = 0; xx < w; xx++) {
    const u = Math.min(N - 1.001, Math.max(0, (xx + .5) * N / w - .5)), v = Math.min(N - 1.001, Math.max(0, (y + .5) * N / h - .5)), i = u | 0, j = v | 0, a = u - i, b = v - j, o = j * N + i;
    mask[y * w + xx] = ((p[o] * (1 - a) + p[o + 1] * a) * (1 - b) + (p[o + N] * (1 - a) + p[o + N + 1] * a) * b - lo) / (hi - lo || 1);
  }
  const fine = hug(mask, gray, w, h, Math.max(2, Math.round(Math.max(w, h) / 110)), 2e-4), share = tidy(fine, w, h);
  for (let i = 0; i < fine.length; i++) { const t = Math.min(1, Math.max(0, (fine[i] - .38) / .3)); px.data[i * 4 + 3] = t * t * (3 - 2 * t) * 255; }
  q.putImageData(px, 0, 0);
  const full = new OffscreenCanvas(bitmap.width, bitmap.height), f = full.getContext('2d'); f.imageSmoothingQuality = 'high';
  f.drawImage(small, 0, 0, full.width, full.height); f.globalCompositeOperation = 'source-in'; f.drawImage(bitmap, 0, 0);
  return { bitmap: full.transferToImageBitmap(), found: peak > .3 && share > .01 };
}
onmessage = async e => {
  try {
    session ??= load(); session.catch(() => { session = null; });
    await session; postMessage({ ready: true });
    const r = await cut(e.data); postMessage(r, [r.bitmap]);
  } catch (err) { postMessage({ error: String(err?.message || err) }); }
};
