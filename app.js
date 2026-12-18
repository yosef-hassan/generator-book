// دفتر المولد — تطبيق ويب للآيفون. البيانات محفوظة على الجهاز فقط.
'use strict';

// ================================================================ أدوات عامة
const $ = (s, r = document) => r.querySelector(s);
const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const MONTHS = ['يناير', 'فبراير', 'مارس', 'أبريل', 'مايو', 'يونيو', 'يوليو', 'أغسطس', 'سبتمبر', 'أكتوبر', 'نوفمبر', 'ديسمبر'];
const pad = n => String(n).padStart(2, '0');
const todayStr = () => { const t = new Date(); return t.getFullYear() + '-' + pad(t.getMonth() + 1) + '-' + pad(t.getDate()); };
const dayNum = s => { const [y, m, d] = s.split('-').map(Number); return Date.UTC(y, m - 1, d) / 864e5; };
const fromDay = n => new Date(n * 864e5).toISOString().slice(0, 10);
const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
const toNum = s => { s = String(s || '').replace(/[٠-٩]/g, c => '٠١٢٣٤٥٦٧٨٩'.indexOf(c)).replace(/[٫,]/g, '.').replace(/[^\d.]/g, ''); const v = parseFloat(s); return isFinite(v) ? v : 0; };
const fmt = (v, dec) => Number(v).toLocaleString('en-US', { maximumFractionDigits: dec == null ? (Math.abs(v) >= 100 ? 0 : 2) : dec });
const N = s => '<span class="num">' + s + '</span>';
function dateText(s) { const [y, m, d] = s.split('-').map(Number); return d + ' ' + MONTHS[m - 1] + ' ' + y; }
function ago(days) { return days <= 0 ? 'اليوم' : days === 1 ? 'أمس' : days === 2 ? 'قبل يومين' : days <= 10 ? 'قبل ' + days + ' أيام' : 'قبل ' + days + ' يوماً'; }

// ================================================================ التخزين
const KEY = 'generator-book-v1';
const DEFAULTS = { readings: [], payments: [], prices: [], deleted: [], appliances: null, settings: { currency: '₪', reminderDays: 7, unusualPercent: 30, monthlyBudget: 0, theme: 0, t: 0 } };
let D = load();

function load() {
  try {
    const d = JSON.parse(localStorage.getItem(KEY));
    if (d && d.readings) { d.settings = Object.assign({}, DEFAULTS.settings, d.settings); d.deleted = d.deleted || []; d.prices.forEach(p => { if (!p.t) p.t = 1; }); return d; }
  } catch (e) { }
  return JSON.parse(JSON.stringify(DEFAULTS));
}
function save(noSync) { localStorage.setItem(KEY, JSON.stringify(D)); C = calc(); render(); if (!noSync && window.scheduleSync) scheduleSync(); }

// الصور في IndexedDB (أكبر من localStorage)
const Photos = (() => {
  let dbp;
  const db = () => dbp || (dbp = new Promise((ok, no) => {
    const r = indexedDB.open('generator-book-photos', 1);
    r.onupgradeneeded = () => r.result.createObjectStore('p');
    r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error);
  }));
  const tx = (mode, fn) => db().then(d => new Promise((ok, no) => { const t = d.transaction('p', mode); const q = fn(t.objectStore('p')); t.oncomplete = () => ok(q && q.result); t.onerror = () => no(t.error); }));
  const urls = {};
  return {
    put: (id, blob) => { delete urls[id]; return tx('readwrite', s => s.put(blob, id)); },
    del: id => { delete urls[id]; return tx('readwrite', s => s.delete(id)); },
    get: id => tx('readonly', s => s.get(id)),
    url: async id => {
      if (urls[id]) return urls[id];
      let b = await tx('readonly', s => s.get(id));
      if (!b && window.fetchRemotePhoto) { b = await fetchRemotePhoto(id); if (b) await tx('readwrite', s => s.put(b, id)); }
      return b ? (urls[id] = URL.createObjectURL(b)) : null;
    },
  };
})();

// ================================================================ الحسابات (نفس منطق نسخة الويندوز)
let C = calc();

function priceAt(day) {
  let p = 0;
  for (const x of D.prices) if (dayNum(x.from) <= day) p = x.price;
  if (!p && D.prices.length) p = D.prices[0].price;
  return p;
}

function calc() {
  D.readings.sort((a, b) => a.date !== b.date ? (a.date < b.date ? -1 : 1) : a.value - b.value);
  D.payments.sort((a, b) => a.date < b.date ? -1 : a.date > b.date ? 1 : 0);
  D.prices.sort((a, b) => a.from < b.from ? -1 : 1);
  const periods = [];
  for (let i = 1; i < D.readings.length; i++) {
    const a = D.readings[i - 1], b = D.readings[i];
    const p = { start: a, end: b, reset: b.value < a.value };
    p.kwh = p.reset ? b.value : b.value - a.value;
    p.price = priceAt(dayNum(b.date));
    p.cost = p.kwh * p.price;
    p.days = Math.max(0.04, dayNum(b.date) - dayNum(a.date));
    p.perDay = p.kwh / p.days;
    periods.push(p);
  }
  const c = { periods };
  c.totalKwh = periods.reduce((s, p) => s + p.kwh, 0);
  c.totalDue = periods.reduce((s, p) => s + p.cost, 0);
  c.totalPaid = D.payments.reduce((s, p) => s + p.amount, 0);
  c.balance = c.totalDue - c.totalPaid;
  c.last = D.readings.length ? D.readings[D.readings.length - 1] : null;
  c.price = priceAt(dayNum(todayStr()));
  c.daysSince = c.last ? dayNum(todayStr()) - dayNum(c.last.date) : -1;
  // المعدل اليومي لآخر 30 يوماً
  if (periods.length) {
    const cut = dayNum(periods[periods.length - 1].end.date) - 30;
    let recent = periods.filter(p => dayNum(p.end.date) > cut);
    if (!recent.length) recent = periods.slice(-1);
    const days = recent.reduce((s, p) => s + p.days, 0);
    c.avg = days > 0 ? recent.reduce((s, p) => s + p.kwh, 0) / days : 0;
  } else c.avg = 0;
  c.estSince = c.daysSince > 0 ? c.avg * c.daysSince : 0;
  c.expected = c.last ? c.last.value + c.estSince : 0;
  c.monthly = monthly(periods);
  return c;
}

/** الاستهلاك والتكلفة والمدفوع لكل شهر: {'2026-12': [kwh, cost, paid]} */
function monthly(periods) {
  const m = {};
  const get = k => m[k] || (m[k] = [0, 0, 0]);
  for (const p of periods) {
    let t = dayNum(p.start.date); const end = dayNum(p.end.date);
    while (t < end) {
      const d = new Date(t * 864e5);
      const next = Math.min(end, Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 1) / 864e5);
      const share = (next - t) / p.days, v = get(fromDay(t).slice(0, 7));
      v[0] += p.kwh * share; v[1] += p.kwh * share * p.price;
      t = next;
    }
  }
  for (const pay of D.payments) get(pay.date.slice(0, 7))[2] += pay.amount;
  return m;
}

function monthKey(offset) { const t = new Date(); const d = new Date(t.getFullYear(), t.getMonth() + offset, 1); return d.getFullYear() + '-' + pad(d.getMonth() + 1); }

function forecastMonth() {
  const key = monthKey(0), v = C.monthly[key] || [0, 0, 0];
  const start = dayNum(key + '-01'), next = dayNum(monthKey(1) + '-01');
  const covered = C.last && dayNum(C.last.date) >= start ? dayNum(C.last.date) : start;
  return (v[0] + C.avg * Math.max(0, next - covered)) * C.price;
}

function unusualJump() {
  const P = C.periods;
  if (P.length < 3) return -1;
  const last = P[P.length - 1], before = P.slice(Math.max(0, P.length - 7), P.length - 1);
  const days = before.reduce((s, p) => s + p.days, 0);
  if (days <= 0) return -1;
  const avg = before.reduce((s, p) => s + p.kwh, 0) / days;
  if (avg <= 0) return -1;
  const j = (last.perDay - avg) / avg * 100;
  return j >= D.settings.unusualPercent ? j : -1;
}

const money = v => fmt(v) + (D.settings.currency ? ' ' + D.settings.currency : '');
const kwh = v => fmt(v, v >= 100 ? 0 : 1) + ' كيلو';
const mH = v => N(fmt(v)) + (D.settings.currency ? ' ' + esc(D.settings.currency) : '');
const kH = v => N(fmt(v, v >= 100 ? 0 : 1)) + ' كيلو';

// ================================================================ التنقّل والعرض
let tab = 'home';
const TITLES = { home: 'دفتر المولد', readings: 'القراءات', payments: 'الدفعات', report: 'التقرير', more: 'المزيد' };

$('#tabs').addEventListener('click', e => {
  const b = e.target.closest('button'); if (!b) return;
  if (b.dataset.tab === 'camera') return startCamera();
  go(b.dataset.tab);
});
function go(t) {
  tab = t;
  document.querySelectorAll('#tabs button[data-tab]').forEach(b => b.classList.toggle('on', b.dataset.tab === t || (t === 'report' && b.dataset.tab === 'more')));
  render(); window.scrollTo(0, 0);
}

function render() {
  $('#title').textContent = TITLES[tab];
  const v = $('#view');
  v.innerHTML = ({ home: homeHtml, readings: readingsHtml, payments: paymentsHtml, report: reportHtml, more: moreHtml })[tab]();
  v.querySelectorAll('[data-photo]').forEach(async el => { const u = await Photos.url(el.dataset.photo); if (u) { el.style.backgroundImage = 'url(' + u + ')'; el.innerHTML = ''; } });
}

// ---------------------------------------------------------------- الرئيسية
function homeHtml() {
  const b = C.balance;
  let lbl, big;
  if (b > 0.005) { lbl = 'المستحق عليك لصاحب المولد'; big = mH(b); }
  else if (b < -0.005) { lbl = 'لك رصيد عند صاحب المولد'; big = mH(-b); }
  else { lbl = 'حسابك مع صاحب المولد'; big = C.periods.length ? 'خالص ✓' : '—'; }
  let h = `<div class="card hero"><div class="lbl">${lbl}</div><div class="big">${big}</div>
    <div class="meta">الاستهلاك ${mH(C.totalDue)} · المدفوع ${mH(C.totalPaid)}</div>
    <div class="row"><button class="btn" data-act="camera"><svg><use href="#i-camera"/></svg>صوّر العداد</button>
    <button class="btn ghost" data-act="pay"><svg><use href="#i-cash"/></svg>دفعة</button></div></div>`;

  const L = C.last;
  h += `<div class="card"><div class="last"><div class="thumb" ${L && L.photo ? 'data-photo="' + L.id + '"' : ''}><svg><use href="#i-gauge"/></svg></div>
    <div style="flex:1"><div class="d">آخر قراءة للعداد</div>`;
  if (!L) h += `<div class="v">—</div><div class="d">صوّر العداد أو اكتب الرقم كأول قراءة</div></div></div>`;
  else {
    h += `<div class="v">${N(fmt(L.value, 3))}</div><div class="d">${dateText(L.date)} · ${ago(C.daysSince)}</div></div>
      <button class="icon-btn" data-act="add"><svg><use href="#i-plus"/></svg></button></div>`;
    if (C.estSince > 0) h += `<div class="est">منذ آخر قراءة استهلكت تقريباً ${kH(C.estSince)} ≈ ${mH(C.estSince * C.price)} (تقدير)</div>`;
  }
  h += `</div>`;

  const mv = C.monthly[monthKey(0)] || [0, 0, 0], fc = forecastMonth(), bud = D.settings.monthlyBudget;
  h += `<div class="grid2">
    ${kpi('#i-chart', 'var(--blue)', 'هذا الشهر', mH(mv[1]), kwh(mv[0]))}
    ${kpi('#i-clock', 'var(--violet)', 'المتوقع للشهر', C.avg > 0 ? mH(fc) : '—', bud > 0 && C.avg > 0 ? (fc > bud ? 'أعلى من ميزانيتك' : 'ضمن ميزانيتك') : 'بنفس المعدل', bud > 0 && fc > bud)}
    ${kpi('#i-gauge', 'var(--good)', 'المعدل اليومي', C.avg > 0 ? kH(C.avg) : '—', C.avg > 0 ? '≈ ' + money(C.avg * C.price) + ' باليوم' : 'بعد قراءتين')}
    ${kpi('#i-tag', 'var(--amber)', 'سعر الكيلو', C.price > 0 ? mH(C.price) : '—', C.price > 0 ? 'للكيلو' : 'حدّده من المزيد', !(C.price > 0))}
  </div>`;

  h += `<div class="card"><h3><svg><use href="#i-chart"/></svg><span class="grow">تكلفة آخر 6 أشهر</span><button class="link" data-act="report">التقرير الكامل</button></h3>${bars(6, true)}</div>`;
  h += `<div class="card notes"><h3><svg><use href="#i-bell"/></svg>ملاحظات</h3>${notesHtml()}</div>`;
  return h;
}

function kpi(icon, color, label, val, sub, bad) {
  return `<div class="kpi"><div class="k-lbl" style="color:${color}"><svg><use href="${icon}"/></svg><span style="color:var(--sub)">${label}</span></div>
    <div class="k-val">${val}</div><div class="k-sub ${bad ? 'bad' : ''}">${esc(sub)}</div></div>`;
}

function notesHtml() {
  const n = [];
  const add = (icon, color, t1, t2) => n.push(`<div class="note"><div class="dot" style="background:color-mix(in srgb,${color} 18%,transparent);color:${color}"><svg><use href="${icon}"/></svg></div><div><div class="t1">${t1}</div><div class="t2">${t2}</div></div></div>`);
  if (!(C.price > 0)) add('#i-warn', 'var(--bad)', 'سعر الكيلو غير محدد', 'اكتب السعر اللي بياخده صاحب المولد من صفحة المزيد.');
  if (C.last && C.daysSince >= D.settings.reminderDays) add('#i-clock', 'var(--amber)', 'صار وقت قراءة جديدة', 'آخر قراءة كانت ' + ago(C.daysSince) + '. صوّر العداد ليبقى الحساب دقيق.');
  const j = unusualJump();
  if (j > 0) add('#i-warn', 'var(--bad)', 'استهلاك أعلى من المعتاد', 'المعدل اليومي بآخر فترة أعلى بـ ' + N(fmt(j, 0) + '%') + ' من قبلها. تأكد من الأجهزة أو من القراءة.');
  const lp = C.periods[C.periods.length - 1];
  if (lp && lp.reset) add('#i-info', 'var(--blue)', 'العداد رجع لورا', 'آخر قراءة أقل من اللي قبلها، فاعتبرناه عداد جديد بدأ من صفر. إذا كان خطأ احذفها من القراءات.');
  if (!n.length) add('#i-check', 'var(--good)', 'كل شيء تمام', 'ما في شي بيستدعي الانتباه.');
  return n.join('');
}

function bars(count, cost) {
  const W = 340, H = 190, padL = 6, padB = 22, top0 = 20, ph = H - padB - top0;
  const keys = []; for (let i = count - 1; i >= 0; i--) keys.push(monthKey(-i));
  const vals = keys.map(k => (C.monthly[k] || [0, 0])[cost ? 1 : 0]);
  const max = Math.max(...vals, 1e-6), slot = (W - padL) / count, bw = Math.min(34, slot * .58);
  let s = `<svg class="bars" viewBox="0 0 ${W} ${H}" preserveAspectRatio="none">`;
  for (let k = 0; k <= 3; k++) { const y = top0 + ph * k / 3; s += `<line x1="0" x2="${W}" y1="${y}" y2="${y}" stroke="var(--line)" stroke-width="1"/>`; }
  keys.forEach((k, i) => {
    const v = vals[i], bh = Math.max(v > 0 ? 3 : 2, v / max * ph * .92), x = padL + slot * i + (slot - bw) / 2, cur = i === count - 1;
    const fill = cur ? 'var(--amber)' : v > 0 ? 'color-mix(in srgb, var(--amber) 55%, transparent)' : 'var(--s3)';
    s += `<rect x="${x}" y="${top0 + ph - bh}" width="${bw}" height="${bh}" rx="6" fill="${fill}"/>`;
    if (v > 0) s += `<text class="v ${cur ? 'cur' : ''}" x="${x + bw / 2}" y="${top0 + ph - bh - 5}" text-anchor="middle">${fmt(v, v >= 100 ? 0 : 1)}</text>`;
    s += `<text class="${cur ? 'cur' : ''}" x="${x + bw / 2}" y="${H - 5}" text-anchor="middle">${MONTHS[+k.slice(5) - 1]}</text>`;
  });
  return s + '</svg>';
}

// ---------------------------------------------------------------- القراءات
function readingsHtml() {
  let h = `<button class="btn primary block" data-act="camera" style="margin-bottom:8px"><svg><use href="#i-camera"/></svg>صوّر العداد</button>
    <button class="btn block" data-act="add"><svg><use href="#i-plus"/></svg>كتابة القراءة يدوياً</button>`;
  h += `<div class="section-head"><b>سجل القراءات</b><span>${N(D.readings.length)} قراءة · ${kH(C.totalKwh)}</span></div>`;
  if (!D.readings.length) return h + `<div class="list empty"><svg><use href="#i-gauge"/></svg><b>لا توجد قراءات بعد</b>صوّر عداد المولد أو اكتب الرقم الظاهر عليه.</div>`;
  h += '<div class="list">';
  for (let i = D.readings.length - 1; i >= 0; i--) {
    const r = D.readings[i], p = i > 0 ? C.periods[i - 1] : null;
    h += `<div class="item" data-act="reading" data-id="${r.id}">
      <div class="ic" ${r.photo ? 'data-photo="' + r.id + '"' : ''}><svg><use href="#i-gauge"/></svg></div>
      <div class="main"><div class="t1">${N(fmt(r.value, 3))}</div><div class="t2">${dateText(r.date)}</div></div>
      <div class="end">${p ? `<div class="t1 plus">${N('+' + fmt(p.kwh, p.kwh >= 100 ? 0 : 1)) + ' كيلو'}${p.reset ? ' *' : ''}</div><div class="t2">${mH(p.cost)} · ${N(fmt(p.days, 1))} يوم</div>` : '<div class="t2">أول قراءة</div>'}</div></div>`;
  }
  return h + '</div>';
}

// ---------------------------------------------------------------- الدفعات
function paymentsHtml() {
  const b = C.balance;
  let h = `<div class="grid2">${kpi('#i-cash', 'var(--good)', 'المدفوع', mH(C.totalPaid), D.payments.length + ' دفعة')}
    ${kpi('#i-scale', b > 0 ? 'var(--amber)' : 'var(--good)', b >= 0 ? 'الباقي عليك' : 'لك رصيد', mH(Math.abs(b)), 'حسب قراءاتك')}</div>
    <div class="row-btns"><button class="btn primary" data-act="pay"><svg><use href="#i-plus"/></svg>دفعة جديدة</button>
    <button class="btn" data-act="compare"><svg><use href="#i-scale"/></svg>قارن مع فاتورته</button></div>`;
  h += `<div class="section-head"><b>سجل الدفعات</b></div>`;
  if (!D.payments.length) return h + `<div class="list empty"><svg><use href="#i-cash"/></svg><b>لا توجد دفعات بعد</b>سجّل كل مبلغ بتدفعه لصاحب المولد.</div>`;
  h += '<div class="list">';
  for (let i = D.payments.length - 1; i >= 0; i--) {
    const p = D.payments[i];
    h += `<div class="item"><div class="ic" style="color:var(--good)"><svg><use href="#i-cash"/></svg></div>
      <div class="main"><div class="t1">${dateText(p.date)}</div>${p.note ? `<div class="t2">${esc(p.note)}</div>` : ''}</div>
      <div class="end"><div class="t1 plus">${mH(p.amount)}</div></div>
      <button class="icon-btn" data-act="delpay" data-id="${p.id}"><svg><use href="#i-trash"/></svg></button></div>`;
  }
  return h + '</div>';
}

// ---------------------------------------------------------------- التقرير
let repCost = true;
function reportMonths() {
  const ks = Object.keys(C.monthly).sort();
  if (!ks.length) return 6;
  const [y, m] = ks[0].split('-').map(Number), t = new Date();
  return Math.max(6, Math.min(12, (t.getFullYear() - y) * 12 + t.getMonth() + 1 - m + 1));
}
function reportHtml() {
  let h = `<div class="card"><h3><span class="grow">الاستهلاك حسب الشهر</span><span class="seg"><button class="${repCost ? 'on' : ''}" data-act="repcost">التكلفة</button><button class="${repCost ? '' : 'on'}" data-act="repkwh">كيلو</button></span></h3>${bars(reportMonths(), repCost)}</div>`;
  const ks = Object.keys(C.monthly).sort().reverse();
  h += `<div class="card"><table class="t"><tr><th>الشهر</th><th>الاستهلاك</th><th>التكلفة</th><th>المدفوع</th></tr>`;
  if (!ks.length) h += `<tr><td colspan="4" class="muted">لا توجد بيانات بعد</td></tr>`;
  for (const k of ks) {
    const v = C.monthly[k];
    h += `<tr><td>${MONTHS[+k.slice(5) - 1]} ${N(k.slice(0, 4))}</td><td>${kH(v[0])}</td><td>${mH(v[1])}</td><td style="color:${v[2] > 0 ? 'var(--good)' : 'var(--muted)'}">${v[2] > 0 ? mH(v[2]) : '—'}</td></tr>`;
  }
  h += `<tr class="total"><td>المجموع</td><td>${kH(C.totalKwh)}</td><td>${mH(C.totalDue)}</td><td>${mH(C.totalPaid)}</td></tr></table></div>`;
  h += `<button class="btn primary block" data-act="share"><svg><use href="#i-share"/></svg>مشاركة كشف الحساب (واتساب)</button>`;
  return h;
}

// ---------------------------------------------------------------- المزيد
function moreHtml() {
  const s = D.settings;
  const it = (act, icon, color, t1, end) => `<div class="item" data-act="${act}"><div class="ic" style="color:${color}"><svg><use href="${icon}"/></svg></div><div class="main"><div class="t1">${t1}</div></div><div class="end">${end || ''}</div></div>`;
  let h = '<div class="list settings">';
  h += it('report', '#i-chart', 'var(--blue)', 'التقرير الشهري', '');
  h += it('appliances', '#i-plug', 'var(--violet)', 'حاسبة الأجهزة', '');
  h += it('compare', '#i-scale', 'var(--amber)', 'قارن مع فاتورة صاحب المولد', '');
  h += '</div><div class="section-head"><b>الحساب</b></div><div class="list settings">';
  h += it('price', '#i-tag', 'var(--amber)', 'سعر الكيلو', C.price > 0 ? mH(C.price) : '<span style="color:var(--bad)">غير محدد</span>');
  h += it('currency', '#i-cash', 'var(--good)', 'العملة', esc(s.currency));
  h += it('budget', '#i-chart', 'var(--blue)', 'ميزانية الشهر', s.monthlyBudget > 0 ? mH(s.monthlyBudget) : 'بدون');
  h += it('reminder', '#i-clock', 'var(--amber)', 'تذكير بالقراءة كل', N(s.reminderDays) + ' أيام');
  h += it('unusual', '#i-warn', 'var(--bad)', 'تنبيه الاستهلاك غير المعتاد', N(s.unusualPercent + '%'));
  h += it('theme', '#i-moon', 'var(--violet)', 'المظهر', ['داكن', 'فاتح', 'حسب الجوال'][s.theme]);
  h += '</div><div class="section-head"><b>النسخ والربط</b></div><div class="list settings">';
  h += it('sync', '#i-upload', 'var(--amber)', 'المزامنة مع الكمبيوتر', `<span data-sync-status>${syncStatusText()}</span>`);
  h += it('export', '#i-save', 'var(--good)', 'حفظ نسخة احتياطية', '');
  h += it('import', '#i-upload', 'var(--blue)', 'استيراد نسخة (من الآيفون أو الويندوز)', '');
  h += '</div>';
  if (!isStandalone()) h += `<div class="card install"><svg><use href="#i-phone"/></svg><div><b>ثبّته على الشاشة الرئيسية</b><div class="muted">من Safari: اضغط زر المشاركة <svg style="width:16px;height:16px;vertical-align:-3px"><use href="#i-share"/></svg> ثم «إضافة إلى الشاشة الرئيسية». هيك بيفتح زي التطبيق وبتضل بياناتك محفوظة.</div></div></div>`;
  h += `<p class="muted" style="text-align:center">${syncReady() ? 'بياناتك محفوظة على هذا الجوال وعلى مستودعك الخاص' : 'بياناتك محفوظة على هذا الجوال فقط · احفظ نسخة احتياطية كل فترة'}</p>`;
  return h;
}
const isStandalone = () => window.navigator.standalone || matchMedia('(display-mode: standalone)').matches;

// ================================================================ الأحداث
document.addEventListener('click', e => {
  const el = e.target.closest('[data-act]'); if (!el) return;
  const a = el.dataset.act, id = el.dataset.id;
  const acts = {
    close: closeSheet, camera: startCamera, add: () => readingSheet({}), pay: paymentSheet, report: () => go('report'),
    repcost: () => { repCost = true; render(); }, repkwh: () => { repCost = false; render(); },
    reading: () => readingDetails(id), delpay: () => delPayment(id), share: shareSummary, compare: compareSheet,
    price: priceSheet, appliances: appliancesSheet, export: exportData, sync: syncSheet, import: () => $('#importInput').click(),
    currency: () => askSetting('العملة', 'currency', 'text', 'مثل: ₪ أو $'),
    budget: () => askSetting('ميزانية الشهر', 'monthlyBudget', 'num', 'بتظهر مقارنة مع المتوقع. 0 = بدون'),
    reminder: () => askSetting('تذكير بالقراءة كل (أيام)', 'reminderDays', 'num', ''),
    unusual: () => askSetting('نسبة الاستهلاك غير المعتاد %', 'unusualPercent', 'num', 'تنبيه إذا زاد المعدل اليومي بهذه النسبة'),
    theme: () => { D.settings.theme = (D.settings.theme + 1) % 3; applyTheme(); save(); },
  };
  if (acts[a]) acts[a](el);
});

// ================================================================ الورقة السفلية
let onSheetClose = null;
function openSheet(title, html, onClose) {
  $('#sheetTitle').textContent = title;
  $('#sheetBody').innerHTML = html;
  $('#sheetBody').scrollTop = 0;
  $('#sheet').classList.add('on'); $('#sheetBack').classList.add('on');
  onSheetClose = onClose || null;
  return $('#sheetBody');
}
function closeSheet() {
  $('#sheet').classList.remove('on'); $('#sheetBack').classList.remove('on');
  if (onSheetClose) { const f = onSheetClose; onSheetClose = null; f(); }
}
$('#sheetBack').addEventListener('click', closeSheet);

function toast(msg) { const t = $('#toast'); t.textContent = msg; t.classList.add('on'); clearTimeout(t._h); t._h = setTimeout(() => t.classList.remove('on'), 2200); }

// ---------------------------------------------------------------- إضافة قراءة
/** opts: {value, photo (Blob), candidates} */
function readingSheet(opts) {
  const body = openSheet('قراءة جديدة', `
    ${opts.photoUrl ? `<img class="photo-full" src="${opts.photoUrl}" style="max-height:150px;object-fit:cover;margin-bottom:12px">` : ''}
    ${opts.candidates && opts.candidates.length ? `<div class="muted">الأرقام اللي لقيتها بالصورة، اختار الصحيح:</div><div class="cands" id="cands">${opts.candidates.map((c, i) => `<button class="cand ${i === 0 ? 'on' : ''}" data-v="${c.value}">${esc(c.text)}${c.why ? `<small>${c.why}</small>` : c.plausible ? '<small>منطقي ✓</small>' : ''}</button>`).join('')}</div>` : ''}
    <div class="field"><label>رقم العداد</label><input class="inp big" id="rv" inputmode="decimal" placeholder="0" value="${opts.value ? opts.value : ''}"></div>
    <div class="preview" id="rp"></div>
    <div class="field"><label>التاريخ</label><input class="inp" id="rd" type="date" value="${todayStr()}" max="${todayStr()}"></div>
    <button class="btn primary block" id="rs"><svg><use href="#i-check"/></svg>حفظ القراءة</button>`);
  const rv = $('#rv', body), rp = $('#rp', body);
  const upd = () => {
    const v = toNum(rv.value), L = C.last;
    rp.className = 'preview';
    if (!L) { rp.textContent = 'هذه أول قراءة: الحساب بيبدأ من القراءة الثانية.'; return; }
    if (!v) { rp.textContent = 'آخر قراءة ' + fmt(L.value, 3) + (C.expected > L.value ? ' · المتوقع الآن حوالي ' + fmt(C.expected, 0) : ''); return; }
    const d = v - L.value;
    if (d < 0) { rp.textContent = 'الرقم أقل من آخر قراءة (' + fmt(L.value, 3) + '). تأكد منه.'; rp.className = 'preview bad'; return; }
    rp.innerHTML = 'استهلاك منذ آخر قراءة: ' + kH(d) + ' ≈ ' + mH(d * C.price);
    rp.className = 'preview good';
  };
  rv.addEventListener('input', upd); upd();
  const cands = $('#cands', body);
  if (cands) cands.addEventListener('click', e => {
    const b = e.target.closest('.cand'); if (!b) return;
    cands.querySelectorAll('.cand').forEach(x => x.classList.toggle('on', x === b));
    rv.value = b.dataset.v; upd();
  });
  if (!opts.value) setTimeout(() => rv.focus(), 350);
  $('#rs', body).onclick = async () => {
    const v = toNum(rv.value), d = $('#rd', body).value;
    if (!v) return toast('اكتب رقم العداد');
    if (!/^\d{4}-\d\d-\d\d$/.test(d)) return toast('التاريخ غير صحيح');
    const prev = D.readings.filter(r => r.date <= d).pop();
    if (prev && v < prev.value && !confirm('الرقم أقل من القراءة السابقة (' + fmt(prev.value, 3) + ').\nإذا تبدّل العداد اضغط موافق، وإذا كان خطأ اضغط إلغاء وصحّحه.')) return;
    const r = { id: uid(), date: d, value: v };
    if (opts.photo) { try { await Photos.put(r.id, opts.photo); r.photo = true; } catch (e) { } }
    D.readings.push(r); save(); closeSheet(); toast('تم حفظ القراءة ✓');
  };
}

function readingDetails(id) {
  const r = D.readings.find(x => x.id === id); if (!r) return;
  const i = D.readings.indexOf(r), p = i > 0 ? C.periods[i - 1] : null;
  const body = openSheet(dateText(r.date), `
    <div id="ph"></div>
    <div class="list"><div class="item"><div class="main">القراءة</div><div class="end t1">${N(fmt(r.value, 3))}</div></div>
    ${p ? `<div class="item"><div class="main">الاستهلاك</div><div class="end t1">${kH(p.kwh)}</div></div>
    <div class="item"><div class="main">المدة</div><div class="end">${N(fmt(p.days, 1))} يوم · ${kH(p.perDay)} باليوم</div></div>
    <div class="item"><div class="main">التكلفة</div><div class="end t1">${mH(p.cost)} <span class="muted">(${mH(p.price)} للكيلو)</span></div></div>` : '<div class="item"><div class="main muted">أول قراءة</div></div>'}</div>
    <button class="btn danger block" id="del"><svg><use href="#i-trash"/></svg>حذف القراءة</button>`);
  if (r.photo) Photos.url(r.id).then(u => { if (u) $('#ph', body).innerHTML = `<img class="photo-full" src="${u}" style="margin-bottom:12px">`; });
  $('#del', body).onclick = () => {
    if (!confirm('حذف قراءة ' + dateText(r.date) + ' (' + fmt(r.value, 3) + ')؟')) return;
    D.readings.splice(D.readings.indexOf(r), 1); D.deleted.push(r.id);
    if (r.photo) { Photos.del(r.id); if (window.deleteRemotePhoto) deleteRemotePhoto(r.id); }
    save(); closeSheet(); toast('تم الحذف');
  };
}

// ---------------------------------------------------------------- الدفعات
function paymentSheet() {
  const body = openSheet('دفعة جديدة', `
    <div class="field"><label>المبلغ</label><input class="inp big" id="pa" inputmode="decimal" placeholder="0"></div>
    <div class="field"><label>التاريخ</label><input class="inp" id="pd" type="date" value="${todayStr()}"></div>
    <div class="field"><label>ملاحظة (اختياري)</label><input class="inp" id="pn" maxlength="60" placeholder="مثلاً: دفعت لأبو محمد"></div>
    <button class="btn primary block" id="ps"><svg><use href="#i-check"/></svg>حفظ الدفعة</button>`);
  setTimeout(() => $('#pa', body).focus(), 350);
  $('#ps', body).onclick = () => {
    const a = toNum($('#pa', body).value), d = $('#pd', body).value;
    if (!a) return toast('اكتب المبلغ');
    D.payments.push({ id: uid(), date: d || todayStr(), amount: a, note: $('#pn', body).value.trim() });
    save(); closeSheet();
    toast('تم الحفظ · ' + (C.balance >= 0 ? 'الباقي عليك ' + money(C.balance) : 'لك ' + money(-C.balance)));
  };
}
function delPayment(id) {
  const p = D.payments.find(x => x.id === id); if (!p) return;
  if (!confirm('حذف دفعة ' + money(p.amount) + ' بتاريخ ' + dateText(p.date) + '؟')) return;
  D.payments.splice(D.payments.indexOf(p), 1); D.deleted.push(p.id); save();
}

// ---------------------------------------------------------------- مقارنة مع فاتورة صاحب المولد
function compareSheet() {
  const body = openSheet('قارن مع فاتورته', `
    <p class="muted" style="margin-top:0">اكتب اللي بيطلبه صاحب المولد، والبرنامج بيقارنه مع حسابك حسب قراءاتك.</p>
    <div class="field"><label>المبلغ اللي بيطلبه</label><input class="inp big" id="ca" inputmode="decimal" placeholder="0"></div>
    <div class="field"><label>قراءة العداد عنده (اختياري)</label><input class="inp" id="cr" inputmode="decimal" placeholder="${C.last ? fmt(C.last.value, 0) : ''}" style="direction:ltr;text-align:right"></div>
    <div class="card" id="cres" style="background:var(--s2)"></div>`);
  const upd = () => {
    const a = toNum($('#ca', body).value), r = toNum($('#cr', body).value), due = Math.max(0, C.balance);
    let h = `<div>حسب قراءاتك المستحق عليك: <b>${mH(due)}</b></div>`;
    if (a) {
      const diff = a - due;
      if (Math.abs(diff) < 0.5) h += `<div class="preview good" style="margin:8px 0 0">مطابق لحسابك ✓</div>`;
      else h += `<div class="preview ${diff > 0 ? 'bad' : 'good'}" style="margin:8px 0 0">${diff > 0 ? 'بيطلب أكثر منك بـ ' : 'بيطلب أقل من حسابك بـ '}${mH(Math.abs(diff))}${C.price > 0 ? ' (≈ ' + kH(Math.abs(diff) / C.price) + ')' : ''}</div>`;
    }
    if (r && C.last) {
      const d = r - C.last.value;
      h += `<div class="muted" style="margin-top:8px">قراءته ${d >= 0 ? 'أعلى' : 'أقل'} من آخر قراءة عندك (${N(fmt(C.last.value, 3))}) بـ ${kH(Math.abs(d))}. ${d > 0 ? 'إذا قراءته أحدث، سجّلها كقراءة جديدة.' : ''}</div>`;
    }
    $('#cres', body).innerHTML = h;
  };
  body.addEventListener('input', upd); upd();
}

// ---------------------------------------------------------------- مشاركة كشف الحساب
function summaryText() {
  const L = C.last, lp = C.periods[C.periods.length - 1], cur = D.settings.currency;
  const lines = ['دفتر المولد — كشف حساب', 'التاريخ: ' + dateText(todayStr()), ''];
  if (L) lines.push('آخر قراءة للعداد: ' + fmt(L.value, 3) + ' (' + dateText(L.date) + ')');
  if (lp) lines.push('استهلاك آخر فترة: ' + fmt(lp.kwh, 1) + ' كيلو × ' + fmt(lp.price) + ' = ' + fmt(lp.cost) + ' ' + cur);
  lines.push('مجموع الاستهلاك: ' + fmt(C.totalKwh, 1) + ' كيلو = ' + fmt(C.totalDue) + ' ' + cur);
  lines.push('المدفوع: ' + fmt(C.totalPaid) + ' ' + cur);
  lines.push(C.balance >= 0 ? 'الباقي: ' + fmt(C.balance) + ' ' + cur : 'رصيد لي: ' + fmt(-C.balance) + ' ' + cur);
  return lines.join('\n');
}
async function shareSummary() {
  const text = summaryText();
  try { if (navigator.share) { await navigator.share({ text }); return; } } catch (e) { if (e.name === 'AbortError') return; }
  try { await navigator.clipboard.writeText(text); toast('تم نسخ الكشف، الصقه بواتساب'); }
  catch (e) { openSheet('كشف الحساب', `<textarea class="inp" style="height:220px;font-size:14px">${esc(text)}</textarea>`); }
}

// ---------------------------------------------------------------- الإعدادات
function askSetting(title, key, type, hint) {
  const body = openSheet(title, `<div class="field"><input class="inp ${type === 'num' ? 'big' : ''}" id="sv" ${type === 'num' ? 'inputmode="decimal"' : 'maxlength="6"'} value="${esc(D.settings[key])}">${hint ? `<div class="hint">${hint}</div>` : ''}</div>
    <button class="btn primary block" id="ss">حفظ</button>`);
  $('#ss', body).onclick = () => {
    const v = $('#sv', body).value.trim();
    D.settings[key] = type === 'num' ? toNum(v) : v;
    if (key === 'reminderDays' && D.settings[key] < 1) D.settings[key] = 1;
    D.settings.t = Date.now();
    save(); closeSheet();
  };
}

function priceSheet() {
  const first = !D.prices.length;
  const body = openSheet('سعر الكيلو', `
    <p class="muted" style="margin-top:0">السعر اللي بياخده صاحب المولد عن كل كيلو. إذا تغيّر، أضف السعر الجديد مع تاريخ بدايته والقراءات القديمة بتضل على السعر القديم.</p>
    <div class="field"><label>السعر</label><input class="inp big" id="pv" inputmode="decimal" value="${C.price || ''}"></div>
    ${first ? '' : `<div class="field"><label>ابتداءً من</label><input class="inp" id="pf" type="date" value="${todayStr()}"></div>`}
    <button class="btn primary block" id="psv">حفظ السعر</button>
    ${D.prices.length ? `<div class="section-head"><b>سجل الأسعار</b></div><div class="list">${D.prices.slice().reverse().map(p => `<div class="item"><div class="main">${p.from <= '2000-12-31' ? 'من البداية' : 'من ' + dateText(p.from)}</div><div class="end t1">${mH(p.price)}</div>${D.prices.length > 1 ? `<button class="icon-btn" data-delprice="${p.from}"><svg><use href="#i-trash"/></svg></button>` : ''}</div>`).join('')}</div>` : ''}`);
  $('#psv', body).onclick = () => {
    const v = toNum($('#pv', body).value);
    if (!v) return toast('اكتب السعر');
    const from = first ? '2000-01-01' : $('#pf', body).value;
    D.prices = D.prices.filter(p => p.from !== from); D.prices.push({ from, price: v, t: Date.now() });
    save(); closeSheet(); toast('تم حفظ السعر');
  };
  body.addEventListener('click', e => {
    const b = e.target.closest('[data-delprice]'); if (!b) return;
    if (!confirm('حذف هذا السعر؟')) return;
    D.prices.filter(p => p.from === b.dataset.delprice).forEach(p => D.deleted.push('price:' + p.from + ':' + Date.now()));
    D.prices = D.prices.filter(p => p.from !== b.dataset.delprice); save(); priceSheet();
  });
}

// ---------------------------------------------------------------- حاسبة الأجهزة
const APPLIANCES = [
  ['ثلاجة', 150, 10, 1], ['لمبات LED', 10, 6, 5], ['مروحة', 60, 8, 1], ['راوتر إنترنت', 12, 24, 1],
  ['شاحن جوال', 15, 3, 3], ['لابتوب', 50, 6, 1], ['تلفزيون', 90, 4, 1], ['غسالة', 500, 1, 1],
];
function appliancesSheet() {
  if (!D.appliances) D.appliances = APPLIANCES.map(a => ({ name: a[0], watts: a[1], hours: a[2], count: a[3], on: a[0] !== 'غسالة' }));
  const body = openSheet('حاسبة الأجهزة', '');
  const draw = () => {
    let total = 0;
    const rows = D.appliances.map((a, i) => {
      const k = a.on ? a.watts * a.hours * a.count / 1000 : 0; total += k;
      return `<div class="item" data-i="${i}"><button class="switch ${a.on ? 'on' : ''}" data-f="on"></button>
        <div class="main"><div class="t1">${esc(a.name)}</div><div class="t2">${N(fmt(k, 2))} كيلو باليوم</div></div>
        <div style="display:grid;grid-template-columns:repeat(3,auto);gap:4px;text-align:center;font-size:10.5px;color:var(--muted)">
          <input class="small-inp" style="width:56px" data-f="watts" inputmode="decimal" value="${a.watts}"><input class="small-inp" style="width:44px" data-f="hours" inputmode="decimal" value="${a.hours}"><input class="small-inp" style="width:36px" data-f="count" inputmode="numeric" value="${a.count}">
          <span>واط</span><span>ساعة</span><span>عدد</span></div></div>`;
    }).join('');
    const month = total * 30;
    body.innerHTML = `<div class="card hero" style="padding:16px"><div class="lbl">التقدير الشهري لأجهزتك</div><div class="big" style="font-size:32px">${mH(month * C.price)}</div>
      <div class="meta">${N(fmt(total, 1))} كيلو باليوم · ${N(fmt(month, 0))} بالشهر${C.avg > 0 ? ' · استهلاكك الفعلي ' + N(fmt(C.avg, 1)) + ' باليوم' : ''}</div></div>
      <p class="muted">عدّل الواط وساعات التشغيل باليوم حسب بيتك. الثلاجة بتشتغل وبتطفي، فاحسب ساعات تشغيل الماتور الفعلية (تقريباً 8 إلى 12 ساعة).</p>
      <div class="list appl">${rows}</div>
      <div class="row-btns"><input class="inp" id="an" placeholder="اسم جهاز جديد" maxlength="20"><button class="btn" id="aadd" style="flex:0 0 auto"><svg><use href="#i-plus"/></svg></button></div>`;
  };
  draw();
  body.addEventListener('click', e => {
    if (e.target.id === 'aadd' || e.target.closest('#aadd')) {
      const n = $('#an', body).value.trim(); if (!n) return;
      D.appliances.push({ name: n, watts: 100, hours: 1, count: 1, on: true }); localStorage.setItem(KEY, JSON.stringify(D)); draw(); return;
    }
    const sw = e.target.closest('[data-f="on"]'); if (!sw) return;
    const a = D.appliances[+sw.closest('[data-i]').dataset.i]; a.on = !a.on; localStorage.setItem(KEY, JSON.stringify(D)); draw();
  });
  body.addEventListener('change', e => {
    const f = e.target.dataset.f; if (!f || f === 'on') return;
    const a = D.appliances[+e.target.closest('[data-i]').dataset.i]; a[f] = toNum(e.target.value);
    localStorage.setItem(KEY, JSON.stringify(D)); draw();
  });
}

// ---------------------------------------------------------------- النسخ الاحتياطي والربط مع الويندوز
function exportJson() { return JSON.stringify(Object.assign({ exported: new Date().toISOString() }, toDoc()), null, 1); }
async function exportData() {
  const name = 'دفتر-المولد-' + todayStr() + '.json';
  const file = new File([exportJson()], name, { type: 'application/json' });
  try {
    if (navigator.canShare && navigator.canShare({ files: [file] })) { await navigator.share({ files: [file], title: name }); return; }
  } catch (e) { if (e.name === 'AbortError') return; }
  const a = document.createElement('a'); a.href = URL.createObjectURL(file); a.download = name; a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 5000);
}

/** دمج نسخة (ملف أو من المزامنة): يضيف الناقص ويطبّق الحذف. يرجع عدد السجلات الجديدة. */
function mergeData(o) {
  if (!o || o.app !== 'GeneratorBook') throw new Error('bad');
  const before = D.readings.length + D.payments.length;
  applyDoc(mergeDocs(toDoc(), o));
  return Math.max(0, D.readings.length + D.payments.length - before);
}
$('#importInput').addEventListener('change', async e => {
  const f = e.target.files[0]; e.target.value = ''; if (!f) return;
  try { const n = mergeData(JSON.parse(await f.text())); toast(n ? 'تمت إضافة ' + n + ' سجل' : 'كل السجلات موجودة أصلاً'); }
  catch (err) { toast('الملف غير صالح'); }
});

// ================================================================ المظهر والتشغيل
function applyTheme() {
  const t = D.settings.theme, light = t === 1 || (t === 2 && matchMedia('(prefers-color-scheme: light)').matches);
  document.documentElement.classList.toggle('light', light);
  $('meta[name=theme-color]').content = light ? '#f6f1e8' : '#14110c';
}
matchMedia('(prefers-color-scheme: light)').addEventListener('change', applyTheme);
applyTheme();
if (navigator.storage && navigator.storage.persist) navigator.storage.persist();
if ('serviceWorker' in navigator && location.protocol === 'https:') navigator.serviceWorker.register('sw.js');
render();
