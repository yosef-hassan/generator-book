// دفتر المولد — المزامنة مع نسخة الويندوز عن طريق مستودع خاص على GitHub.
// الملف book.json فيه كل البيانات، والصور في photos/<id>.jpg.
// نفس قواعد الدمج موجودة في Sync.cs بنسخة الويندوز: لازم يضلّوا متطابقين.
'use strict';

// ================================================================ الدمج
const numKey = v => String(Number(v));
const legacyId = (prefix, ...parts) => prefix + parts.join('_');

/** يحوّل البيانات المحلية لصيغة الملف المشتركة. */
function toDoc() {
  const s = D.settings;
  return {
    app: 'GeneratorBook', version: 2,
    readings: D.readings.map(r => r.photo ? { id: r.id, date: r.date, value: r.value, photo: true } : { id: r.id, date: r.date, value: r.value }),
    payments: D.payments.map(p => ({ id: p.id, date: p.date, amount: p.amount, note: p.note || '' })),
    prices: D.prices.map(p => ({ from: p.from, price: p.price, t: p.t || 1 })),
    deleted: (D.deleted || []).slice(),
    settings: { currency: s.currency, reminderDays: s.reminderDays, unusualPercent: s.unusualPercent, monthlyBudget: s.monthlyBudget, t: s.t || 0 },
  };
}

/** دمج نسختين. النتيجة نفسها مهما كان الترتيب (إلا التعادل التام بالإعدادات). */
function mergeDocs(a, b) {
  a = a || {}; b = b || {};
  const deleted = [...new Set([...(a.deleted || []), ...(b.deleted || [])])].sort();
  const del = new Set(deleted);
  const priceDel = {};
  for (const d of deleted) { const m = /^price:(\d{4}-\d\d-\d\d):(\d+)$/.exec(d); if (m) priceDel[m[1]] = Math.max(priceDel[m[1]] || 0, +m[2]); }

  // القراءات
  const rmap = new Map();
  for (const r of [...(a.readings || []), ...(b.readings || [])]) {
    const id = r.id || legacyId('k', r.date, numKey(r.value));
    const ex = rmap.get(id);
    if (ex) { if (r.photo) ex.photo = true; continue; }
    rmap.set(id, { id, date: r.date, value: Number(r.value), photo: !!r.photo });
  }
  const readings = dedupe([...rmap.values()].filter(r => !del.has(r.id)), r => r.date + '|' + numKey(r.value), (x, y) => (x.photo !== y.photo ? (x.photo ? -1 : 1) : x.id < y.id ? -1 : 1))
    .sort((x, y) => x.date < y.date ? -1 : x.date > y.date ? 1 : x.value !== y.value ? x.value - y.value : x.id < y.id ? -1 : 1)
    .map(r => r.photo ? r : { id: r.id, date: r.date, value: r.value });

  // الدفعات
  const pmap = new Map();
  for (const p of [...(a.payments || []), ...(b.payments || [])]) {
    const id = p.id || legacyId('k', p.date, numKey(p.amount), p.note || '');
    if (!pmap.has(id)) pmap.set(id, { id, date: p.date, amount: Number(p.amount), note: p.note || '' });
  }
  const payments = dedupe([...pmap.values()].filter(p => !del.has(p.id)), p => p.date + '|' + numKey(p.amount) + '|' + p.note, (x, y) => x.id < y.id ? -1 : 1)
    .sort((x, y) => x.date < y.date ? -1 : x.date > y.date ? 1 : x.id < y.id ? -1 : 1);

  // الأسعار: الأحدث تعديلاً بيربح
  const prmap = new Map();
  for (const p of [...(a.prices || []), ...(b.prices || [])]) {
    const q = { from: p.from, price: Number(p.price), t: Number(p.t) || 1 };
    const ex = prmap.get(q.from);
    if (!ex || q.t > ex.t || (q.t === ex.t && q.price > ex.price)) prmap.set(q.from, q);
  }
  const prices = [...prmap.values()].filter(p => !(priceDel[p.from] >= p.t)).sort((x, y) => x.from < y.from ? -1 : 1);

  const sa = a.settings || {}, sb = b.settings || {};
  // الأحدث بيربح، وعند التساوي نختار بشكل ثابت (نفس الاختيار على الجهازين)
  const sKey = s => [s.currency != null ? s.currency : '₪', numKey(s.reminderDays || 7), numKey(s.unusualPercent || 30), numKey(s.monthlyBudget || 0)].join('|');
  const ta = Number(sa.t) || 0, tb = Number(sb.t) || 0;
  const sw = !b.settings ? sa : !a.settings ? sb : tb > ta || (tb === ta && sKey(sb) > sKey(sa)) ? sb : sa;
  const settings = { currency: sw.currency != null ? sw.currency : '₪', reminderDays: Number(sw.reminderDays) || 7, unusualPercent: Number(sw.unusualPercent) || 30, monthlyBudget: Number(sw.monthlyBudget) || 0, t: Number(sw.t) || 0 };

  return { app: 'GeneratorBook', version: 2, readings, payments, prices, deleted, settings };
}

/** نفس السجل مسجّل مرتين بأرقام تعريف مختلفة (مثلاً من استيراد قديم): نخلّي واحد. */
function dedupe(list, key, better) {
  const m = new Map();
  for (const x of list) { const k = key(x), ex = m.get(k); if (!ex || better(x, ex) < 0) m.set(k, x); }
  return [...m.values()];
}

/** يطبّق نسخة مدموجة على البيانات المحلية، بدون ما يضيّع أي تغيير صار بالنص. */
function applyDoc(doc) {
  const m = mergeDocs(toDoc(), doc);
  D.readings = m.readings.map(r => Object.assign({}, r));
  D.payments = m.payments.map(p => Object.assign({}, p));
  D.prices = m.prices.map(p => Object.assign({}, p));
  D.deleted = m.deleted;
  Object.assign(D.settings, m.settings);
  save(true);
  return m;
}

// ================================================================ GitHub
const SYNC_KEY = 'generator-book-sync';
let SYNC = (() => { try { return JSON.parse(localStorage.getItem(SYNC_KEY)) || {}; } catch (e) { return {}; } })();
const saveSync = () => localStorage.setItem(SYNC_KEY, JSON.stringify(SYNC));
const syncReady = () => !!(SYNC.repo && SYNC.token);

function gh(path, opts) {
  opts = opts || {};
  const headers = { Authorization: 'Bearer ' + SYNC.token, Accept: opts.raw ? 'application/vnd.github.raw' : 'application/vnd.github+json', 'X-GitHub-Api-Version': '2022-11-28' };
  if (opts.body) headers['Content-Type'] = 'application/json';
  return fetch('https://api.github.com/repos/' + SYNC.repo + '/contents/' + path + (opts.method ? '' : '?t=' + Date.now()), {
    method: opts.method || 'GET', cache: 'no-store', headers, body: opts.body ? JSON.stringify(opts.body) : undefined,
  });
}

function b64FromBytes(bytes) { let s = ''; for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000)); return btoa(s); }
const b64enc = text => b64FromBytes(new TextEncoder().encode(text));
const b64dec = b64 => new TextDecoder().decode(Uint8Array.from(atob(b64.replace(/\s/g, '')), c => c.charCodeAt(0)));

function syncError(r) {
  if (r.status === 401) return 'رمز الدخول غير صحيح أو منتهي';
  if (r.status === 403) return 'رمز الدخول ما عنده صلاحية الكتابة على المستودع';
  if (r.status === 404) return 'المستودع مش موجود أو الرمز ما بيوصله';
  return 'خطأ من GitHub (' + r.status + ')';
}

let syncing = false, syncAgain = false, syncTimer = null;
window.scheduleSync = () => { if (!syncReady()) return; clearTimeout(syncTimer); syncTimer = setTimeout(() => syncNow(), 1500); };

async function syncNow() {
  if (!syncReady()) return false;
  if (syncing) { syncAgain = true; return false; }
  syncing = true; SYNC.busy = true; updateSyncUi();
  let ok = false;
  try {
    for (let attempt = 0; attempt < 4; attempt++) {
      const r = await gh('book.json');
      let remote = null, sha;
      if (r.status === 404) {
        // مستودع فاضي أو الملف لسا مش موجود — نتأكد إن المستودع نفسه موجود
        const rr = await fetch('https://api.github.com/repos/' + SYNC.repo, { cache: 'no-store', headers: { Authorization: 'Bearer ' + SYNC.token } });
        if (!rr.ok) throw new Error(syncError(rr));
      } else if (!r.ok) throw new Error(syncError(r));
      else { const j = await r.json(); sha = j.sha; remote = JSON.parse(b64dec(j.content)); }

      const merged = applyDoc(remote || {});
      const text = JSON.stringify(merged, null, 1);
      if (remote && JSON.stringify(mergeDocs(remote, {}), null, 1) === text) { ok = true; break; }
      const put = await gh('book.json', { method: 'PUT', body: { message: 'مزامنة من الجوال', content: b64enc(text), sha } });
      if (put.ok) { ok = true; break; }
      if (put.status !== 409 && put.status !== 422) throw new Error(syncError(put));
    }
    if (ok) await syncPhotos();
    SYNC.last = Date.now(); SYNC.error = ok ? '' : 'تعذّرت المزامنة، رح نحاول بعدين';
  } catch (e) {
    SYNC.error = navigator.onLine === false ? 'ما في إنترنت' : (e && e.message) || 'تعذّرت المزامنة';
  } finally {
    syncing = false; SYNC.busy = false; saveSync(); updateSyncUi();
    if (syncAgain) { syncAgain = false; scheduleSync(); }
  }
  return ok;
}

/** يرفع صور القراءات اللي لسا ما انرفعت، ويحذف صور القراءات المحذوفة. */
async function syncPhotos() {
  SYNC.up = SYNC.up || {};
  for (const r of D.readings) {
    if (!r.photo || SYNC.up[r.id]) continue;
    const blob = await Photos.get(r.id);
    if (!blob) continue;                       // الصورة على جهاز تاني
    const content = b64FromBytes(new Uint8Array(await blob.arrayBuffer()));
    const put = await gh('photos/' + r.id + '.jpg', { method: 'PUT', body: { message: 'صورة عداد', content } });
    if (put.ok || put.status === 422) SYNC.up[r.id] = 1;   // 422 = موجودة أصلاً
    else break;
  }
  const pending = (SYNC.delPhotos || []).slice();
  for (const id of pending) {
    const r = await gh('photos/' + id + '.jpg');
    if (r.ok) { const j = await r.json(); await gh('photos/' + id + '.jpg', { method: 'DELETE', body: { message: 'حذف صورة', sha: j.sha } }); }
    SYNC.delPhotos = (SYNC.delPhotos || []).filter(x => x !== id);
    delete SYNC.up[id];
  }
  saveSync();
}

window.deleteRemotePhoto = id => { if (!syncReady()) return; SYNC.delPhotos = (SYNC.delPhotos || []).concat(id); saveSync(); };
window.fetchRemotePhoto = async id => {
  if (!syncReady()) return null;
  try { const r = await gh('photos/' + id + '.jpg', { raw: true }); if (r.ok) { SYNC.up = SYNC.up || {}; SYNC.up[id] = 1; saveSync(); return await r.blob(); } } catch (e) { }
  return null;
};

// ================================================================ الواجهة
function syncStatusText() {
  if (!syncReady()) return 'غير مفعّلة';
  if (SYNC.busy) return 'جاري المزامنة…';
  if (SYNC.error) return SYNC.error;
  if (!SYNC.last) return 'لسا ما صارت';
  const m = Math.round((Date.now() - SYNC.last) / 60000);
  return 'آخر مزامنة ' + (m < 1 ? 'الآن' : m < 60 ? 'قبل ' + m + ' دقيقة' : new Date(SYNC.last).toLocaleString('ar', { hour: 'numeric', minute: '2-digit', day: 'numeric', month: 'short', numberingSystem: 'latn' }));
}
function updateSyncUi() { document.querySelectorAll('[data-sync-status]').forEach(el => { el.textContent = syncStatusText(); el.style.color = SYNC.error ? 'var(--bad)' : ''; }); }

function syncSheet() {
  const body = openSheet('المزامنة مع الكمبيوتر', `
    <p class="muted" style="margin-top:0">بياناتك بتنحفظ بمستودع خاص على حسابك بـ GitHub، وبرنامج الويندوز بيقرأ منه ويكتب فيه، فالجهازين بيضلّوا متطابقين لحالهم.</p>
    <div class="field"><label>اسم المستودع</label><input class="inp" id="srepo" dir="ltr" placeholder="username/generator-book-data" value="${esc(SYNC.repo || '')}" autocapitalize="off" autocorrect="off" spellcheck="false" style="font-size:15px"></div>
    <div class="field"><label>رمز الدخول (Token)</label><input class="inp" id="stoken" dir="ltr" type="password" placeholder="github_pat_…" value="${esc(SYNC.token || '')}" autocapitalize="off" autocorrect="off" spellcheck="false" style="font-size:15px">
      <div class="hint">الرمز بينحفظ على هالجوال بس.</div></div>
    <div class="preview" id="sst" data-sync-status></div>
    <div class="row-btns"><button class="btn primary" id="ssave">حفظ ومزامنة</button>${syncReady() ? '<button class="btn danger" id="soff">إيقاف</button>' : ''}</div>`);
  updateSyncUi();
  $('#ssave', body).onclick = async () => {
    const repo = $('#srepo', body).value.trim().replace(/^https?:\/\/github\.com\//, '').replace(/\.git$/, '').replace(/\/$/, '');
    const token = $('#stoken', body).value.trim();
    if (!/^[\w.-]+\/[\w.-]+$/.test(repo)) return toast('اكتب اسم المستودع بالشكل username/repo');
    if (!token) return toast('الصق رمز الدخول');
    if (repo !== SYNC.repo) SYNC.up = {};
    SYNC.repo = repo; SYNC.token = token; SYNC.error = ''; saveSync();
    const ok = await syncNow();
    if (ok) { toast('تمت المزامنة ✓'); closeSheet(); render(); }
  };
  const off = $('#soff', body);
  if (off) off.onclick = () => { if (!confirm('إيقاف المزامنة على هالجوال؟ بياناتك بتضل محفوظة عليه.')) return; SYNC = {}; saveSync(); closeSheet(); render(); };
}

window.addEventListener('load', () => {
  if (syncReady()) syncNow();
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') syncNow(); });
  window.addEventListener('online', () => syncNow());
});
