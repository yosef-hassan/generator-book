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
      <div class="tip">خلّي الإطار على الرقم الكبير بس (مش كل العداد)</div></div>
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
  const found = {};
  // أولاً: قارئ الشاشات الرقمية (سريع وما بيحتاج إنترنت)
  let seg = null;
  try { seg = sevenSeg(src, sx, sy, sw, sh); } catch (e) { console.error(e); }
  if (seg && seg.digits >= 4) {
    const t = seg.text.replace(/^0+(?=\d)/, '');
    found[t] = { text: t, value: parseFloat(t), hits: seg.bad === 0 ? 5 : 2, why: seg.bad === 0 ? 'شاشة رقمية' : '' };
  }
  let worker;
  try { worker = await getWorker(progress); }
  catch (e) { if (Object.keys(found).length) return rankCandidates(Object.values(found), C.last ? C.last.value : 0, C.expected); throw e; }
  const variants = makeVariants(src, sx, sy, sw, sh);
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

// ---------------------------------------------------------------- قارئ أرقام الشاشات (7 مقاطع)
// يلاقي مقاطع الأرقام بالصورة، يجمّعها لأرقام، ويفحص أي مقاطع من السبعة شغّالة.
const SEG_DIGITS = { abcdef: '0', bc: '1', abdeg: '2', abcdg: '3', bcfg: '4', acdfg: '5', acdefg: '6', cdefg: '6', abc: '7', abcf: '7', abcdefg: '8', abcdfg: '9', abcfg: '9' };

function sevenSeg(src, sx, sy, sw, sh) {
  const s = Math.min(360 / sh, 1800 / sw, 6);
  const w = Math.max(16, Math.round(sw * s)), h = Math.max(16, Math.round(sh * s));
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  const ctx = c.getContext('2d', { willReadFrequently: true });
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(src, sx, sy, sw, sh, 0, 0, w, h);
  const px = ctx.getImageData(0, 0, w, h).data;
  const g = new Float32Array(w * h);
  for (let i = 0, j = 0; i < g.length; i++, j += 4) g[i] = px[j] * .3 + px[j + 1] * .59 + px[j + 2] * .11;
  const results = [];
  for (const dark of [true, false]) {           // أرقام غامقة على خلفية فاتحة (الأشيع) أو العكس
    const ink = adaptiveInk(g, w, h, dark);
    const r = decodeSegments(ink, w, h);
    if (r) results.push(r);
  }
  results.sort((a, b) => a.bad - b.bad || b.digits - a.digits);
  return results[0] || null;
}

/** حبر = أغمق (أو أفتح) من متوسط ما حوله بفرق واضح — بيتحمّل الإضاءة غير المتساوية. */
function adaptiveInk(g, w, h, dark) {
  const I = new Float64Array((w + 1) * (h + 1));
  for (let y = 0; y < h; y++) { let row = 0; for (let x = 0; x < w; x++) { row += g[y * w + x]; I[(y + 1) * (w + 1) + x + 1] = I[y * (w + 1) + x + 1] + row; } }
  let mn = 255, mx = 0; for (const v of g) { if (v < mn) mn = v; if (v > mx) mx = v; }
  const C = Math.max(6, (mx - mn) * 0.1), r = Math.max(6, Math.round(h / 5));
  const out = new Uint8Array(w * h);
  for (let y = 0; y < h; y++) {
    const y0 = Math.max(0, y - r), y1 = Math.min(h, y + r + 1);
    for (let x = 0; x < w; x++) {
      const x0 = Math.max(0, x - r), x1 = Math.min(w, x + r + 1);
      const mean = (I[y1 * (w + 1) + x1] - I[y0 * (w + 1) + x1] - I[y1 * (w + 1) + x0] + I[y0 * (w + 1) + x0]) / ((x1 - x0) * (y1 - y0));
      const v = g[y * w + x];
      out[y * w + x] = dark ? (v < mean - C ? 1 : 0) : (v > mean + C ? 1 : 0);
    }
  }
  return out;
}

function components(ink, w, h) {
  const lab = new Int32Array(w * h), comps = [], stack = [];
  for (let i = 0; i < ink.length; i++) {
    if (!ink[i] || lab[i]) continue;
    const id = comps.length + 1, cm = { x0: w, y0: h, x1: 0, y1: 0, n: 0 };
    lab[i] = id; stack.push(i);
    while (stack.length) {
      const p = stack.pop(), x = p % w, y = (p - x) / w;
      cm.n++; if (x < cm.x0) cm.x0 = x; if (x > cm.x1) cm.x1 = x; if (y < cm.y0) cm.y0 = y; if (y > cm.y1) cm.y1 = y;
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
        const xx = x + dx, yy = y + dy; if (xx < 0 || yy < 0 || xx >= w || yy >= h) continue;
        const q = yy * w + xx; if (ink[q] && !lab[q]) { lab[q] = id; stack.push(q); }
      }
    }
    comps.push(cm);
  }
  return comps;
}

function decodeSegments(ink, w, h) {
  const minN = Math.max(8, (h / 40) * (h / 40));
  // نتجاهل الأشياء اللي لامسة حافة الإطار (غالباً إطار الشاشة نفسه)
  const allComps = components(ink, w, h);
  let comps = allComps.filter(c => c.n >= minN && !(c.x1 - c.x0 > w * 0.6) && !(c.y1 - c.y0 > h * 0.95));
  if (!comps.length) return null;
  // تجميع المقاطع المتراكبة أفقياً والقريبة عمودياً في أرقام
  // سماكة الخط: الفراغ بين مقاطع نفس الرقم صغير بالنسبة إلها
  const thick = comps.map(c => Math.min(c.x1 - c.x0, c.y1 - c.y0) + 1).sort((a, b) => a - b)[comps.length >> 1];
  const maxGap = Math.max(3, thick * 1.5);
  let groups = comps.map(c => Object.assign({ parts: 1 }, c));
  let merged = true;
  while (merged) {
    merged = false;
    outer: for (let i = 0; i < groups.length; i++) for (let j = i + 1; j < groups.length; j++) {
      const a = groups[i], b = groups[j];
      const ov = Math.min(a.x1, b.x1) - Math.max(a.x0, b.x0), narrow = Math.min(a.x1 - a.x0, b.x1 - b.x0) + 1;
      const gap = Math.max(a.y0, b.y0) - Math.min(a.y1, b.y1), tall = Math.max(a.y1 - a.y0, b.y1 - b.y0) + 1;
      // أو مقطعين بيلتقوا عند زاوية (واحد أفقي وواحد عمودي، الفراغ بينهم أقل من سماكة الخط)
      const big = g => Math.max(g.x1 - g.x0, g.y1 - g.y0) + 1 > thick * 2.2;   // مش نقطة
      const corner = big(a) && big(b) && a.parts + b.parts <= 8 && -ov < thick && gap < thick &&
        ((a.x1 - a.x0 > a.y1 - a.y0) !== (b.x1 - b.x0 > b.y1 - b.y0) || a.parts > 1 || b.parts > 1);
      if ((ov > narrow * 0.25 && gap < Math.min(maxGap, tall * 0.35)) || corner) {
        groups[i] = { x0: Math.min(a.x0, b.x0), y0: Math.min(a.y0, b.y0), x1: Math.max(a.x1, b.x1), y1: Math.max(a.y1, b.y1), n: a.n + b.n, parts: a.parts + b.parts };
        groups.splice(j, 1); merged = true; break outer;
      }
    }
  }
  // ارتفاع الأرقام: نجرّب كل ارتفاع بتشترك فيه 3 مجموعات أو أكثر (الرقم الكبير، 1.8.0، …) ونختار أفضل قراءة
  const small = allComps.filter(c => c.n >= 3);
  const hs = groups.map(g => g.y1 - g.y0 + 1), tried = [];
  let best = null;
  for (const hh of hs.slice().sort((x, y) => y - x)) {
    if (hh < h * 0.1 || tried.some(t => hh >= t * 0.85 && hh <= t * 1.15)) continue;
    tried.push(hh);
    if (hs.filter(x => x >= hh * 0.8 && x <= hh * 1.2).length < 3) continue;
    const r = readRow(groups, small, ink, w, h, hh);
    if (!r) continue;
    // الأفضل: بلا أخطاء، أرقام أكثر، والأرقام الأكبر (رقم العداد الرئيسي هو الأكبر)
    const score = r.digits * 2 - r.bad * 3 + hh / h;
    if (!best || score > best.score) { best = r; best.score = score; }
  }
  return best;
}

function readRow(groups, small, ink, w, h, Hm) {
  let digits = groups.filter(g => { const hh = g.y1 - g.y0 + 1; return hh >= Hm * 0.8 && hh <= Hm * 1.2; });
  if (digits.length < 3) return null;
  // الأرقام لازم تكون بنفس السطر
  const mid = digits.map(g => (g.y0 + g.y1) / 2).sort((a, b) => a - b)[digits.length >> 1];
  digits = digits.filter(g => Math.abs((g.y0 + g.y1) / 2 - mid) < Hm * 0.25 && (g.x1 - g.x0 + 1) < Hm * 1.1);
  if (digits.length < 3) return null;
  digits.sort((a, b) => a.x0 - b.x0);
  // سطر واحد متصل: نشيل اللي بعيد كثير عن جيرانه
  const step = Hm * 1.3;
  let runs = [[digits[0]]];
  for (let i = 1; i < digits.length; i++) { if (digits[i].x0 - digits[i - 1].x1 > step) runs.push([]); runs[runs.length - 1].push(digits[i]); }
  digits = runs.sort((a, b) => b.length - a.length)[0];
  if (digits.length < 3) return null;
  const top = Math.min(...digits.map(g => g.y0)), bottom = Math.max(...digits.map(g => g.y1)), H = bottom - top + 1;
  const wide = digits.map(g => g.x1 - g.x0 + 1).filter(x => x > H * 0.3).sort((a, b) => a - b);
  const Wd = wide.length ? wide[wide.length >> 1] : H * 0.55;
  // النقطة العشرية: شي صغير تحت جنب آخر السطر وبين رقمين
  const dots = small.filter(g => g.y1 - g.y0 + 1 < H * 0.22 && g.x1 - g.x0 + 1 < H * 0.22 && g.y1 - g.y0 + 1 > H * 0.03 && g.y1 > bottom - H * 0.2 && g.y1 < bottom + H * 0.15
    && g.x0 > digits[0].x0 && g.x1 < digits[digits.length - 1].x1);

  let text = '', bad = 0;
  digits.forEach((d, i) => {
    const dw = d.x1 - d.x0 + 1;
    let ch;
    if (dw < Wd * 0.5) ch = '1';
    else {
      // صندوق الرقم: نفس عرض الأرقام العادية وارتفاع السطر
      const x0 = d.x1 - Wd + 1, y0 = top;
      const frac = (fx0, fx1, fy0, fy1) => {
        let n = 0, t = 0;
        for (let y = Math.round(y0 + fy0 * H); y < Math.round(y0 + fy1 * H); y++)
          for (let x = Math.round(x0 + fx0 * Wd); x < Math.round(x0 + fx1 * Wd); x++) { if (x < 0 || x >= w || y < 0 || y >= h) continue; t++; n += ink[y * w + x]; }
        return t ? n / t : 0;
      };
      const f = {
        a: frac(0.3, 0.7, 0, 0.14), g: frac(0.3, 0.7, 0.43, 0.57), d: frac(0.3, 0.7, 0.86, 1),
        f: frac(0, 0.3, 0.15, 0.4), b: frac(0.7, 1, 0.15, 0.4), e: frac(0, 0.3, 0.6, 0.85), c: frac(0.7, 1, 0.6, 0.85),
      };
      const mx = Math.max(...Object.values(f));
      const on = 'abcdefg'.split('').filter(k => f[k] > Math.max(0.1, mx * 0.3)).join('');
      ch = SEG_DIGITS[on];
      if (!ch) {
        // أقرب رقم (أقل عدد مقاطع مختلفة)
        let bestD = null, bd = 9;
        for (const k in SEG_DIGITS) { let dd = 0; for (const s of 'abcdefg') if (k.includes(s) !== on.includes(s)) dd++; if (dd < bd) { bd = dd; bestD = SEG_DIGITS[k]; } }
        ch = bestD; bad += bd;
      }
    }
    text += ch;
    if (i < digits.length - 1 && dots.some(p => p.x0 >= d.x1 - H * 0.1 && p.x1 <= digits[i + 1].x0 + H * 0.1)) text += '.';
  });
  if (text.split('.').length > 2) text = text.replace(/\.(?=.*\.)/g, '');
  return { text, bad, digits: digits.length };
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
