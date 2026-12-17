// دفتر المولد — تصوير العداد وقراءة الرقم من الصورة (Tesseract.js يعمل داخل الجوال).
'use strict';

const OCR_LIB = 'https://cdn.jsdelivr.net/npm/tesseract.js@5.1.1/dist/tesseract.min.js';
let ocrWorker = null, ocrLoading = null;

function startCamera() {
  const body = openSheet('صورة العداد', `
    <button class="btn primary block" id="srcCam" style="padding:16px"><svg><use href="#i-camera"/></svg>التقط صورة الآن</button>
    <button class="btn block mt" id="srcLib" style="padding:16px"><svg><use href="#i-image"/></svg>اختيار من الصور</button>
    <p class="muted" style="text-align:center;margin-bottom:0">صوّر العداد من قريب وخلي الأرقام واضحة</p>`);
  // لازم الضغط يفتح الملف مباشرة (قيود سفاري)
  $('#srcCam', body).onclick = () => $('#camInput').click();
  $('#srcLib', body).onclick = () => $('#pickInput').click();
}
$('#camInput').addEventListener('change', onPhoto);
$('#pickInput').addEventListener('change', onPhoto);

async function onPhoto(e) {
  const f = e.target.files[0]; e.target.value = ''; if (!f) return;
  try {
    const img = await loadImage(f);
    const canvas = fitCanvas(img, 1600);
    const blob = await new Promise(ok => canvas.toBlob(ok, 'image/jpeg', 0.82));
    cropSheet(canvas, blob);
  } catch (err) { toast('تعذّر فتح الصورة'); }
}

function loadImage(file) {
  return new Promise((ok, no) => {
    const img = new Image();
    img.onload = () => ok(img); img.onerror = no;
    img.src = URL.createObjectURL(file);
  });
}
function fitCanvas(img, max) {
  const iw = img.naturalWidth || img.width, ih = img.naturalHeight || img.height, s = Math.min(1, max / Math.max(iw, ih));
  const c = document.createElement('canvas'); c.width = Math.round(iw * s); c.height = Math.round(ih * s);
  c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
  return c;
}

// ---------------------------------------------------------------- تحديد مكان الأرقام
let lastBox = { x: 0.12, y: 0.36, w: 0.76, h: 0.2 };

function cropSheet(canvas, blob) {
  const url = URL.createObjectURL(blob);
  const body = openSheet('حدّد الأرقام', `
    <div class="crop" id="crop"><img src="${url}"><div class="box" id="box"></div>
      <div class="h" data-c="tl"></div><div class="h" data-c="tr"></div><div class="h" data-c="bl"></div><div class="h" data-c="br"></div>
      <div class="tip">حرّك الإطار بحيث يغطي أرقام العداد فقط</div></div>
    <div id="ocrArea"><div class="progress"><i id="bar"></i></div><div class="ocr-status" id="ost"></div></div>
    <div class="row-btns mt"><button class="btn primary" id="go"><svg><use href="#i-gauge"/></svg>اقرأ الرقم</button>
      <button class="btn" id="manual">اكتبه بإيدي</button></div>
    <button class="link mt" id="other" style="display:block;margin:14px auto 0">اختيار صورة من الألبوم</button>`);
  const crop = $('#crop', body), boxEl = $('#box', body), hs = body.querySelectorAll('.h');
  const box = Object.assign({}, lastBox);
  const W = canvas.width, H = canvas.height;
  const geo = () => {
    const cw = crop.clientWidth, ch = crop.clientHeight, s = Math.min(cw / W, ch / H);
    return { s, ox: (cw - W * s) / 2, oy: (ch - H * s) / 2, dw: W * s, dh: H * s };
  };
  const draw = () => {
    const g = geo(), x = g.ox + box.x * g.dw, y = g.oy + box.y * g.dh, w = box.w * g.dw, h = box.h * g.dh;
    Object.assign(boxEl.style, { left: x + 'px', top: y + 'px', width: w + 'px', height: h + 'px' });
    const pos = { tl: [x, y], tr: [x + w, y], bl: [x, y + h], br: [x + w, y + h] };
    hs.forEach(el => { const p = pos[el.dataset.c]; el.style.left = p[0] + 'px'; el.style.top = p[1] + 'px'; });
  };
  requestAnimationFrame(draw);
  let drag = null;
  crop.addEventListener('pointerdown', e => {
    const t = e.target.closest('.h, .box'); if (!t) return;
    e.preventDefault(); crop.setPointerCapture(e.pointerId);
    drag = { c: t.dataset.c || 'move', x: e.clientX, y: e.clientY, b: Object.assign({}, box) };
  });
  crop.addEventListener('pointermove', e => {
    if (!drag) return;
    const g = geo(), dx = (e.clientX - drag.x) / g.dw, dy = (e.clientY - drag.y) / g.dh, b = drag.b, m = 0.04;
    let { x, y, w, h } = b;
    if (drag.c === 'move') { x = Math.min(1 - w, Math.max(0, x + dx)); y = Math.min(1 - h, Math.max(0, y + dy)); }
    else {
      // اللمسة على الشاشة: الزوايا حسب مكانها الفعلي (بغض النظر عن اتجاه اللغة)
      if (drag.c[1] === 'l') { const nx = Math.min(x + w - m, Math.max(0, x + dx)); w += x - nx; x = nx; }
      else w = Math.min(1 - x, Math.max(m, w + dx));
      if (drag.c[0] === 't') { const ny = Math.min(y + h - m, Math.max(0, y + dy)); h += y - ny; y = ny; }
      else h = Math.min(1 - y, Math.max(m, h + dy));
    }
    Object.assign(box, { x, y, w, h }); draw();
  });
  const end = () => { drag = null; };
  crop.addEventListener('pointerup', end); crop.addEventListener('pointercancel', end);

  const go = $('#go', body);
  go.onclick = async () => {
    lastBox = Object.assign({}, box);
    go.disabled = true;
    try {
      const sx = Math.round(box.x * W), sy = Math.round(box.y * H), sw = Math.max(8, Math.round(box.w * W)), sh = Math.max(8, Math.round(box.h * H));
      const cands = await readMeter(canvas, sx, sy, sw, sh, (p, msg) => { $('#bar', body).style.width = Math.round(p * 100) + '%'; $('#ost', body).textContent = msg; });
      readingSheet({ value: cands.length ? cands[0].value : '', candidates: cands, photo: blob, photoUrl: url });
      if (!cands.length) toast('ما قدرت أقرأ الرقم، اكتبه بإيدك');
    } catch (err) {
      console.error(err);
      $('#ost', body).textContent = navigator.onLine ? 'صار خطأ بقارئ الأرقام. اكتب الرقم بإيدك.' : 'قارئ الأرقام بحتاج إنترنت أول مرة فقط لتحميله. اكتب الرقم بإيدك هالمرة.';
      go.disabled = false;
    }
  };
  $('#manual', body).onclick = () => readingSheet({ photo: blob, photoUrl: url });
  $('#other', body).onclick = () => $('#pickInput').click();
}

// ---------------------------------------------------------------- القراءة
function loadScript(src) {
  return new Promise((ok, no) => { const s = document.createElement('script'); s.src = src; s.onload = ok; s.onerror = no; document.head.appendChild(s); });
}

async function getWorker(progress) {
  if (ocrWorker) return ocrWorker;
  if (!ocrLoading) ocrLoading = (async () => {
    progress(0.05, 'تحميل قارئ الأرقام (أول مرة فقط)…');
    if (!window.Tesseract) await loadScript(OCR_LIB);
    const w = await Tesseract.createWorker('eng', 1, {
      logger: m => { if (m.status && m.progress != null && /load|init/.test(m.status)) progress(0.05 + m.progress * 0.3, 'تجهيز قارئ الأرقام…'); },
    });
    await w.setParameters({ tessedit_char_whitelist: '0123456789.', tessedit_pageseg_mode: '7' });
    return w;
  })();
  try { ocrWorker = await ocrLoading; } catch (e) { ocrLoading = null; throw e; }
  return ocrWorker;
}

/** يرجع الأرقام المرشّحة مرتّبة. */
async function readMeter(src, sx, sy, sw, sh, progress) {
  const worker = await getWorker(progress);
  const variants = makeVariants(src, sx, sy, sw, sh);
  const found = {};
  for (let i = 0; i < variants.length; i++) {
    progress(0.38 + 0.6 * i / variants.length, 'جاري قراءة الرقم… ' + (i + 1) + '/' + variants.length);
    const { data } = await worker.recognize(variants[i]);
    for (const t of extractNumbers(data.text)) {
      if (!found[t]) found[t] = { text: t, value: parseFloat(t), hits: 0, why: '' };
      found[t].hits++;
    }
  }
  progress(1, '');
  return rankCandidates(Object.values(found), C.last ? C.last.value : 0, C.expected);
}

function rankCandidates(list, last, expected) {
  const plausible = v => v >= last && v - last <= Math.max(500, (expected - last) * 5);
  // العدادات الميكانيكية: آخر خانة عشرية وأحياناً بتنقرأ بدون فاصلة
  for (const c of list.slice()) {
    if (c.text.includes('.') || c.text.length < 4) continue;
    const t = Math.round(c.value) / 10;
    if (!list.some(x => x.value === t)) list.push({ text: String(t), value: t, hits: c.hits, why: 'آخر خانة عشرية', tenth: true });
  }
  for (const c of list) {
    const digits = (c.text.match(/\d/g) || []).length;
    c.score = c.hits * 2 + Math.min(digits, 7) * 0.6 - (digits < 3 ? 4 : 0) - (c.tenth ? 1 : 0);
    if (last > 0) {
      c.plausible = plausible(c.value);
      if (c.plausible) { c.score += 10; if (expected > last) c.score += Math.max(0, 4 - Math.abs(c.value - expected) / Math.max(1, expected - last) * 2); }
      else if (c.value < last) c.score -= 3;
    }
  }
  return list.filter(c => c.value > 0).sort((a, b) => b.score - a.score || b.text.length - a.text.length).slice(0, 6);
}

function extractNumbers(text) {
  const map = { O: '0', o: '0', D: '0', Q: '0', I: '1', l: '1', '|': '1', i: '1', '!': '1', Z: '2', z: '2', S: '5', s: '5', $: '5', B: '8', G: '6', b: '6', g: '9', q: '9', T: '7', A: '4' };
  const out = [];
  for (const raw of text.split('\n')) {
    const s = raw.replace(/[٠-٩]/g, c => '٠١٢٣٤٥٦٧٨٩'.indexOf(c)).replace(/./g, c => map[c] || c);
    for (const m of s.match(/\d[\d .,']*\d|\d/g) || []) {
      let v = m.replace(/[ ']/g, '').replace(/,(?=\d{3}(\D|$))/g, '').replace(/,/g, '.');
      const dot = v.indexOf('.');
      if (dot >= 0) v = v.slice(0, dot + 1) + v.slice(dot + 1).replace(/\./g, '');
      v = v.replace(/^\.+|\.+$/g, '');
      if (v && !out.includes(v)) out.push(v);
      for (const part of m.split(' ')) { const p = part.replace(/,/g, '.').replace(/^\.+|\.+$/g, ''); if (p.length >= 3 && /^\d+(\.\d+)?$/.test(p) && !out.includes(p)) out.push(p); }
    }
  }
  return out;
}

// ---------------------------------------------------------------- معالجة الصورة
/** نسخ من الجزء المحدد: رمادي، أبيض/أسود، وتسميك الخطوط لعدادات الأرقام المقطّعة. */
function makeVariants(src, sx, sy, sw, sh) {
  const targetH = 110, s = Math.min(targetH / sh, 1500 / sw, 4);
  const w = Math.max(8, Math.round(sw * s)), h = Math.max(8, Math.round(sh * s));
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  const ctx = c.getContext('2d', { willReadFrequently: true });
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(src, sx, sy, sw, sh, 0, 0, w, h);
  const px = ctx.getImageData(0, 0, w, h).data;
  let g = new Uint8ClampedArray(w * h);
  for (let i = 0, j = 0; i < g.length; i++, j += 4) g[i] = (px[j] * 77 + px[j + 1] * 150 + px[j + 2] * 29) >> 8;
  g = stretch(g);
  const thr = otsu(g);
  let dark = 0; for (const v of g) if (v <= thr) dark++;
  const lightText = dark / g.length > 0.5;            // الخلفية غامقة => الأرقام فاتحة
  const normal = lightText ? g.map(v => 255 - v) : g;
  const t2 = lightText ? 255 - thr : thr;
  const bin = normal.map(v => v <= t2 ? 0 : 255);
  const list = [normal, bin, thicken(bin, w, h, 1), thicken(bin, w, h, Math.max(2, Math.round(h / 40)))];
  return list.map(a => toCanvas(a, w, h));
}

function toCanvas(a, w, h) {
  const padX = 24, padY = 18;
  const c = document.createElement('canvas'); c.width = w + padX * 2; c.height = h + padY * 2;
  const ctx = c.getContext('2d'); ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, c.width, c.height);
  const id = ctx.createImageData(w, h);
  for (let i = 0, j = 0; i < a.length; i++, j += 4) { id.data[j] = id.data[j + 1] = id.data[j + 2] = a[i]; id.data[j + 3] = 255; }
  ctx.putImageData(id, padX, padY);
  return c;
}

function stretch(g) {
  const hist = new Array(256).fill(0); for (const v of g) hist[v]++;
  const cut = g.length / 100; let lo = 0, hi = 255, acc = 0;
  for (let i = 0; i < 256; i++) { acc += hist[i]; if (acc > cut) { lo = i; break; } }
  acc = 0; for (let i = 255; i >= 0; i--) { acc += hist[i]; if (acc > cut) { hi = i; break; } }
  if (hi - lo < 10) return g;
  return g.map(v => (v - lo) * 255 / (hi - lo));
}

function otsu(g) {
  const hist = new Array(256).fill(0); for (const v of g) hist[v]++;
  let sum = 0; for (let i = 0; i < 256; i++) sum += i * hist[i];
  let sumB = 0, wB = 0, best = -1, t = 128;
  for (let i = 0; i < 256; i++) {
    wB += hist[i]; if (!wB) continue;
    const wF = g.length - wB; if (!wF) break;
    sumB += i * hist[i];
    const d = sumB / wB - (sum - sumB) / wF, between = wB * wF * d * d;
    if (between > best) { best = between; t = i; }
  }
  return t;
}

/** تسميك الخطوط الغامقة (يسد الفراغات بين مقاطع أرقام الشاشات الرقمية). */
function thicken(g, w, h, r) {
  const tmp = new Uint8ClampedArray(g.length), res = new Uint8ClampedArray(g.length);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    let m = 255; for (let k = Math.max(0, x - r); k <= Math.min(w - 1, x + r); k++) if (g[y * w + k] < m) m = g[y * w + k];
    tmp[y * w + x] = m;
  }
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    let m = 255; for (let k = Math.max(0, y - r); k <= Math.min(h - 1, y + r); k++) if (tmp[k * w + x] < m) m = tmp[k * w + x];
    res[y * w + x] = m;
  }
  return res;
}
