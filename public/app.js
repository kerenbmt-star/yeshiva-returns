'use strict';
// ממשק המערכת – JavaScript נקי ללא תלויות

const STATUSES = { new: 'חדש', in_progress: 'בטיפול', waiting: 'ממתין לחודש הבא', resolved: 'טופל', unresolvable: 'לא ניתן לטיפול' };
const ACTION_TYPES = { note: 'הערה', call: 'שיחת טלפון', call_no_answer: 'ניסיון שיחה – אין מענה', payment_promise: 'התחייבות לתשלום', payment: 'תשלום התקבל', email: 'מייל', sms: 'הודעה', meeting: 'פגישה' };
const SYS_TYPES = { status: 'שינוי סטטוס', assign: 'שיוך', followup: 'מעקב', import: 'ייבוא', contact: 'פרטי קשר', auto_call: 'שיחה אוטומטית', delete: 'מחיקה' };

const state = { me: null, orgName: 'ישיבת סלונים', users: [], sources: [], view: 'active', q: '', assignee: '', source: '', stats: null, selected: new Set() };
const OUTCOMES = { no_answer: 'לא ענה', callback: 'ביקש לחזור אליו', promised: 'התחייב לשלם', updated_method: 'עדכן אמצעי תשלום', paid: 'שילם', cancel_request: 'מבקש לבטל', wrong_number: 'מספר שגוי' };
const KIND = { returns: 'החזרות חיובים', payment_methods: 'מעקב אמצעי תשלום' };
async function loadSources() { state.sources = await api('GET', '/api/sources'); }
const srcLabel = (r) => [r.source_name, r.charge_items].filter(Boolean).join(' · ');
// סכום שעדיין פתוח בתיק (בתיק סגור – הסכום המלא), ופירוט קצר לפי הוראה: ✓ הוסדר / • פתוח
const caseClosed = (r) => ['resolved', 'unresolvable'].includes(r.status);
const caseOpenAmt = (r) => (caseClosed(r) || r.open_amount == null ? r.total_amount : r.open_amount);
// שורה קצרה אחת לפי הסוג (המוסד): כמה הוראות, כמה נשאר, וכמה הוסדרו – בלי לפרט כל סעיף
function typeSummary(r) {
  if (!(r.events_count > 1) || caseClosed(r)) return '';
  const open = r.events_count - (r.resolved_events || 0);
  return `<div class="tsum" title="${esc(srcLabel(r))}">${open} הוראות · נשאר ${money(r.open_amount)}${r.resolved_events ? ` · <span class="ok-txt">✓ ${r.resolved_events} הוסדרו</span>` : ''}</div>`;
}
function caseBreakdown(r, max = 3) {
  // סיכום לפי סעיף: כמה הוראות עוד פתוחות בכל סעיף וכמה כסף נשאר, ומה כבר הוסדר
  const ev = String(r.ev_breakdown || '').split('|').filter(Boolean).map((x) => { const [it, a, st] = x.split('~'); return { it, a: +a, done: st && st !== 'open' }; });
  const g = new Map();
  for (const e of ev) { const x = g.get(e.it) || { it: e.it, on: 0, oa: 0, dn: 0, da: 0 }; if (e.done) { x.dn++; x.da += e.a; } else { x.on++; x.oa += e.a; } g.set(e.it, x); }
  const groups = [...g.values()];
  const anyDone = groups.some((x) => x.dn);
  if (ev.length < 2) return ''; // הוראה אחת – מספיק התיאור הרגיל
  const line = (x) => `<div class="bd">${x.on ? `• ${esc(x.it)}${x.on > 1 ? ` ×${x.on}` : ''}: <b>${money(x.oa)}</b>` : `<span class="bd-done">✓ ${esc(x.it)}</span>`}${x.on && x.dn ? ` <span class="ok-txt">(✓ ${x.dn} הוסדרו)</span>` : ''}</div>`;
  const title = groups.map((x) => `${x.it}: ${x.on ? `${x.on} פתוחות – ${x.oa}` : ''}${x.on && x.dn ? ' · ' : ''}${x.dn ? `${x.dn} הוסדרו – ${x.da}` : ''}`).join('\n');
  return `<div class="bdl" title="${esc(title)}">${groups.slice(0, max).map(line).join('')}${groups.length > max ? `<div class="bd muted">ועוד ${groups.length - max} סעיפים…</div>` : ''}</div>`;
}
const $app = document.getElementById('app');

// ---------- כלים ----------
function esc(v) {
  return String(v == null ? '' : v).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}
const money = (n) => '₪' + Number(n || 0).toLocaleString('he-IL', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
// תאריך עברי (יום וחודש באותיות) – מוצג ליד כל תאריך
const GEM = (n) => { const o = ['', 'א', 'ב', 'ג', 'ד', 'ה', 'ו', 'ז', 'ח', 'ט'], t = ['', 'י', 'כ', 'ל']; if (n === 15) return 'ט״ו'; if (n === 16) return 'ט״ז'; const s = t[Math.floor(n / 10)] + o[n % 10]; return s.length > 1 ? s.slice(0, -1) + '״' + s.slice(-1) : s + '׳'; };
let heFmt = null;
const ACCENTS = { blue: ['#1d4e89', '#163d6c', '#e8f0fa'], navy: ['#13294b', '#0c1d36', '#e9edf5'], teal: ['#0e7490', '#0b5e74', '#e0f2fe'], green: ['#2f6b4f', '#24543e', '#e3efe6'], purple: ['#5b21b6', '#4c1d95', '#efe9fb'], brown: ['#7a5230', '#5f3f24', '#f3ebe2'], black: ['#1f2937', '#111827', '#eceef1'] };
function applyAccent(k) { const a = ACCENTS[k]; const r = document.documentElement.style; if (!a) { ['--primary', '--primary-hover', '--primary-soft'].forEach((v) => r.removeProperty(v)); return; } r.setProperty('--primary', a[0]); r.setProperty('--primary-hover', a[1]); r.setProperty('--primary-soft', a[2]); }
// ---------- עיצוב: ערכת עיצוב, גודל תצוגה, אנימציות, אייקונים (הגדרות ← 🎨 עיצוב) ----------
const IC_PATHS = {
  today: '<rect x="3" y="4" width="18" height="18" rx="2"/><path d="M16 2v4M8 2v4M3 10h18M9 16l2 2 4-4"/>',
  cases: '<path d="M9 5H7a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V7a2 2 0 0 0-2-2h-2"/><rect x="9" y="3" width="6" height="4" rx="1"/><path d="M9 12h6M9 16h6"/>',
  admin: '<path d="M3 3v18h18"/><path d="M7 15l4-4 3 3 5-6"/>',
  control: '<rect x="3" y="3" width="7" height="9" rx="1"/><rect x="14" y="3" width="7" height="5" rx="1"/><rect x="14" y="12" width="7" height="9" rx="1"/><rect x="3" y="16" width="7" height="5" rx="1"/>',
  people: '<path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M23 21v-2a4 4 0 0 0-3-3.9M16 3.1a4 4 0 0 1 0 7.8"/>',
  voice: '<path d="M22 16.9v3a2 2 0 0 1-2.2 2 19.8 19.8 0 0 1-8.6-3.1 19.5 19.5 0 0 1-6-6A19.8 19.8 0 0 1 2.1 4.2 2 2 0 0 1 4.1 2h3a2 2 0 0 1 2 1.7c.1 1 .4 1.9.7 2.8a2 2 0 0 1-.5 2.1L8 9.9a16 16 0 0 0 6 6l1.3-1.3a2 2 0 0 1 2.1-.4c.9.3 1.8.6 2.8.7a2 2 0 0 1 1.7 2z"/>',
  workers: '<circle cx="12" cy="8" r="4"/><path d="M4 21v-1a6 6 0 0 1 6-6h4a6 6 0 0 1 6 6v1"/>',
  import: '<path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><path d="M7 10l5 5 5-5M12 15V3"/>',
  settings: '<circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z"/>',
  general: '<path d="M4 21v-7M4 10V3M12 21v-9M12 8V3M20 21v-5M20 12V3M1 14h6M9 8h6M17 16h6"/>',
  design: '<circle cx="13.5" cy="6.5" r="1.5"/><circle cx="17.5" cy="10.5" r="1.5"/><circle cx="8.5" cy="7.5" r="1.5"/><circle cx="6.5" cy="12.5" r="1.5"/><path d="M12 2a10 10 0 0 0 0 20c1.1 0 2-.9 2-2 0-.5-.2-1-.5-1.3-.3-.4-.5-.8-.5-1.3 0-1.1.9-2 2-2h2.3A5.6 5.6 0 0 0 22 10c0-4.4-4.5-8-10-8z"/>',
  voicemgr: '<path d="M12 1a3 3 0 0 0-3 3v8a3 3 0 0 0 6 0V4a3 3 0 0 0-3-3z"/><path d="M19 10v2a7 7 0 0 1-14 0v-2M12 19v4M8 23h8"/>',
  sources: '<path d="M3 21h18M5 21V8l7-5 7 5v13M9 21v-6h6v6"/>',
  phone: '<path d="M22 16.9v3a2 2 0 0 1-2.2 2 19.8 19.8 0 0 1-8.6-3.1 19.5 19.5 0 0 1-6-6A19.8 19.8 0 0 1 2.1 4.2 2 2 0 0 1 4.1 2h3a2 2 0 0 1 2 1.7c.1 1 .4 1.9.7 2.8a2 2 0 0 1-.5 2.1L8 9.9a16 16 0 0 0 6 6l1.3-1.3a2 2 0 0 1 2.1-.4c.9.3 1.8.6 2.8.7a2 2 0 0 1 1.7 2z"/>',
  times: '<circle cx="12" cy="12" r="10"/><path d="M12 6v6l4 2"/>',
  casework: '<path d="M22 19a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h5l2 3h9a2 2 0 0 1 2 2z"/>',
  auto: '<rect x="3" y="11" width="18" height="10" rx="2"/><circle cx="12" cy="5" r="2"/><path d="M12 7v4M8 16h.01M16 16h.01"/>',
  autopage: '<path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><path d="M14 2v6h6M8 13h8M8 17h5"/>',
  stt: '<path d="M4 6h16M4 12h10M4 18h7"/>',
  security: '<rect x="3" y="11" width="18" height="11" rx="2"/><path d="M7 11V7a5 5 0 0 1 10 0v4"/>',
  mail: '<rect x="2" y="4" width="20" height="16" rx="2"/><path d="M22 6l-10 7L2 6"/>',
  popup: '<path d="M18 8A6 6 0 0 0 6 8c0 7-3 9-3 9h18s-3-2-3-9M13.7 21a2 2 0 0 1-3.4 0"/>',
  backup: '<path d="M19 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11l5 5v11a2 2 0 0 1-2 2z"/><path d="M17 21v-8H7v8M7 3v5h8"/>',
};
const svgIc = (k) => (IC_PATHS[k] ? `<svg class="svgi" viewBox="0 0 24 24" aria-hidden="true">${IC_PATHS[k]}</svg>` : '');
const useIcons = () => !state.prefs || state.prefs.icons !== false;
function applyDesign(p) {
  p = p || {};
  const h = document.documentElement;
  if (p.theme) h.dataset.theme = p.theme; else delete h.dataset.theme;
  h.classList.toggle('no-anim', p.anim === false);
  document.body.style.zoom = p.zoom && +p.zoom !== 100 ? String(+p.zoom / 100) : '';
  let dense = false; try { dense = localStorage.getItem('dense') === '1'; } catch (_) { /* */ }
  document.body.classList.toggle('dense', dense);
  // צבעי הדוחות: צבעוני / רגוע (צבע אחד) / שחור-לבן, וצבע ראשי לדוחות
  if (p.repStyle !== undefined) document.body.dataset.rep = p.repStyle || 'color';
  // צבעי התגיות של סוגי התיקים (ישיבה / ת"ת…): צבעוני / עדין / צבע אחד / אפור
  if (p.typeColors !== undefined) document.body.dataset.tcol = p.typeColors || 'color';
  if (p.repColor !== undefined) { if (p.repColor) h.style.setProperty('--rep-c', p.repColor); else h.style.removeProperty('--rep-c'); }
}
// מתג "רגיל / צפוף" לטבלאות – נשמר בדפדפן של כל עובד
function densityToggle() {
  let d = false; try { d = localStorage.getItem('dense') === '1'; } catch (_) { /* */ }
  return `<span class="dens-seg" title="צפיפות הטבלה"><button type="button" data-dens="0" class="${d ? '' : 'on'}">רגיל</button><button type="button" data-dens="1" class="${d ? 'on' : ''}">צפוף</button></span>`;
}
document.addEventListener('click', (e) => {
  const b = e.target.closest('[data-dens]'); if (!b) return;
  try { localStorage.setItem('dense', b.dataset.dens); } catch (_) { /* */ }
  document.body.classList.toggle('dense', b.dataset.dens === '1');
  document.querySelectorAll('[data-dens]').forEach((x) => x.classList.toggle('on', x.dataset.dens === b.dataset.dens));
});
function hebShort(y, mo, d) {
  if (state.prefs && state.prefs.hebDates === false) return '';
  try {
    heFmt = heFmt || new Intl.DateTimeFormat('he-u-ca-hebrew', { day: 'numeric', month: 'long' });
    const p = heFmt.formatToParts(new Date(+y, +mo - 1, +d, 12));
    const day = +(p.find((x) => x.type === 'day') || {}).value; const month = (p.find((x) => x.type === 'month') || {}).value;
    return day && month ? `${GEM(day)} ${month}` : '';
  } catch (_) { return ''; }
}
function fdate(s) {
  if (!s) return '';
  const m = String(s).match(/^(\d{4})-(\d{2})-(\d{2})(?:[ T](\d{2}):(\d{2}))?/);
  if (!m) return esc(s);
  const he = hebShort(m[1], m[2], m[3]);
  return `${m[3]}/${m[2]}/${m[1]}` + (m[4] ? ` ${m[4]}:${m[5]}` : '') + (he ? ` · ${he}` : '');
}
const todayIso = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
function nextMonthIso() { const d = new Date(); d.setMonth(d.getMonth() + 1); d.setDate(Math.min(d.getDate(), 28)); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; }
const badge = (st) => `<span class="badge st-${esc(st)}">${esc(STATUSES[st] || st)}</span>`;
const isAdmin = () => state.me && state.me.role === 'admin';
const can = (k) => !!(state.me && (state.me.role === 'admin' || (state.me.perms || {})[k]));
const TRIGGER = { manual: 'ידנית', auto_reminder: 'תזכורת אוטומטית', monthly_no_method: 'חודשית – אין אמצעי תשלום', expiry: 'תוקף עומד לפוג', inbound: 'שיחה נכנסת', warmup: 'שיחת חימום' };
const TR_STATUS = { done: 'תומלל', failed: 'התמלול נכשל', pending: 'מתמלל…', none: '' };
const phone = (p) => (p ? `<a class="ltr" href="tel:${esc(p)}" onclick="event.stopPropagation()">${esc(p)}</a>` : '');

async function api(method, url, body) {
  const opt = { method, headers: {} };
  if (body !== undefined) { opt.headers['Content-Type'] = 'application/json'; opt.body = JSON.stringify(body); }
  const r = await fetch(url, opt);
  const data = await r.json().catch(() => ({}));
  if (r.status === 401 && !url.startsWith('/api/login') && !url.startsWith('/api/me')) { state.me = null; route(); throw new Error(data.error || 'נדרשת כניסה'); }
  if (!r.ok) throw new Error(data.error || 'שגיאה');
  return data;
}
let toastTimer;
function toast(msg, err) {
  const t = document.getElementById('toast');
  t.textContent = msg; t.className = err ? 'err' : 'ok-anim'; t.style.display = 'block';
  clearTimeout(toastTimer); toastTimer = setTimeout(() => (t.style.display = 'none'), 3500);
}
function modal(html, cls = '') {
  const bg = document.createElement('div');
  bg.className = 'modal-bg';
  bg.innerHTML = `<div class="modal ${cls}" role="dialog">${html}</div>`;
  bg.addEventListener('mousedown', (e) => { if (e.target === bg) bg.remove(); });
  document.body.appendChild(bg);
  bg.querySelectorAll('[data-close]').forEach((b) => b.addEventListener('click', () => bg.remove()));
  const f = bg.querySelector('input, select, textarea'); if (f) f.focus();
  return bg;
}
const formData = (el) => Object.fromEntries([...el.querySelectorAll('[name]')].map((i) => [i.name, i.type === 'checkbox' ? i.checked : i.value]));
function userOptions(selected, { includeNone = true, noneLabel = '— ללא מטפל —' } = {}) {
  return (includeNone ? `<option value="">${noneLabel}</option>` : '') +
    state.users.filter((u) => u.active).map((u) => `<option value="${u.id}" ${+selected === u.id ? 'selected' : ''}>${esc(u.full_name)}</option>`).join('');
}
async function loadUsers() { const r = await api('GET', '/api/users'); state.users = r.users; state.unassigned = r.unassigned; if (r.permDefs) state.permDefs = r.permDefs; }

// ---------- מסגרת ----------
function shell(active, content) {
  const nav = [['#/today', 'היום שלי', 'today'], ['#/cases', 'תיקים', 'cases']];
  if (can('admin_dashboard')) nav.push(['#/admin', 'דשבורד מנהל', 'admin']);
  if (can('control')) nav.push(['#/control', 'מסך בקרה', 'control']);
  if (can('people')) nav.push(['#/people', 'אנשי קשר', 'people']);
  if (can('voice')) nav.push(['#/voice', 'הודעות קוליות', 'voice']);
  if (can('workers')) nav.push(['#/workers', 'עובדים', 'workers']);
  if (can('import')) nav.push(['#/import', 'ייבוא', 'import']);
  if (isAdmin()) nav.push(['#/settings', 'הגדרות', 'settings']);
  const icons = state.tabIcons || {};
  const unread = state.stats ? state.stats.unread : 0;
  const blk = state.sendBlock && state.sendBlock.blocked ? `<div class="notice warn" style="margin:0;border-radius:0;text-align:center">🕯️ ${esc(state.sendBlock.reason)} – שיחות לא יוצאות עכשיו. הן מחכות בתור וייצאו אוטומטית אחרי ${esc(state.sendBlock.reason)}, בחלון השליחה הבא.</div>` : '';
  const mailOff = isAdmin() && state.prefs && state.prefs.emailOff && !location.hash.startsWith('#/settings/mail')
    ? '<div class="notice err" style="margin:0;border-radius:0;text-align:center">✉️ <b>שליחת המיילים כבויה</b> – לא יוצאים מיילים (גם לא על הודעות קוליות). <a href="#/settings/mail">להפעלה: ניהול מיילים ← "שליחת מייל בדיקה"</a></div>' : '';
  return `${blk}${mailOff}
  <header class="topbar">
    <a class="brand" href="#/" title="לדף הבית" style="color:inherit">${esc(state.orgName)}<small>${state.heb ? `<b class="heb-d">${esc(state.heb.date)}</b>${[state.heb.parsha, state.heb.holiday].filter(Boolean).map((x) => ' · ' + esc(x)).join('')}` : `${state.hebToday ? esc(state.hebToday) + ' · ' : ''}ניהול החזרות הוראות קבע`}</small></a>
    <nav class="nav">${nav.map(([h, l, k]) => `<a href="${h}" class="${active === k ? 'active' : ''}">${icons[k] ? `<span class="tab-ic">${esc(icons[k])}</span> ` : useIcons() ? svgIc(k) : ''}${l}</a>`).join('')}</nav>

    <div class="user-box">
      <button class="bell" id="bell" title="תזכורות">🔔${unread ? `<span class="dot">${unread}</span>` : ''}</button>
      <span class="small">${esc(state.me.full_name)}${isAdmin() ? ' <span class="muted">(מנהל)</span>' : ''}</span>
      <button class="btn sm install-btn" ${installEvt && !isStandalone() ? '' : 'hidden'} title="התקנת התוכנה כאפליקציה במחשב / בטלפון">📲 התקנה</button>
      <button class="btn sm" id="changePw">סיסמה</button>
      <button class="btn sm" id="logout">יציאה</button>
    </div>
  </header>
  <main>${content}</main>`;
}
function bindShell() {
  document.getElementById('logout').onclick = async () => { await api('POST', '/api/logout'); state.me = null; location.hash = '#/'; route(); };
  document.getElementById('bell').onclick = showNotifications;
  document.getElementById('changePw').onclick = () => {
    const m = modal(`<h2>שינוי סיסמה</h2><form>
      <div class="notice info">שם המשתמש שלך: <strong class="ltr">${esc(state.me.username || '')}</strong></div>
      ${state.me.canResetPw ? '<p class="small muted">נכנסת עם קוד – אפשר לקבוע סיסמה חדשה בלי הסיסמה הישנה.</p>' : '<div class="field"><label>סיסמה נוכחית</label><input type="password" name="current" required></div>'}
      <div class="field"><label>סיסמה חדשה (8 תווים לפחות)</label><input type="password" name="password" minlength="8" required></div>
      <div class="modal-actions"><button class="btn primary">שמירה</button><button type="button" class="btn" data-close>ביטול</button></div></form>`);
    m.querySelector('form').onsubmit = async (e) => {
      e.preventDefault();
      try { await api('POST', '/api/me/password', formData(m)); m.remove(); toast('הסיסמה עודכנה'); } catch (err) { toast(err.message, true); }
    };
  };
}

// לאן מוביל כל עדכון בפעמון
function notifLink(n) {
  if (n.case_id) return `#/case/${n.case_id}`;
  if (n.kind === 'voice') return '#/voice';
  if (n.kind === 'import' || n.kind === 'stale' || n.kind === 'nudge' || n.kind === 'morning' || n.kind === 'urgent' || n.kind === 'followup_due') return '#/today';
  if (n.kind === 'dashboard' || n.kind === 'weekly' || n.kind === 'escalation') return can('control') ? '#/control' : '#/today';
  return '';
}
function notifLabel(n) {
  if (n.case_id) return 'לתיק';
  return { '#/voice': 'להודעות הקוליות', '#/today': 'להיום שלי', '#/control': 'למסך הבקרה' }[notifLink(n)] || 'לדף';
}
// ---------- חלון ההתראות של הפעמון: צר וצפוף, נפתח מתחת לפעמון ----------
const NOTIF_KIND = { followup_due: ['📅', 'מועד מעקב'], stale: ['⏳', 'לא טופל'], assigned: ['👤', 'שיוך'], morning: ['☀️', 'בוקר'], nudge: ['⏰', 'תזכורת'], urgent: ['❗', 'דחוף'], escalation: ['🔺', 'הסלמה'],
  weekly: ['📊', 'סיכום שבועי'], dashboard: ['📊', 'דשבורד יומי'], voice: ['📞', 'שיחה'], voicemail: ['🎙️', 'הודעה קולית'], import: ['📥', 'תיקים חדשים'], cancel: ['✋', 'בקשת ביטול'], worker_update: ['✍️', 'עדכון של עובד'], health: ['🩺', 'בדיקת תקינות'] };
function timeAgo(s) {
  const t = new Date(String(s).replace(' ', 'T')).getTime(); if (!t) return '';
  const m = Math.round((Date.now() - t) / 60000);
  if (m < 1) return 'עכשיו'; if (m < 60) return `לפני ${m} דק׳`; const h = Math.round(m / 60); if (h < 24) return `לפני ${h} שע׳`;
  const d = Math.round(h / 24); return d === 1 ? 'אתמול' : d < 7 ? `לפני ${d} ימים` : fdate(s);
}
async function showNotifications() {
  const old = document.getElementById('notifPanel'); if (old) { old.remove(); return; }
  const rows = await api('GET', '/api/notifications');
  const el = document.createElement('div'); el.id = 'notifPanel'; el.className = 'np';
  const unread = rows.filter((n) => !n.read_at).length;
  el.innerHTML = `<div class="np-head"><b>התראות</b>${unread ? `<span class="np-cnt">${unread} חדשות</span>` : ''}<button type="button" class="np-x" title="סגירה">✕</button></div>
    <div class="np-list">${rows.length ? rows.slice(0, 120).map((n) => { const href = notifLink(n); const [ic, kn] = NOTIF_KIND[n.kind] || ['🔔', n.kind];
      return `<div class="np-row ${n.read_at ? '' : 'unread'} ${href ? 'np-link' : ''}" ${href ? `data-href="${href}"` : ''} title="${esc(kn)}">
        <span class="np-ic">${ic}</span><div class="np-body"><div class="np-msg">${esc(n.message)}</div><div class="np-meta">${esc(kn)} · ${timeAgo(n.created_at)}</div></div></div>`; }).join('')
      : '<div class="np-empty">אין התראות 🎉</div>'}</div>`;
  document.body.appendChild(el);
  const close = () => { el.remove(); document.removeEventListener('mousedown', outside, true); document.removeEventListener('keydown', esc_); };
  const outside = (e) => { if (!el.contains(e.target) && !e.target.closest('#bell')) close(); };
  const esc_ = (e) => { if (e.key === 'Escape') close(); };
  setTimeout(() => { document.addEventListener('mousedown', outside, true); document.addEventListener('keydown', esc_); }, 0);
  el.querySelector('.np-x').onclick = close;
  el.querySelectorAll('.np-row[data-href]').forEach((r) => (r.onclick = () => { close(); location.hash = r.dataset.href; }));
  // פתיחת החלון = קריאה. מסמנים הכל כנקרא אוטומטית ומורידים את המספר מהפעמון
  const unreadIds = rows.filter((n) => !n.read_at).map((n) => n.id);
  if (unreadIds.length) { api('POST', '/api/notifications/read', { ids: unreadIds }).then(() => { const dot = document.querySelector('#bell .dot'); if (dot) dot.remove(); }).catch(() => {}); }
}

// ---------- כניסה / הגדרה ראשונית ----------
function renderLogin(needsSetup) {
  $app.innerHTML = `<div class="login-wrap"><div class="card login">
    <div class="login-logo"><img src="/favicon.ico" alt=""></div>
    <h1>${esc(state.orgName)}</h1>
    <p class="sub">${needsSetup ? 'הגדרה ראשונית – יצירת חשבון מנהל' : 'ניהול החזרות הוראות קבע – כניסה למערכת'}</p>
    <form id="f">
      ${needsSetup ? `<div class="field"><label>שם מלא</label><input type="text" name="full_name" required></div>
        <div class="field"><label>דוא"ל (לתזכורות)</label><input type="email" name="email"></div>` : ''}
      <div class="field"><label>שם משתמש</label><input type="text" name="username" autocomplete="username" required></div>
      <div class="field"><label>סיסמה${needsSetup ? ' (8 תווים לפחות)' : ''}</label><input type="password" name="password" autocomplete="${needsSetup ? 'new-password' : 'current-password'}" required></div>
      <button class="btn primary" style="width:100%;justify-content:center">${needsSetup ? 'יצירת מנהל וכניסה' : 'כניסה'}</button>
    </form>
    ${needsSetup ? '' : `<div id="altLogin" hidden>
      <div class="or-line"><span>או</span></div>
      <div id="gBtn" style="display:flex;justify-content:center;margin-bottom:10px"></div>
      <button type="button" class="alt-opt" id="phoneBtn" hidden><span class="ic">📞</span><span><b>כניסה עם קוד בשיחה קולית</b><small>הטלפון מצלצל ומקריא לך קוד – בלי סיסמה</small></span></button>
      <form id="phoneF" class="code-box" hidden>
        <h3>📞 כניסה עם קוד בשיחה קולית</h3>
        <p class="steps" id="phoneSteps">שלב 1 מתוך 2 – כותבים את הטלפון, והמערכת מתקשרת</p>
        <div class="field" id="phoneStep1"><label>מספר הטלפון שלך</label><input type="tel" id="phoneNum" inputmode="tel" autocomplete="tel" placeholder="05X-XXXXXXX" required></div>
        <div id="phoneStep2" hidden><div class="field"><label>הקוד שהוקרא לך בשיחה</label><input type="text" id="phoneCode" class="code-input" inputmode="numeric" autocomplete="one-time-code" maxlength="6" placeholder="••••••"></div></div>
        <button class="btn primary" id="phoneGo" style="width:100%;justify-content:center">התקשרו אליי עם קוד</button>
        <button type="button" class="back" id="phoneBack">→ חזרה</button>
      </form>
      <button type="button" class="alt-opt" id="codeBtn" hidden><span class="ic">✉️</span><span><b>כניסה עם קוד למייל</b><small>קוד נשלח למייל שלך – בלי סיסמה</small></span></button>
      <form id="codeF" hidden>
        <div class="field"><label>המייל שלך (כפי שמעודכן במערכת)</label><input type="email" name="email" id="codeEmail" autocomplete="email" required></div>
        <div id="codeStep2" hidden><div class="field"><label>הקוד שקיבלת במייל (6 ספרות)</label><input type="text" name="code" id="codeVal" inputmode="numeric" autocomplete="one-time-code" maxlength="6"></div></div>
        <button class="btn primary" id="codeGo" style="width:100%;justify-content:center">שליחת קוד למייל</button>
      </form>
    </div>`}
    </div></div>`;
  document.getElementById('f').onsubmit = async (e) => {
    e.preventDefault();
    try { await api('POST', needsSetup ? '/api/setup' : '/api/login', formData(e.target)); await boot(); } catch (err) { toast(err.message, true); }
  };
  if (!needsSetup) setupAltLogin();
}
// כניסה עם גוגל / קוד למייל – מוצגות רק כשהן הוגדרו
async function setupAltLogin() {
  let o; try { o = await api('GET', '/api/login/options'); } catch (_) { return; }
  const box = document.getElementById('altLogin'); if (!box || (!o.email && !o.googleClientId && !o.phone)) return;
  box.hidden = false;
  if (o.phone) {
    const btn = document.getElementById('phoneBtn'), f = document.getElementById('phoneF'), go = document.getElementById('phoneGo');
    btn.hidden = false;
    btn.onclick = () => { btn.hidden = true; f.hidden = false; document.getElementById('phoneNum').focus(); };
    document.getElementById('phoneBack').onclick = () => { f.hidden = true; btn.hidden = false; };
    document.getElementById('phoneCode').oninput = (e) => { e.target.value = e.target.value.replace(/\D/g, ''); if (e.target.value.length === 6) f.requestSubmit(); };
    let sent = false;
    f.onsubmit = async (e) => {
      e.preventDefault(); go.disabled = true;
      const phone = document.getElementById('phoneNum').value.trim();
      try {
        if (!sent) {
          await api('POST', '/api/login/phone-code', { phone });
          sent = true; document.getElementById('phoneStep2').hidden = false; document.getElementById('phoneCode').focus();
          document.getElementById('phoneSteps').textContent = 'שלב 2 מתוך 2 – הטלפון יצלצל בעוד רגע. מקלידים את 6 הספרות שהוקראו';
          go.textContent = 'כניסה'; toast('אם המספר רשום במערכת – הטלפון יצלצל בעוד רגע ויוקרא לך קוד.');
        } else { await api('POST', '/api/login/phone-verify', { phone, code: document.getElementById('phoneCode').value }); await boot(); }
      } catch (err) { toast(err.message, true); }
      go.disabled = false;
    };
  }
  if (o.email) {
    const btn = document.getElementById('codeBtn'), f = document.getElementById('codeF'), go = document.getElementById('codeGo');
    btn.hidden = false;
    btn.onclick = () => { btn.hidden = true; f.hidden = false; document.getElementById('codeEmail').focus(); };
    let sent = false;
    f.onsubmit = async (e) => {
      e.preventDefault(); go.disabled = true;
      const email = document.getElementById('codeEmail').value.trim();
      try {
        if (!sent) {
          await api('POST', '/api/login/email-code', { email });
          sent = true; document.getElementById('codeStep2').hidden = false; document.getElementById('codeVal').focus();
          go.textContent = 'כניסה'; toast('אם המייל רשום במערכת – נשלח אליו קוד. הוא בתוקף ל-10 דקות.');
        } else { await api('POST', '/api/login/email-verify', { email, code: document.getElementById('codeVal').value }); await boot(); }
      } catch (err) { toast(err.message, true); }
      go.disabled = false;
    };
  }
  if (o.googleClientId) {
    const init = () => {
      window.google.accounts.id.initialize({ client_id: o.googleClientId, callback: async (r) => {
        try { await api('POST', '/api/login/google', { credential: r.credential }); await boot(); } catch (err) { toast(err.message, true); }
      } });
      window.google.accounts.id.renderButton(document.getElementById('gBtn'), { theme: 'outline', size: 'large', text: 'signin_with', locale: 'he', width: 300 });
    };
    if (window.google && window.google.accounts) init();
    else { const sc = document.createElement('script'); sc.src = 'https://accounts.google.com/gsi/client'; sc.async = true; sc.onload = init; document.head.appendChild(sc); }
  }
}

// ---------- מסך ראשי ----------
const VIEWS = [['active', 'פעילים'], ['due', 'הגיע מועד מעקב'], ['new', 'חדשים'], ['waiting', 'ממתינים'], ['mine', 'התיקים שלי'], ['closed', 'סגורים'], ['all', 'הכל']];

async function renderDashboard() {
  const [stats] = await Promise.all([api('GET', '/api/stats'), loadUsers(), loadSources()]);
  state.stats = stats;
  $app.innerHTML = shell('cases', `
    <div class="page-head"><div><h1>כל התיקים</h1>
      <p class="sub">${stats.lastImport ? `ייבוא אחרון: ${esc(stats.lastImport.filename)} (${fdate(stats.lastImport.created_at)})` : 'טרם יובאו נתונים'}</p></div>
      <div class="row">${can('add_manual') ? '<button class="btn" id="addManual">הוספת תיק ידנית</button>' : ''}${can('export') ? '<a class="btn" href="/api/export.xlsx">ייצוא ל-Excel</a><a class="btn primary-soft" href="#/reports">📑 דוחות</a>' : ''}${can('import') ? '<a class="btn primary" href="#/import">ייבוא קובץ חודשי</a>' : ''}</div></div>
    ${!stats.lastImport ? `<div class="notice info">אין עדיין נתונים במערכת. ${isAdmin() ? '<a href="#/import">העלו את קובץ ההחזרות החודשי</a> כדי ליצור תיקים.' : 'מנהל המערכת צריך להעלות את קובץ ההחזרות החודשי.'}</div>` : ''}
    <div class="kpis">
      <div class="kpi" data-view="open"><div class="label">תיקים פתוחים</div><div class="value">${stats.open_cases || 0}</div><div class="hint">${state.unassigned ? `${state.unassigned} ללא מטפל` : '&nbsp;'}</div></div>
      <div class="kpi" data-view="open"><div class="label">סכום החזרות בתיקים פתוחים</div><div class="value">${money(stats.open_amount)}</div><div class="hint">${stats.open_events} חיובים שחזרו</div></div>
      <div class="kpi" data-view="new"><div class="label">תיקים חדשים</div><div class="value">${stats.new_cases || 0}</div><div class="hint">טרם החל טיפול</div></div>
      <div class="kpi" data-view="waiting"><div class="label">ממתינים להמשך טיפול</div><div class="value">${stats.waiting_cases || 0}</div><div class="hint">${stats.due_cases ? `<span class="overdue">${stats.due_cases} הגיע מועד המעקב</span>` : 'ממתין לחודש הבא'}</div></div>
    </div>
    <div class="toolbar">
      <div class="tabs" id="tabs">${VIEWS.map(([k, l]) => `<button data-view="${k}" class="${state.view === k ? 'active' : ''}">${l}</button>`).join('')}</div>
      <div class="spacer"></div>
      <select id="fSource" class="inline-select"><option value="">כל סוגי הקבצים</option>${state.sources.map((x) => `<option value="${x.id}" ${String(x.id) === state.source ? 'selected' : ''}>${esc(x.name)}</option>`).join('')}</select>
      <select id="fAssignee" class="inline-select"><option value="">כל המטפלים</option><option value="none" ${state.assignee === 'none' ? 'selected' : ''}>ללא מטפל</option>
        ${state.users.map((u) => `<option value="${u.id}" ${String(u.id) === state.assignee ? 'selected' : ''}>${esc(u.full_name)}</option>`).join('')}</select>
      <select id="fVoice" class="inline-select"><option value="">הודעה קולית – הכל</option><option value="none" ${state.voice === 'none' ? 'selected' : ''}>📵 עוד לא נשלחה הודעה</option><option value="sent" ${state.voice === 'sent' ? 'selected' : ''}>📞 כבר נשלחה הודעה</option><option value="unreached" ${state.voice === 'unreached' ? 'selected' : ''}>🔕 לא ענה וגם לא התקשר חזרה</option><option value="answered" ${state.voice === 'answered' ? 'selected' : ''}>✅ ענה לשיחה</option><option value="called_back" ${state.voice === 'called_back' ? 'selected' : ''}>↩️ התקשר חזרה בעצמו</option><option value="left" ${state.voice === 'left' ? 'selected' : ''}>🎙️ השאיר הודעה</option><option value="left_open" ${state.voice === 'left_open' ? 'selected' : ''}>🎙️ השאיר הודעה – ממתין לטיפול</option></select>
      <input type="search" class="search" id="q" placeholder="חיפוש: שם, מזהה או טלפון" value="${esc(state.q)}">
      ${caseViewToggle()}${densityToggle()}
    </div>
    <div id="bulk"></div>
    <div class="table-wrap" id="tbl"><div class="empty">טוען…</div></div>`);
  bindShell();
  document.querySelectorAll('[data-view]').forEach((b) => b.addEventListener('click', () => { state.view = b.dataset.view; state.selected.clear(); renderDashboard(); }));
  document.getElementById('fAssignee').onchange = (e) => { state.assignee = e.target.value; loadTable(); };
  const am = document.getElementById('addManual'); if (am) am.onclick = () => manualDialog();
  document.getElementById('fSource').onchange = (e) => { state.source = e.target.value; loadTable(); };
  document.getElementById('fVoice').onchange = (e) => { state.voice = e.target.value; state.selected.clear(); loadTable(); };
  let qt; document.getElementById('q').oninput = (e) => { clearTimeout(qt); qt = setTimeout(() => { state.q = e.target.value; loadTable(); }, 250); };
  loadTable();
}

// האם נשלחה הודעה קולית על התיק (מוצג מתחת לסטטוס ברשימת התיקים)
function voiceTag(r) {
  if (!r.voice_count) return '<div class="vtag vtag-none" title="עוד לא נשלחה הודעה קולית על התיק">📵 לא נשלחה הודעה</div>';
  const [st, at, ls] = String(r.last_voice || '').split('|');
  const L = { queued: 'ממתינה לשליחה', sending: 'בשליחה', sent: 'נשלחה', answered: 'ענה', no_answer: 'לא ענה', replied: 'הגיב', failed: 'נכשלה' };
  const heard = ls === 'full' ? ' · שמע הכל' : '';
  const left = r.left_msg == null ? '' : `<div class="vtag ${+r.left_msg ? '' : 'vtag-left'}" title="האדם השאיר הודעה קולית">🎙️ השאיר הודעה${+r.left_msg ? ' · טופל ✓' : ' · ממתין לטיפול'}</div>`;
  const office = r.went_office ? '<div class="vtag" title="לחץ לעבור למשרד">☎️ עבר למשרד</div>' : '';
  const back = r.called_back ? '<div class="vtag" title="התקשר בעצמו חזרה לקו אחרי שקיבל הודעה">↩️ התקשר חזרה</div>' : '';
  const unreached = !r.answered_any && !r.called_back && !['queued', 'sending'].includes(st) ? '<div class="vtag vtag-none" title="לא ענה לאף שיחה ולא התקשר חזרה">🔕 לא ענה ולא חזר</div>' : '';
  return `<div class="vtag" title="${r.voice_count} הודעות קוליות · האחרונה ${esc(at ? fdate(at) : '')}">📞 ${esc(L[st] || 'נשלחה')}${heard}${r.voice_count > 1 ? ` (${r.voice_count})` : ''}</div>${unreached}${back}${left}${office}`;
}
// ---------- התראות על המסך (Windows / טלפון) – גם כשעובדים בתוכנה אחרת ----------
const pushSupported = () => 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;
let pushActive = false;
const b64ToU8 = (b) => { const p = '='.repeat((4 - (b.length % 4)) % 4); const r = atob((b + p).replace(/-/g, '+').replace(/_/g, '/')); return Uint8Array.from([...r].map((c) => c.charCodeAt(0))); };
async function ensurePush(ask) {
  if (!pushSupported()) { if (ask) toast('הדפדפן הזה לא תומך בהתראות על המסך. מומלץ Chrome או Edge.', true); return false; }
  let perm = Notification.permission;
  if (perm === 'default' && ask) perm = await Notification.requestPermission();
  if (perm !== 'granted') { if (ask) toast(perm === 'denied' ? 'ההתראות חסומות בדפדפן. לחץ על סמל המנעול ליד כתובת האתר ← התראות ← לאפשר.' : 'לא אושר', true); return false; }
  try {
    const reg = await navigator.serviceWorker.register('/sw.js'); await navigator.serviceWorker.ready;
    const { key } = await api('GET', '/api/push/key');
    let sub = await reg.pushManager.getSubscription();
    if (!sub) sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: b64ToU8(key) });
    await api('POST', '/api/push/subscribe', { sub: sub.toJSON() });
    pushActive = true; return true;
  } catch (e) { if (ask) toast('לא הצלחתי להפעיל התראות: ' + e.message, true); return false; }
}
function pushBanner() {
  if (!pushSupported() || Notification.permission !== 'default' || document.getElementById('pushBan')) return;
  try { if (localStorage.getItem('pushBanHide') === '1') return; } catch (_) { /* */ }
  const el = document.createElement('div'); el.id = 'pushBan'; el.className = 'push-ban';
  el.innerHTML = `🔔 <span>שיקפוץ חלון על המסך כשמישהו משאיר הודעה קולית – <b>גם כשאתה עובד בתוכנה אחרת</b>?</span> <button type="button" class="btn sm primary" id="pbYes">להפעיל</button> <button type="button" class="btn sm" id="pbNo">לא עכשיו</button>`;
  document.body.appendChild(el);
  el.querySelector('#pbYes').onclick = async () => { el.remove(); if (await ensurePush(true)) toast('ההתראות הופעלו במחשב הזה ✓'); };
  el.querySelector('#pbNo').onclick = () => { el.remove(); try { localStorage.setItem('pushBanHide', '1'); } catch (_) { /* */ } };
}
if ('serviceWorker' in navigator) navigator.serviceWorker.addEventListener('message', (e) => { if (e.data && e.data.go) location.href = e.data.go; });

// ---------- התקנה כאפליקציה (אייקון בשולחן העבודה / בטלפון) ----------
let installEvt = null;
window.addEventListener('beforeinstallprompt', (e) => { e.preventDefault(); installEvt = e; document.querySelectorAll('.install-btn').forEach((b) => (b.hidden = false)); });
window.addEventListener('appinstalled', () => { installEvt = null; document.querySelectorAll('.install-btn').forEach((b) => (b.hidden = true)); toast('התוכנה הותקנה ✓ – יש אייקון בשולחן העבודה'); });
if ('serviceWorker' in navigator) navigator.serviceWorker.register('/sw.js').catch(() => {});
document.addEventListener('click', async (e) => {
  if (!e.target.closest('.install-btn')) return;
  if (!installEvt) { toast('בכרום: תפריט ⋮ ← "העברה, שיתוף ושמירה" / "התקנת האפליקציה". בטלפון: ⋮ ← "הוספה למסך הבית".'); return; }
  installEvt.prompt(); const r = await installEvt.userChoice.catch(() => null); if (r && r.outcome === 'accepted') installEvt = null;
});
const isStandalone = () => window.matchMedia && window.matchMedia('(display-mode: standalone)').matches;

// ---------- חלון קופץ כשמישהו משאיר הודעה קולית (בודק כל 30 שניות) ----------
let popupTimer = null, popupLast = 0;
function startPopups() {
  if (popupTimer || !state.me) return;
  if (pushSupported() && Notification.permission === 'granted') ensurePush(false); else setTimeout(pushBanner, 2500);
  const tick = async () => {
    if (!state.me) return;
    try {
      const r = await api('GET', '/api/popups?after=' + popupLast);
      // כשההתראה של Windows פעילה והאתר ברקע – מספיקה ההתראה של Windows (שלא יקפוץ פעמיים)
      // במחשב שבו הופעלה התראת Windows – רק היא קופצת (לא שני חלונות על אותה הודעה)
      if (popupLast && r.cfg.enabled && !pushActive) r.items.forEach((it) => showPopup(it, r.cfg));
      popupLast = r.last || popupLast;
    } catch (_) { /* */ }
  };
  tick(); popupTimer = setInterval(tick, 30000);
}
function popupBeep() {
  try { const C = new (window.AudioContext || window.webkitAudioContext)(); [0, 0.18].forEach((t) => { const o = C.createOscillator(), g = C.createGain(); o.frequency.value = 880; o.connect(g); g.connect(C.destination);
    g.gain.setValueAtTime(0.12, C.currentTime + t); g.gain.exponentialRampToValueAtTime(0.001, C.currentTime + t + 0.15); o.start(C.currentTime + t); o.stop(C.currentTime + t + 0.16); }); } catch (_) { /* */ }
}
function showPopup(it, cfg) {
  let box = document.getElementById('popups');
  if (!box) { box = document.createElement('div'); box.id = 'popups'; document.body.appendChild(box); }
  const el = document.createElement('div'); el.className = 'popup-card';
  el.innerHTML = `<button type="button" class="popup-x" title="סגירה">✕</button><div class="popup-title">${esc(it.title)}</div><div class="popup-text">${esc(it.text).replace(/\n/g, '<br>')}</div>
    <div class="row"><a class="btn sm primary" href="${esc(it.link)}">🎧 לשמיעה</a><button type="button" class="btn sm popup-close">סגירה</button></div>`;
  const close = () => el.remove();
  el.querySelector('.popup-x').onclick = close; el.querySelector('.popup-close').onclick = close; el.querySelector('a').addEventListener('click', close);
  box.appendChild(el);
  if (cfg.sound) popupBeep();
  if (cfg.seconds > 0) setTimeout(close, cfg.seconds * 1000);
}
// ---------- נגן הקלטות: גל קול, מהירות, והתמלול נצבע תוך כדי השמעה ----------
const VP_SPEEDS = [1, 1.25, 1.5, 2];
function vpBars(seed, n = 40) { let x = 0; for (const ch of String(seed)) x = (x * 31 + ch.charCodeAt(0)) >>> 0; return Array.from({ length: n }, (_, i) => { x = (x * 1103515245 + 12345) >>> 0; return 0.25 + ((x >>> 16) % 1000) / 1333 + 0.12 * Math.sin(i / 2.3); }); }
function enhanceAudio(a) {
  if (a.dataset.vpDone) return; a.dataset.vpDone = '1';
  a.removeAttribute('controls'); a.style.display = 'none';
  const box = document.createElement('div'); box.className = 'vplayer';
  const bars = vpBars(a.getAttribute('src'));
  box.innerHTML = `<button type="button" class="vp-play" title="השמעה">▶</button><div class="vp-wave" title="לחיצה = קפיצה למקום">${bars.map((h) => `<span style="height:${Math.round(4 + h * 22)}px"></span>`).join('')}</div>
    <span class="vp-time" dir="ltr">0:00</span><button type="button" class="vp-speed" title="מהירות השמעה">×1</button><a class="vp-dl" href="${a.getAttribute('src')}" download title="הורדת ההקלטה">⬇</a>`;
  a.after(box);
  const row = a.closest('tr') || a.closest('.card');
  const tr = row && row.querySelector('.tr-text');
  let words = [];
  if (tr && !tr.dataset.vpw) { tr.dataset.vpw = '1'; const t = tr.textContent; tr.innerHTML = t.split(/(\s+)/).map((w) => (/\s+/.test(w) ? w : `<span class="w">${esc(w)}</span>`)).join(''); }
  if (tr) words = [...tr.querySelectorAll('.w')];
  const play = box.querySelector('.vp-play'), spans = [...box.querySelectorAll('.vp-wave span')], time = box.querySelector('.vp-time'), sp = box.querySelector('.vp-speed');
  const fmt = (x) => (Number.isFinite(x) ? `${Math.floor(x / 60)}:${String(Math.floor(x % 60)).padStart(2, '0')}` : '0:00');
  const paint = () => {
    const d = a.duration || 0, f = d ? a.currentTime / d : 0;
    spans.forEach((b, i) => b.classList.toggle('on', i / spans.length < f));
    time.textContent = d ? `${fmt(a.currentTime)} / ${fmt(d)}` : fmt(a.currentTime);
    if (words.length) { const k = Math.floor(f * words.length); words.forEach((w, i) => w.classList.toggle('said', a.currentTime > 0 && i < k)); }
  };
  play.onclick = () => { document.querySelectorAll('audio.vp').forEach((o) => { if (o !== a) o.pause(); }); if (a.paused) a.play().catch((e) => toast('לא הצלחתי להשמיע: ' + e.message, true)); else a.pause(); };
  a.addEventListener('play', () => { play.textContent = '⏸'; box.classList.add('playing'); });
  a.addEventListener('pause', () => { play.textContent = '▶'; box.classList.remove('playing'); });
  a.addEventListener('ended', () => { play.textContent = '▶'; box.classList.remove('playing'); });
  a.addEventListener('timeupdate', paint); a.addEventListener('loadedmetadata', paint);
  box.querySelector('.vp-wave').onclick = (e) => {
    const r = e.currentTarget.getBoundingClientRect(), f = (r.right - e.clientX) / r.width; // מימין לשמאל
    const go = () => { a.currentTime = Math.max(0, Math.min(a.duration || 0, f * (a.duration || 0))); paint(); };
    if (a.readyState >= 1) go(); else { a.preload = 'metadata'; a.addEventListener('loadedmetadata', go, { once: true }); a.load(); }
  };
  let si = 0; sp.onclick = () => { si = (si + 1) % VP_SPEEDS.length; a.playbackRate = VP_SPEEDS[si]; sp.textContent = '×' + VP_SPEEDS[si]; };
}
new MutationObserver(() => document.querySelectorAll('audio.vp:not([data-vp-done])').forEach(enhanceAudio)).observe(document.documentElement, { childList: true, subtree: true });
async function loadTable() {
  const params = new URLSearchParams({ view: state.view, q: state.q, assignee: state.assignee, source: state.source, voice: state.voice || '' });
  const rows = await api('GET', '/api/cases?' + params);
  const t = todayIso();
  const el = document.getElementById('tbl');
  if (!el) return;
  if (!rows.length) { el.innerHTML = '<div class="empty">אין תיקים להצגה</div>'; renderBulk(); return; }
  if (caseViewMode() === 'person') return renderPersonTable(el, rows, t);
  const total = rows.reduce((s, r) => s + (caseOpenAmt(r) || 0), 0);
  const list = applySort(rows, { name: (r) => r.full_name || '', ext: (r) => +r.external_id || r.external_id || '', amt: (r) => caseOpenAmt(r) || 0, type: (r) => srcLabel(r), reason: (r) => r.reasons || r.methods || '',
    status: (r) => STATUS_ORDER[r.status] ?? 9, who: (r) => r.assignee || '', last: (r) => r.last_action_at || '', next: (r) => r.next_followup_date || '' });
  el.innerHTML = `${sortNote()}<table><thead><tr>
    <th style="width:32px"><input type="checkbox" id="selAll"></th>
    ${sortTh('name', 'שם מלא')}${sortTh('ext', 'מזהה איש קשר')}<th>טלפון</th>${sortTh('amt', 'סכום כולל', 'num')}${sortTh('type', 'סוג / סעיף חיוב')}${sortTh('reason', 'סיבת החזרה')}${sortTh('status', 'סטטוס טיפול')}${sortTh('who', 'מטפל אחראי')}${sortTh('last', 'טיפול אחרון')}${sortTh('next', 'מעקב הבא')}<th>פעולות</th>
  </tr></thead><tbody>
  ${list.map((r) => `<tr class="clickable" data-id="${r.id}">
    <td onclick="event.stopPropagation()"><input type="checkbox" class="sel" value="${r.id}" ${state.selected.has(r.id) ? 'checked' : ''}></td>
    <td>${can('people') ? `<a href="#/person/${r.contact_id}" onclick="event.stopPropagation()" title="לכרטיס איש הקשר"><strong>${esc(r.full_name || '(ללא שם)')}</strong></a>` : `<strong>${esc(r.full_name || '(ללא שם)')}</strong>`}${r.events_count > 1 ? `<div class="muted small">${r.events_count} חיובים${r.resolved_events && !caseClosed(r) ? ` · ${r.resolved_events} הוסדרו` : ''}</div>` : ''}</td>
    <td class="nowrap">${esc(r.external_id)}</td>
    <td class="nowrap">${phone(r.phone1 || r.phone2 || r.phone3)}</td>
    <td class="num"><strong>${r.source_kind === 'payment_methods' && !r.total_amount ? '—' : money(caseOpenAmt(r))}</strong>${!caseClosed(r) && r.resolved_events ? `<div class="pbar" title="הוסדר ${money(r.resolved_amount)} מתוך ${money(r.total_amount)}"><i style="width:${Math.round((100 * r.resolved_amount) / (r.total_amount || 1))}%"></i></div><div class="small ok-txt">✓ הוסדר ${Math.round((100 * r.resolved_amount) / (r.total_amount || 1))}% · ${money(r.resolved_amount)}</div>` : ''}</td>
    <td><div class="reasons" title="${esc(srcLabel(r))}">${esc(r.events_count > 1 ? (r.source_name || srcLabel(r)) : srcLabel(r))}</div>${typeSummary(r)}</td>
    <td><div class="reasons" title="${esc(r.reasons || r.methods)}">${esc(r.reasons || r.methods || '')}</div></td>
    <td>${r.status === 'new' ? '' : badge(r.status)}${voiceTag(r)}</td>
    <td class="nowrap">${r.assignee ? esc(r.assignee) : '<span class="muted">—</span>'}</td>
    <td class="nowrap small">${r.last_action_at ? fdate(r.last_action_at.slice(0, 10)) : '<span class="muted">—</span>'}</td>
    <td class="nowrap small ${r.next_followup_date && r.next_followup_date <= t && !['resolved', 'unresolvable'].includes(r.status) ? 'overdue' : ''}">${r.next_followup_date ? fdate(r.next_followup_date) : '<span class="muted">—</span>'}</td>
    <td class="nowrap" onclick="event.stopPropagation()"><button class="btn sm primary" data-call="${r.id}">תיעוד שיחה</button> <button class="btn sm" data-assign="${r.id}" data-cur="${r.assigned_user_id || ''}">שיוך</button></td>
  </tr>`).join('')}</tbody>
  <tfoot><tr><td></td><td colspan="3" class="muted small">${rows.length} תיקים</td><td class="num"><strong>${money(total)}</strong></td><td colspan="7"></td></tr></tfoot></table>`;
  bindSort(el);
  el.querySelectorAll('tr.clickable').forEach((tr) => tr.addEventListener('click', () => { location.hash = '#/case/' + tr.dataset.id; }));
  el.querySelectorAll('[data-assign]').forEach((b) => b.addEventListener('click', () => assignDialog([+b.dataset.assign], b.dataset.cur)));
  el.querySelectorAll('[data-call]').forEach((b) => b.addEventListener('click', () => { const r = rows.find((x) => x.id === +b.dataset.call); outcomeDialog(r, loadTable); }));
  el.querySelectorAll('.sel').forEach((c) => c.addEventListener('change', () => { c.checked ? state.selected.add(+c.value) : state.selected.delete(+c.value); renderBulk(); }));
  document.getElementById('selAll').onchange = (e) => { el.querySelectorAll('.sel').forEach((c) => { c.checked = e.target.checked; c.checked ? state.selected.add(+c.value) : state.selected.delete(+c.value); }); renderBulk(); };
  renderBulk();
}
document.addEventListener('change', (e) => {
  if (!e.target.classList || !e.target.classList.contains('sc-col')) return;
  const box = e.target.closest('.card'); const h = box.querySelector('[name=sort_columns]');
  h.value = [...box.querySelectorAll('.sc-col:checked')].map((c) => c.value).join(',') || 'none';
  h.dispatchEvent(new Event('change', { bubbles: true }));
  if (state.prefs) state.prefs.sortCols = h.value || 'none';
});
// ---------- מיון בלחיצה על כותרת עמודה (נשמר לכל עובד בדפדפן) ----------
const SORT_DEFAULT_COLS = 'name,amt,next';
const sortCols = () => String((state.prefs && state.prefs.sortCols) || SORT_DEFAULT_COLS).split(',').filter((x) => x && x !== 'none');
function tSort() { let v; try { v = JSON.parse(localStorage.getItem('caseSort') || 'null'); } catch (_) { v = null; } return v && v.key && sortCols().includes(v.key) ? v : { key: '', dir: 1 }; }
function sortTh(key, label, cls = '') {
  if (!sortCols().includes(key)) return `<th class="${cls}">${label}</th>`;
  const s = tSort(), on = s.key === key;
  return `<th class="sortable ${on ? 'sorted' : ''} ${cls}" data-sort="${key}" title="לחיצה – מיון לפי ${label.replace(/<[^>]+>/g, '')}">${label}<span class="sarr">${on ? (s.dir > 0 ? '▲' : '▼') : '⇅'}</span></th>`;
}
const SORT_DESC_FIRST = ['amt', 'last'];
function bindSort(el) {
  el.querySelectorAll('th[data-sort]').forEach((th) => th.addEventListener('click', () => {
    const s = tSort(), k = th.dataset.sort, first = SORT_DESC_FIRST.includes(k) ? -1 : 1;
    let n;
    if (s.key !== k) n = { key: k, dir: first };
    else if (s.dir === first) n = { key: k, dir: -first };
    else n = { key: '', dir: 1 }; // לחיצה שלישית – חזרה לסדר הרגיל
    try { localStorage.setItem('caseSort', JSON.stringify(n)); } catch (_) { /* */ }
    loadTable();
  }));
  const r = el.querySelector('#sortReset'); if (r) r.onclick = () => { try { localStorage.removeItem('caseSort'); } catch (_) { /* */ } loadTable(); };
}
const STATUS_ORDER = { new: 0, in_progress: 1, waiting: 2, resolved: 3, unresolvable: 4 };
const SORT_LABEL = { name: 'שם', ext: 'מזהה', amt: 'סכום', type: 'סוג', reason: 'סיבת החזרה', status: 'סטטוס', who: 'מטפל', last: 'טיפול אחרון', next: 'מעקב הבא', voice: 'הודעה קולית' };
function applySort(list, get) {
  const s = tSort(); if (!s.key || !get[s.key]) return list;
  const g = get[s.key];
  return list.map((x, i) => [x, g(x), i]).sort((a, b) => {
    const A = a[1], B = b[1];
    const ea = A === '' || A == null, eb = B === '' || B == null;
    if (ea || eb) return ea && eb ? a[2] - b[2] : ea ? 1 : -1; // ריקים תמיד בסוף
    const c = typeof A === 'number' && typeof B === 'number' ? A - B : String(A).localeCompare(String(B), 'he', { numeric: true });
    return c ? c * s.dir : a[2] - b[2];
  }).map((x) => x[0]);
}
function sortNote() {
  const s = tSort(); if (!s.key) return '';
  const W = { name: ['א׳ עד ת׳', 'ת׳ עד א׳'], amt: ['מהקטן לגדול', 'מהגדול לקטן'], next: ['מהקרוב לרחוק', 'מהרחוק לקרוב'], last: ['מהישן לחדש', 'מהחדש לישן'] }[s.key] || ['עולה', 'יורד'];
  return `<div class="sort-note">ממוין לפי <b>${SORT_LABEL[s.key] || ''}</b> (${s.dir > 0 ? W[0] : W[1]}) · <button type="button" class="linkbtn" id="sortReset">חזרה לסדר הרגיל (לפי דחיפות)</button></div>`;
}
// ---------- מסך התיקים "לפי אדם": שורה אחת לכל אדם, ותגית צבעונית לכל סוג ----------
const TYPE_COLORS = ['#2563eb', '#7c3aed', '#0d9488', '#d97706', '#db2777', '#4b5563'];
function caseViewMode() { try { return localStorage.getItem('caseView') === 'case' ? 'case' : 'person'; } catch (_) { return 'person'; } }
function caseViewToggle() {
  const m = caseViewMode();
  return `<span class="dens-seg cview-seg" title="איך להציג את הרשימה"><button type="button" data-cview="person" class="${m === 'person' ? 'on' : ''}">👤 לפי אדם</button><button type="button" data-cview="case" class="${m === 'case' ? 'on' : ''}">🗂️ לפי תיק</button></span>`;
}
document.addEventListener('click', (e) => {
  const b = e.target.closest('[data-cview]'); if (!b) return;
  try { localStorage.setItem('caseView', b.dataset.cview); } catch (_) { /* */ }
  document.querySelectorAll('[data-cview]').forEach((x) => x.classList.toggle('on', x.dataset.cview === b.dataset.cview));
  loadTable();
});
function typeColor(r) { const i = state.sources.findIndex((x) => x.id === r.source_id); return TYPE_COLORS[(i < 0 ? 0 : i) % TYPE_COLORS.length]; }
// מעקב לכל סוג: האם כבר יצאה הודעה קולית על התיק הזה
function voiceSent(r) {
  const [st, at] = String(r.last_voice || '').split('|');
  if (!r.voice_count) return '<span class="vsent no" title="עוד לא נשלחה הודעה קולית על הסוג הזה">📵 לא נשלח</span>';
  if (st === 'queued' || st === 'sending') return '<span class="vsent wait" title="הודעה ממתינה ליציאה">⏳ ממתין</span>';
  return `<span class="vsent yes" title="${r.voice_count} הודעות קוליות על הסוג הזה · אחרונה ${at ? fdate(at.slice(0, 10)) : ''}">📞 נשלח${r.voice_count > 1 ? ' ×' + r.voice_count : ''}${at ? ' · ' + at.slice(8, 10) + '/' + at.slice(5, 7) : ''}</span>`;
}
function renderPersonTable(el, rows, t) {
  const people = [], byId = new Map();
  for (const r of rows) {
    let p = byId.get(r.contact_id);
    if (!p) { p = { id: r.contact_id, cases: [] }; byId.set(r.contact_id, p); people.push(p); }
    p.cases.push(r);
  }
  const total = rows.reduce((s, r) => s + (caseOpenAmt(r) || 0), 0);
  const pAmt = (p) => p.cases.reduce((s, r) => s + (caseOpenAmt(r) || 0), 0);
  const sorted = applySort(people, { name: (p) => p.cases[0].full_name || '', ext: (p) => +p.cases[0].external_id || p.cases[0].external_id || '', amt: pAmt, type: (p) => p.cases.map((r) => r.source_name || '').join(', '),
    reason: (p) => p.cases[0].reasons || p.cases[0].methods || '', voice: (p) => Math.max(...p.cases.map((r) => r.voice_count || 0)), who: (p) => [...new Set(p.cases.map((r) => r.assignee).filter(Boolean))].join(' · '),
    last: (p) => p.cases.map((r) => r.last_action_at || '').sort().pop(), next: (p) => p.cases.map((r) => r.next_followup_date).filter(Boolean).sort()[0] || '' });
  const isSel = (p) => p.cases.every((r) => state.selected.has(r.id));
  const lastVoice = (p) => p.cases.filter((r) => r.voice_count).sort((a, b) => String(b.last_voice || '').split('|')[1]?.localeCompare(String(a.last_voice || '').split('|')[1] || '') || 0)[0];
  const chip = (r) => `<button type="button" class="tchip2" style="--tc:${typeColor(r)}" data-chip="${r.id}" title="לחיצה: אפשרויות על ${esc(r.source_name || 'התיק')} בלבד"><i></i>${esc(r.source_name || srcLabel(r) || 'תיק')} <b>${r.source_kind === 'payment_methods' && !r.total_amount ? '' : money(caseOpenAmt(r))}</b>${badge(r.status)}${voiceSent(r)}<span class="caret">▾</span></button>`;
  el.innerHTML = `${sortNote()}<table class="ptable"><thead><tr>
    <th style="width:32px"><input type="checkbox" id="selAll"></th>
    ${sortTh('name', 'שם מלא')}${sortTh('ext', 'מזהה איש קשר')}<th>טלפון</th>${sortTh('amt', 'סכום פתוח', 'num')}${sortTh('type', 'סוג <span class="muted small">(לחיצה על תגית = אפשרויות)</span>')}${sortTh('reason', 'סיבת החזרה')}${sortTh('voice', 'הודעה קולית')}${sortTh('who', 'מטפל אחראי')}${sortTh('last', 'טיפול אחרון')}${sortTh('next', 'מעקב הבא')}<th>פעולות</th>
  </tr></thead><tbody>
  ${sorted.map((p) => {
    const r0 = p.cases[0], cs = p.cases;
    const amt = cs.reduce((s, r) => s + (caseOpenAmt(r) || 0), 0);
    const evs = cs.reduce((s, r) => s + (r.events_count || 0), 0);
    const who = [...new Set(cs.map((r) => r.assignee).filter(Boolean))];
    const reasons = [...new Set(cs.flatMap((r) => String(r.reasons || r.methods || '').split(/\s*,\s*/)).filter(Boolean))].join(', ');
    const last = cs.map((r) => r.last_action_at || '').sort().pop();
    const open = cs.filter((r) => !caseClosed(r) && r.next_followup_date).map((r) => r.next_followup_date).sort()[0];
    const nf = open || cs.map((r) => r.next_followup_date).filter(Boolean).sort()[0];
    const lv = lastVoice(p);
    return `<tr class="clickable" data-id="${r0.id}">
    <td onclick="event.stopPropagation()"><input type="checkbox" class="psel" value="${cs.map((r) => r.id).join(',')}" ${isSel(p) ? 'checked' : ''}></td>
    <td class="pname">${can('people') ? `<a href="#/person/${p.id}" onclick="event.stopPropagation()" title="לכרטיס איש הקשר"><strong>${esc(r0.full_name || '(ללא שם)')}</strong></a>` : `<strong>${esc(r0.full_name || '(ללא שם)')}</strong>`}${evs > 1 ? `<div class="muted small">${evs} חיובים${cs.length > 1 ? ` · ${cs.length} סוגים` : ''}</div>` : ''}</td>
    <td class="nowrap">${esc(r0.external_id)}</td>
    <td class="nowrap">${phone(r0.phone1 || r0.phone2 || r0.phone3)}</td>
    <td class="num"><strong>${money(amt)}</strong></td>
    <td class="chips" onclick="event.stopPropagation()">${cs.map(chip).join('')}</td>
    <td><div class="reasons" title="${esc(reasons)}">${esc(reasons)}</div></td>
    <td>${lv ? voiceTag(lv) : voiceTag(r0)}</td>
    <td class="nowrap">${who.length ? esc(who.join(' · ')) : '<span class="muted">—</span>'}</td>
    <td class="nowrap small">${last ? fdate(last.slice(0, 10)) : '<span class="muted">—</span>'}</td>
    <td class="nowrap small ${open && open <= t ? 'overdue' : ''}">${nf ? fdate(nf) : '<span class="muted">—</span>'}</td>
    <td class="nowrap" onclick="event.stopPropagation()"><button class="btn sm primary" data-pcall="${p.id}">תיעוד שיחה</button> <button class="btn sm" data-passign="${p.id}">שיוך</button></td>
  </tr>`;
  }).join('')}</tbody>
  <tfoot><tr><td></td><td colspan="3" class="muted small">${people.length} אנשים · ${rows.length} תיקים</td><td class="num"><strong>${money(total)}</strong></td><td colspan="7"></td></tr></tfoot></table>`;
  const pOf = (id) => byId.get(+id);
  const rOf = (id) => rows.find((x) => x.id === +id);
  el.querySelectorAll('tr.clickable').forEach((tr) => tr.addEventListener('click', () => { location.hash = '#/case/' + tr.dataset.id; }));
  bindSort(el);
  el.querySelectorAll('[data-chip]').forEach((b) => b.addEventListener('click', (e) => { e.stopPropagation(); chipMenu(b, rOf(b.dataset.chip), pOf(rOf(b.dataset.chip).contact_id)); }));
  el.querySelectorAll('[data-pcall]').forEach((b) => b.addEventListener('click', () => { const p = pOf(b.dataset.pcall); pickCase(p.cases, 'על איזה סוג לתעד את השיחה?', (r) => outcomeDialog(r, loadTable)); }));
  el.querySelectorAll('[data-passign]').forEach((b) => b.addEventListener('click', () => { const cs = pOf(b.dataset.passign).cases; const cur = [...new Set(cs.map((r) => r.assigned_user_id || ''))]; assignDialog(cs.map((r) => r.id), cur.length === 1 ? cur[0] : ''); }));
  const ids = (c) => c.value.split(',').map(Number);
  el.querySelectorAll('.psel').forEach((c) => c.addEventListener('change', () => { ids(c).forEach((i) => (c.checked ? state.selected.add(i) : state.selected.delete(i))); renderBulk(); }));
  document.getElementById('selAll').onchange = (e) => { el.querySelectorAll('.psel').forEach((c) => { c.checked = e.target.checked; ids(c).forEach((i) => (c.checked ? state.selected.add(i) : state.selected.delete(i))); }); renderBulk(); };
  renderBulk();
}
// בחירת סוג כשלאדם יש כמה תיקים (לאדם עם תיק אחד – ישר)
function pickCase(cases, title, go) {
  if (cases.length === 1) return go(cases[0]);
  const m = modal(`<h2>${esc(title)}</h2><div class="pick-list">${cases.map((r) => `<button type="button" class="tchip2 big" style="--tc:${typeColor(r)}" data-pk="${r.id}"><i></i>${esc(r.source_name || 'תיק')} <b>${money(caseOpenAmt(r))}</b>${badge(r.status)}</button>`).join('')}</div>
    <div class="modal-actions"><button class="btn" data-close>ביטול</button></div>`);
  m.querySelectorAll('[data-pk]').forEach((b) => (b.onclick = () => { m.remove(); go(cases.find((r) => r.id === +b.dataset.pk)); }));
}
// תפריט קטן שנפתח בלחיצה על תגית של סוג
function chipMenu(anchor, r, p) {
  document.querySelectorAll('.chip-menu').forEach((x) => x.remove());
  const name = r.source_name || 'התיק הזה';
  const others = p.cases.filter((x) => x.id !== r.id && !caseClosed(x));
  const canSend = can('send_voice') && !caseClosed(r) && (r.phone1 || r.phone2 || r.phone3);
  const menu = document.createElement('div'); menu.className = 'chip-menu';
  menu.style.setProperty('--tc', typeColor(r));
  menu.innerHTML = `<div class="cm-head"><i></i>${esc(name)} · ${money(caseOpenAmt(r))} ${badge(r.status)}</div>
    ${canSend ? `<button type="button" data-a="voice">📞 שליחת צינתוק רק על ${esc(name)}</button>` : (can('send_voice') && !caseClosed(r) ? '<div class="cm-note">אין טלפון – אי אפשר לשלוח צינתוק</div>' : '')}
    <button type="button" data-a="open">📂 פתיחת התיק</button>
    <button type="button" data-a="call">📝 תיעוד שיחה על ${esc(name)}</button>
    ${can('assign') ? `<button type="button" data-a="assign">👤 שיוך ${esc(name)} לעובד</button>` : ''}
    ${others.length && canSend ? `<div class="cm-note">בצינתוק הזה <b>לא</b> יוזכרו: ${others.map((x) => esc(x.source_name || 'תיק')).join(', ')}</div>` : ''}`;
  document.body.appendChild(menu);
  const a = anchor.getBoundingClientRect();
  const w = menu.offsetWidth, h = menu.offsetHeight;
  let left = a.right - w; if (left < 8) left = 8; if (left + w > innerWidth - 8) left = innerWidth - w - 8;
  let top = a.bottom + 4; if (top + h > innerHeight - 8) top = Math.max(8, a.top - h - 4);
  menu.style.left = left + scrollX + 'px'; menu.style.top = top + scrollY + 'px';
  const close = () => { menu.remove(); document.removeEventListener('click', outside, true); };
  const outside = (e) => { if (!menu.contains(e.target) && e.target !== anchor && !anchor.contains(e.target)) close(); };
  setTimeout(() => document.addEventListener('click', outside, true));
  menu.querySelectorAll('[data-a]').forEach((b) => (b.onclick = () => {
    close();
    const act = b.dataset.a;
    if (act === 'open') location.hash = '#/case/' + r.id;
    else if (act === 'call') outcomeDialog(r, loadTable);
    else if (act === 'assign') assignDialog([r.id], r.assigned_user_id || '');
    else if (act === 'voice') sendOneType(r, others);
  }));
}
function sendOneType(r, others) {
  const name = r.source_name || 'התיק הזה';
  const m = modal(`<h2>📞 צינתוק רק על ${esc(name)}</h2>
    <p><b>${esc(r.full_name || '')}</b> ישמע הודעה על <b>${esc(name)}</b> בלבד – ${money(caseOpenAmt(r))}.</p>
    ${others.length ? `<div class="notice info">לא יוזכרו בשיחה: ${others.map((x) => `${esc(x.source_name || 'תיק')} (${money(caseOpenAmt(x))})`).join(', ')}</div>` : ''}
    ${sendWhenField()}
    <p class="small muted">עלות: עד יחידה אחת. השיחות יוצאות בימים א'–ה' 9:00–20:00; מחוץ לשעות – ביום העבודה הבא. מי שכבר מחכה לשיחה – ידולג.</p>
    <div class="modal-actions"><button class="btn primary" id="ok">אישור ושליחה</button><button class="btn" data-close>ביטול</button></div>`);
  m.querySelector('#ok').onclick = async (ev) => {
    ev.target.disabled = true;
    try {
      const when = sendWhenOf(m);
      const g = when.send_at ? {} : await warmGate({ case_ids: [r.id] }); if (!g) { ev.target.disabled = false; return; }
      const x = await api('POST', '/api/voice/cases', { case_ids: [r.id], only_selected: true, ...g, ...when });
      m.remove();
      if (x.queued) sentUndo(x, `הצינתוק על ${name} – ${x.window.label}`, loadTable);
      else toast(x.noPhone ? 'אין טלפון לאדם הזה' : 'לא נשלח – כבר מחכה לו שיחה, או שהתיק סגור', true);
      loadTable();
    } catch (e) { ev.target.disabled = false; toast(e.message, true); }
  };
}
function renderBulk() {
  const el = document.getElementById('bulk');
  if (!el) return;
  el.innerHTML = state.selected.size ? `<div class="notice info row">נבחרו ${state.selected.size} תיקים ${can('assign') ? '<button class="btn sm primary" id="bulkAssign">שיוך התיקים שנבחרו לעובד</button>' : ''} ${can('send_voice') ? '<button class="btn sm primary" id="bulkVoice">שליחת הודעה קולית לנבחרים</button>' : ''} ${can('delete') ? '<button class="btn sm danger" id="bulkDel">מחיקת התיקים שנבחרו</button>' : ''} <button class="btn sm" id="bulkClear">ניקוי בחירה</button></div>` : '';
  if (state.selected.size) {
    const bv = document.getElementById('bulkVoice');
    if (bv) bv.onclick = () => {
      const ids = [...state.selected];
      const m = modal(`<h2>שליחת הודעה קולית ל-${ids.length} תיקים</h2>
        <p>כל אחד ישמע את השם שלו, הסכום והסעיף, ואחר כך את התפריט: 1 השארת הודעה, 2 מעבר למשרדי הישיבה.</p>
        ${scopeChoice()}
        ${sendWhenField()}
        <p class="small muted">עלות משוערת: עד ${ids.length} יחידות (0.1 למי שלא עונה, כיחידה למי שעונה). תיקים סגורים, תיקים בלי טלפון ומי שכבר מחכה לשיחה – ידולגו. השיחות יוצאות בימים א'–ה' 9:00–20:00.</p>
        <div class="modal-actions"><button class="btn primary" id="ok">אישור ושליחה</button><button class="btn" data-close>ביטול</button></div>`);
      m.querySelector('#ok').onclick = async (ev) => {
        ev.target.disabled = true;
        try {
          const when = sendWhenOf(m);
          const g = when.send_at ? {} : await warmGate({ case_ids: ids }); if (!g) { ev.target.disabled = false; return; }
          const r = await api('POST', '/api/voice/cases', { case_ids: ids, only_selected: m.querySelector('[name=vscope]:checked').value === 'only', ...g, ...when });
          m.remove(); state.selected.clear();
          sentUndo(r, `${r.queued} הודעות – ${r.window.label}${r.noPhone ? ` · ${r.noPhone} בלי טלפון` : ''}${r.skipped ? ` · ${r.skipped} דולגו` : ''}`, loadTable);
          loadTable();
        } catch (e) { ev.target.disabled = false; toast(e.message, true); }
      };
    };
    const bd = document.getElementById('bulkDel');
    if (bd) bd.onclick = () => {
      const ids = [...state.selected];
      const m = modal(`<h2>מחיקת ${ids.length} תיקים</h2><p>התיקים שנבחרו יימחקו לגמרי, כולל השורות, השיחות וההיסטוריה שלהם.</p>
        <p class="small muted">אם תייבא שוב את אותו קובץ, מה שנמחק לא ייקלט שוב. נשמר עותק גיבוי של כל מה שנמחק.</p>
        <div class="field"><label>סיבה (לא חובה)</label><input type="text" name="reason" placeholder="למשל: שורת סיכום שנקלטה בטעות"></div>
        <div class="modal-actions"><button class="btn danger" id="ok">מחיקה סופית</button><button class="btn" data-close>ביטול</button></div>`);
      m.querySelector('#ok').onclick = async (ev) => {
        ev.target.disabled = true;
        try { const r = await api('POST', '/api/cases/bulk-delete', { case_ids: ids, ...formData(m) }); m.remove(); state.selected.clear(); toast(`נמחקו ${r.deleted} תיקים`); renderDashboard(); }
        catch (e) { ev.target.disabled = false; toast(e.message, true); }
      };
    };
    const ba = document.getElementById('bulkAssign'); if (ba) ba.onclick = () => assignDialog([...state.selected]);
    document.getElementById('bulkClear').onclick = () => { state.selected.clear(); loadTable(); };
  }
}
function assignDialog(ids, current) {
  const m = modal(`<h2>${ids.length > 1 ? `שיוך ${ids.length} תיקים` : 'שיוך / העברת תיק'}</h2>
    <div class="field"><label>מטפל</label><select name="user_id">${userOptions(current)}</select></div>
    ${ids.length === 1 ? '<div class="field"><label>הערה (לא חובה)</label><input type="text" name="note"></div>' : ''}
    <div class="modal-actions"><button class="btn primary" id="ok">שמירה</button><button class="btn" data-close>ביטול</button></div>`);
  m.querySelector('#ok').onclick = async () => {
    const d = formData(m);
    try {
      if (ids.length === 1) await api('POST', `/api/cases/${ids[0]}/assign`, d);
      else await api('POST', '/api/cases/bulk-assign', { case_ids: ids, user_id: d.user_id });
      m.remove(); state.selected.clear(); toast('השיוך נשמר'); route();
    } catch (e) { toast(e.message, true); }
  };
}

// ---------- כרטיס טיפול ----------
async function renderCase(id) {
  const [d] = await Promise.all([api('GET', `/api/cases/${id}`), loadUsers()]);
  const { case: c, contact: ct, events, actions, assignments, otherCases, calls } = d;
  const closed = ['resolved', 'unresolvable'].includes(c.status);
  // כל התיקים של האדם במסך אחד – כל סוג בצבע משלו
  const groups = d.groups && d.groups.length ? d.groups : [{ case: c, events }];
  const multi = groups.length > 1;
  const TCOL = ['#2563eb', '#7c3aed', '#0d9488', '#d97706', '#db2777', '#4b5563'];
  groups.forEach((g, i) => { g.color = TCOL[i % TCOL.length]; });
  const gOf = (caseId) => groups.find((g) => g.case.id === caseId) || groups[0];
  const allEvents = groups.flatMap((g) => g.events);
  const openGroups = groups.filter((g) => !caseClosed(g.case));
  const tName = (k) => k.source_name || `תיק ${k.id}`;
  const otherOut = otherCases.filter((o) => !groups.some((g) => g.case.id === o.id));
  let extra = {};
  try { extra = ct.extra_json ? JSON.parse(ct.extra_json) : {}; } catch (_) { /* */ }
  $app.innerHTML = shell('cases', `
    <div class="page-head"><div><a href="#/cases" class="small">→ חזרה לרשימה</a><h1>${esc(ct.full_name || '(ללא שם)')} ${badge(c.status)}</h1>
      ${multi ? `<div class="tchips">${groups.map((g) => `<a class="tchip ${g.case.id === c.id ? 'on' : ''}" href="#/case/${g.case.id}" style="--tc:${g.color}" title="${g.case.id === c.id ? 'התיק שבניהול כעת' : 'ניהול התיק הזה (סטטוס, מטפל, מעקב)'}"><i></i>${esc(tName(g.case))} ${badge(g.case.status)}${caseClosed(g.case) ? '' : ` <b>${money(caseOpenAmt(g.case))}</b>`}${voiceSent(g.case)}</a>`).join('')}</div>` : ''}
      <p class="sub"><a href="#/person/${c.contact_id}">כרטיס האדם המלא (כל הסוגים)</a> • ${c.source_name ? `<strong>${esc(c.source_name)}</strong> • ` : ''}תיק מס' ${c.id} • מזהה איש קשר ${esc(ct.external_id)} • נפתח ${fdate(c.created_at)}</p></div>
      ${closed && !openGroups.length ? '' : '<button class="btn primary" id="logCall">תיעוד שיחה</button>'}</div>
    ${c.status === 'waiting' ? `<div class="notice info">התיק ממתין לחודש הבא. ב-${fdate(c.next_followup_date)} הוא יחזור אוטומטית לרשימת המעקב הפעילה.</div>` : ''}
    <div class="case-layout">
      <div>
        <div class="card">
          <div class="row" style="justify-content:space-between"><h2 style="margin:0">פרטי האדם</h2><button class="btn sm" id="editContact">עריכה</button></div>
          <dl class="info-list" style="margin-top:12px">
            <dt>שם מלא</dt><dd>${esc(ct.full_name)}</dd>
            <dt>מזהה</dt><dd>${esc(ct.external_id)}</dd>
            ${[ct.phone1, ct.phone2, ct.phone3].filter(Boolean).map((p, i) => `<dt>טלפון ${i + 1}</dt><dd>${phone(p)}</dd>`).join('') || '<dt>טלפון</dt><dd class="muted">—</dd>'}
            <dt>כתובת</dt><dd>${esc([ct.address, ct.city].filter(Boolean).join(', ')) || '<span class="muted">—</span>'}</dd>
            ${ct.email ? `<dt>דוא"ל</dt><dd><a class="ltr" href="mailto:${esc(ct.email)}">${esc(ct.email)}</a></dd>` : ''}
            ${Object.entries(extra).map(([k, v]) => `<dt>${esc(k)}</dt><dd>${esc(v)}</dd>`).join('')}
          </dl>
          ${multi ? `<div class="total-box"><div class="small muted">סכום פתוח לתשלום – כל הסוגים</div><div class="v">${money(openGroups.reduce((a, g) => a + caseOpenAmt(g.case), 0))}</div>
            ${groups.map((g) => `<div class="small tb-line" style="--tc:${g.color}"><i></i>${esc(tName(g.case))}: <b>${caseClosed(g.case) ? 'סגור' : money(caseOpenAmt(g.case))}</b>${g.case.resolved_events && !caseClosed(g.case) ? ` <span class="ok-txt">(✓ הוסדר ${money(g.case.resolved_amount)})</span>` : ''}</div>`).join('')}</div>` : c.source_kind === 'payment_methods' ? '' : `<div class="total-box"><div class="small muted">${caseClosed(c) ? 'סכום התיק' : 'סכום פתוח לתשלום'}</div><div class="v">${money(caseOpenAmt(c))}</div><div class="small">${events.length} חיובים שחזרו${!caseClosed(c) && c.resolved_events ? ` · <span class="ok-txt">✓ ${c.resolved_events} הוסדרו (${money(c.resolved_amount)})</span> · מתוך ${money(c.total_amount)}<div class="pbar pbar-lg"><i style="width:${Math.round((100 * c.resolved_amount) / (c.total_amount || 1))}%"></i></div>` : ''}</div></div>`}
        </div>
        <div class="card">
          <h2>טיפול${multi ? ` <span class="tchip on sm" style="--tc:${gOf(c.id).color}"><i></i>${esc(tName(c))}</span>` : ''}</h2>
          ${multi ? `<p class="small muted" style="margin:-6px 0 10px">סטטוס, מטפל ומעקב – של ${esc(tName(c))}. לטיפול בסוג אחר: ${groups.filter((g) => g.case.id !== c.id).map((g) => `<a href="#/case/${g.case.id}">${esc(tName(g.case))}</a>`).join(' · ')}</p>` : ''}
          <div class="field"><label>סטטוס</label><div class="row">${badge(c.status)} <button class="btn sm" id="chStatus">שינוי סטטוס</button></div></div>
          <div class="field"><label>מטפל אחראי</label><div class="row"><strong>${esc(c.assignee || '— ללא —')}</strong> <button class="btn sm" id="chAssign">${c.assignee ? 'העברה לעובד אחר' : 'שיוך'}</button></div></div>
          <div class="field"><label>תאריך מעקב הבא</label><div class="row"><input type="date" id="fu" value="${esc(c.next_followup_date || '')}" style="width:auto" ${closed ? 'disabled' : ''}><button class="btn sm" id="saveFu" ${closed ? 'disabled' : ''}>עדכון</button></div></div>
          <div class="field"><label>טיפול אחרון</label><div>${c.last_action_at ? fdate(c.last_action_at) : '<span class="muted">טרם בוצע טיפול</span>'}</div></div>
          <hr style="border:0;border-top:1px solid var(--border)">
          ${can('send_voice') ? `<button class="btn" id="autoCall" ${closed ? 'disabled' : ''}>שליחת הודעה קולית</button> <button class="btn" id="hearCase" ${closed ? 'disabled' : ''} title="הטלפון שלך יצלצל ותשמע בדיוק מה האדם יקבל">🎧 לשמוע בטלפון שלי</button>` : ''}
          ${calls.length ? `<div class="small muted" style="margin-top:6px">${calls.map((q) => `${fdate(q.created_at)} – <span class="ltr">${esc(q.phone)}</span> – ${esc(VOICE_ST[q.status] || q.status)}${q.digit_pressed ? ' – הקיש ' + esc(q.digit_pressed) : ''}`).join('<br>')}</div>` : ''}
        </div>
        ${can('delete') ? '<div class="card"><h2>מחיקה</h2><p class="small muted">למחיקת תיק שנוצר בטעות. כל השורות, השיחות וההיסטוריה שלו נמחקות.</p><button class="btn danger" id="delCase">מחיקת התיק כולו</button></div>' : ''}
        ${otherOut.length ? `<div class="card"><h2>תיקים נוספים של אותו אדם</h2>${otherOut.map((o) => `<div class="row small"><a href="#/case/${o.id}">תיק ${o.id}</a> ${badge(o.status)} ${money(o.total)} <span class="muted">${fdate(o.created_at.slice(0, 10))}</span></div>`).join('')}</div>` : ''}
      </div>
      <div>
        <div class="card">
          <div class="row" style="justify-content:space-between"><h2 style="margin:0">${c.source_kind === 'payment_methods' && !multi ? 'פרטי אמצעי תשלום' : 'חיובים שחזרו'}${multi ? ` <span class="small muted">– כל הסוגים של ${esc(ct.full_name || '')}</span>` : ''}</h2><button class="btn sm" id="addEv">הוספת חיוב ידנית${multi ? ` ל${esc(tName(c))}` : ''}</button></div><div style="height:10px"></div>
          ${(() => {
            // עמודות שמוצגות רק אם יש בהן מידע באחת השורות – כדי שהטבלה תיכנס במסך בלי גלילה הצידה
            const has = (f) => allEvents.some((e) => f(e));
            const cols = [
              ['תאריך', (e) => `<span class="nowrap">${fdate(e.charge_date)}</span>`, true],
              ['סכום', (e) => money(e.amount), true, 'num'],
              ['סעיף חיוב', (e) => `<strong>${esc(e.charge_item || '—')}</strong>${can('edit_contacts') ? ` <button class="btn sm ic-btn" data-evedit="${e.id}" title="עדכון סעיף, סיבה ומועד פקיעת תוקף">✎</button>` : ''}`, true, 'col-item'],
              ['סיבה', (e) => `${esc(e.reason || '')}${e.reason_code ? ` <span class="muted small">(${esc(e.reason_code)})</span>` : ''}${can('edit_contacts') ? ` <button class="btn sm ic-btn" data-evedit="${e.id}" title="עריכת סיבת החזרה">✎</button>` : ''}`, true],
              ['אמצעי תשלום', (e) => `${esc(e.payment_method || '')}${e.method_status ? `<div class="small muted">${esc(e.method_status)}</div>` : ''}`, has((e) => e.payment_method || e.method_status)],
              ['תוקף', (e) => `<span class="nowrap">${esc(e.expiry || '')}</span>`, has((e) => e.expiry)],
              ['אסמכתא', (e) => esc(e.reference || ''), has((e) => e.reference)],
              ['בנק / סניף / חשבון', (e) => `<span class="small">${esc([e.bank, e.branch, e.account].filter(Boolean).join(' / '))}</span>`, has((e) => e.bank || e.branch || e.account)],
              ['מקור', (e) => `<span class="small muted">${esc(e.period_label || e.filename || '')}</span>`, has((e) => e.period_label || e.filename)],
              ['מצב ההוראה', (e) => e.status === 'resolved'
                ? `<span class="badge st-resolved">הוסדרה</span>${can('change_status') ? ` <button class="btn sm" data-evst="${e.id}" data-to="open" title="פתיחה מחדש">↺</button>` : ''}`
                : `<span class="badge st-in_progress">פתוחה</span><div class="ev-acts">${can('change_status') ? `<button class="btn sm" data-evst="${e.id}" data-to="resolved" title="סימון שההוראה הוסדרה">✓ הוסדרה</button>` : ''}${can('send_voice') ? `<button class="btn sm" data-evvoice="${e.id}" title="הודעה קולית רק על הוראה זו">📞 הודעה</button>` : ''}</div>`, true],
              ['', (e) => `<button class="btn sm danger ic-btn" data-delev="${e.id}" title="מחיקת השורה">🗑</button>`, can('delete')],
            ].filter((c) => c[2]);
            const row = (e) => `<tr>${cols.map((c) => `<td class="${c[3] || ''}">${c[1](e)}</td>`).join('')}</tr>`;
            if (!multi) return `<div class="table-wrap"><table class="ev-table"><thead><tr>${cols.map((c) => `<th class="${c[3] || ''}">${c[0]}</th>`).join('')}</tr></thead><tbody>
              ${events.map(row).join('')}
            </tbody><tfoot><tr><td><strong>סה"כ</strong></td><td class="num"><strong>${money(c.total_amount)}</strong></td><td colspan="${cols.length - 2}"></td></tr></tfoot></table></div>`;
            // כמה סוגים: כותרת צבעונית לכל סוג, השורות שלו, וסיכום שלו
            return `<div class="table-wrap"><table class="ev-table ev-multi"><thead><tr>${cols.map((c) => `<th class="${c[3] || ''}">${c[0]}</th>`).join('')}</tr></thead>
              ${groups.map((g) => `<tbody class="evg ${g.case.id === c.id ? 'cur' : ''} ${caseClosed(g.case) ? 'closed' : ''}" style="--tc:${g.color}">
                <tr class="evg-h"><td colspan="${cols.length}"><div class="evg-hd"><i></i><b>${esc(tName(g.case))}</b> ${badge(g.case.status)}
                  <span class="muted small">תיק ${g.case.id} · ${g.events.length} חיובים · מטפל: ${esc(g.case.assignee || '—')}</span>
                  <span class="evg-amt">${caseClosed(g.case) ? '' : `פתוח: <b>${money(caseOpenAmt(g.case))}</b>`}</span>
                  ${g.case.id === c.id ? '<span class="small evg-cur">בניהול כעת</span>' : `<a class="btn sm" href="#/case/${g.case.id}">לניהול התיק הזה</a>`}</div></td></tr>
                ${g.events.map(row).join('')}</tbody>`).join('')}
              <tfoot><tr><td><strong>סה"כ</strong></td><td class="num"><strong>${money(groups.reduce((a, g) => a + (g.case.total_amount || 0), 0))}</strong></td><td colspan="${cols.length - 2}" class="small muted">${groups.map((g) => `${esc(tName(g.case))}: ${money(g.case.total_amount)}`).join(' · ')}</td></tr></tfoot></table></div>`;
          })()}
        </div>
        <div class="card">
          <h2>תיעוד פעולה / שיחה</h2>
          <form id="actForm">
            <div class="grid2">
              <div class="field"><label>סוג פעולה</label><select name="type">${Object.entries(ACTION_TYPES).map(([k, v]) => `<option value="${k}">${v}</option>`).join('')}</select></div>
              <div class="field"><label>תאריך מעקב הבא (לא חובה)</label><input type="date" name="followup_date" min="${todayIso()}"></div>
            </div>
            ${openGroups.length > 1 ? `<div class="field"><label>על איזה תיק לרשום?</label><select name="target"><option value="all">כל התיקים הפתוחים של האדם (${openGroups.map((g) => esc(tName(g.case))).join(' + ')})</option>${openGroups.map((g) => `<option value="${g.case.id}">רק ${esc(tName(g.case))}</option>`).join('')}</select></div>` : ''}
            <div class="field"><label>תיאור</label><textarea name="text" placeholder="לדוגמה: דיברתי עם האדם. התחייב לשלם את כל החובות בחודש הבא."></textarea></div>
            <button class="btn primary">שמירת פעולה</button>
          </form>
        </div>
        <div class="card">
          <h2>היסטוריית פעולות</h2>
          ${(() => {
            // פעולה שנרשמה על כמה תיקים יחד מוצגת פעם אחת, עם תגית לכל סוג
            const list = [];
            for (const a of actions) { const p = list[list.length - 1];
              if (p && p.text === a.text && p.created_at === a.created_at && p.user_id === a.user_id && p.type === a.type) p.cases.push(a.case_id); else list.push({ ...a, cases: [a.case_id] }); }
            return list.length ? `<ul class="timeline">${list.map((a) => `<li class="${ACTION_TYPES[a.type] ? '' : 'sys'}">
            <div class="meta">${fdate(a.created_at)}<br>${esc(a.user_name || 'מערכת')}<div class="kind">${esc(ACTION_TYPES[a.type] || SYS_TYPES[a.type] || a.type)}</div></div>
            <div class="txt">${multi ? `<div class="tl-tags">${[...new Set(a.cases)].map((id) => { const g = gOf(id); return `<span class="tchip sm" style="--tc:${g.color}"><i></i>${esc(tName(g.case))}</span>`; }).join('')}</div>` : ''}${esc(a.text)}</div></li>`).join('')}</ul>` : '<div class="empty">אין פעולות עדיין</div>';
          })()}
        </div>
        ${assignments.length ? `<div class="card"><h2>היסטוריית שיוכים</h2><table><thead><tr><th>תאריך</th><th>ממטפל</th><th>למטפל</th><th>בוצע ע"י</th><th>הערה</th></tr></thead><tbody>
          ${assignments.map((a) => `<tr><td class="nowrap small">${fdate(a.created_at)}</td><td>${esc(a.from_name || '—')}</td><td>${esc(a.to_name || '—')}</td><td>${esc(a.by_name || '')}</td><td class="small">${esc(a.note || '')}</td></tr>`).join('')}</tbody></table></div>` : ''}
      </div>
    </div>`);
  bindShell();
  const reload = () => renderCase(id);
  document.getElementById('actForm').onsubmit = async (e) => {
    e.preventDefault();
    const fd = formData(e.target); const tg = fd.target; delete fd.target;
    const targets = !tg ? [id] : tg === 'all' ? openGroups.map((g) => g.case.id) : [+tg];
    try { for (const t of targets) await api('POST', `/api/cases/${t}/actions`, fd); toast(targets.length > 1 ? `הפעולה נשמרה ב-${targets.length} התיקים` : 'הפעולה נשמרה'); reload(); } catch (err) { toast(err.message, true); }
  };
  document.getElementById('chAssign').onclick = () => { assignDialog([c.id], c.assigned_user_id); };
  const confirmDelete = (title, text, url, after) => {
    const m = modal(`<h2>${title}</h2><p>${text}</p><p class="small muted">אם תייבא שוב את אותו קובץ, מה שנמחק לא ייקלט שוב.</p>
      <div class="field"><label>סיבה (לא חובה)</label><input type="text" name="reason" placeholder="למשל: שורה כפולה / טעות בקובץ"></div>
      <div class="modal-actions"><button class="btn danger" id="ok">מחיקה סופית</button><button class="btn" data-close>ביטול</button></div>`);
    m.querySelector('#ok').onclick = async () => { try { const r = await api('DELETE', url, formData(m)); m.remove(); toast('נמחק'); after(r); } catch (e) { toast(e.message, true); } };
  };
  document.querySelectorAll('[data-evedit]').forEach((b) => b.addEventListener('click', () => {
    const e = allEvents.find((x) => x.id === +b.dataset.evedit); if (!e) return;
    const ym = (() => { const m = String(e.expiry || '').match(/^(\d{1,2})\s*[\/\-.]\s*(\d{2,4})$/); return m ? `${m[2].length === 2 ? '20' + m[2] : m[2]}-${String(m[1]).padStart(2, '0')}` : ''; })();
    const m = modal(`<h2>עדכון הוראה</h2>
      <div class="field"><label>סעיף חיוב</label><input type="text" name="charge_item" value="${esc(e.charge_item || '')}"></div>
      <div class="field"><label>סיבת החזרה (מה שנאמר בהודעה הקולית)</label><input type="text" name="reason" value="${esc(e.reason || '')}" placeholder="למשל: אין כיסוי מספיק"></div>
      <div class="field"><label>חודש ושנה של פקיעת התוקף (ריק = אין)</label><input type="month" name="expiry_month" value="${ym}"></div>
      <div class="modal-actions"><button class="btn primary" id="ok">שמירה</button><button class="btn" data-close>ביטול</button></div>`);
    m.querySelector('#ok').onclick = async () => { try { await api('PUT', `/api/events/${e.id}`, formData(m)); m.remove(); toast('עודכן'); reload(); } catch (err) { toast(err.message, true); } };
  }));
  document.querySelectorAll('[data-evvoice]').forEach((b) => b.addEventListener('click', async () => {
    if (!confirm('לשלוח הודעה קולית רק על ההוראה הזו?\n(אם הוא יחזור לקו – ישמע את ההודעה הרגילה על כל ההוראות הפתוחות)')) return;
    b.disabled = true;
    const g = await warmGate({ event_id: +b.dataset.evvoice }); if (!g) { b.disabled = false; return; }
    try { const r = await api('POST', `/api/events/${b.dataset.evvoice}/voice`, g); toast(r.window ? r.window.label : 'נשלח'); reload(); } catch (err) { b.disabled = false; toast(err.message, true); }
  }));
  document.querySelectorAll('[data-evst]').forEach((b) => b.addEventListener('click', () => {
    const e = allEvents.find((x) => x.id === +b.dataset.evst);
    const toOpen = b.dataset.to === 'open';
    const m = modal(`<h2>${toOpen ? 'פתיחה מחדש של הוראה' : 'סימון הוראה כהוסדרה'}</h2><p>${fdate(e.charge_date)} · ${money(e.amount)}${e.charge_item ? ' · ' + esc(e.charge_item) : ''}</p>
      ${toOpen ? '' : '<label class="check"><input type="checkbox" name="confirm_settled"> אני מאשר/ת שהתשלום עבור הוראה זו הוסדר</label><br>'}
      <div class="field"><label>הערה</label><input type="text" name="note"></div>
      <p class="small muted">כל הוראה נשמרת עם סטטוס משלה. הודעות הבאות יתייחסו רק להוראות שעדיין פתוחות. כשכל ההוראות בתיק הוסדרו – התיק נסגר.</p>
      <div class="modal-actions"><button class="btn primary" id="ok">שמירה</button><button class="btn" data-close>ביטול</button></div>`);
    m.querySelector('#ok').onclick = async () => { try { const r = await api('POST', `/api/events/${e.id}/status`, { status: b.dataset.to, ...formData(m) }); m.remove(); toast(r.caseClosed ? 'כל ההוראות הוסדרו – התיק נסגר' : 'נשמר'); reload(); } catch (err) { toast(err.message, true); } };
  }));
  document.querySelectorAll('[data-delev]').forEach((b) => b.addEventListener('click', () => {
    const e = allEvents.find((x) => x.id === +b.dataset.delev);
    confirmDelete('מחיקת שורת חיוב', `למחוק את השורה ${fdate(e.charge_date)} · ${money(e.amount)}${e.charge_item ? ' · ' + esc(e.charge_item) : ''}?${gOf(e.case_id).events.length === 1 ? ' <strong>זו השורה היחידה בתיק, ולכן גם התיק יימחק.</strong>' : ''}`,
      `/api/events/${e.id}`, (r) => (r.caseDeleted ? (e.case_id === c.id ? (location.hash = '#/cases') : reload()) : reload()));
  }));
  const dc = document.getElementById('delCase');
  if (dc) dc.onclick = () => confirmDelete('מחיקת תיק', `למחוק לגמרי את התיק של ${esc(ct.full_name || '')} (${events.length} שורות, ${money(c.total_amount)})?`, `/api/cases/${c.id}`, () => (location.hash = '#/cases'));
  document.getElementById('addEv').onclick = () => {
    const m = modal(`<h2>הוספת חיוב ידנית</h2>${eventFields()}<div class="modal-actions"><button class="btn primary" id="ok">שמירה</button><button class="btn" data-close>ביטול</button></div>`, 'wide');
    m.querySelector('#ok').onclick = async (ev) => { ev.target.disabled = true; try { await api('POST', `/api/cases/${c.id}/events`, formData(m)); m.remove(); toast('החיוב נוסף'); reload(); } catch (e) { ev.target.disabled = false; toast(e.message, true); } };
  };
  const lc = document.getElementById('logCall'); if (lc) lc.onclick = () => {
    const withPh = (k) => ({ ...k, full_name: ct.full_name, phone1: ct.phone1, phone2: ct.phone2, phone3: ct.phone3 });
    if (openGroups.length < 2) return outcomeDialog(withPh(c), reload);
    // לאדם כמה תיקים פתוחים: תיעוד על כל הסוגים יחד, או על סוג אחד
    const m = modal(`<h2>תיעוד שיחה – על מה?</h2><div class="pick-list">
      <button type="button" class="tchip2 big" data-lcall="all" style="--tc:#334155"><i></i>על כל הסוגים יחד <b>${money(openGroups.reduce((a, g) => a + caseOpenAmt(g.case), 0))}</b><span class="small muted">${openGroups.map((g) => esc(tName(g.case))).join(' + ')}</span></button>
      ${openGroups.map((g) => `<button type="button" class="tchip2 big" style="--tc:${g.color}" data-lcall="${g.case.id}"><i></i>רק ${esc(tName(g.case))} <b>${money(caseOpenAmt(g.case))}</b>${badge(g.case.status)}</button>`).join('')}</div>
      <div class="modal-actions"><button class="btn" data-close>ביטול</button></div>`);
    m.querySelectorAll('[data-lcall]').forEach((b) => (b.onclick = () => {
      m.remove();
      if (b.dataset.lcall === 'all') outcomeDialog({ ...withPh(c), multiIds: openGroups.map((g) => g.case.id), multiNames: openGroups.map((g) => tName(g.case)), total_amount: null, _amt: openGroups.reduce((a, g) => a + caseOpenAmt(g.case), 0) }, reload);
      else outcomeDialog(withPh(gOf(+b.dataset.lcall).case), reload);
    }));
  };
  document.getElementById('saveFu').onclick = async () => {
    try { await api('POST', `/api/cases/${id}/followup`, { followup_date: document.getElementById('fu').value || null }); toast('תאריך המעקב עודכן'); reload(); } catch (err) { toast(err.message, true); }
  };
  { const hc = document.getElementById('hearCase'); if (hc) hc.onclick = () => hearOnMyPhone(c.contact_id, c.id); }
  if (document.getElementById('autoCall')) document.getElementById('autoCall').onclick = async () => {
    const phones = [ct.phone1, ct.phone2, ct.phone3].filter(Boolean);
    if (!phones.length) return toast('אין מספר טלפון לאדם זה', true);
    const m = modal(`<h2>שיחה אוטומטית</h2>
      <div class="notice warn" id="phSt">בודק סטטוס חיבור…</div>
      <div class="field"><label>מספר</label><select name="phone">${phones.map((p) => `<option>${esc(p)}</option>`).join('')}</select></div>
      ${openGroups.length > 1 ? scopeChoice(c.source_name) : ''}
      ${sendWhenField()}
      <p class="small muted">האדם ישמע את נוסח ההודעה של סוג הקובץ, עם תפריט: 1 – תשלום בנדרים פלוס, 2 – השארת הודעה למזכירות, 3 – תזכורת טלפונית בעוד כמה ימים. השיחה יוצאת מיד (בימים א'–ה' בין 9:00 ל-20:00; מחוץ לשעות אלה – ביום העבודה הבא ב-9:00). עלות: יחידה אחת.</p>
      <div class="modal-actions"><button class="btn primary" id="ok">שליחה עכשיו</button><button class="btn" data-close>ביטול</button></div>`);
    api('GET', '/api/stats').then(() => {}); // שומר סשן
    m.querySelector('#phSt').textContent = 'שימו לב: חיוג אוטומטי פועל רק לאחר חיבור ספק חיוג במסך ההגדרות.';
    m.querySelector('#ok').onclick = async () => {
      try {
        const when = sendWhenOf(m);
        const g = when.send_at ? {} : await warmGate({ case_ids: [id] }); if (!g) return;
        const sc = m.querySelector('[name=vscope]:checked');
        const r = await api('POST', `/api/cases/${id}/auto-call`, { phone: m.querySelector('[name=phone]').value, only_selected: !!sc && sc.value === 'only', ...g, ...when });
        m.remove(); if (r.phoneStatus.state === 'not_configured') toast('שירות החיוג לא מחובר'); else sentUndo(r, r.window.label, reload); setTimeout(reload, 4000);
      } catch (err) { toast(err.message, true); }
    };
  };
  document.getElementById('editContact').onclick = () => {
    const f = [['full_name', 'שם מלא'], ['phone1', 'טלפון 1'], ['phone2', 'טלפון 2'], ['phone3', 'טלפון 3'], ['email', 'דוא"ל'], ['address', 'כתובת'], ['city', 'עיר']];
    const m = modal(`<h2>עריכת פרטי קשר</h2><div class="grid2">${f.map(([k, l]) => `<div class="field"><label>${l}</label><input type="text" name="${k}" value="${esc(ct[k] || '')}"></div>`).join('')}</div>
      <p class="small muted">שינויים נרשמים בהיסטוריית התיק. ייבוא עתידי עשוי לעדכן פרטים לפי הקובץ.</p>
      <div class="modal-actions"><button class="btn primary" id="ok">שמירה</button><button class="btn" data-close>ביטול</button></div>`, 'wide');
    m.querySelector('#ok').onclick = async () => { try { await api('PUT', `/api/contacts/${ct.id}`, formData(m)); m.remove(); toast('נשמר'); reload(); } catch (err) { toast(err.message, true); } };
  };
  document.getElementById('chStatus').onclick = () => statusDialog(c, reload);
}

// בחירה בחלון השליחה: הודעה רק על הסוג הזה, או על כל מה שפתוח אצל האדם
function scopeChoice(srcName) {
  return `<div class="field vscope"><label>על מה ההודעה?</label>
    <label class="check"><input type="radio" name="vscope" value="only" checked> רק על ${srcName ? `<b>${esc(srcName)}</b>` : 'התיקים שסימנתי'} – בלי להזכיר סוגים אחרים של אותו אדם</label>
    <label class="check"><input type="radio" name="vscope" value="all"> על כל מה שפתוח אצל האדם (חוץ מתיקים שכבר בטיפול)</label></div>`;
}
function statusDialog(c, done) {
  const m = modal(`<h2>שינוי סטטוס</h2>
    <div class="field"><label>סטטוס חדש</label><select name="status">${Object.entries(STATUSES).map(([k, v]) => `<option value="${k}" ${k === c.status ? 'selected' : ''}>${v}</option>`).join('')}</select></div>
    <div id="stExtra"></div>
    <div class="field"><label id="noteLbl">הערה</label><textarea name="note"></textarea></div>
    <div class="modal-actions"><button class="btn primary" id="ok">שמירה</button><button class="btn" data-close>ביטול</button></div>`);
  const sel = m.querySelector('[name=status]');
  const upd = () => {
    const s = sel.value;
    const ex = m.querySelector('#stExtra');
    m.querySelector('#noteLbl').textContent = s === 'resolved' ? 'כיצד הוסדר החוב? (חובה)' : s === 'unresolvable' ? 'מדוע לא ניתן לטפל? (חובה)' : 'הערה';
    if (s === 'waiting') ex.innerHTML = `<div class="field"><label>תאריך מעקב (חובה)</label><input type="date" name="followup_date" min="${todayIso()}" value="${esc(c.next_followup_date && c.next_followup_date > todayIso() ? c.next_followup_date : nextMonthIso())}"></div>
      <p class="small muted">התיק יוצג ברשימת הממתינים ויחזור אוטומטית לרשימה הפעילה בתאריך זה.</p>`;
    else if (s === 'resolved') ex.innerHTML = `<div class="notice warn">יש לסמן "טופל" רק לאחר שיש אישור שהחוב הוסדר בפועל.</div>
      <label class="check"><input type="checkbox" name="confirm_settled"> אני מאשר/ת שהחוב בסך ${money(caseOpenAmt(c))} הוסדר</label><br>`;
    else ex.innerHTML = '';
  };
  sel.onchange = upd; upd();
  m.querySelector('#ok').onclick = async () => {
    try { await api('POST', `/api/cases/${c.id}/status`, formData(m)); m.remove(); toast('הסטטוס עודכן'); done(); } catch (err) { toast(err.message, true); }
  };
}

// ---------- עובדים ----------
async function renderWorkers() {
  await loadUsers();
  const hist = await api('GET', '/api/assignments');
  const active = state.users.filter((u) => u.active);
  const inactive = state.users.filter((u) => !u.active);
  $app.innerHTML = shell('workers', `
    <div class="page-head"><div><h1>עובדים ושיוך תיקים</h1><p class="sub">${state.unassigned ? `${state.unassigned} תיקים פתוחים ללא מטפל – <a href="#/cases" id="goUnassigned">לשיוך</a>` : 'כל התיקים הפתוחים משויכים'}</p></div>
      ${isAdmin() ? '<button class="btn primary" id="addUser">הוספת עובד</button>' : ''}</div>
    <div class="table-wrap"><table><thead><tr><th>שם</th>${isAdmin() ? '<th>שם משתמש</th><th>דוא"ל</th>' : ''}<th>הרשאה</th><th class="num">תיקים פתוחים</th><th class="num">סכום פתוח</th><th class="num">תיקים שטופלו</th>${isAdmin() ? '<th>פעולות</th>' : ''}</tr></thead><tbody>
    ${active.map((u) => `<tr>
      <td><strong>${esc(u.full_name)}</strong></td>
      ${isAdmin() ? `<td>${u.username ? esc(u.username) : '<span class="muted">—</span>'}${u.can_login ? '' : ' <span class="badge pill-mid">ללא כניסה</span>'}</td><td class="small">${esc(u.email || '')}</td>` : ''}
      <td>${u.role === 'admin' ? 'מנהל' : 'מטפל'}</td>
      <td class="num"><a href="#/cases" data-filter="${u.id}">${u.open_cases}</a></td><td class="num">${money(u.open_amount)}</td><td class="num">${u.resolved_cases}</td>
      ${isAdmin() ? `<td class="nowrap"><button class="btn sm" data-edit="${u.id}">עריכה</button> <button class="btn sm" data-transfer="${u.id}" ${u.open_cases ? '' : 'disabled'}>העברת תיקים</button> ${u.id !== state.me.id ? `<button class="btn sm danger" data-remove="${u.id}">הסרה</button>` : ''}</td>` : ''}
    </tr>`).join('')}</tbody></table></div>
    ${inactive.length && isAdmin() ? `<div class="card" style="margin-top:16px"><h3>עובדים שהוסרו (ההיסטוריה שלהם נשמרת)</h3>${inactive.map((u) => `<div class="row small">${esc(u.full_name)} <button class="btn sm" data-restore="${u.id}">החזרה</button></div>`).join('')}</div>` : ''}
    <div class="card" style="margin-top:16px"><h2>היסטוריית שיוכים</h2>
      ${hist.length ? `<div class="table-wrap"><table><thead><tr><th>תאריך</th><th>תיק</th><th>ממטפל</th><th>למטפל</th><th>בוצע ע"י</th><th>הערה</th></tr></thead><tbody>
      ${hist.map((a) => `<tr><td class="nowrap small">${fdate(a.created_at)}</td><td><a href="#/case/${a.case_id}">${esc(a.contact_name || a.external_id)}</a></td><td>${esc(a.from_name || '—')}</td><td>${esc(a.to_name || '—')}</td><td>${esc(a.by_name || '')}</td><td class="small">${esc(a.note || '')}</td></tr>`).join('')}
      </tbody></table></div>` : '<div class="empty">אין עדיין שיוכים</div>'}</div>`);
  bindShell();
  const ga = document.getElementById('goUnassigned'); if (ga) ga.onclick = () => { state.assignee = 'none'; state.view = 'open'; };
  document.querySelectorAll('[data-filter]').forEach((a) => a.addEventListener('click', () => { state.assignee = a.dataset.filter; state.view = 'open'; }));
  if (!isAdmin()) return;
  document.getElementById('addUser').onclick = () => userDialog();
  document.querySelectorAll('[data-edit]').forEach((b) => b.addEventListener('click', () => userDialog(state.users.find((u) => u.id === +b.dataset.edit))));
  document.querySelectorAll('[data-restore]').forEach((b) => b.addEventListener('click', async () => { await api('PUT', `/api/users/${b.dataset.restore}`, { active: true }); renderWorkers(); }));
  const transferDlg = (uid, remove) => {
    const u = state.users.find((x) => x.id === uid);
    const m = modal(`<h2>${remove ? 'הסרת עובד' : 'העברת תיקים'}: ${esc(u.full_name)}</h2>
      ${remove ? '<p>העובד יושבת ולא יוכל להיכנס. כל ההיסטוריה שלו נשמרת.</p>' : ''}
      ${u.open_cases ? `<div class="field"><label>להעביר את ${u.open_cases} התיקים הפתוחים אל</label><select name="transfer_to">${state.users.filter((x) => x.active && x.id !== uid).map((x) => `<option value="${x.id}">${esc(x.full_name)}</option>`).join('')}<option value="">— ללא מטפל —</option></select></div>` : ''}
      <div class="modal-actions"><button class="btn ${remove ? 'danger' : 'primary'}" id="ok">${remove ? 'הסרה' : 'העברה'}</button><button class="btn" data-close>ביטול</button></div>`);
    m.querySelector('#ok').onclick = async () => {
      try { const r = await api('POST', `/api/users/${uid}/${remove ? 'remove' : 'transfer'}`, formData(m)); m.remove(); toast(`הועברו ${r.transferred} תיקים`); renderWorkers(); } catch (e) { toast(e.message, true); }
    };
  };
  document.querySelectorAll('[data-transfer]').forEach((b) => b.addEventListener('click', () => transferDlg(+b.dataset.transfer, false)));
  document.querySelectorAll('[data-remove]').forEach((b) => b.addEventListener('click', () => transferDlg(+b.dataset.remove, true)));
}
async function userDialog(u) {
  if (!state.sources.length) await loadSources();
  const defs = state.permDefs || {};
  const perms = (u && u.perms) || Object.fromEntries(Object.entries(defs).map(([k, v]) => [k, v.def]));
  const srcIds = u && u.source_ids ? String(u.source_ids).split(',').map(Number) : [];
  const m = modal(`<h2>${u ? 'עריכת עובד' : 'הוספת עובד'}</h2>
    <div class="grid2">
      <div class="field"><label>שם מלא *</label><input type="text" name="full_name" value="${esc(u ? u.full_name : '')}"></div>
      <div class="field"><label>דוא"ל (לתזכורות)</label><input type="email" name="email" value="${esc(u ? u.email || '' : '')}"></div>
      <div class="field"><label>טלפון</label><input type="text" name="phone" value="${esc(u ? u.phone || '' : '')}"></div>
      <div class="field"><label>תפקיד</label><select name="role" id="roleSel"><option value="worker">עובד (לפי ההרשאות שלמטה)</option><option value="admin" ${u && u.role === 'admin' ? 'selected' : ''}>מנהל מערכת (רואה הכל)</option></select></div>
      <div class="field"><label>שם משתמש לכניסה</label><input type="text" name="username" value="${esc(u ? u.username || '' : '')}" autocomplete="off"></div>
      <div class="field"><label>${u && u.can_login ? 'סיסמה חדשה (ריק = ללא שינוי)' : 'סיסמה (8 תווים לפחות)'}</label><input type="password" name="password" autocomplete="new-password"></div>
    </div>
    <div id="permBox">
      <h3>המוסדות שהעובד אחראי עליהם</h3>
      <p class="small muted">העובד יראה רק תיקים, הודעות והקלטות של המוסדות שסומנו (וכן תיקים שמשויכים אליו אישית).</p>
      <div class="row">${state.sources.filter((x) => x.active).map((x) => `<label class="check"><input type="checkbox" data-src="${x.id}" ${srcIds.includes(x.id) ? 'checked' : ''}> ${esc(x.name)}</label>`).join('') || '<span class="muted small">אין מוסדות</span>'}</div>
      <h3 style="margin-top:12px">מה העובד רשאי לראות ולעשות</h3>
      <div class="grid2">${Object.entries(defs).map(([k, v]) => `<label class="check"><input type="checkbox" data-perm="${k}" ${perms[k] ? 'checked' : ''}> ${esc(v.label)}</label>`).join('')}</div>
    </div>
    <div class="modal-actions"><button class="btn primary" id="ok">שמירה</button><button class="btn" data-close>ביטול</button></div>`, 'wide');
  const sync = () => { m.querySelector('#permBox').style.opacity = m.querySelector('#roleSel').value === 'admin' ? 0.4 : 1; };
  m.querySelector('#roleSel').onchange = sync; sync();
  m.querySelector('#ok').onclick = async () => {
    const d = formData(m); if (!d.password) delete d.password;
    d.perms = Object.fromEntries([...m.querySelectorAll('[data-perm]')].map((c) => [c.dataset.perm, c.checked]));
    d.source_ids = [...m.querySelectorAll('[data-src]')].filter((c) => c.checked).map((c) => +c.dataset.src);
    try { await api(u ? 'PUT' : 'POST', u ? `/api/users/${u.id}` : '/api/users', d); m.remove(); toast('נשמר'); renderWorkers(); } catch (e) { toast(e.message, true); }
  };
}

// ---------- ייבוא ----------
async function renderImport() {
  const [imports] = await Promise.all([api('GET', '/api/imports'), loadSources(), loadUsers()]);
  const act = state.sources.filter((x) => x.active);
  $app.innerHTML = shell('import', `
    <div class="page-head"><div><h1>ייבוא קובץ החזרות חודשי</h1><p class="sub">קובץ Excel (‎.xlsx‎) או CSV. העמודות מזוהות אוטומטית לפי הכותרות, וניתן לתקן את המיפוי לפני הקליטה.</p></div></div>
    <div class="card" id="step">
      ${act.length ? `<div class="grid2"><div class="field"><label>1. סוג הקובץ</label><select id="srcSel">${act.map((x) => `<option value="${x.id}" ${String(x.id) === state.importSource ? 'selected' : ''}>${esc(x.name)} – ${esc(x.assignee_name || 'ללא אחראי')}</option>`).join('')}</select></div>
      <div class="field"><label>2. בחירת קובץ</label><input type="file" id="file" accept=".xlsx,.csv,.xls"></div></div>`
      : '<div class="notice warn">לפני הייבוא צריך להגדיר לפחות סוג קובץ אחד. <a href="#/sources">להגדרת סוגי קבצים</a></div>'}
      <p class="small muted">חיובים נאספים לתיק אחד לפי <strong>מזהה איש קשר</strong>. ייבוא חוזר של אותם חיובים מזוהה ככפילות ואינו נקלט פעמיים. ההיסטוריה הקיימת אינה נמחקת.</p>
    </div>
    <div class="card"><h2>היסטוריית ייבוא</h2>
    ${imports.length ? `<div class="table-wrap"><table><thead><tr><th>תאריך</th><th>סוג</th><th>קובץ</th><th>תקופה</th><th>הועלה ע"י</th><th class="num">שורות</th><th class="num">נקלטו</th><th class="num">כפילויות</th><th class="num">שגיאות</th><th class="num">תיקים חדשים</th><th class="num">תיקים שעודכנו</th><th class="num">סכום</th></tr></thead><tbody>
      ${imports.map((i) => `<tr><td class="nowrap small">${fdate(i.created_at)}</td><td>${esc(i.source_name || '')}</td><td>${esc(i.filename)}</td><td>${esc(i.period_label || '')}</td><td>${esc(i.uploaded_by_name || '')}</td>
      <td class="num">${i.rows_total}</td><td class="num">${i.rows_imported}</td><td class="num">${i.rows_duplicate}</td><td class="num">${i.rows_error}</td><td class="num">${i.cases_created}</td><td class="num">${i.cases_updated}</td><td class="num">${money(i.total_amount)}</td></tr>`).join('')}
      </tbody></table></div>` : '<div class="empty">טרם בוצע ייבוא</div>'}</div>`);
  bindShell();
  const fileEl = document.getElementById('file');
  if (!fileEl) return;
  document.getElementById('srcSel').onchange = (e) => (state.importSource = e.target.value);
  fileEl.onchange = async (e) => {
    const file = e.target.files[0]; if (!file) return;
    const srcId = document.getElementById('srcSel').value; state.importSource = srcId;
    const src = state.sources.find((x) => String(x.id) === srcId);
    const step = document.getElementById('step');
    step.innerHTML = '<div class="empty">מנתח את הקובץ…</div>';
    try {
      const r = await fetch('/api/import/analyze', { method: 'POST', headers: { 'X-Filename': encodeURIComponent(file.name), 'X-Source-Id': srcId, 'Content-Type': 'application/octet-stream' }, body: file });
      const data = await r.json();
      if (!r.ok) throw new Error(data.error);
      data.source = src;
      renderMapping(data);
    } catch (err) { step.innerHTML = `<div class="notice err">${esc(err.message)}</div><button class="btn" onclick="route()">ניסיון נוסף</button>`; }
  };
}

function renderMapping(data) {
  const step = document.getElementById('step');
  let sheetIdx = 0;
  const draw = () => {
    const sh = data.sheets[sheetIdx];
    const opts = (field) => `<option value="">— לא קיים בקובץ —</option>` + sh.headers.map((h, i) => `<option value="${i}" ${sh.mapping[field] === i ? 'selected' : ''}>${esc(h)}</option>`).join('');
    const now = new Date();
    const unmapped = sh.headers.filter((_, i) => !Object.values(sh.mapping).includes(i));
    step.innerHTML = `
      <h2>מיפוי עמודות – ${esc(data.filename)}</h2>
      <p>סוג הקובץ: <strong>${esc(data.source.name)}</strong> · תיקים חדשים יוקצו ל<strong>${esc(data.source.assignee_name || 'ללא אחראי')}</strong></p>
      ${sh.fromSaved ? '<div class="notice ok">המיפוי נטען מהייבוא הקודם של הסוג הזה. אפשר לבדוק ולהמשיך.</div>' : ''}
      ${data.previousImport ? `<div class="notice warn">קובץ זהה כבר יובא ב-${fdate(data.previousImport.created_at)}. אפשר להמשיך – לפני הקליטה המערכת תשאל אותך מה לעשות עם חיובים שכבר קיימים.</div>` : ''}
      ${data.sheets.length > 1 ? `<div class="field"><label>גיליון</label><select id="sheetSel" style="width:auto">${data.sheets.map((s, i) => `<option value="${i}" ${i === sheetIdx ? 'selected' : ''}>${esc(s.sheet)} (${s.rowCount} שורות)</option>`).join('')}</select></div>` : ''}
      <p class="small muted">שורת הכותרות זוהתה בשורה ${sh.headerRow}. ${sh.rowCount} שורות נתונים. עמודות שלא מופו יישמרו כמידע נוסף בכרטיס האדם ובפירוט החיוב.</p>
      <div class="field" style="max-width:320px"><label>תיאור תקופה (לזיהוי הייבוא)</label><input type="text" id="period" value="החזרות ${now.getMonth() === 0 ? 12 : now.getMonth()}/${now.getMonth() === 0 ? now.getFullYear() - 1 : now.getFullYear()}"></div>
      <div class="grid3">
        ${Object.entries(data.fields).map(([k, f]) => `<div class="field"><label>${esc(f.label)}${f.required === true || f.required === data.source.kind ? ' <span style="color:var(--danger)">*</span>' : ''}</label><select data-field="${k}">${opts(k)}</select></div>`).join('')}
      </div>
      ${unmapped.length ? `<div class="small muted">עמודות שלא מופו: ${unmapped.map(esc).join(', ')}</div>` : ''}
      <h3 style="margin-top:16px">תצוגה מקדימה</h3>
      <div class="table-wrap"><table><thead><tr>${sh.headers.map((h) => `<th>${esc(h)}</th>`).join('')}</tr></thead><tbody>
        ${sh.sample.map((r) => `<tr>${sh.headers.map((_, i) => `<td class="small nowrap">${esc(r[i])}</td>`).join('')}</tr>`).join('')}</tbody></table></div>
      <div class="modal-actions"><button class="btn primary" id="commit">קליטת הנתונים</button><button class="btn" onclick="route()">ביטול</button></div>`;
    const ss = document.getElementById('sheetSel'); if (ss) ss.onchange = () => { sheetIdx = +ss.value; draw(); };
    step.querySelectorAll('[data-field]').forEach((s) => s.addEventListener('change', () => { sh.mapping[s.dataset.field] = s.value === '' ? undefined : +s.value; }));
    document.getElementById('commit').onclick = async (ev) => {
      ev.target.disabled = true; ev.target.textContent = 'בודק…';
      const body = { token: data.token, sheet: sh.sheet, mapping: sh.mapping, period_label: document.getElementById('period').value };
      const reset = () => { ev.target.disabled = false; ev.target.textContent = 'קליטת הנתונים'; };
      try {
        // קודם בודקים בלי לשמור: אם יש חיובים שכבר קיימים – שואלים, לא מדלגים לבד
        const chk = await api('POST', '/api/import/commit', { ...body, dry_run: true });
        let choice = { includeDup: false, deletedRows: [] };
        if ((chk.dupMode === 'ask' && chk.rows_duplicate > 0) || (chk.delMode === 'ask' && chk.rows_deleted > 0)) {
          choice = await askImportChoices(chk);
          if (!choice) { reset(); return; }
        }
        ev.target.textContent = 'קולט…';
        const res = await api('POST', '/api/import/commit', { ...body, include_duplicates: choice.includeDup, include_deleted_rows: choice.deletedRows });
        renderImportSummary(res);
      } catch (err) { toast(err.message, true); reset(); }
    };
  };
  draw();
}
// שאלות לפני ייבוא: (1) חיובים שכבר קיימים – לדלג או לקלוט; (2) חיובים שמחקת בעבר – לא נקלטים, אלא אם מסמנים אותם.
// מחזיר {includeDup, deletedRows} או null (ביטול)
function askImportChoices(chk) {
  const cells = (x) => `<td>${esc(x.name || x.ext)}</td><td class="nowrap">${x.date ? esc(fdate(x.date)) : ''}</td><td>${esc(x.item)}</td><td class="num">${money(x.amount)}</td>`;
  const dupHtml = chk.dupMode === 'ask' && chk.rows_duplicate ? `<h3>חיובים שכבר קיימים במערכת (${chk.rows_duplicate})</h3>
      <div class="table-wrap" style="max-height:200px"><table><thead><tr><th>שם</th><th>תאריך חיוב</th><th>סעיף</th><th class="num">סכום</th></tr></thead><tbody>${chk.dupList.map((x) => `<tr>${cells(x)}</tr>`).join('')}</tbody></table></div>
      <p style="margin:8px 0 4px"><strong>לבטל את הייבוא של החיובים הכפולים?</strong></p>
      <label class="nowrap"><input type="radio" name="dupc" value="skip" checked> כן – לא לקלוט אותם (מומלץ)</label>
      <label class="nowrap" style="margin-inline-start:14px"><input type="radio" name="dupc" value="add"> לא – לקלוט גם אותם שוב</label>` : '';
  const delHtml = chk.delMode === 'ask' && chk.rows_deleted ? `<h3 style="margin-top:14px">חיובים שמחקת בעבר (${chk.rows_deleted})</h3>
      <p class="small muted">הם <strong>לא ייקלטו</strong>. אם מחקת בטעות ורוצה להחזיר – סמן אותם.</p>
      <label class="small"><input type="checkbox" id="delAll"> לסמן את כולם</label>
      <label class="small" style="margin-inline-start:14px"><input type="checkbox" id="delToday"> לסמן רק את מה שנמחק היום</label>
      <div class="table-wrap" style="max-height:240px"><table><thead><tr><th></th><th>שם</th><th>תאריך חיוב</th><th>סעיף</th><th class="num">סכום</th><th>נמחק ב</th></tr></thead><tbody>
      ${chk.delList.map((x) => `<tr><td><input type="checkbox" data-delrow="${x.row}" data-delday="${esc(String(x.deleted_at || '').slice(0, 10))}"></td>${cells(x)}<td class="nowrap small">${x.deleted_at ? esc(fdate(x.deleted_at)) : ''}</td></tr>`).join('')}</tbody></table></div>` : '';
  return new Promise((resolve) => {
    const bg = modal(`<h2>לפני הקליטה</h2>
      <p>בקובץ ${chk.rows_total} חיובים: <strong>${chk.rows_new}</strong> חדשים ייקלטו כרגיל.</p>
      <p class="small muted">זיהוי לפי: מזהה איש קשר${(chk.matchFields || []).map((f) => ' + ' + ({ charge_date: 'תאריך חיוב', amount: 'סכום', charge_item: 'סעיף', reference: 'אסמכתא', reason: 'סיבה', method_status: 'מצב אמצעי תשלום', payment_method: 'אמצעי תשלום' }[f] || f)).join('')} · <a href="#/settings" onclick="state.setCat='import'">לשנות בהגדרות</a></p>
      ${dupHtml}${delHtml}
      <div class="modal-actions"><button class="btn primary" data-a="ok">המשך לקליטה</button><button class="btn" data-a="cancel">ביטול</button></div>`, 'wide');
    const all = bg.querySelector('#delAll');
    if (all) all.onchange = () => bg.querySelectorAll('[data-delrow]').forEach((c) => (c.checked = all.checked));
    const tday = bg.querySelector('#delToday');
    if (tday) tday.onchange = () => { const d = new Date(); const t = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
      bg.querySelectorAll('[data-delrow]').forEach((c) => { if (c.dataset.delday === t) c.checked = tday.checked; }); };
    let done = false;
    const fin = (v) => { if (done) return; done = true; bg.remove(); resolve(v); };
    bg.querySelector('[data-a="ok"]').onclick = () => {
      const d = bg.querySelector('[name="dupc"]:checked');
      fin({ includeDup: !!d && d.value === 'add', deletedRows: [...bg.querySelectorAll('[data-delrow]:checked')].map((c) => +c.dataset.delrow) });
    };
    bg.querySelector('[data-a="cancel"]').onclick = () => fin(null);
    new MutationObserver(() => { if (!bg.isConnected) fin(null); }).observe(document.body, { childList: true });
  });
}
// מצנתק אליי בדיוק את ההודעה שהאדם יקבל – כדי לשמוע לפני ששולחים / לפני שעורכים את הנוסח
function hearOnMyPhone(contactId, caseId) {
  const m = modal(`<h2>🎧 לשמוע בטלפון שלי</h2><p class="small">הטלפון שלך יצלצל ותשמע <b>בדיוק</b> את ההודעה שהאדם הזה יקבל – עם השם שלו, הסכומים והתפריט. לאדם עצמו לא נשלח כלום.</p>
    <p class="small muted">רוצה לשנות את הנוסח? הגדרות ← 🗣️ ניהול הודעות קוליות. שיחה קצרה – יחידות בודדות.</p>
    <div class="field"><label>הטלפון שלך</label><input type="tel" name="phone" value="${esc(state.vmPhone || (state.me && state.me.phone) || '')}" placeholder="05X-XXXXXXX"></div>
    <div class="modal-actions"><button class="btn primary" id="ok">📞 התקשרו אליי</button><button class="btn" data-close>ביטול</button></div>`);
  m.querySelector('#ok').onclick = async () => {
    const phone = m.querySelector('[name=phone]').value;
    try { const r = await api('POST', `/api/people/${contactId}/voice/self`, { phone, case_id: caseId || null }); state.vmPhone = phone; m.remove(); toast(r.window && r.window.now ? 'הטלפון יצלצל בעוד רגע' : (r.window ? r.window.label : 'נשלח')); }
    catch (err) { toast(err.message, true); }
  };
}
async function voiceApproval(importId) {
  const box = document.getElementById('voiceApprove');
  if (!box || !importId) return;
  const d = await api('GET', `/api/voice/import/${importId}`);
  if (!d.withPhone) { box.innerHTML = ''; return; }
  box.innerHTML = `<div class="card" style="margin-top:12px;border-color:var(--primary)"><h3>שליחת הודעות קוליות</h3>
    <p>לשלוח הודעה קולית אישית ל-<strong>${d.withPhone}</strong> אנשים מהקובץ הזה? כל אחד ישמע את השם שלו, הסכום והסעיף, ואת המספר לחזור אליו.</p>
    <p class="small muted">${d.mode === 'unified' && d.multi ? `ל-${d.multi} אנשים יש יותר מהוראה אחת – כל אחד יקבל הודעה אחת מאוחדת. ` : ''}עלות משוערת: עד ${d.withPhone} יחידות.${d.noPhone ? ` ל-${d.noPhone} אנשים אין טלפון והם לא יקבלו הודעה.` : ''} השיחות יוצאות רק בזמני השליחה שהוגדרו.</p>
    <div class="row"><button class="btn primary" id="vaOk">אישור שליחה ל-${d.withPhone} אנשים</button><button class="btn" id="vaNo">לא עכשיו</button></div></div>`;
  document.getElementById('vaNo').onclick = () => (box.innerHTML = '<p class="small muted">לא נשלחו הודעות. אפשר לשלוח מאוחר יותר ממסך "הודעות קוליות".</p>');
  document.getElementById('vaOk').onclick = async (e) => {
    e.target.disabled = true;
    const g = await warmGate({ import_id: importId }); if (!g) return;
    try { const r = await api('POST', `/api/voice/import/${importId}`, g); box.innerHTML = `<div class="notice ok">${r.queued} הודעות: ${r.window.label}. אפשר לעקוב במסך <a href="#/voice">הודעות קוליות</a>.</div>`; }
    catch (err) { e.target.disabled = false; toast(err.message, true); }
  };
}
function renderImportSummary(r) {
  setTimeout(() => voiceApproval(r.importId), 0);
  const step = document.getElementById('step');
  step.innerHTML = `<h2>סיכום קליטה</h2>
    <div class="notice ${r.rows_imported ? 'ok' : 'warn'}">${r.rows_imported ? 'הקליטה הושלמה בהצלחה.' : 'לא נקלטו חיובים חדשים.'}${r.sameFileImportedBefore ? ' (קובץ זהה יובא בעבר)' : ''}</div>
    <div class="stat-row">
      <div class="stat"><div class="v">${r.rows_total}</div><div class="l">שורות בקובץ</div></div>
      <div class="stat"><div class="v">${r.rows_imported}</div><div class="l">חיובים שנקלטו</div></div>
      <div class="stat"><div class="v">${r.cases_created}</div><div class="l">תיקים חדשים שנוצרו</div></div>
      <div class="stat"><div class="v">${r.cases_updated}</div><div class="l">תיקים פתוחים שעודכנו</div></div>
      <div class="stat"><div class="v">${r.rows_duplicate}</div><div class="l">${r.rows_dup_included ? 'כפילויות שזוהו ונקלטו לפי בחירתך' : 'כפילויות שזוהו ולא נקלטו לפי בחירתך'}${r.duplicate_amount ? ` (${money(r.duplicate_amount)})` : ''}</div></div>
      ${r.rows_deleted ? `<div class="stat"><div class="v">${r.rows_deleted - (r.rows_del_included || 0)}</div><div class="l">חיובים שנמחקו בעבר ולא נקלטו שוב</div></div>` : ''}
      ${r.rows_del_included ? `<div class="stat"><div class="v">${r.rows_del_included}</div><div class="l">חיובים שנמחקו והוחזרו לפי בחירתך</div></div>` : ''}
      <div class="stat"><div class="v">${r.rows_error}</div><div class="l">שורות שגויות</div></div>
      <div class="stat"><div class="v">${money(r.total_amount)}</div><div class="l">סכום כולל שנקלט</div></div>
    </div>
    ${r.errors.length ? `<details><summary>פירוט שורות שלא נקלטו (${r.rows_error})</summary><ul class="small">${r.errors.map((e) => `<li>שורה ${e.row}: ${esc(e.error)}</li>`).join('')}</ul></details>` : ''}
    <div id="voiceApprove"></div>
    <div class="modal-actions"><a class="btn primary" href="#/cases">למסך התיקים</a><button class="btn" onclick="route()">ייבוא קובץ נוסף</button></div>`;
}

// ---------- תזכורות ואוטומציות ----------
async function renderAutomation() {
  const d = await api('GET', '/api/automation');
  const pill = (s) => `<span class="badge ${s.state === 'active' ? 'pill-ok' : s.state === 'configured' ? 'pill-mid' : 'pill-off'}">${s.state === 'active' ? 'פעיל' : s.state === 'configured' ? 'הוגדר' : 'לא מחובר'}</span>`;
  const OUT = { draft: 'טיוטה – לא נשלח', sent: 'נשלח', failed: 'נכשל', queued: 'בתור', old: 'ישן – לא נשלח ולא יישלח', muted: 'הושתק – לא נשלח' };
  $app.innerHTML = shell('settings', settingsFrame('autopage', `
    <div class="page-head"><div><h1 style="font-size:19px">תזכורות ואוטומציות – מצב והרצה</h1><p class="sub">מה פועל כעת ומה דורש חיבור לשירות חיצוני</p></div>
      <div class="row"><button class="btn" id="digest">הכנת מייל סיכום לכל עובד</button><button class="btn primary" id="run">הרצת בדיקת תזכורות עכשיו</button></div></div>
    <div class="card"><h2>מצב הרכיבים</h2>
      <div class="status-line"><span class="badge pill-ok">פעיל</span><div><strong>תזכורת על תיק שלא טופל ${d.staleDays} ימים</strong><div class="small muted">תזכורת פנימית בפעמון של המטפל (ולמנהל אם אין מטפל). נבדק אוטומטית כל 30 דקות. מספר הימים ניתן לשינוי בהגדרות.</div></div></div>
      <div class="status-line"><span class="badge pill-ok">פעיל</span><div><strong>תזכורת במועד המעקב הבא + החזרת "ממתין לחודש הבא" לרשימה הפעילה</strong><div class="small muted">ביום שנקבע התיק עובר אוטומטית ל"בטיפול" ונשלחת תזכורת פנימית למטפל.</div></div></div>
      <div class="status-line"><span class="badge pill-ok">פעיל</span><div><strong>הכנת הודעות מייל לעובדים</strong><div class="small muted">לכל תזכורת נוצרת טיוטת מייל בתיבת היוצא שלמטה.</div></div></div>
      <div class="status-line">${pill(d.email)}<div><strong>שליחת מייל בפועל</strong><div class="small muted">${esc(d.email.label)}. ${d.email.state !== 'active' ? 'ההודעות נשמרות כטיוטות ואינן נשלחות. <a href="#/settings">לחיבור שרת מייל</a>' : ''}</div></div></div>
      <div class="status-line">${pill(d.phone)}<div><strong>שיחה אוטומטית עם הודעה מוקלטת</strong><div class="small muted">${esc(d.phone.label)}. ${d.phone.state === 'not_configured' ? 'בקשות שיחה נשמרות בתור ואינן מתבצעות. <a href="#/settings">להגדרת ספק</a>' : 'יש לוודא שפורמט הבקשה מתאים לתיעוד הספק.'}</div></div></div>
    </div>
    <div class="card"><h2>תיבת יוצא – מיילים לעובדים</h2>
      ${d.outbox.length ? `<div class="table-wrap"><table><thead><tr><th>נוצר</th><th>אל</th><th>נושא</th><th>מצב</th><th></th></tr></thead><tbody>
      ${d.outbox.map((o) => `<tr><td class="nowrap small">${fdate(o.created_at)}</td><td>${esc(o.to_name || '')} <span class="muted small ltr">${esc(o.to_email || 'אין כתובת')}</span></td>
        <td><a href="#" data-mail="${o.id}">${esc(o.subject)}</a></td><td><span class="badge ${o.status === 'sent' ? 'pill-ok' : o.status === 'failed' ? 'pill-off' : 'pill-mid'}">${OUT[o.status] || esc(o.status)}</span>${o.error ? `<div class="small" style="color:var(--danger)">${esc(o.error)}</div>` : ''}</td>
        <td>${o.status !== 'sent' ? `<button class="btn sm danger" data-delmail="${o.id}">מחיקה</button>` : ''}</td></tr>`).join('')}</tbody></table></div>` : '<div class="empty">אין הודעות</div>'}
    </div>
    <div class="card"><h2>תור שיחות אוטומטיות</h2>
      ${d.calls.length ? `<div class="table-wrap"><table><thead><tr><th>נוצר</th><th>אדם</th><th>טלפון</th><th>מצב</th><th></th></tr></thead><tbody>
      ${d.calls.map((q) => `<tr><td class="nowrap small">${fdate(q.created_at)}</td><td><a href="#/case/${q.case_id}">${esc(q.full_name)}</a></td><td><span class="ltr">${esc(q.phone)}</span></td>
        <td>${q.status === 'pending' ? (d.phone.state === 'not_configured' ? '<span class="badge pill-off">ממתין לחיבור ספק</span>' : '<span class="badge pill-mid">בתור</span>') : esc(q.status)}${q.error ? `<div class="small" style="color:var(--danger)">${esc(q.error)}</div>` : ''}</td>
        <td>${q.status === 'pending' ? `<button class="btn sm danger" data-delcall="${q.id}">ביטול</button>` : ''}</td></tr>`).join('')}</tbody></table></div>` : '<div class="empty">אין שיחות בתור</div>'}
    </div>`));
  bindShell(); bindSetNav();
  document.getElementById('run').onclick = async () => {
    const r = await api('POST', '/api/automation/run');
    toast(`נוצרו ${r.notificationsCreated} תזכורות חדשות, ${r.returnedToActive} תיקים חזרו לרשימה הפעילה${r.mail.sent ? `, נשלחו ${r.mail.sent} מיילים` : ''}`);
    renderAutomation();
  };
  document.getElementById('digest').onclick = async () => { const r = await api('POST', '/api/automation/digest'); toast(`הוכנו ${r.prepared} מיילי סיכום`); renderAutomation(); };
  document.querySelectorAll('[data-mail]').forEach((a) => a.addEventListener('click', (e) => {
    e.preventDefault();
    const o = d.outbox.find((x) => x.id === +a.dataset.mail);
    modal(`<h2>${esc(o.subject)}</h2><p class="small muted">אל: ${esc(o.to_email || 'לעובד אין כתובת מייל')}</p><div class="card" style="white-space:pre-wrap">${esc(o.body)}</div><div class="modal-actions"><button class="btn" data-close>סגירה</button></div>`, 'wide');
  }));
  document.querySelectorAll('[data-delmail]').forEach((b) => b.addEventListener('click', async () => { await api('DELETE', `/api/outbox/${b.dataset.delmail}`); renderAutomation(); }));
  document.querySelectorAll('[data-delcall]').forEach((b) => b.addEventListener('click', async () => { await api('DELETE', `/api/calls/${b.dataset.delcall}`); renderAutomation(); }));
}

// ---------- הגדרות ----------
async function renderSettings() {
  const { settings: s, email, phone: ph, stt, calendar: cal } = await api('GET', '/api/settings');
  const inp = (k, l, type = 'text', extra = '') => `<div class="field"><label>${l}</label><input type="${type}" name="${k}" value="${esc(s[k] || '')}" ${extra}></div>`;
  const ta = (k, l, rows = 2) => `<div class="field"><label>${l}</label><textarea name="${k}" rows="${rows}">${esc(s[k] || '')}</textarea></div>`;
  if (!s.retry_mode) s.retry_mode = +(s.retry_unanswered_hours || 0) > 0 ? 'hours' : 'daytime'; // ברירת מחדל שתואמת למה שהיה
  const sel = (k, l, opts) => `<div class="field"><label>${l}</label><select name="${k}">${opts.map(([v, t]) => `<option value="${v}" ${String(s[k]) === v ? 'selected' : ''}>${t}</option>`).join('')}</select></div>`;
  const dayNames = ['א׳', 'ב׳', 'ג׳', 'ד׳', 'ה׳', 'ו׳', 'ש׳'];
  const days = String(s.voice_days || '').split(',');
  let icons = {}; try { icons = JSON.parse(s.tab_icons || '{}'); } catch (_) { icons = {}; }
  const TABS = [['today', 'היום שלי'], ['cases', 'תיקים'], ['admin', 'דשבורד מנהל'], ['control', 'מסך בקרה'], ['people', 'אנשי קשר'], ['voice', 'הודעות קוליות'], ['workers', 'עובדים'], ['sources', 'מוסדות'], ['import', 'ייבוא'], ['automation', 'תזכורות'], ['settings', 'הגדרות']];
  $app.innerHTML = shell('settings', `
    <div class="page-head"><div><h1>הגדרות</h1><p class="sub">כל ההגדרות לפי קטגוריות. אפשר גם לחפש הגדרה</p></div><input type="search" id="setQ" class="search" placeholder="🔍 חיפוש הגדרה – למשל: שבת, מהירות, מייל"></div>
    <form id="sf">
    <div class="card"><h2>המוקד הטלפוני</h2>
      <p class="small muted">התפריט של כל מוסד (טלפון, הקשה, נוסחים) מוגדר במסך "מוסדות וסוגי קבצים". כאן – נוסחים כלליים.</p>
      <div class="notice info">את כל מה שנאמר בטלפון (נוסחי ההודעות, התפריט, הפתיח) עורכים ב<a href="#/settings/voice"><b>🗣️ ניהול הודעות קוליות</b></a>.</div>
      <div class="grid2">
        ${inp('ivr_message_digit', 'הקשה להשארת הודעה', 'text', 'maxlength="1"')}
        ${sel('ivr_menu_order', 'סדר התפריט בשיחה – מה מוקרא קודם', [['', 'קודם "להשארת הודעה", אחר כך "למשרדי הישיבה"'], ['office_first', 'קודם "למשרדי הישיבה", אחר כך "להשארת הודעה"']])}
        ${sel('send_delay_minutes', 'זמן לביטול אחרי לחיצה על "שליחה" (השיחה מחכה ואפשר לבטל)', [['', '2 דקות (מומלץ)'], ['1', 'דקה אחת'], ['5', '5 דקות'], ['10', '10 דקות'], ['0', 'בלי המתנה – יוצאת מיד']])}
        ${sel('tts_rate', 'מהירות ההקראה בטלפון', [['-2', 'רגועה'], ['-1', 'קצת לאט (מומלץ)'], ['0', 'רגילה'], ['2', 'קצת מהירה'], ['3', 'מהירה'], ['5', 'מהירה מאוד'], ['7', 'הכי מהירה'], ['-4', 'איטית']])}
        <div class="notice info" style="margin:6px 0 10px"><strong>הקלטה מוכנה (מומלץ):</strong> עם מפתח של גוגל, ההודעה מוקלטת מראש ומתחילה <b>מיד כשעונים, ברצף</b>, בקול טבעי יותר.</div>
        <div class="grid2">${inp('google_tts_key', 'מפתח של Google (Text-to-Speech)', 'password', 'autocomplete="new-password"')}
        ${sel('google_tts_voice', 'קול ההקלטה המוכנה', [['he-IL-Wavenet-D', 'קול גבר 1 (מומלץ)'], ['he-IL-Wavenet-B', 'קול גבר 2'], ['he-IL-Standard-D', 'קול גבר 3 (בסיסי)'], ['he-IL-Standard-B', 'קול גבר 4 (בסיסי)']])}</div>
        <div class="field"><button class="btn" type="button" id="ttsPrev">▶ השמעת דוגמה (בלי שיחה)</button> <span class="small muted">קודם שומרים, ואז לוחצים</span><audio id="ttsAudio" controls style="display:none;height:34px;vertical-align:middle;margin-inline-start:8px"></audio></div>
        ${sel('tts_voice', 'קול המקריא של ימות (כשאין הקלטה מוכנה)', [['Gilad', 'גלעד (גבר) – מומלץ'], ['', 'ברירת המחדל של ימות'], ['Jacob', 'יעקב (גבר)'], ['Elik_2100', 'אליק (גבר)']])}
        ${inp('office_phone', 'טלפון משרד כללי (אם למוסד אין טלפון משלו)')}
      </div>
    </div>
    <div class="card"><h2>🎨 עיצוב התוכנה</h2>
      <p class="small muted">השינוי נראה מיד כשבוחרים. לוחצים "שמירת הגדרות" כדי שיישאר – לכל המשתמשים.</p>
      <div class="grid2">
        ${sel('ui_theme', 'סגנון', [['', 'קלאסי (כמו שהיה)'], ['pro', 'לוח בקרה מקצועי'], ['torah', 'משרד תורני מכובד'], ['clean', 'נקי ואוורירי'], ['warm', 'חם וידידותי'], ['dark', 'מצב כהה']])}
        ${sel('ui_zoom', 'גודל התצוגה (כתב וכפתורים)', [['', 'רגיל (100%)'], ['90', 'קטן (90%)'], ['110', 'גדול (110%)'], ['120', 'גדול מאוד (120%)']])}
        ${sel('ui_icons', 'אייקונים בתפריטים', [['1', 'אייקונים אחידים'], ['0', 'בלי אייקונים']])}
        ${sel('ui_anim', 'אנימציות (חלונות נפתחים בהחלקה, "וי" בשמירה)', [['1', 'פעילות'], ['0', 'כבויות']])}
        ${sel('type_colors', 'צבעי סוגי התיקים (ישיבה, ת"ת…) ברשימה ובתיק', [['', 'צבעוני – צבע אחר לכל סוג'], ['soft', 'עדין – רקע אחיד, רק נקודה קטנה בצבע'], ['one', 'צבע אחד – כל הסוגים בצבע התוכנה'], ['gray', 'אפור – בלי צבעים בכלל']])}
        ${sel('rep_style', 'צבעי הדוחות (PDF והדפסה)', [['', 'צבעוני – ירוק/כחול/אדום לכל מצב'], ['calm', 'רגוע – צבע אחד בלבד, מאופק'], ['bw', 'שחור-לבן – נקי, טוב להדפסה']])}
        ${sel('rep_color', 'הצבע הראשי של הדוחות', [['', 'כמו צבע התוכנה'], ['#0b3b8c', 'כחול'], ['#1e293b', 'כחול-אפור כהה'], ['#14532d', 'ירוק כהה'], ['#7f1d1d', 'בורדו'], ['#78350f', 'חום'], ['#374151', 'אפור'], ['#111111', 'שחור']])}
      </div>
      <p class="small muted" style="margin:0 0 6px">${'<a href="#/reports">לראות איך הדוחות נראים ←</a>'} · הצבע הראשי משמש גם לכותרות בקובץ ה-Excel.</p>
      <div class="row" style="margin:8px 0"><button type="button" class="btn install-btn">📲 התקנת התוכנה כאפליקציה במחשב הזה</button><span class="small muted">יופיע אייקון בשולחן העבודה, והתוכנה תיפתח בחלון משלה – בלי שורת כתובת. כל עובד מתקין במחשב/בטלפון שלו (הכפתור מופיע לו גם בראש המסך).</span></div>
      <p class="small muted">את הצבע הראשי אפשר לשנות בנוסף ב"כללי ומראה". צפיפות הטבלאות (רגיל / צפוף) – כל עובד בוחר לעצמו, בכפתור שליד הטבלה.</p>
    </div>
    <div class="card"><h2>📅 ימי עבודה</h2>
      <p class="small muted">באילו ימים עובדים. לפי זה: תזכורות ומיילים לעובדים נשלחים רק בימים האלה, ומועד מעקב אוטומטי (למשל "לא ענה – לנסות שוב מחר") נקבע ליום העבודה הבא.</p>
      <input type="hidden" name="work_days" value="${esc(s.work_days || '0,1,2,3,4')}">
      <div class="row">${['א׳', 'ב׳', 'ג׳', 'ד׳', 'ה׳', 'ו׳', 'ש׳'].map((n, i) => `<label class="check"><input type="checkbox" data-wd="${i}" ${String(s.work_days || '0,1,2,3,4').split(',').includes(String(i)) ? 'checked' : ''}> ${n}</label>`).join('')}</div>
      ${inp('friday_stop_hour', 'ביום שישי – לא לשלוח תזכורות לעובדים אחרי השעה', 'number', 'min="0" max="24" placeholder="12"')}
    </div>
    ${(() => { const cur = String(s.sort_columns || SORT_DEFAULT_COLS).split(','); return `<div class="card"><h2>🗂️ טיפול בתיקים – מיון ברשימת התיקים</h2>
      <p class="small muted">בכל עמודה שמסומנת כאן אפשר ללחוץ על הכותרת שלה במסך התיקים כדי לסדר לפיה:<br>לחיצה ראשונה – מסדרת · לחיצה שנייה – הופכת את הסדר · לחיצה שלישית – חוזר לסדר הרגיל (קודם החדשים והדחופים).</p>
      <div class="sc-grid"><label class="check"><input type="checkbox" class="sc-col" value="name" ${cur.includes('name') ? 'checked' : ''}> <b>שם מלא</b> <span class="muted small">(א׳–ב׳)</span></label><label class="check"><input type="checkbox" class="sc-col" value="amt" ${cur.includes('amt') ? 'checked' : ''}> <b>סכום פתוח</b> <span class="muted small">(מהגדול לקטן)</span></label><label class="check"><input type="checkbox" class="sc-col" value="next" ${cur.includes('next') ? 'checked' : ''}> <b>מעקב הבא</b> <span class="muted small">(מהקרוב לרחוק)</span></label><label class="check"><input type="checkbox" class="sc-col" value="ext" ${cur.includes('ext') ? 'checked' : ''}> <b>מזהה איש קשר</b></label><label class="check"><input type="checkbox" class="sc-col" value="type" ${cur.includes('type') ? 'checked' : ''}> <b>סוג</b></label><label class="check"><input type="checkbox" class="sc-col" value="reason" ${cur.includes('reason') ? 'checked' : ''}> <b>סיבת החזרה</b></label><label class="check"><input type="checkbox" class="sc-col" value="status" ${cur.includes('status') ? 'checked' : ''}> <b>סטטוס טיפול</b> <span class="muted small">(בתצוגה "לפי תיק")</span></label><label class="check"><input type="checkbox" class="sc-col" value="voice" ${cur.includes('voice') ? 'checked' : ''}> <b>הודעה קולית</b></label><label class="check"><input type="checkbox" class="sc-col" value="who" ${cur.includes('who') ? 'checked' : ''}> <b>מטפל אחראי</b></label><label class="check"><input type="checkbox" class="sc-col" value="last" ${cur.includes('last') ? 'checked' : ''}> <b>טיפול אחרון</b> <span class="muted small">(מהחדש לישן)</span></label></div>
      <input type="hidden" name="sort_columns" value="${esc(cur.join(','))}">
    </div>`; })()}
    <div class="card"><h2>🗂️ טיפול בתיקים – מועדי מעקב אוטומטיים</h2>
      <p class="small muted">כשמתעדים שיחה ("תיעוד שיחה"), המערכת קובעת לבד את מועד המעקב הבא לפי ההגדרות כאן. הכל בימי עבודה.</p>
      <div class="grid3">
        ${inp('outcome_no_answer_days', '"לא ענה" – לנסות שוב אחרי (ימים)', 'number', 'min="0" max="30" placeholder="1"')}
        ${inp('outcome_no_answer_tries', 'אחרי כמה ניסיונות להציע הודעה קולית', 'number', 'min="1" max="20" placeholder="3"')}
        ${inp('outcome_promised_check_days', '"התחייב לשלם" – לבדוק כמה ימים אחרי התאריך', 'number', 'min="0" max="30" placeholder="1"')}
        ${inp('outcome_waiting_after_days', 'התחייבות רחוקה יותר מ-X ימים – התיק עובר ל"ממתין"', 'number', 'min="1" max="120" placeholder="20"')}
        ${inp('outcome_method_check_days', '"עדכן אמצעי תשלום" – לבדוק אחרי (ימים)', 'number', 'min="1" max="120" placeholder="30"')}
        ${inp('outcome_cancel_days', '"מבקש לבטל" – מעקב אחרי (ימים)', 'number', 'min="0" max="30" placeholder="1"')}
      </div>
    </div>
    <div class="card"><h2>⏱️ זמני שיחה</h2>
      <p class="small muted">איך השיחה היוצאת מתנהגת. ריק = ברירת המחדל (בסוגריים).</p>
      <div class="grid2">
        ${inp('call_ring_seconds', 'כמה שניות לצלצל לפני שמוותרים (30)', 'number', 'min="10" max="90" placeholder="30"')}
        ${inp('record_max_seconds', 'אורך מקסימלי להודעה שמשאירים – בשניות (180)', 'number', 'min="20" max="600" placeholder="180"')}
        ${inp('unanswered_after_minutes', 'שיחה בלי מענה מסומנת "לא ענה" אחרי (דקות) (15)', 'number', 'min="3" max="120" placeholder="15"')}
        ${inp('same_number_gap_minutes', 'זמן מינימלי בין שתי שיחות לאותו מספר (דקות) (6)', 'number', 'min="1" max="120" placeholder="6"')}
      </div>
    </div>
    <div class="card"><h2>זמני שליחת השיחות</h2>
      <div class="field"><label>ימים</label><div class="row">${dayNames.map((n, i) => `<label class="check"><input type="checkbox" data-day="${i}" ${days.includes(String(i)) ? 'checked' : ''}> ${n}</label>`).join('')}</div></div>
      <input type="hidden" name="voice_days" id="voiceDays" value="${esc(s.voice_days)}">
      <div class="grid2">${inp('voice_hour_start', 'משעה', 'number', 'min="0" max="23"')}${inp('voice_hour_end', 'עד שעה', 'number', 'min="1" max="24"')}</div>
      <p class="small muted">שיחות שנשלחות מחוץ לזמנים האלה ממתינות ויוצאות אוטומטית בתחילת החלון הבא.</p>
    </div>
    <div class="card"><h2>🔔 חלון קופץ על הודעה קולית חדשה</h2>
      <p class="small muted">כשמישהו משאיר הודעה קולית – קופץ חלון בפינת המסך אצל מי שאחראי עליו (ואצל המנהלים), כל עוד האתר פתוח. אפשר להשתמש ב: <b>[שם] [טלפון] [תמלול]</b>.</p>
      <div class="grid3">
        ${sel('popup_enabled', 'חלון קופץ', [['1', 'פעיל'], ['0', 'כבוי']])}
        ${sel('popup_sound', 'צליל', [['1', 'עם צליל'], ['0', 'בלי צליל']])}
        ${sel('popup_seconds', 'כמה זמן החלון נשאר', [['0', 'עד שסוגרים'], ['10', '10 שניות'], ['30', '30 שניות'], ['60', 'דקה']])}
        ${sel('popup_who', 'מי מקבל את החלון / ההתראה', [['both', 'המנהלים + העובדים האחראים'], ['admins', 'רק המנהלים'], ['handlers', 'רק העובדים האחראים']])}
      </div>
      ${inp('popup_title', 'כותרת החלון', 'text', 'placeholder="🎙️ [שם] השאיר הודעה"')}
      <div class="field"><label>הטקסט בחלון</label><textarea name="popup_text" rows="3" placeholder="📞 [טלפון]
[תמלול]">${esc(s.popup_text || '')}</textarea></div>
      <button type="button" class="btn sm" id="popupTest">👁️ הצגת דוגמה</button>
      <h3 style="margin-top:14px">🖥️ התראה על המסך – גם כשעובדים בתוכנה אחרת</h3>
      <p class="small muted">חלון של Windows (או של הטלפון) עם צליל, שקופץ גם כשהאתר ברקע או סגור – כל עוד הדפדפן (Chrome / Edge) פועל במחשב. כל עובד מפעיל פעם אחת במחשב שלו. לחיצה על ההתראה פותחת את ההודעה במערכת.</p>
      ${sel('push_enabled', 'התראות על המסך', [['1', 'פעיל'], ['0', 'כבוי לכולם']])}
      <div class="row"><button type="button" class="btn sm primary" id="pushOn">🔔 הפעלה במחשב הזה</button><button type="button" class="btn sm" id="pushTest">📨 שליחת התראת בדיקה</button><span class="small muted" id="pushState"></span></div>
    </div>
    <div class="card"><h2>📥 ייבוא קבצים – כפולים ומחוקים</h2>
      <p class="small muted">לפני כל קליטה המערכת בודקת כל חיוב בקובץ מול מה שכבר במערכת ומול מה שמחקת בעבר. כאן קובעים מה לעשות בכל מקרה, ולפי מה לזהות.</p>
      <div class="grid2">
        ${sel('import_dup_mode', 'חיוב שכבר קיים במערכת (כפול)', [['ask', 'לשאול אותי בכל ייבוא (מומלץ)'], ['skip', 'לדלג עליו תמיד בלי לשאול'], ['add', 'לקלוט אותו תמיד בלי לשאול']])}
        ${sel('import_deleted_mode', 'חיוב שמחקתי בעבר', [['ask', 'לא לקלוט, ולהראות לי רשימה לסימון מה להחזיר (מומלץ)'], ['skip', 'לא לקלוט אף פעם, בלי לשאול'], ['add', 'לקלוט אותו שוב תמיד']])}
      </div>
      <h3 style="margin-top:12px">לפי מה לזהות ש"זה אותו חיוב"</h3>
      <p class="small muted"><strong>תמיד:</strong> אותו מזהה איש קשר ואותו סוג קובץ. <strong>בנוסף</strong> – כל העמודות שמסומנות "כן" צריכות להיות זהות.
        יותר עמודות = זיהוי מחמיר יותר (פחות דברים ייחשבו כפולים). פחות עמודות = כל שינוי קטן בקובץ לא יטעה את המערכת.<br>
        דוגמה עם ברירת המחדל: לאברהם חזרו 300 ₪ על "שכ"ל" בתאריך 20/11 → זה אותו חיוב בכל קובץ שבו מופיע 20/11 + 300 ₪ + שכ"ל, גם אם הסטטוס או הסיבה השתנו. חיוב של 20/12 – חיוב חדש.</p>
      <div class="grid3">
        ${sel('import_match_date', 'תאריך חיוב', [['1', 'כן'], ['0', 'לא']])}
        ${sel('import_match_amount', 'סכום', [['1', 'כן'], ['0', 'לא']])}
        ${sel('import_match_item', 'סעיף / סיווג', [['1', 'כן'], ['0', 'לא']])}
        ${sel('import_match_reference', 'אסמכתא', [['0', 'לא'], ['1', 'כן']])}
        ${sel('import_match_reason', 'סיבת ההחזרה', [['0', 'לא'], ['1', 'כן']])}
        ${sel('import_match_status', 'מצב אמצעי התשלום', [['0', 'לא'], ['1', 'כן']])}
        ${sel('import_match_method', 'אמצעי תשלום', [['0', 'לא'], ['1', 'כן']])}
      </div>
      <p class="small muted">ההגדרות חלות מהייבוא הבא. מחיקה של תיק או שורה נשמרת עם כל הפרטים, כך שאפשר לשנות כאן את אופן הזיהוי גם אחרי שמחקת.</p>
    </div>
    <div class="card"><h2>🕯️ שבת וחג – עצירה אוטומטית</h2>
      <div class="notice ${cal && cal.now && cal.now.blocked ? 'warn' : 'ok'}">${cal && cal.now && cal.now.blocked ? `<strong>עכשיו ${esc(cal.now.reason)}</strong> – שום שיחה לא יוצאת. השליחה תחזור ${esc(cal.now.untilLabel)} (ובתוך שעות השליחה).` : `השליחה פעילה.${cal && cal.next ? ` העצירה הקרובה: <strong>${esc(cal.next.reason)}</strong> – מ${esc(cal.next.from)} (${esc(cal.next.fromHeb)}) עד ${esc(cal.next.to)}.` : ''}`}</div>
      <p class="small muted">המערכת מכירה לבד את כל השבתות והחגים (לוח ארץ ישראל, זמני ירושלים). בזמנים האלה אף שיחה לא יוצאת – גם לא תזכורות אוטומטיות. מה שנשלח בינתיים מחכה בתור ויוצא אחר כך.</p>
      <div class="grid2">
        ${sel('shabbat_stop_minutes', 'להפסיק לשלוח לפני הדלקת נרות', [['60', 'שעה לפני'], ['120', 'שעתיים לפני (מומלץ)'], ['180', '3 שעות לפני'], ['240', '4 שעות לפני'], ['360', '6 שעות לפני']])}
        ${sel('shabbat_resume', 'מתי לחזור לשלוח', [['next_morning', 'למחרת בבוקר – לא במוצאי שבת וחג (מומלץ)'], ['after_havdalah', 'שעה אחרי צאת השבת / החג']])}
        ${sel('block_chol_hamoed', 'חול המועד', [['1', 'לא לשלוח בחול המועד'], ['0', 'לשלוח כרגיל']])}
        ${sel('block_tisha_bav', 'תשעה באב', [['1', 'לא לשלוח בתשעה באב'], ['0', 'לשלוח כרגיל']])}
      </div>
    </div>
    <div class="card"><h2>הודעה חודשית למי שאין לו אמצעי תשלום</h2>
      <p class="small muted">הרשימה = אנשים עם תיק פתוח במוסד מסוג "מעקב אמצעי תשלום". ברגע שהתיק נסגר (אמצעי תשלום הוסדר) – האדם יוצא מהרשימה. לכל אדם נשלחת הודעה אחת בחודש לכל היותר.</p>
      <div class="grid2">${sel('monthly_enabled', 'מצב', [['0', 'כבוי'], ['1', 'מופעל']])}${inp('monthly_day', 'באיזה יום בחודש לשלוח', 'number', 'min="1" max="28"')}</div>
      <p class="small muted">את נוסח ההודעה עורכים ב<a href="#/settings/voice">🗣️ ניהול הודעות קוליות</a>.</p>
    </div>
    <div class="card"><h2>התראה על אמצעי תשלום שעומד לפוג</h2>
      <p class="small muted">התוקף נלקח רק מעמודת "תוקף" בקבצים שמגיעים מספק הגבייה (חודש/שנה בלבד – בלי פרטי כרטיס). כשמגיע קובץ חדש עם תוקף מאוחר יותר – ההתראות נעצרות.</p>
      <div class="grid2">${sel('expiry_enabled', 'מצב', [['0', 'כבוי'], ['1', 'מופעל']])}${inp('expiry_days', 'כמה ימים לפני הפקיעה (אפשר כמה, מופרדים בפסיק)', 'text', 'placeholder="30,7"')}</div>
      <p class="small muted">את נוסח ההודעה עורכים ב<a href="#/settings/voice">🗣️ ניהול הודעות קוליות</a>.</p>
    </div>
    <div class="card"><h2>תמלול הודעות קוליות</h2>
      ${sel('transcription_mode', 'תמלול אוטומטי בזמן השארת ההודעה', [['local', 'פעיל – תמלול מלא וחינמי בתוך המערכת (מומלץ)'], ['yemot_live', 'זיהוי דיבור של ימות המשיח בזמן השיחה (חלקי, עולה יחידות)'], ['off', 'כבוי – רק הקלטה']])}
      <p class="small muted">התמלול החינמי רץ בתוך המערכת, בלי מפתח ובלי תשלום לגורם חיצוני. כל הודעה מתומללת במלואה תוך כדקה–שתיים אחרי השיחה.</p>
      <div class="field"><button class="btn" type="button" id="trAll">תמלול כל ההקלטות הישנות שעדיין לא תומללו</button></div>
      <div class="grid2">${inp('stt_openai_key', 'מפתח OpenAI (לא חובה – רק אם רוצים שירות חיצוני במקום התמלול החינמי)', 'password', 'autocomplete="new-password"')}${inp('stt_openai_model', 'מודל (ברירת מחדל whisper-1)')}</div>
    </div>
    <div class="card"><h2>סמלים</h2>
      <div class="field"><label>סמל המערכת בכרטיסיית הדפדפן (PNG / ICO / SVG)</label>
        <div class="row"><img src="/favicon.ico?v=${Date.now()}" style="width:32px;height:32px;border:1px solid var(--border);border-radius:6px"> <span class="muted small">${s.has_favicon ? 'סמל שהועלה' : 'סמל ברירת המחדל של המערכת'}</span>
        <input type="file" id="favFile" accept="image/png,image/x-icon,image/svg+xml,image/jpeg" style="width:auto">${s.has_favicon ? '<button type="button" class="btn sm danger" id="favDel">חזרה לסמל ברירת המחדל</button>' : ''}</div></div>
      <div class="field"><label>סמל לכל כרטיסייה בתפריט (אות, מספר או אימוג'י – לא חובה)</label>
        <div class="grid3">${TABS.map(([k, l]) => `<div class="row"><input type="text" data-icon="${k}" value="${esc(icons[k] || '')}" maxlength="4" style="width:70px"> <span class="small">${l}</span></div>`).join('')}</div></div>
      <input type="hidden" name="tab_icons" id="tabIcons">
    </div>
    <div class="card"><h2>כללי</h2><div class="grid2">
      ${inp('org_name', 'שם הארגון')}
      ${inp('stale_days', 'תזכורת על תיק שלא טופל לאחר (ימים)', 'number', 'min="1" max="90"')}
    </div></div>
    <div class="card"><h2>מראה ותצוגה</h2><div class="grid3">
      ${sel('accent_color', 'צבע ראשי של המערכת', [['', 'כחול (ברירת מחדל)'], ['navy', 'כחול כהה'], ['black', 'שחור'], ['teal', 'טורקיז'], ['green', 'ירוק'], ['purple', 'סגול'], ['brown', 'חום']])}
      ${sel('show_hebrew_dates', 'תאריך עברי ליד כל תאריך', [['1', 'להציג'], ['0', 'לא להציג']])}
      ${sel('admin_home', 'דף הבית של המנהל', [['control', 'מסך בקרה'], ['today', 'היום שלי']])}
    </div></div>
    <div class="card"><h2>🔁 חיוג חוזר אוטומטי – למי שלא ענה וגם לא התקשר חזרה</h2>
      <p class="small muted">מי שקיבל צינתוק ולא ענה, וגם לא התקשר חזרה לקו – יקבל שוב את אותה הודעה, אוטומטית, לפי ההגדרות כאן.
        <b>לא מחייגים שוב</b> אם: הוא ענה לשיחה אחרת או התקשר חזרה, התיק נסגר/הוסדר, או (לפי הבחירה למטה) עובד כבר תיעד שיחה איתו. לא פועל בשבת וחג.</p>
      <div class="grid3">
        ${sel('retry_unanswered_max', 'כמה פעמים לחייג שוב לכל היותר', [['0', 'כבוי – בלי חיוג חוזר'], ['1', 'פעם אחת'], ['2', 'פעמיים'], ['3', '3 פעמים'], ['4', '4 פעמים'], ['5', '5 פעמים']])}
        ${sel('retry_mode', 'מתי לחייג שוב', [['daytime', 'אחרי כמה ימים, בשעה קבועה'], ['hours', 'אחרי כמה שעות']])}
        ${sel('retry_skip_worker', 'אם עובד כבר טיפל באדם', [['call', 'לא לחייג אם עובד תיעד שיחת טלפון איתו (מומלץ)'], ['any', 'לא לחייג אם עובד תיעד כל פעולה בתיק'], ['none', 'לחייג בכל מקרה']])}
      </div>
      <div class="grid3" id="retryDay">
        ${sel('retry_after_days', 'אחרי כמה ימים', [['1', 'למחרת'], ['0', 'באותו יום'], ['2', 'אחרי יומיים'], ['3', 'אחרי 3 ימים'], ['7', 'אחרי שבוע']])}
        <div class="field"><label>באיזו שעה</label><input type="time" name="retry_time" value="${esc(s.retry_time || '19:00')}"></div>
        <div class="field"><label>בחירה מהירה</label><div class="row"><button type="button" class="btn sm" data-rt="10:00">בוקר 10:00</button><button type="button" class="btn sm" data-rt="13:00">צהריים 13:00</button><button type="button" class="btn sm" data-rt="19:00">ערב 19:00</button></div></div>
      </div>
      <div class="grid3" id="retryHours">${inp('retry_unanswered_hours', 'אחרי כמה שעות', 'number', 'min="1" max="168" placeholder="3"')}</div>
      <p class="small muted">דוגמה: קיבל צינתוק היום בצהריים ולא ענה ולא חזר → "למחרת" + "19:00" = מחר בערב יקבל שוב. השעה צריכה להיות בתוך שעות השליחה (🕯️ זמנים) – אחרת השיחה תחכה לבוקר. את מי שלא ענה ולא חזר רואים גם בסינון "🔕 לא ענה וגם לא התקשר חזרה" במסך התיקים.</p>
    </div>
    <div class="card"><h2>שליחה חכמה וחיסכון ביחידות</h2><div class="grid2">
      ${inp('daily_call_limit', 'מקסימום שיחות ביום (0 = בלי הגבלה)', 'number', 'min="0" max="5000"')}
      ${inp('min_days_between_auto', 'הודעות אוטומטיות: לא יותר מאחת לאדם בכל X ימים (0 = בלי הגבלה)', 'number', 'min="0" max="60"')}
      ${inp('callback_same_minutes', 'מי שמתקשר בחזרה תוך X דקות – ישמע את אותה הודעה שקיבל (אחר כך: ההודעה המאוחדת)', 'number', 'min="2" max="120"')}
      ${sel('warm_check', 'לפני שליחה – לבדוק אם יש חלקים חדשים ולהציע שיחת חימום', [['1', 'כן (מומלץ)'], ['0', 'לא']])}
      ${sel('unify_skip_in_progress', 'הודעה על כל מה שפתוח אצל האדם – תיקים שכבר "בטיפול"', [['1', 'לא להזכיר אותם (מומלץ)'], ['0', 'להזכיר גם אותם']])}
    </div><p class="small muted">מגבלת שיחות לא פועלת בשבת וחג ומחוץ לשעות השליחה – השיחות מחכות לחלון הבא. חיוג חוזר למי שלא ענה – בקטגוריה 🤖 אוטומציות ותזכורות.</p></div>
    <div class="card"><h2>אבטחה</h2><div class="grid2">
      ${inp('session_days', 'כמה ימים להישאר מחובר במחשב (1–90)', 'number', 'min="1" max="90"')}
    </div></div>
    <div class="card"><h2>שעות התזכורות</h2><div class="grid3">
      ${inp('morning_hour', 'מייל בוקר "היום שלך" (שעה)', 'number', 'min="5" max="12"')}
      ${inp('nudge_hour', 'תזכורת "עוד לא דיברת היום" (שעה)', 'number', 'min="9" max="20"')}
      ${inp('urgent_hours', 'מייל דחוף אחרי X שעות ממועד שיחה', 'number', 'min="1" max="12"')}
      ${inp('new_contact_days', 'תיק חדש בלי קשר – אחרי X ימים', 'number', 'min="1" max="30"')}
      ${inp('escalate_days', 'הסלמה למנהל – איחור של X ימים', 'number', 'min="1" max="60"')}
    </div><p class="small muted">לא נשלחות התראות בשבת, ובשישי אחרי השעה שנקבעה ב"ימי עבודה" (קטגוריה 🕯️ זמנים).</p></div>
    <div class="card"><h2>🔑 דרכי כניסה למערכת</h2>
      <p class="small muted">בנוסף לשם משתמש וסיסמה. העובד מזוהה לפי <b>המייל שמעודכן אצלו במסך "עובדים"</b> – בלי מייל מעודכן, אפשר להיכנס רק עם סיסמה.</p>
      <div class="status-line"><span class="badge pill-ok">פעיל</span><span><b>קוד בשיחה קולית</b> – הטלפון מצלצל ומקריא קוד. לפי הטלפון שמעודכן אצל העובד במסך "עובדים". לא פועל בשבת וחג.</span></div>
      <div class="status-line"><span class="badge ${email.state === 'active' ? 'pill-ok' : 'pill-off'}">${email.state === 'active' ? 'פעיל' : 'לא פעיל'}</span><span><b>קוד למייל</b> – ${email.state === 'active' ? 'מופיע במסך הכניסה.' : 'יופעל לבד אחרי שיחובר שירות המייל (בהמשך העמוד).'}</span></div>
      <div class="status-line"><span class="badge ${s.google_client_id ? 'pill-ok' : 'pill-off'}">${s.google_client_id ? 'פעיל' : 'לא פעיל'}</span><span><b>כניסה עם חשבון גוגל</b> – ${s.google_client_id ? 'מופיע במסך הכניסה.' : 'צריך "מזהה לקוח" מגוגל (פעם אחת).'}</span></div>
      ${inp('google_client_id', 'מזהה לקוח של Google (Client ID – מסתיים ב-apps.googleusercontent.com)')}
    </div>
    <div class="card"><h2>הודעות קוליות – ימות המשיח <span class="badge ${ph.state === 'active' ? 'pill-ok' : ph.state === 'configured' ? 'pill-mid' : 'pill-off'}">${esc(ph.label)}</span></h2>
      <ol class="small" style="padding-inline-start:18px;margin-top:0">
        <li>הכניסו את מספר המערכת והסיסמה של ימות המשיח ולחצו "שמירת הגדרות".</li>
        <li>לחצו "בדיקת חיבור והתקנת השלוחה". המערכת תתקין בשלוחה שבחרתם (ברירת מחדל 9) את התפריט: 1 נדרים פלוס, 2 הודעה למזכירות, 3 תזכורת.</li>
        <li>בממשק של ימות המשיח צרו תבנית קמפיין שמעבירה את מי שעונה לשלוחה הזו, והכניסו כאן את מספר התבנית.</li>
        <li>שלחו שיחת בדיקה לטלפון שלכם.</li>
      </ol>
      <div class="grid3">
        ${inp('yemot_system', 'מספר המערכת בימות המשיח')}
        ${inp('yemot_password', 'סיסמת המערכת', 'password', 'autocomplete="new-password"')}
        ${inp('yemot_template_id', 'מספר תבנית קמפיין')}
        ${inp('yemot_ivr_path', 'שלוחת התפריט (ברירת מחדל 9)')}
        ${inp('yemot_caller_id', 'מספר מזוהה יוצא (לא חובה)')}
        ${inp('nedarim_target', 'הקשה 1 – מספר / שלוחה של נדרים פלוס (ברירת מחדל)')}
      </div>
      <div class="row"><button type="button" class="btn" id="ymSetup">בדיקת חיבור והתקנת השלוחה</button>
        <input type="text" id="ymPhone" placeholder="הטלפון שלך לבדיקה" style="width:180px"><button type="button" class="btn" id="ymTest">שיחת בדיקה</button>
        <button type="button" class="btn primary" id="ymWarm" title="שיחה אחת מכל סוג הודעה – כדי שימות המשיח יכינו מראש את החלקים הקבועים, ואצל כולם ההודעה תתחיל מיד">🔥 שיחות חימום – כל סוגי ההודעות</button></div>
      <div class="field" style="margin-top:12px"><label>נוסח ברירת מחדל להודעה (כל סוג קובץ יכול לקבל נוסח משלו)</label><textarea name="phone_message">${esc(s.phone_message || '')}</textarea></div>
      <p class="small muted">שיחות יוצאות רק בימים א'–ה' בין 9:00 ל-20:00. מי שכבר שילם לא יקבל שיחה.</p>
    </div>
    <div class="card"><h2>גיבוי וייצוא</h2>
      ${inp('backup_keep', 'כמה גיבויים יומיים לשמור (30)', 'number', 'min="3" max="365" placeholder="30"')}
      <p class="small muted">המערכת שומרת גיבוי אוטומטי יומי של מסד הנתונים בתיקייה data/backups. מומלץ גם להוריד גיבוי מדי פעם ולשמור מחוץ לשרת.</p>
      <div class="row"><a class="btn" href="/api/export.xlsx">ייצוא כל הנתונים ל-Excel</a><a class="btn" href="#/report">🖨️ דוח מסודר כ-PDF</a><a class="btn" href="/api/backup">הורדת גיבוי מלא של מסד הנתונים</a></div>
    </div>
    <div class="row" style="margin:16px 0"><button class="btn primary">שמירת הגדרות</button></div>
    </form>`);
  bindShell();
  const prep = () => {
    document.getElementById('voiceDays').value = [...document.querySelectorAll('[data-day]')].filter((c) => c.checked).map((c) => c.dataset.day).join(',');
    document.getElementById('tabIcons').value = JSON.stringify(Object.fromEntries([...document.querySelectorAll('[data-icon]')].filter((i) => i.value.trim()).map((i) => [i.dataset.icon, i.value.trim()])));
  };
  const fieldLabels = (form) => Object.fromEntries([...form.querySelectorAll('[name]')].map((el) => { const f = el.closest('.field, label'); const l = f && f.querySelector('label') ? f.querySelector('label').textContent : (f ? f.textContent : ''); return [el.name, String(l || '').trim().slice(0, 60)]; }).filter(([, l]) => l));
  const save = () => { prep(); return api('PUT', '/api/settings', { ...formData(document.getElementById('sf')), _labels: fieldLabels(document.getElementById('sf')) }).then(async (r) => { const me = await api('GET', '/api/me'); state.tabIcons = me.tabIcons || {}; return r; }); };
  document.getElementById('favFile').onchange = (e) => {
    const f = e.target.files[0]; if (!f) return;
    if (f.size > 300000) return toast('הקובץ גדול מדי (עד 300KB)', true);
    const rd = new FileReader();
    rd.onload = async () => { try { await api('POST', '/api/settings/favicon', { data_url: rd.result }); setFavicon(true); toast('הסמל עודכן'); renderSettings(); } catch (err) { toast(err.message, true); } };
    rd.readAsDataURL(f);
  };
  const fd2 = document.getElementById('favDel'); if (fd2) fd2.onclick = async () => { await api('POST', '/api/settings/favicon', { data_url: '' }); setFavicon(true); renderSettings(); };
  // סידור לפי קטגוריות: תפריט בצד (משותף לכל דפי ההגדרות) + חיפוש בכל ההגדרות
  const form = document.getElementById('sf');
  const cards = [...form.querySelectorAll(':scope > .card')];
  const catOf = (c) => { const t = (c.querySelector('h2') || {}).textContent || ''; const f = SET_CATS.find(([, , keys]) => keys && keys.some((k) => t.includes(k))); return f ? f[0] : 'general'; };
  cards.forEach((c) => (c.dataset.cat = catOf(c)));
  const wrap = document.createElement('div'); wrap.className = 'set-layout';
  wrap.innerHTML = setNavHtml(state.setCat || 'general');
  form.parentNode.insertBefore(wrap, form); wrap.appendChild(form);
  const nav = wrap.querySelector('.set-nav');
  const show = (k) => { state.setCat = k; nav.querySelectorAll('button').forEach((b) => b.classList.toggle('active', b.dataset.cat === k)); cards.forEach((c) => (c.hidden = c.dataset.cat !== k)); window.scrollTo(0, 0); };
  bindSetNav((k) => { document.getElementById('setQ').value = ''; show(k); });
  show(SET_CATS.some((c) => c[0] === state.setCat && c[2]) ? state.setCat : 'general');
  document.getElementById('setQ').oninput = (e) => {
    const q = e.target.value.trim();
    if (!q) return show(state.setCat || 'general');
    nav.querySelectorAll('button').forEach((b) => b.classList.remove('active'));
    cards.forEach((c) => (c.hidden = !c.textContent.includes(q) && ![...c.querySelectorAll('input,textarea,select')].some((i) => String(i.value || '').includes(q))));
  };
  // צבע ותאריך עברי – מתעדכנים מיד, עוד לפני השמירה
  const acc = form.querySelector('[name=accent_color]'); if (acc) acc.onchange = () => applyAccent(acc.value);
  // תצוגה חיה של העיצוב לפני שמירה
  ['ui_theme', 'ui_zoom', 'ui_icons', 'ui_anim', 'rep_style', 'rep_color', 'type_colors'].forEach((n) => { const el = form.querySelector(`[name=${n}]`); if (el) el.onchange = () => applyDesign({ theme: form.querySelector('[name=ui_theme]').value, zoom: form.querySelector('[name=ui_zoom]').value, anim: form.querySelector('[name=ui_anim]').value !== '0', repStyle: form.querySelector('[name=rep_style]').value, repColor: form.querySelector('[name=rep_color]').value, typeColors: form.querySelector('[name=type_colors]').value }); });
  const refreshPrefs = async () => { try { const r = await api('GET', '/api/me'); state.prefs = r.prefs || {}; applyAccent(state.prefs.accent); applyDesign(state.prefs); } catch (_) { /* */ } };
  document.getElementById('sf').onsubmit = async (e) => { e.preventDefault(); try { await save(); await refreshPrefs(); toast('ההגדרות נשמרו'); renderSettings(); } catch (err) { toast(err.message, true); } };
  { const st = document.getElementById('pushState');
    if (st) { st.textContent = !pushSupported() ? 'הדפדפן הזה לא תומך' : Notification.permission === 'granted' ? '✓ מופעל במחשב הזה' : Notification.permission === 'denied' ? 'חסום בדפדפן – צריך לאפשר בסמל המנעול' : 'עוד לא הופעל במחשב הזה';
      document.getElementById('pushOn').onclick = async () => { if (await ensurePush(true)) { st.textContent = '✓ מופעל במחשב הזה'; toast('ההתראות הופעלו ✓'); } };
      document.getElementById('pushTest').onclick = async () => { if (!(await ensurePush(true))) return; try { const r = await api('POST', '/api/push/test'); toast(r.sent ? 'נשלחה התראת בדיקה – היא תקפוץ בעוד רגע' : 'לא נמצא מכשיר מחובר'); } catch (e) { toast(e.message, true); } }; } }
  { const pt = document.getElementById('popupTest'); if (pt) pt.onclick = () => { const f = (x) => String(x).replace(/\[שם\]/g, 'ישראל ישראלי').replace(/\[טלפון\]/g, '050-1234567').replace(/\[תמלול\]/g, '"שלום, אני אסדר את התשלום מחר."');
    const g = (n) => (document.querySelector(`[name="${n}"]`) || {}).value;
    showPopup({ title: f(g('popup_title') || '🎙️ [שם] השאיר הודעה'), text: f(g('popup_text') || '📞 [טלפון]\n[תמלול]'), link: '#/voice' }, { sound: g('popup_sound') !== '0', seconds: +(g('popup_seconds') || 0) }); }; }
  { const h = document.querySelector('[name="work_days"]'); document.querySelectorAll('[data-wd]').forEach((c) => (c.onchange = () => { h.value = [...document.querySelectorAll('[data-wd]:checked')].map((x) => x.dataset.wd).join(','); })); }
  { const m = form.querySelector('[name=retry_mode]'); const tog = () => { const d = (m && m.value) !== 'hours'; const a = document.getElementById('retryDay'), b = document.getElementById('retryHours'); if (a) a.hidden = !d; if (b) b.hidden = d; };
    if (m) { m.addEventListener('change', tog); tog(); }
    form.querySelectorAll('[data-rt]').forEach((b) => (b.onclick = () => { form.querySelector('[name=retry_time]').value = b.dataset.rt; })); }
  if (document.getElementById('testMail')) document.getElementById('testMail').onclick = async () => {
    try { await save(); await api('POST', '/api/settings/test-email', { to: document.getElementById('testTo').value }); toast('מייל הבדיקה נשלח – השליחה הופעלה'); if (state.prefs) state.prefs.emailOff = false; renderSettings(); } catch (err) { toast(err.message, true); }
  };
  document.getElementById('ymSetup').onclick = async (e) => {
    e.target.disabled = true;
    try { await save(); const r = await api('POST', '/api/yemot/setup'); toast(`מחובר${r.session.name ? ' ל' + r.session.name : ''}${r.session.units != null ? ' · יחידות: ' + r.session.units : ''}. השלוחה ${r.ivr.path} הותקנה`); renderSettings(); }
    catch (err) { e.target.disabled = false; toast(err.message, true); }
  };
  document.getElementById('ymTest').onclick = async () => {
    try { await save(); await api('POST', '/api/yemot/test-call', { phone: document.getElementById('ymPhone').value }); toast('שיחת בדיקה נשלחה – הטלפון יצלצל בעוד רגע'); } catch (err) { toast(err.message, true); }
  };
  document.getElementById('ymWarm').onclick = async (e) => {
    const phone = document.getElementById('ymPhone').value.trim();
    if (!phone) { toast('כתבו קודם את מספר הטלפון שלכם בשדה שליד הכפתור', true); return; }
    try {
      const d = await api('GET', '/api/yemot/warmup');
      if (!confirm(`יישלחו ${d.items.length} שיחות חימום ל-${phone}, אחת אחרי השנייה:\n\n• ${d.items.join('\n• ')}\n\nכל שיחה עולה יחידות כמו שיחה רגילה. להמשיך?`)) return;
      e.target.disabled = true;
      const r = await api('POST', '/api/yemot/warmup', { phone });
      toast(`${r.count} שיחות חימום נכנסו לתור – ${r.window.label}`);
    } catch (err) { e.target.disabled = false; toast(err.message, true); }
  };
  const dm = document.getElementById('disMail'); if (dm) dm.onclick = async () => { await api('POST', '/api/settings/disable-email'); renderSettings(); };
}


// לפני שליחה: אם יש בהודעה חלקים שימות עוד לא הקריאו – מציעים קודם שיחת חימום לטלפון שלי.
// מחזיר {} לשליחה רגילה, { wait_for } לשליחה אחרי החימום, או null לביטול
// ---------- מתי לשלוח + ביטול לפני יציאה ----------
function sendWhenField() {
  const d = new Date(Date.now() + 864e5); const pad = (x) => String(x).padStart(2, '0');
  const def = `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T10:00`;
  return `<div class="field send-when"><label>מתי לשלוח?</label><div class="row">
    <label class="check"><input type="radio" name="swhen" value="now" checked> עכשיו</label>
    <label class="check"><input type="radio" name="swhen" value="later"> בתאריך ושעה:</label>
    <input type="datetime-local" name="send_at" value="${def}" style="width:auto" onfocus="this.closest('.send-when').querySelector('[value=later]').checked=true"></div></div>`;
}
function sendWhenOf(m) {
  const r = m.querySelector('[name=swhen]:checked');
  if (!r || r.value === 'now') return {};
  const v = m.querySelector('[name=send_at]').value;
  if (!v) throw new Error('צריך לבחור תאריך ושעה לשליחה');
  if (new Date(v) < new Date()) throw new Error('התאריך שנבחר כבר עבר');
  return { send_at: v };
}
const fAt = (t) => (t ? `${fdate(String(t).slice(0, 10))} ${String(t).slice(11, 16)}` : '');
// אחרי שליחה: הודעה עם כפתור "ביטול השליחה" – עד שהשיחה יוצאת
function sentUndo(r, msg, after) {
  const ids = (r && r.ids) || [];
  if (!ids.length || !r.at) { toast(msg); return; }
  document.getElementById('undoBar')?.remove();
  const later = new Date(String(r.at).replace(' ', 'T')) - Date.now() > 31 * 60e3;
  const bar = document.createElement('div');
  bar.id = 'undoBar'; bar.className = 'undo-bar';
  if (later) msg = String(msg).split(' – ')[0].split(' · ')[0] + ' – נקבע מועד';
  bar.innerHTML = `<span>✅ ${esc(msg)}<br><span class="small">${later ? `תצא ב-${fAt(r.at)}` : `יוצאת בעוד רגע (${String(r.at).slice(11, 16)}) – עד אז אפשר לבטל`}</span></span>
    <button type="button" class="btn sm danger" id="undoGo">✖ ביטול השליחה</button><button type="button" class="btn sm" id="undoX" title="סגירה">✓</button>`;
  document.body.appendChild(bar);
  const close = () => bar.remove();
  bar.querySelector('#undoX').onclick = close;
  setTimeout(close, later ? 15e3 : Math.min(120e3, Math.max(15e3, new Date(String(r.at).replace(' ', 'T')) - Date.now())));
  bar.querySelector('#undoGo').onclick = async () => {
    try { const x = await api('POST', '/api/voice/cancel', { ids }); close(); toast(x.cancelled ? (ids.length > 1 ? `בוטלו ${x.cancelled} שיחות` : 'השליחה בוטלה – השיחה לא תצא') : 'מאוחר מדי – השיחה כבר יצאה', !x.cancelled); after && after(); }
    catch (e) { toast(e.message, true); }
  };
}
// עריכת שיחה שממתינה ליציאה: הנוסח שיוקרא + מועד השליחה
function editQueuedCall(v, done) {
  const t = v.scheduled_for ? String(v.scheduled_for).replace(' ', 'T').slice(0, 16) : '';
  const m = modal(`<h2>✏️ עריכת שיחה לפני יציאה – ${esc(v.full_name || v.phone || '')}</h2>
    <div class="field"><label>מה יוקרא בשיחה (אפשר לשנות כל מילה)</label><textarea name="text" rows="7">${esc(v.message_text || '')}</textarea>
      <div class="small muted">התפריט (השארת הודעה / מעבר למשרד) יוקרא אחרי הנוסח, כרגיל. סימן ⏸ = הפסקה קצרה.</div></div>
    <div class="field"><label>מתי לשלוח</label><div class="row"><label class="check"><input type="radio" name="swhen" value="now" ${t ? '' : 'checked'}> כמה שיותר מהר</label>
      <label class="check"><input type="radio" name="swhen" value="later" ${t ? 'checked' : ''}> בתאריך ושעה:</label><input type="datetime-local" name="send_at" value="${esc(t)}" style="width:auto"></div></div>
    <div class="modal-actions"><button class="btn primary" id="ok">שמירה</button><button class="btn danger" id="vxc">ביטול השיחה</button><button class="btn" data-close>סגירה</button></div>`, 'wide');
  m.querySelector('#ok').onclick = async (ev) => {
    ev.target.disabled = true;
    try {
      const w = m.querySelector('[name=swhen]:checked').value, at = m.querySelector('[name=send_at]').value;
      if (w === 'later' && !at) throw new Error('צריך לבחור תאריך ושעה');
      const x = await api('PATCH', `/api/voice/${v.id}`, { text: m.querySelector('[name=text]').value, send_at: w === 'later' ? at : '' });
      m.remove(); toast(x.at ? `נשמר · תצא ב-${fAt(x.at)}` : 'נשמר · יוצאת עכשיו'); done && done();
    } catch (e) { ev.target.disabled = false; toast(e.message, true); }
  };
  m.querySelector('#vxc').onclick = async () => { if (!confirm('לבטל את השיחה? היא לא תצא.')) return; await api('DELETE', `/api/voice/${v.id}`); m.remove(); toast('השיחה בוטלה'); done && done(); };
}
async function warmGate(selector) {
  let chk; try { chk = await api('POST', '/api/voice/warm-check', selector); } catch (_) { return {}; }
  if (!chk.cold) return {};
  return new Promise((resolve) => {
    const m = modal(`<h2>🔥 חלק מההודעה חדש אצל ימות המשיח</h2>
      <p>ימות המשיח עוד לא הקריאו אף פעם ${chk.cold === 1 ? 'חלק אחד' : chk.cold + ' חלקים'} מההודעה הזאת. בלי חימום, <b>ייתכן שקט של כמה שניות</b> בתחילת השיחה אצל האדם.</p>
      <div class="small muted" style="background:var(--surface-2);border-radius:8px;padding:8px 12px;margin-bottom:12px">למשל: ${chk.examples.map((x) => '"' + esc(x.length > 70 ? x.slice(0, 70) + '…' : x) + '"').join(' · ')}</div>
      <p class="small">שיחת חימום = שיחה קצרה <b>לטלפון שלך</b> עם אותה הודעה (עם השם שלך). מומלץ לענות ולשמוע עד הסוף. ההודעה לאנשים תצא <b>אוטומטית מיד אחרי</b> החימום.</p>
      <div class="field"><label>הטלפון שלך לשיחת החימום</label><input type="tel" name="phone" value="${esc(chk.myPhone || '')}" placeholder="05X-XXXXXXX"></div>
      <div class="modal-actions" style="flex-wrap:wrap"><button class="btn primary" id="wgWarm">🔥 שיחת חימום אליי – ואז לשלוח</button><button class="btn" id="wgSkip">לשלוח בלי חימום</button><button class="btn" id="wgCancel">ביטול</button></div>`);
    const done = (v) => { m.remove(); resolve(v); };
    m.querySelector('#wgCancel').onclick = () => done(null);
    m.querySelector('#wgSkip').onclick = () => done({});
    m.querySelector('#wgWarm').onclick = async (e) => {
      e.target.disabled = true;
      try { const r = await api('POST', '/api/voice/warm-first', { ...selector, phone: m.querySelector('[name=phone]').value }); toast('שיחת חימום יוצאת אליך. ההודעה לאנשים תצא אחריה.'); done({ wait_for: r.warm_id }); }
      catch (err) { e.target.disabled = false; toast(err.message, true); }
    };
  });
}

// ---------- הגדרות: קטגוריות משותפות (חלקן בטופס ההגדרות, חלקן דפים מלאים בתוך ההגדרות) ----------
const SET_CATS = [
  ['general', '⚙️ כללי ומראה', ['כללי', 'מראה ותצוגה', 'סמלים']],
  ['design', '🎨 עיצוב', ['עיצוב התוכנה']],
  ['voicemgr', '🗣️ ניהול הודעות קוליות', null, '#/settings/voice'],
  ['sources', '🏛️ מוסדות וסוגי קבצים', null, '#/settings/sources'],
  ['phone', '📞 טלפון ושיחות', ['המוקד הטלפוני', 'שליחה חכמה', 'הודעות קוליות – ימות המשיח', 'זמני שיחה']],
  ['times', '🕯️ זמנים, שבת וחג', ['זמני שליחת', 'שבת וחג', 'ימי עבודה']],
  ['casework', '🗂️ טיפול בתיקים', ['טיפול בתיקים']],
  ['auto', '🤖 אוטומציות ותזכורות', ['הודעה חודשית', 'התראה על אמצעי תשלום', 'שעות התזכורות', 'חיוג חוזר']],
  ['autopage', '📋 מצב התזכורות והרצה', null, '#/settings/automation'],
  ['stt', '🎙️ תמלול', ['תמלול']],
  ['security', '🔑 כניסה ואבטחה', ['דרכי כניסה', 'אבטחה']],
  ['mail', '✉️ ניהול מיילים', null, '#/settings/mail'],
  ['popup', '🔔 חלון קופץ', ['חלון קופץ']],
  ['import', '📥 ייבוא קבצים', ['ייבוא קבצים']],
  ['backup', '💾 גיבוי וייצוא', ['גיבוי וייצוא']],
  ['backups', '🗄️ גיבויים', null, '#/settings/backups'],
  ['health', '🩺 בדיקת תקינות', null, '#/settings/health'],
  ['audit', '📜 יומן שינויים', null, '#/settings/audit'],
];
function setNavHtml(active) {
  return `<nav class="set-nav">${SET_CATS.map(([k, l]) => `<button type="button" data-cat="${k}" class="${k === active ? 'active' : ''}">${useIcons() && IC_PATHS[k] ? svgIc(k) + esc(l.replace(/^[^א-תA-Za-z]+/, '')) : l}</button>`).join('')}</nav>`;
}
function bindSetNav(onFormCat) {
  document.querySelectorAll('.set-nav button').forEach((b) => (b.onclick = () => {
    const c = SET_CATS.find((x) => x[0] === b.dataset.cat);
    if (c[3]) { location.hash = c[3]; return; }
    state.setCat = c[0];
    if (onFormCat) onFormCat(c[0]); else location.hash = '#/settings';
  }));
}
// דף שלם בתוך ההגדרות (מוסדות / תזכורות / ניהול הודעות)
function settingsFrame(active, inner) {
  return `<div class="page-head"><div><h1>הגדרות</h1><p class="sub">${esc((SET_CATS.find((x) => x[0] === active) || [])[1] || '')}</p></div></div>
    <div class="set-layout">${setNavHtml(active)}<div class="set-body">${inner}</div></div>`;
}

// ---------- ניהול מיילים: מי מקבל, מתי, עיצוב, חיבור ויומן – הכל במסך אחד ----------
const DAYN = { 0: 'ראשון', 1: 'שני', 2: 'שלישי', 3: 'רביעי', 4: 'חמישי', 5: 'שישי' };
const MAIL_ROWS = [
  ['👷 לעובדים', [
    { k: 'email_voicemail', name: 'הודעה קולית שהשאירו', who: 'sel', when: (n) => `כשהתמלול מוכן – ולכל היותר ${n('mail_vm_wait_minutes', 15, 0, 120)} דקות אחרי (עם התמלול וההקלטה)` },
    { k: 'mail_callback', name: 'אדם לחץ לעבור למשרד', who: 'העובד האחראי על האדם', when: () => 'מיד – כדי שיחזרו אליו אם לא ענו' },
    { k: 'mail_new_case', name: 'קיבל תיקים חדשים', who: 'העובד שקיבל', when: () => 'מיד אחרי ייבוא קובץ או העברת תיקים אליו' },
    { k: 'mail_morning', name: 'סיכום בוקר "היום שלך"', who: 'כל עובד שיש לו תיקים', when: (n) => `ימים א'–ה' בשעה ${n('morning_hour', 8, 5, 12)}:00` },
    { k: 'mail_nudge', name: 'תזכורת צהריים', who: 'עובד שעוד לא דיבר היום עם מי שהיה צריך', when: (n) => `ימים א'–ה' בשעה ${n('nudge_hour', 13, 9, 20)}:00` },
    { k: 'mail_urgent', name: 'עבר מועד שיחה שנקבע', who: 'העובד האחראי', when: (n) => `${n('urgent_hours', 3, 1, 12)} שעות אחרי השעה שנקבעה, אם לא תועד כלום` },
    { k: 'mail_stale', name: 'תיקים שלא טופלו', who: 'העובד האחראי', when: (n) => `תיק חדש בלי קשר ${n('new_contact_days', 3, 1, 30)} ימים · תיק בטיפול בלי פעולה ${n('stale_days', 7, 1, 60)} ימים` },
  ]],
  ['👔 למנהל', [
    { k: 'mail_admin_daily', name: 'דשבורד יומי', who: 'המנהלים', when: (n) => `ימים א'–ה' בשעה ${n('morning_hour', 8, 5, 12)}:00 – מצב לפי מוסד ולפי עובד` },
    { k: 'mail_weekly', name: 'סיכום שבועי', who: 'המנהלים', when: (n, sv) => `כל יום ${sv('mail_weekly_day', [['5', 'שישי'], ['0', 'ראשון'], ['4', 'חמישי']])} בבוקר – כמה הוסדר השבוע, מצב כללי ולפי עובד · ${sv('mail_weekly_excel', [['1', 'עם קובץ Excel מלא מצורף'], ['0', 'בלי קובץ מצורף']])}` },
    { k: 'mail_escalation', name: 'תיקים באיחור', who: 'המנהלים', when: (n) => `פעם ביום – תיקים שמועד המעקב שלהם עבר ב-${n('escalate_days', 7, 1, 60)} ימים ומעלה` },
    { k: 'mail_worker_alert', name: 'עובד שלא טיפל', who: 'המנהלים', when: (n) => `פעם ביום – עובד עם ${n('mail_worker_alert_min', 5, 1, 100)} תיקים ומעלה שלא נגעו בהם ${n('mail_worker_alert_days', 5, 1, 60)} ימים` },
    { k: 'mail_failures', name: 'תקלות', who: 'המנהלים', when: () => 'פעם ביום בבוקר (שיחות שנכשלו, ייבוא עם שגיאות) · מיד אם ימות המשיח חוסמים' },
  ]],
  ['📨 לאנשים שחזרה להם הוראת קבע (רק למי שיש מייל)', [
    { k: 'mail_contact_return', name: 'מייל כשנפתח תיק', who: 'האדם', when: () => 'מיד אחרי הייבוא שפתח לו תיק', tpl: 'return' },
    { k: 'mail_contact_reminder', name: 'תזכורת', who: 'האדם', when: (n) => `כל ${n('mail_contact_reminder_days', 7, 1, 60)} ימים, עד ${n('mail_contact_reminder_max', 2, 1, 10)} תזכורות, כל עוד לא הסדיר`, tpl: 'reminder' },
    { k: 'mail_contact_expiry', name: 'תוקף אמצעי תשלום מסתיים', who: 'האדם', when: (n) => `${n('mail_contact_expiry_days', 30, 1, 90)} ימים לפני שהתוקף מסתיים`, tpl: 'expiry' },
  ]],
];
async function renderMailManager() {
  const d = await api('GET', '/api/mail/overview');
  const S = d.settings;
  const n = (k, def, mn, mx) => `<input type="number" class="mm-num" data-k="${k}" value="${esc(S[k] || def)}" min="${mn}" max="${mx}">`;
  const sv = (k, opts) => `<select class="mm-sel" data-k="${k}">${opts.map(([v, t]) => `<option value="${v}" ${String(S[k] ?? opts[0][0]) === v ? 'selected' : ''}>${t}</option>`).join('')}</select>`;
  const sw = (k, on) => `<label class="mm-sw"><input type="checkbox" data-k="${k}" data-sw ${on ? 'checked' : ''}><span></span></label>`;
  const rowHtml = (r) => {
    const isVm = r.k === 'email_voicemail';
    const on = isVm ? S.email_voicemail !== 'off' : S[r.k] === '1';
    const who = r.who === 'sel' ? sv('email_voicemail', [['both', 'מנהלים + העובדים האחראים'], ['admins', 'רק המנהלים'], ['handlers', 'רק העובדים האחראים'], ['off', 'אף אחד']]) : esc(r.who);
    return `<tr class="${on ? '' : 'mm-off'}"><td>${isVm ? '' : sw(r.k, on)}</td><td><b>${esc(r.name)}</b>${r.tpl ? ` <button type="button" class="btn sm" data-tpl="${r.tpl}">✏️ נוסח</button>` : ''}</td><td>${who}</td><td class="small">${r.when(n, sv)}</td></tr>`;
  };
  const st = d.status.state === 'active';
  const testOn = S.mail_test_mode !== '0';
  const design = (k) => S[k] || '';
  const styleCard = (v, l, desc) => `<label class="mm-style"><input type="radio" name="mm_style" data-k="mail_style" value="${v}" ${design('mail_style') === v ? 'checked' : ''}><span><b>${l}</b><small>${desc}</small></span></label>`;
  const script = `function doPost(e) {
  try { return handle(e); } catch (err) { return ContentService.createTextOutput('err: ' + err.message); }
}
function handle(e) {
  var d = JSON.parse(e.postData.contents);
  if (d.secret !== '${d.gasSecret}') return ContentService.createTextOutput('bad secret');
  var o = { to: d.to, subject: d.subject, body: d.body, name: d.name || '' };
  if (d.html) o.htmlBody = d.html;
  var files = (d.attachments || []).map(function (a) {
    return Utilities.newBlob(Utilities.base64Decode(a.data), a.type, a.name);
  });
  if (files.length) o.attachments = files;
  MailApp.sendEmail(o);
  return ContentService.createTextOutput('ok-v5');
}`;
  const STAT = { sent: ['נשלח', 'pill-ok'], failed: ['נכשל', 'pill-off'], draft: ['ממתין', 'pill-mid'], queued: ['ממתין', 'pill-mid'], muted: ['הושתק – לא נשלח', 'pill-off'] };
  const KINDN = { voicemail: 'הודעה קולית', morning: 'סיכום בוקר', nudge: 'תזכורת צהריים', urgent: 'מועד שיחה', stale: 'לא טופל', new_case: 'תיקים חדשים', callback: 'עבר למשרד', dashboard: 'דשבורד יומי', weekly: 'סיכום שבועי', escalation: 'איחור', worker_alert: 'עובד שלא טיפל', failures: 'תקלות', contact_return: 'לאדם: תיק חדש', contact_reminder: 'לאדם: תזכורת', contact_expiry: 'לאדם: תוקף' };
  $app.innerHTML = shell('settings', settingsFrame('mail', `
    <div class="card mm-top">
      <div class="mm-stats">
        <div><span class="badge ${st ? 'pill-ok' : 'pill-off'}">${st ? 'מחובר' : 'לא מחובר'}</span><small>שליחה מ-Gmail</small></div>
        <div><b>${d.sentToday}</b> / ${esc(S.mail_daily_limit || '90')}<small>נשלחו היום</small></div>
        <div><b>${d.waiting}</b><small>ממתינים לשליחה</small></div>
        <div><span class="badge ${testOn ? 'pill-mid' : 'pill-ok'}">${testOn ? 'מצב בדיקה' : 'שולח לכולם'}</span><small>${testOn ? 'הכל מגיע רק אליך' : 'לנמענים האמיתיים'}</small></div>
      </div>
      <div class="mm-mute">${d.muteUntil > Date.now()
        ? `<span class="badge pill-mid">🔇 מושתק עד ${esc(new Date(d.muteUntil).toLocaleString('he-IL', { weekday: 'long', day: 'numeric', month: 'numeric', hour: '2-digit', minute: '2-digit' }))}</span> <span class="small muted">מיילים לעובדים ולאנשים לא נשלחים (אליך – כן).</span> <button type="button" class="btn sm" data-mute="0">ביטול ההשתקה</button>`
        : `<b>🔇 השתקה זמנית</b> <span class="small muted">(עובדים ואנשים לא יקבלו מיילים; אתה – כן):</span> ${[[2, '2 שעות'], [6, '6 שעות'], [24, 'יום'], [72, '3 ימים'], [168, 'שבוע']].map(([h, l]) => `<button type="button" class="btn sm" data-mute="${h}">${l}</button>`).join('')}
           <span class="nowrap"><input type="number" id="muteN" min="1" max="999" placeholder="מספר" style="width:70px"> <select id="muteU" style="width:auto"><option value="1">שעות</option><option value="24">ימים</option></select> <button type="button" class="btn sm" data-mute="custom">השתק</button></span>`}</div>
      ${testOn ? `<div class="notice warn" style="margin-top:10px"><b>מצב בדיקה פעיל:</b> כל המיילים מגיעים רק אל ${esc(d.adminEmail || 'המנהל')}, ובנושא כתוב למי היו אמורים להגיע. כשהכל נראה טוב – לכבות למטה ב"הגדרות כלליות".</div>` : ''}
      ${d.usersNoEmail.length ? `<p class="small muted" style="margin:8px 0 0">בלי כתובת מייל (לא יקבלו מיילים): ${d.usersNoEmail.map(esc).join(', ')} – אפשר להוסיף במסך <a href="#/users">עובדים</a>.</p>` : ''}
      ${d.gasV3 !== '1' ? `<div class="notice warn" style="margin-top:10px"><b>צעד אחד אחרון (דקה, פעם אחת):</b> כדי שהמיילים יגיעו <b>מעוצבים ועם קבצים מצורפים</b> (הקלטה, Excel, גיבוי), צריך להחליף את הקוד ב-script.google.com בקוד החדש – ההוראות בכרטיס "חיבור Gmail" למטה. עד אז המיילים נשלחים כטקסט פשוט, בלי קובץ.</div>` : ''}
    </div>
    <div class="card"><h2>מי מקבל ומתי</h2>
      <p class="small muted">כל שורה – סוג מייל. מדליקים/מכבים במתג, ומשנים מספרים ישר בתוך המשפט. בשבת ובחג לא נשלח כלום (המיילים יוצאים אחרי).</p>
      <div class="table-wrap"><table class="mm-table"><thead><tr><th style="width:52px">פעיל</th><th>מייל</th><th>מי מקבל</th><th>מתי</th></tr></thead><tbody>
        ${MAIL_ROWS.map(([g, rows]) => `<tr class="mm-group"><td colspan="4">${g}</td></tr>${rows.map(rowHtml).join('')}`).join('')}
      </tbody></table></div>
      ${d.contactsWithEmail ? '' : '<p class="small muted">כרגע אין במערכת אנשים עם כתובת מייל – מיילים לאנשים לא יישלחו עד שיהיו (מעמודת מייל בקובץ או בעריכת איש קשר).</p>'}
    </div>
    <div class="card"><h2>🎨 עיצוב המייל</h2>
      <div class="row" style="margin-bottom:10px;gap:8px;flex-wrap:wrap"><b>לעצב את:</b>
        <div class="mm-tabs">${[['', 'כל המיילים (כללי)'], ['voicemail', '🎙️ הודעות קוליות'], ['worker', '👷 תזכורות לעובדים'], ['admin', '👔 מיילים למנהל'], ['contact', '📨 מיילים לאנשים']].map(([g, l]) => `<button type="button" class="btn sm ${g === '' ? 'primary' : ''}" data-grp="${g}">${l}</button>`).join('')}</div></div>
      <div id="mmGrpBox" class="notice info small" hidden></div>
      <div class="mm-design">
        <div>
          <div class="grid2" id="mmGrpExtra">
            <div class="field"><label>שם השולח (מה שרואים בתיבת הדואר)</label><input type="text" id="mmFrom" placeholder="${esc(S.email_from_name || '')}"></div>
            <div class="field" id="mmSubjWrap" hidden><label>נושא המייל ([שם] [טלפון])</label><input type="text" id="mmSubj" value="${esc(S.mail_subject_voicemail || 'הודעה קולית מ[שם]')}"></div>
          </div>
          <div class="mm-styles">${styleCard('classic', 'קלאסי', 'פס כותרת צבעוני')}${styleCard('minimal', 'נקי', 'לבן עם קו דק')}${styleCard('formal', 'רשמי', 'כותרת במרכז, מסגרת')}</div>
          <div class="grid2">
            <div class="field"><label>גופן</label>${sv('mail_font', d.fonts.map((f) => [f, f]))}</div>
            <div class="field"><label>גודל טקסט</label>${sv('mail_font_size', [['14', 'קטן'], ['16', 'רגיל'], ['18', 'גדול'], ['20', 'גדול מאוד']])}</div>
            <div class="field"><label>צבע ראשי (כותרת וכפתורים)</label><input type="color" data-k="mail_color" value="${esc(design('mail_color'))}"></div>
            <div class="field"><label>צבע רקע מסביב</label><input type="color" data-k="mail_bg" value="${esc(design('mail_bg'))}"></div>
            <div class="field"><label>כותרת (ריק = שם השולח)</label><input type="text" data-k="mail_header_title" value="${esc(design('mail_header_title'))}" placeholder="${esc(S.email_from_name || '')}"></div>
            <div class="field"><label>שורה מתחת לכותרת</label><input type="text" data-k="mail_header_sub" value="${esc(design('mail_header_sub'))}"></div>
            <div class="field"><label>חתימה (ריק = שם השולח)</label><input type="text" data-k="mail_footer" value="${esc(design('mail_footer'))}"></div>
            <div class="field"><label>הערה בתחתית</label><input type="text" data-k="mail_footer_note" value="${esc(design('mail_footer_note'))}"></div>
            <div class="field"><label>סמל המערכת בכותרת</label>${sv('mail_logo', [['1', 'להציג'], ['0', 'בלי']])}</div>
            <div class="field"><label>קישורים</label>${sv('mail_buttons', [['1', 'ככפתור צבעוני'], ['0', 'כקישור רגיל']])}</div>
          </div>
        </div>
        <div>
          <div class="row" style="justify-content:space-between;margin-bottom:6px"><b>תצוגה מקדימה</b><span class="small muted" id="mmPrevSub"></span></div>
          <iframe id="mmPrev" class="mm-prev" title="תצוגה מקדימה של המייל"></iframe>
          <div class="row" style="margin-top:8px"><input type="email" id="mmTo" value="${esc(d.adminEmail || '')}" placeholder="כתובת" style="flex:1;min-width:180px"><button type="button" class="btn" id="mmSample">📧 שלח לי את הדוגמה</button></div>
        </div>
      </div>
    </div>
    <div class="card"><h2>⚙️ הגדרות כלליות</h2>
      <div class="grid2">
        <div class="field"><label>מצב בדיקה</label>${sv('mail_test_mode', [['1', 'פעיל – הכל מגיע רק אליי'], ['0', 'כבוי – שולחים לנמענים האמיתיים']])}</div>
        <div class="field"><label>מקסימום מיילים ביום (Gmail מאפשר עד 100)</label><input type="number" data-k="mail_daily_limit" value="${esc(S.mail_daily_limit || '90')}" min="1" max="500"></div>
        <div class="field"><label>שבת וחג</label>${sv('mail_shabbat', [['1', 'לא לשלוח – לחכות לאחרי'], ['0', 'לשלוח כרגיל']])}</div>
        <div class="field"><label>שם השולח</label><input type="text" data-k="email_from_name" value="${esc(S.email_from_name || '')}"></div>
      </div>
    </div>
    <div class="card"><h2>📜 מיילים אחרונים</h2>
      ${d.recent.length ? `<div class="table-wrap"><table><thead><tr><th>מתי</th><th>סוג</th><th>אל</th><th>נושא</th><th>מצב</th></tr></thead><tbody>
        ${d.recent.map((o) => `<tr><td class="nowrap small">${fdate(o.sent_at || o.created_at)}</td><td class="small">${esc(KINDN[o.kind] || '')}</td><td class="small">${esc(o.to_name || o.contact_name || '')}<div class="muted" dir="ltr">${esc(o.to_email || '')}</div></td><td class="small">${esc(o.subject)}</td>
          <td><span class="badge ${(STAT[o.status] || ['', ''])[1]}" ${o.error ? `title="${esc(o.error)}"` : ''}>${(STAT[o.status] || [o.status])[0]}</span></td></tr>`).join('')}</tbody></table></div>` : '<div class="empty">עוד לא נשלחו מיילים</div>'}
    </div>
    <div class="card"><h2>🔌 חיבור Gmail <span class="badge ${st ? 'pill-ok' : 'pill-off'}">${st ? 'פעיל' : 'לא מחובר'}</span></h2>
      <div class="row"><input type="email" id="mmTest" value="${esc(d.adminEmail || '')}" placeholder="כתובת לבדיקה" style="width:260px"><button type="button" class="btn" id="mmTestBtn">שליחת מייל בדיקה</button>
        ${st ? '<button type="button" class="btn danger" id="mmOff">כיבוי כל המיילים</button>' : ''}</div>
      <details ${st && d.gasV3 === '1' ? '' : 'open'} style="margin-top:10px"><summary class="small"><b>הוראות התקנה / עדכון הקוד</b>${st ? ' (כבר מחובר ✓)' : ''}</summary>
        ${st ? `<div class="notice info small" style="margin:8px 0"><b>עדכון הקוד (פעם אחת, דקה):</b> נכנסים לפרויקט ב-<a href="https://script.google.com/home" target="_blank" rel="noopener">script.google.com</a> ← מוחקים את הקוד ומדביקים את הקוד החדש למטה ← 💾 ← <b>פריסה (Deploy) ← ניהול פריסות (Manage deployments)</b> ← ✏️ ← בגרסה (Version) בוחרים <b>גרסה חדשה (New version)</b> ← <b>פריסה</b>. הכתובת נשארת אותה כתובת.</div>` : ''}
        <ol class="small" style="line-height:1.9">
          <li>נכנסים ל-<a href="https://script.google.com/home/projects/create" target="_blank" rel="noopener">script.google.com</a> עם חשבון ה-Gmail שממנו שולחים. נפתח פרויקט חדש.</li>
          <li>מוחקים את מה שכתוב ומדביקים את הקוד למטה (כפתור "העתקה"). לוחצים 💾.</li>
          <li><b>פריסה (Deploy) ← פריסה חדשה ← אפליקציית אינטרנט</b>. "ביצוע בתור": <b>אני</b>. "למי יש גישה": <b>כל אחד</b>. לוחצים פריסה ומאשרים גישה (Advanced ← Go to… ← Allow).</li>
          <li>מעתיקים את כתובת אפליקציית האינטרנט ומדביקים כאן, שומרים, ושולחים מייל בדיקה.</li>
        </ol>
        <div class="field"><label>הקוד</label><textarea readonly id="mmCode" rows="8" dir="ltr" style="font-family:monospace;font-size:12px">${esc(script)}</textarea>
          <button type="button" class="btn sm" id="mmCopy">📋 העתקה</button></div>
        <div class="field"><label>כתובת אפליקציית האינטרנט (Web app URL)</label><input type="text" data-k="gas_url" dir="ltr" value="${esc(S.gas_url || '')}" placeholder="https://script.google.com/macros/s/.../exec"></div>
      </details>
    </div>
    <div class="mm-save"><button type="button" class="btn primary" id="mmSave">💾 שמירת כל ההגדרות</button><span class="small muted" id="mmDirty"></span></div>`));
  bindShell(); bindSetNav();
  const root = document.querySelector('.set-body');
  const collect = () => {
    const out = {};
    if (typeof stash === 'function') { stash(); Object.assign(out, global); for (const g of ['voicemail', 'worker', 'admin', 'contact']) out['mail_design_' + g] = JSON.stringify(groups[g] || {}); out.mail_subject_voicemail = document.getElementById('mmSubj').value; }
    root.querySelectorAll('[data-k]').forEach((el) => {
      const k = el.dataset.k; if (k.startsWith('_') || el.closest('.mm-design')) return;
      if (el.type === 'radio') { if (el.checked) out[k] = el.value; return; }
      out[k] = el.dataset.sw != null ? (el.checked ? '1' : '0') : el.value;
    });
    out._labels = Object.fromEntries(MAIL_ROWS.flatMap(([, rows]) => rows.map((r) => [r.k, 'מייל: ' + r.name])));
    return out;
  };
  const designKeys = ['mail_style', 'mail_font', 'mail_font_size', 'mail_color', 'mail_bg', 'mail_header_title', 'mail_header_sub', 'mail_logo', 'mail_footer', 'mail_footer_note', 'mail_buttons'];
  // עיצוב לפי סוג: '' = כללי (נשמר בהגדרות הרגילות); לכל סוג אחר – {own, from_name, ...עיצוב} (נשמר כ-mail_design_<סוג>)
  const global = Object.fromEntries(designKeys.map((k) => [k, S[k] || '']));
  const groups = d.groups || {};
  let cur = '';
  const fieldEl = (k) => root.querySelector(`[data-k="${k}"]`) || root.querySelector(`[data-k="${k}"]:checked`);
  const readFields = () => { const o = {}; for (const k of designKeys) { if (k === 'mail_style') { const r = root.querySelector('[data-k="mail_style"]:checked'); o[k] = r ? r.value : ''; } else o[k] = root.querySelector(`[data-k="${k}"]`).value; } return o; };
  const writeFields = (o) => { for (const k of designKeys) { if (k === 'mail_style') root.querySelectorAll('[data-k="mail_style"]').forEach((r) => (r.checked = r.value === o[k])); else root.querySelector(`[data-k="${k}"]`).value = o[k] || ''; } };
  const stash = () => { const v = readFields(); if (cur === '') Object.assign(global, v); else if (groups[cur] && groups[cur].own) Object.assign(groups[cur], v);
    if (cur !== '') { groups[cur] = groups[cur] || {}; groups[cur].from_name = document.getElementById('mmFrom').value; } };
  const effective = (g) => (g && groups[g] && groups[g].own ? { ...global, ...Object.fromEntries(designKeys.filter((k) => groups[g][k]).map((k) => [k, groups[g][k]])) } : { ...global });
  const showGroup = (g) => {
    stash(); cur = g;
    root.querySelectorAll('[data-grp]').forEach((b) => b.classList.toggle('primary', b.dataset.grp === g));
    const box = document.getElementById('mmGrpBox');
    const own = g && groups[g] && groups[g].own;
    box.hidden = !g;
    if (g) box.innerHTML = `<label><input type="checkbox" id="mmOwn" ${own ? 'checked' : ''}> עיצוב נפרד לסוג הזה</label> <span class="muted">– ${own ? 'השינויים כאן חלים רק על הסוג הזה.' : 'כרגע משתמש בעיצוב הכללי. סמן כדי לעצב אחרת.'}</span>`;
    document.getElementById('mmFrom').value = g ? ((groups[g] || {}).from_name || '') : '';
    document.getElementById('mmFrom').disabled = !g;
    document.getElementById('mmFrom').placeholder = g ? (S.email_from_name || '') : 'השם הכללי נקבע ב"הגדרות כלליות" למטה';
    document.getElementById('mmSubjWrap').hidden = g !== 'voicemail';
    writeFields(effective(g));
    root.querySelectorAll('.mm-design [data-k]').forEach((el) => (el.disabled = !!g && !own));
    const ow = document.getElementById('mmOwn');
    if (ow) ow.onchange = () => { groups[g] = groups[g] || {}; groups[g].own = ow.checked; if (ow.checked) Object.assign(groups[g], readFields()); const keep = cur; cur = ''; showGroup(keep); dirty(); };
    preview();
  };
  let pt = null;
  const preview = () => { clearTimeout(pt); pt = setTimeout(async () => {
    const des = { ...(cur && !(groups[cur] && groups[cur].own) ? effective(cur) : readFields()), from_name: (cur && document.getElementById('mmFrom').value) || S.email_from_name || '' };
    try { const r = await api('POST', '/api/mail/preview', { design: des, group: cur, subject: document.getElementById('mmSubj').value });
      document.getElementById('mmPrev').srcdoc = r.html; document.getElementById('mmPrevSub').textContent = `נושא: ${r.subject || ''}`; } catch (_) { /* */ }
  }, 250); };
  root.querySelectorAll('[data-grp]').forEach((b) => (b.onclick = () => showGroup(b.dataset.grp)));
  ['mmFrom', 'mmSubj'].forEach((id) => document.getElementById(id).addEventListener('input', () => { dirty(); preview(); }));
  preview();
  const dirty = () => { document.getElementById('mmDirty').textContent = 'יש שינויים שלא נשמרו'; };
  root.querySelectorAll('[data-k]').forEach((el) => el.addEventListener(el.type === 'text' || el.type === 'number' || el.type === 'color' ? 'input' : 'change', () => {
    if (el.dataset.sw != null) el.closest('tr').classList.toggle('mm-off', !el.checked);
    if (el.dataset.k === 'email_voicemail') el.closest('tr').classList.toggle('mm-off', el.value === 'off');
    if (designKeys.includes(el.dataset.k)) preview();
    if (!el.dataset.k.startsWith('_')) dirty();
  }));
  const save = async () => { await api('PUT', '/api/settings', collect()); document.getElementById('mmDirty').textContent = ''; };
  document.getElementById('mmSave').onclick = async () => { try { await save(); toast('נשמר'); renderMailManager(); } catch (e) { toast(e.message, true); } };
  root.querySelectorAll('[data-tpl]').forEach((b) => (b.onclick = () => {
    const k = b.dataset.tpl;
    const m = modal(`<h2>נוסח המייל לאדם</h2><p class="small muted">אפשר להשתמש ב: <b>[שם] [פירוט] [סכום] [מוסד] [טלפון] [תוקף]</b>. [פירוט] = רשימת ההוראות שחזרו, שורה לכל אחת.</p>
      <div class="field"><label>נושא</label><input type="text" name="s" value="${esc(S['mail_contact_' + k + '_subject'] || '')}"></div>
      <div class="field"><label>תוכן</label><textarea name="b" rows="12">${esc(S['mail_contact_' + k + '_body'] || '')}</textarea></div>
      <div class="modal-actions"><button class="btn primary" id="ok">שמירה</button><button class="btn" data-close>ביטול</button></div>`, 'wide');
    m.querySelector('#ok').onclick = async () => {
      try { await api('PUT', '/api/settings', { ['mail_contact_' + k + '_subject']: m.querySelector('[name=s]').value, ['mail_contact_' + k + '_body']: m.querySelector('[name=b]').value }); S['mail_contact_' + k + '_subject'] = m.querySelector('[name=s]').value; S['mail_contact_' + k + '_body'] = m.querySelector('[name=b]').value; m.remove(); toast('הנוסח נשמר'); }
      catch (e) { toast(e.message, true); }
    };
  }));
  document.getElementById('mmSample').onclick = async (e) => {
    e.target.disabled = true;
    try { await save(); const r = await api('POST', '/api/mail/sample', { to: document.getElementById('mmTo').value, group: cur }); toast(r.html === '1' ? 'הדוגמה נשלחה – בדוק את המייל' : 'נשלח, אבל בלי עיצוב – צריך לעדכן את הקוד ב-Gmail (ראה למטה)'); }
    catch (err) { toast(err.message, true); }
    e.target.disabled = false;
  };
  document.getElementById('mmTestBtn').onclick = async () => {
    try { await save(); await api('POST', '/api/settings/test-email', { to: document.getElementById('mmTest').value }); toast('מייל הבדיקה נשלח'); if (state.prefs) state.prefs.emailOff = false; renderMailManager(); } catch (err) { toast(err.message, true); }
  };
  const off = document.getElementById('mmOff');
  if (off) off.onclick = async () => { if (!confirm('לכבות את כל המיילים? שום מייל לא יישלח עד שליחת מייל בדיקה מחדש.')) return; try { await api('POST', '/api/settings/disable-email'); toast('המיילים כובו'); renderMailManager(); } catch (err) { toast(err.message, true); } };
  root.querySelectorAll('[data-mute]').forEach((b) => (b.onclick = async () => {
    let h = b.dataset.mute === 'custom' ? (+document.getElementById('muteN').value || 0) * +document.getElementById('muteU').value : +b.dataset.mute;
    if (b.dataset.mute === 'custom' && !h) { toast('כמה זמן להשתיק?', true); return; }
    try { await api('PUT', '/api/settings', { mail_mute_until: h ? String(Date.now() + h * 3600e3) : '0' }); toast(h ? 'המיילים הושתקו' : 'ההשתקה בוטלה'); renderMailManager(); } catch (e) { toast(e.message, true); }
  }));
  document.getElementById('mmCopy').onclick = () => navigator.clipboard.writeText(document.getElementById('mmCode').value).then(() => toast('הקוד הועתק'));
}

// ---------- ניהול הודעות קוליות: כל נוסח במקום אחד, מסודר לפי סוג ----------
const PH = {
  'חודש': 'החודש העברי שבו חזרה ההוראה (למשל חשוון)', 'לפני': 'כמה זמן עבר מאז שחזרה (למשל: לפני חודשיים)',
  'שם': 'שם האדם', 'מוסד': 'שם המוסד', 'סכום': 'הסכום בשקלים', 'סעיף': 'סעיף החיוב', 'סיבה': 'סיבת ההחזרה', 'מספר': 'כמה הוראות (שתי / שלוש…)',
  'פירוט': 'רשימת כל ההוראות, שורה לכל סעיף', 'תוקף': 'חודש ושנה של פקיעת התוקף', 'הקשה': 'הספרה שמקישים', 'נושא': 'נושא ההודעה', 'כל אחת': '"של 270 שקלים כל אחת" כשהסכומים שווים', 'הפסקה': 'שקט של כשנייה במקום הזה',
};
const VOICE_GROUPS = [
  { title: '📞 הודעת החזרה', desc: 'ההודעה העיקרית – כשהוראת קבע חזרה.', items: [
    { key: 'msg_single', label: 'כשחזרה הוראה אחת', ph: ['שם', 'מוסד', 'סכום', 'סעיף', 'סיבה', 'חודש', 'לפני'], src: true, multi: true },
    { key: 'msg_multi', label: 'כשחזרו כמה הוראות לאותו אדם', ph: ['שם', 'מספר', 'סכום', 'פירוט', 'חודש', 'לפני'], src: true, multi: true },
    { key: 'line_return', label: 'כל שורה ב[פירוט]', ph: ['סעיף', 'סכום', 'סיבה'] },
    { key: 'line_return_multi', label: 'שורה ב[פירוט] כשאותו סעיף חזר כמה פעמים (למשל שני אחים)', ph: ['סעיף', 'מספר', 'כל אחת', 'סכום', 'סיבה'] },
  ] },
  { title: '🔁 תזכורת אוטומטית', desc: 'נשלחת לבד כשאין התקדמות בתיק (מפעילים לכל מוסד בנפרד).', items: [
    { key: 'msg_reminder', label: 'תזכורת – הוראה אחת', ph: ['שם', 'מוסד', 'סכום', 'סעיף'], multi: true },
    { key: 'msg_reminder_multi', label: 'תזכורת – כמה הוראות', ph: ['שם', 'מספר', 'סכום', 'פירוט'], multi: true },
  ] },
  { title: '💳 אמצעי תשלום', desc: 'הודעות על תוקף שעומד להסתיים ועל מי שאין לו אמצעי תשלום.', items: [
    { key: 'msg_expiry', label: 'תוקף מסתיים – הוראה אחת', ph: ['שם', 'סעיף', 'תוקף'], multi: true },
    { key: 'msg_expiry_multi', label: 'תוקף מסתיים – כמה הוראות בתאריכים שונים', ph: ['שם', 'פירוט'], multi: true },
    { key: 'line_expiry', label: 'כל שורה ב[פירוט] של תוקף', ph: ['סעיף', 'תוקף'] },
    { key: 'msg_no_method', label: 'אין אמצעי תשלום פעיל', ph: ['שם'], multi: true },
  ] },
  { title: '🧩 כמה סוגי הודעות באותה שיחה', desc: 'כשלאדם יש גם החזרה וגם תוקף / אמצעי תשלום – שיחה אחת עם "הודעה ראשונה, שנייה…".', items: [
    { key: 'msg_combined_intro', label: 'פתיחה', ph: ['שם', 'מוסד'] },
    { key: 'combined_item', label: 'כותרת לכל הודעה', ph: ['מספר', 'נושא'] },
    { key: 'combined_title_returns', label: 'נושא: החזרה', ph: [] },
    { key: 'combined_title_expiry', label: 'נושא: תוקף', ph: [] },
    { key: 'combined_title_no_method', label: 'נושא: אין אמצעי תשלום', ph: [] },
    { key: 'combined_end', label: 'סיום השיחה', ph: [] },
  ] },
  { title: '☎️ התפריט והמוקד', desc: 'מה שנשמע אחרי ההודעה, ומה שמתקשר לא מוכר שומע.', items: [
    { key: 'ivr_message_option', label: 'אפשרות השארת הודעה', ph: ['הקשה'] },
    { key: 'ivr_record_prompt', label: 'הנחיה לפני ההקלטה', ph: [] },
    { key: 'ivr_record_saved', label: 'אחרי שההודעה נשמרה', ph: [] },
    { key: 'ivr_invalid', label: 'כשהוקש מקש לא נכון', ph: [] },
    { key: 'ivr_unknown_greeting', label: 'פתיח למתקשר שאין לו תיק', ph: [], multi: true },
  ] },
];
const SRC_TEXTS = [
  { key: 'institution', label: 'שם המוסד כפי שהוא נאמר בטלפון', ph: [], note: 'ריק = שם הארגון מההגדרות' },
  { key: 'greeting', label: 'פתיח לפני ההודעה', ph: ['שם', 'מוסד'], note: 'ריק = בלי פתיח' },
  { key: 'msg_single', label: 'הודעה משלו – הוראה אחת', ph: ['שם', 'מוסד', 'סכום', 'סעיף', 'סיבה'], multi: true, note: 'ריק = הנוסח הכללי' },
  { key: 'msg_multi', label: 'הודעה משלו – כמה הוראות', ph: ['שם', 'מספר', 'סכום', 'פירוט'], multi: true, note: 'ריק = הנוסח הכללי' },
  { key: 'closing_text', label: 'משפט הבקשה – במקום "נשמח שתסדיר את התשלום בהקדם"', ph: [], note: 'ריק = הנוסח הרגיל' },
  { key: 'reminder_texts', label: 'נוסחי תזכורות אוטומטיות (שורה לכל תזכורת: שורה 1 = תזכורת ראשונה...)', ph: ['שם', 'מוסד', 'סכום', 'סעיף'], multi: true, note: 'ריק = נוסח התזכורת הכללי' },
  { key: 'office_option', label: 'אפשרות המעבר למשרד בתפריט', ph: ['הקשה', 'מוסד'], note: 'ריק = ברירת המחדל' },
  { key: 'transfer_text', label: 'מה נאמר בזמן ההעברה למשרד', ph: ['מוסד'], note: 'ריק = ברירת המחדל' },
  { key: 'main_option', label: 'האפשרות בתפריט הראשי (למתקשר לא מוכר)', ph: ['הקשה', 'מוסד'], note: 'ריק = ברירת המחדל' },
];
// ראשי תיבות · תוספות לפי תנאי · נוסחים מיוחדים של מוסדות – בראש ניהול ההודעות הקוליות
function extrasHtml(d) {
  const lbl = Object.fromEntries(SRC_TEXTS.map((t) => [t.key, t.label]));
  const custom = d.sources.filter((x) => x.active).map((x) => ({ x, keys: SRC_TEXTS.map((t) => t.key).filter((k) => String(x.texts[k] || '').trim()) }));
  const srcOpts = (sel) => d.sources.filter((x) => x.active && x.kind === 'returns').map((x) => `<option value="${x.id}" ${String(sel) === String(x.id) ? 'selected' : ''}>${esc(x.name)}</option>`).join('');
  return `<div class="card"><h2>🏛️ נוסחים מיוחדים של מוסדות</h2>
      <p class="small muted">למוסד יכול להיות נוסח משלו שגובר על הנוסח הכללי (למשל משפט בקשה אחר לתרומות). הכל נערך כאן – לוחצים "עריכה" ליד המוסד.</p>
      ${custom.map(({ x, keys }) => `<div class="vm-src"><div><b>${esc(x.name)}</b>${keys.length ? keys.map((k) => `<div class="small"><span class="muted">${esc(lbl[k])}:</span> ${esc(String(x.texts[k]).slice(0, 140))}</div>`).join('') : '<div class="small muted">משתמש בנוסח הכללי</div>'}</div>
        <button type="button" class="btn sm" data-vmsrc="${x.id}">✏️ עריכה</button></div>`).join('')}
    </div>
    <div class="card"><h2>➕ תוספות לפי תנאי</h2>
      <p class="small muted">אפשר לכתוב בתוספת: <b>[חודש]</b> = החודש שבו חזרה ההוראה (למשל "חשוון"), <b>[חודש לועזי]</b> (למשל "אוקטובר"), <b>[לפני]</b> = כמה זמן עבר (למשל "לפני חודשיים"). אפשר להשתמש בהם גם בנוסחי ההודעה הרגילים.</p>
      <p class="small muted">משפט שנוסף להודעה <b>רק</b> כשמתקיים תנאי. למשל: כשבהודעה יש גם החזרה של תרומות – להוסיף אחרי "נשמח שתסדיר את התשלום בהקדם" את "ותמשיך לקחת חלק בהחזקת המוסדות".</p>
      <div id="vmRules">${(d.rules || []).map((r, i) => ruleRow(r, i, srcOpts)).join('')}</div>
      <div class="row"><button type="button" class="btn sm" id="vmAddRule">➕ הוספת תוספת</button><button type="button" class="btn sm" id="vmAddOld">🕰️ תוספת להחזרה ישנה (לפני חודשיים ויותר)</button><button type="button" class="btn sm primary" id="vmSaveRules">💾 שמירת התוספות</button></div>
    </div>
    <div class="card"><h2>🔤 ראשי תיבות</h2>
      <p class="small muted">מה שכתוב בקובץ או בנוסח (משמאל) – יוקרא בטלפון במלואו (מימין). עובד גם עם אות לפני: "לת"ת" יוקרא "לתלמוד תורה".</p>
      <table class="vm-abbr"><thead><tr><th>כתוב</th><th>יוקרא</th><th></th></tr></thead><tbody id="vmAbbr">${(d.abbr || []).map((a) => abbrRow(a)).join('')}</tbody></table>
      <div class="row"><button type="button" class="btn sm" id="vmAddAbbr">➕ הוספה</button><button type="button" class="btn sm primary" id="vmSaveAbbr">💾 שמירת ראשי התיבות</button></div>
    </div>`;
}
const abbrRow = (a) => `<tr><td><input type="text" data-ab="0" value="${esc(a[0] || '')}" placeholder='שכ"ל'></td><td><input type="text" data-ab="1" value="${esc(a[1] || '')}" placeholder="שכר לימוד"></td><td><button type="button" class="btn sm danger" data-abdel>✕</button></td></tr>`;
const ruleRow = (r, i, srcOpts) => `<div class="vm-rule card" style="padding:10px;margin-bottom:8px">
    <div class="grid3">
      <div class="field"><label>כשבהודעה יש החזרה של</label><select data-rf="source_id"><option value="">כל מוסד</option>${srcOpts(r.source_id)}</select></div>
      <div class="field"><label>מתי</label><select data-rf="with_others"><option value="1" ${r.with_others ? 'selected' : ''}>רק כשיש גם החזרה ממוסד אחר</option><option value="0" ${r.with_others ? '' : 'selected'}>תמיד כשיש החזרה כזו</option></select></div>
      <div class="field"><label>ורק אם ההחזרה ישנה</label><select data-rf="min_age_days">${[['', 'לא משנה מתי חזרה'], ['25', 'חזרה לפני יותר מחודש'], ['55', 'חזרה לפני חודשיים ויותר'], ['85', 'חזרה לפני שלושה חודשים ויותר'], ['170', 'חזרה לפני חצי שנה ויותר']].map(([v, l]) => `<option value="${v}" ${String(r.min_age_days || '') === v ? 'selected' : ''}>${l}</option>`).join('')}</select></div>
      <div class="field"><label>איפה להוסיף</label><select data-rf="where"><option value="after_request" ${r.where === 'after_request' || !r.where ? 'selected' : ''}>בהמשך משפט הבקשה ("נשמח שתסדיר...")</option><option value="after_return" ${r.where === 'after_return' ? 'selected' : ''}>מיד אחרי "הוראת הקבע לא כובדה"</option><option value="before_thanks" ${r.where === 'before_thanks' ? 'selected' : ''}>משפט נפרד לפני "תודה רבה"</option><option value="end" ${r.where === 'end' ? 'selected' : ''}>בסוף ההודעה</option></select></div>
    </div>
    <div class="row"><input type="text" data-rf="text" value="${esc(r.text || '')}" placeholder="ותמשיך לקחת חלק בהחזקת המוסדות" style="flex:1">
      <label class="check"><input type="checkbox" data-rf="enabled" ${r.enabled === false ? '' : 'checked'}> פעיל</label>
      <button type="button" class="btn sm danger" data-ruledel>מחיקה</button></div></div>`;
function bindExtras(d) {
  document.querySelectorAll('[data-vmsrc]').forEach((b) => (b.onclick = () => { state.vmScope = b.dataset.vmsrc; renderVoiceManager(); window.scrollTo(0, 0); }));
  const srcOpts = (sel) => d.sources.filter((x) => x.active && x.kind === 'returns').map((x) => `<option value="${x.id}" ${String(sel) === String(x.id) ? 'selected' : ''}>${esc(x.name)}</option>`).join('');
  const rulesBox = document.getElementById('vmRules'); if (!rulesBox) return;
  const bindDel = () => { rulesBox.querySelectorAll('[data-ruledel]').forEach((b) => (b.onclick = () => b.closest('.vm-rule').remove()));
    document.querySelectorAll('[data-abdel]').forEach((b) => (b.onclick = () => b.closest('tr').remove())); };
  bindDel();
  const don = d.sources.find((x) => /תרומ/.test(x.name));
  document.getElementById('vmAddOld').onclick = () => { rulesBox.insertAdjacentHTML('beforeend', ruleRow({ source_id: '', min_age_days: 55, where: 'after_return', text: 'מדובר בהוראת הקבע מחודש [חודש], [לפני]' }, 0, srcOpts)); bindDel(); };
  document.getElementById('vmAddRule').onclick = () => { rulesBox.insertAdjacentHTML('beforeend', ruleRow({ source_id: don ? don.id : '', with_others: true, where: 'after_request', text: 'ותמשיך לקחת חלק בהחזקת המוסדות' }, 0, srcOpts)); bindDel(); };
  document.getElementById('vmAddAbbr').onclick = () => { document.getElementById('vmAbbr').insertAdjacentHTML('beforeend', abbrRow(['', ''])); bindDel(); };
  document.getElementById('vmSaveRules').onclick = async () => {
    const rules = [...rulesBox.querySelectorAll('.vm-rule')].map((el) => { const g = (k) => el.querySelector(`[data-rf="${k}"]`);
      return { source_id: g('source_id').value, with_others: g('with_others').value === '1', min_age_days: g('min_age_days').value, where: g('where').value, text: g('text').value, enabled: g('enabled').checked }; });
    if (rules.some((r) => !r.source_id && !r.min_age_days && r.text.trim())) return toast('בתוספת ל"כל מוסד" צריך לבחור גם "ורק אם ההחזרה ישנה"', true);
    try { await api('PUT', '/api/voice-texts/extras', { rules }); toast('התוספות נשמרו'); } catch (e) { toast(e.message, true); }
  };
  document.getElementById('vmSaveAbbr').onclick = async () => {
    const abbr = [...document.querySelectorAll('#vmAbbr tr')].map((tr) => [tr.querySelector('[data-ab="0"]').value, tr.querySelector('[data-ab="1"]').value]).filter((a) => a[0].trim() && a[1].trim());
    try { await api('PUT', '/api/voice-texts/extras', { abbr }); toast('ראשי התיבות נשמרו'); } catch (e) { toast(e.message, true); }
  };
}
async function renderVoiceManager() {
  const d = await api('GET', '/api/voice-texts');
  const scope = state.vmScope || '';
  const src = d.sources.find((x) => String(x.id) === String(scope));
  const field = (it, val, def) => `<div class="vm-item" data-key="${it.key}">
      <div class="vm-head"><label for="vm_${it.key}">${esc(it.label)}</label>${def != null ? `<button type="button" class="btn sm vm-reset" title="החזרה לנוסח המקורי">↺ נוסח מקורי</button>` : ''}</div>
      <div class="vm-chips">${[...it.ph, 'הפסקה'].map((p) => `<button type="button" class="vm-chip ${p === 'הפסקה' ? 'vm-chip-pause' : ''}" data-ins="${p === 'הפסקה' ? ' [הפסקה] ' : `[${p}]`}" title="${esc(PH[p] || '')}">${p === 'הפסקה' ? '⏸ ' : ''}[${p}] <span>${esc(PH[p] || '')}</span></button>`).join('')}</div>
      ${it.multi ? `<textarea id="vm_${it.key}" rows="3">${esc(val)}</textarea>` : `<input type="text" id="vm_${it.key}" value="${esc(val)}">`}
      ${it.note ? `<div class="small muted">${esc(it.note)}</div>` : ''}
      <div class="vm-prev"><div><span class="vm-prev-l">🔊 כך זה יישמע:</span> <span class="vm-prev-t">…</span></div>
        <div class="vm-play"><button type="button" class="btn sm vm-call" title="שיחה לטלפון שלך בקול האמיתי של ימות המשיח">📞 לשמוע בטלפון (צינתוק)</button></div></div>
    </div>`;
  const body = src
    ? `<div class="card"><h2>${esc(src.name)} – נוסחים מיוחדים למוסד</h2>
        <p class="small muted">כל שדה ריק = המוסד משתמש בנוסח הכללי. מה שכותבים כאן גובר על הנוסח הכללי – רק בשיחות של המוסד הזה.</p>
        ${SRC_TEXTS.map((it) => field(it, src.texts[it.key] || '', null)).join('')}</div>`
    : extrasHtml(d) + VOICE_GROUPS.map((g) => `<div class="card"><h2>${g.title}</h2><p class="small muted">${g.desc}</p>${g.items.map((it) => field(it, d.values[it.key] || '', d.defaults[it.key])).join('')}</div>`).join('');
  $app.innerHTML = shell('settings', settingsFrame('voicemgr', `
    <div class="card vm-top">
      <div class="row" style="justify-content:space-between;align-items:flex-end">
        <div class="field" style="margin:0;min-width:260px"><label>הנוסח עבור</label><select id="vmScope"><option value="">כל המוסדות (נוסח כללי)</option>${d.sources.filter((x) => x.active).map((x) => `<option value="${x.id}" ${String(x.id) === String(scope) ? 'selected' : ''}>${esc(x.name)} – נוסח מיוחד</option>`).join('')}</select></div>
        <button type="button" class="btn primary" id="vmSave">💾 שמירת הנוסחים</button>
      </div>
      <details class="vm-help"><summary>מה אפשר לשנות ומה לא?</summary>
        <ul class="small">
          <li><b>אפשר לשנות:</b> כל מילה בכל הודעה, הפתיח, משפט הבקשה, התפריט, ונוסח מיוחד לכל מוסד.</li>
          <li><b>המערכת ממלאת לבד</b> את מה שבתוך [סוגריים] – לוחצים על הכפתור כדי להכניס אותו במקום שבו עומד הסמן. חלק שאין לו ערך (למשל אין סיבה) יורד מהמשפט לבד.</li>
          <li><b>המערכת מוסיפה לבד:</b> את התפריט בסוף ההודעה (1 להשארת הודעה, 2 למשרד), ואת הפתיח של המוסד אם הוגדר.</li>
          <li><b>הפסקה:</b> כותבים <b>[הפסקה]</b> (או לוחצים על הכפתור ⏸) בכל מקום בנוסח – ושם יהיה שקט של כשנייה.</li>
          <li><b>לא משתנה:</b> השם והסכומים תמיד נלקחים מהתיק; שבת וחג נשמרים תמיד.</li>
          <li><b>אחרי שינוי נוסח</b> – לפני השליחה הבאה המערכת תציע שיחת חימום, כדי שהנוסח החדש יתחיל מיד.</li>
        </ul></details>
    </div>
    ${body}
    <div class="row" style="margin:16px 0"><button type="button" class="btn primary" id="vmSave2">💾 שמירת הנוסחים</button></div>`));
  bindShell(); bindSetNav();
  document.getElementById('vmScope').onchange = (e) => { state.vmScope = e.target.value; renderVoiceManager(); };
  bindExtras(d);
  // תצוגה "כך זה יישמע" – מתעדכנת תוך כדי הקלדה
  const timers = {};
  const preview = (box) => {
    const key = box.dataset.key; const el = box.querySelector('input,textarea'); const out = box.querySelector('.vm-prev-t');
    clearTimeout(timers[key]);
    timers[key] = setTimeout(async () => {
      const text = el.value.trim() || (src ? (d.sources.find((x) => x.id === src.id).effective[key] || d.values[key] || '') : '');
      if (!text) { out.textContent = src ? '(ריק – משתמש בנוסח הכללי)' : '(ריק)'; return; }
      try {
        const r = await api('POST', '/api/voice-texts/preview', { key, text, source_id: src ? src.id : null });
        out.innerHTML = `${r.before.length ? `<span class="muted">${esc(r.before.join(' '))} </span>` : ''}${esc(r.text).replace(/⏸/g, '<span class="vm-pause">⏸ הפסקה</span>')}${r.after.length ? ` <span class="muted">${esc(r.after.join(' '))}</span>` : ''}`;
      } catch (_) { out.textContent = ''; }
    }, 350);
  };
  let lastFocus = null;
  document.querySelectorAll('.vm-item').forEach((box) => {
    const el = box.querySelector('input,textarea');
    el.addEventListener('focus', () => (lastFocus = el));
    el.addEventListener('input', () => preview(box));
    box.querySelectorAll('[data-ins]').forEach((c) => (c.onclick = () => {
      const ins = c.dataset.ins; const p0 = el.selectionStart ?? el.value.length, p1 = el.selectionEnd ?? el.value.length;
      el.value = el.value.slice(0, p0) + ins + el.value.slice(p1); el.focus(); el.selectionStart = el.selectionEnd = p0 + ins.length; preview(box);
    }));
    const rs = box.querySelector('.vm-reset'); if (rs) rs.onclick = () => { el.value = d.defaults[box.dataset.key] || ''; preview(box); };
    // לשמוע בטלפון – בקול האמיתי של ימות
    box.querySelector('.vm-call').onclick = async (ev) => {
      const t = box.querySelector('.vm-prev-t').textContent.trim(); if (!t) return;
      let ph = state.vmPhone || '';
      if (!ph) { try { ph = (await api('POST', '/api/voice/warm-check', { case_ids: [] })).myPhone || ''; } catch (_) { ph = ''; } }
      const m = modal(`<h2>📞 לשמוע בטלפון</h2><p class="small">הטלפון שלך יצלצל ותשמע את הנוסח בקול של ימות המשיח – בדיוק כמו שאנשים ישמעו. זו שיחה קצרה (יחידות בודדות), והיא גם מכינה מראש את הנוסח.</p>
        <div class="field"><label>הטלפון שלך</label><input type="tel" name="phone" value="${esc(ph)}" placeholder="05X-XXXXXXX"></div>
        <div class="modal-actions"><button class="btn primary" id="ok">📞 התקשרו אליי</button><button class="btn" data-close>ביטול</button></div>`);
      m.querySelector('#ok').onclick = async () => {
        const phone = m.querySelector('[name=phone]').value;
        try { const r = await api('POST', '/api/voice-texts/call', { phone, text: t, source_id: state.vmScope || null }); state.vmPhone = phone; m.remove(); toast(r.window && r.window.now ? 'הטלפון יצלצל בעוד רגע' : (r.window ? r.window.label : 'נשלח')); }
        catch (err) { toast(err.message, true); }
      };
    };
    preview(box);
  });
  const save = async () => {
    const vals = Object.fromEntries([...document.querySelectorAll('.vm-item')].map((b) => [b.dataset.key, b.querySelector('input,textarea').value]));
    try {
      if (src) await api('PUT', `/api/sources/${src.id}/texts`, vals); else await api('PUT', '/api/settings', vals);
      toast('הנוסחים נשמרו. לפני השליחה הבאה תוצע שיחת חימום לנוסח החדש.');
    } catch (err) { toast(err.message, true); }
  };
  document.getElementById('vmSave').onclick = save; document.getElementById('vmSave2').onclick = save;
}
// ---------- ניתוב ----------
async function route() {
  if (!state.me) return boot();
  const h = location.hash || '#/';
  document.querySelectorAll('.modal-bg').forEach((m) => m.remove());
  try {
    let m;
    if ((m = h.match(/^#\/case\/(\d+)/))) await renderCase(+m[1]);
    else if (h.startsWith('#/cases')) await renderDashboard();
    else if ((m = h.match(/^#\/person\/(\d+)/))) await renderPerson(+m[1]);
    else if (h.startsWith('#/people')) await renderPeople();
    else if (h.startsWith('#/admin') && can('admin_dashboard')) await renderAdminDash();
    else if (h.startsWith('#/control') && can('control')) await renderControl();
    else if (h.startsWith('#/voice')) await renderVoice();
    else if (h.startsWith('#/settings/mail') && isAdmin()) await renderMailManager();
    else if (h.startsWith('#/settings/health') && isAdmin()) await renderHealth();
    else if (h.startsWith('#/settings/backups') && isAdmin()) await renderBackups();
    else if (h.startsWith('#/settings/audit') && isAdmin()) await renderAudit();
    else if (h.startsWith('#/settings/voice') && isAdmin()) await renderVoiceManager();
    else if ((h.startsWith('#/settings/sources') || h.startsWith('#/sources')) && isAdmin()) await renderSources();
    else if ((h.startsWith('#/settings/automation') || h.startsWith('#/automation')) && isAdmin()) await renderAutomation();
    else if (h.startsWith('#/workers')) await renderWorkers();
    else if (h.startsWith('#/import') && can('import')) await renderImport();
    else if (h.startsWith('#/settings') && isAdmin()) await renderSettings();
    else if (h.startsWith('#/reports') && can('export')) await renderReports();
    else if (h.startsWith('#/statement/')) await renderStatement(+h.split('/')[2]);
    else if (h.startsWith('#/report') && can('export')) await renderReport();
    else if (h.startsWith('#/today') || !can('control') || (state.prefs && state.prefs.adminHome === 'today')) await renderToday();
    else await renderControl(); // דף הבית: מסך בקרה (למי שיש לו הרשאה)
    window.scrollTo(0, 0);
  } catch (e) {
    if (state.me) toast(e.message, true);
  }
}
document.addEventListener('click', async (e) => {
  if (e.target.id === 'ttsPrev') {
    const b = e.target; b.disabled = true; b.textContent = 'מכין דוגמה…';
    try {
      const r = await fetch('/api/tts/preview', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' });
      if (!r.ok) { const j = await r.json().catch(() => ({})); throw new Error(j.error || 'שגיאה'); }
      const a = document.getElementById('ttsAudio'); a.src = URL.createObjectURL(await r.blob()); a.style.display = ''; a.play().catch(() => {});
    } catch (err) { toast(err.message, true); }
    b.disabled = false; b.textContent = '▶ השמעת דוגמה (בלי שיחה)'; return;
  }
  if (e.target.id === 'trAll') { e.target.disabled = true; try { const r = await api('POST', '/api/voice/transcribe-all'); toast(r.count ? `מתמלל ${r.count} הקלטות ברקע – זה יכול לקחת כמה דקות` : 'אין הקלטות שמחכות לתמלול'); } catch (err) { e.target.disabled = false; } return; }
  const b = e.target.closest('[data-retr]'); if (!b) return;
  const [kind, id] = b.dataset.retr.split(':');
  b.disabled = true;
  try { await api('POST', `/api/voice/${kind}/${id}/retranscribe`); toast('התמלול התחיל – יופיע תוך דקה-שתיים'); route(); } catch (err) { b.disabled = false; toast(err.message, true); }
});
function setFavicon(has) {
  // תמיד יש סמל: הסמל שהועלה בהגדרות, או סמל ברירת המחדל של המערכת
  let l = document.querySelector('link[rel="icon"]');
  if (!l) { l = document.createElement('link'); l.rel = 'icon'; document.head.appendChild(l); }
  l.removeAttribute('type');
  l.href = '/favicon.ico?v=' + Date.now();
}
async function boot() {
  const r = await api('GET', '/api/me');
  state.orgName = r.orgName || state.orgName;
  state.me = r.user;
  state.tabIcons = r.tabIcons || {};
  state.hebToday = r.hebToday || ''; state.sendBlock = r.sendBlock || null; state.prefs = r.prefs || {};
  state.heb = r.heb || null;
  startPopups();
  applyAccent(state.prefs.accent); applyDesign(state.prefs);
  setFavicon(r.hasFavicon);
  if (!r.user) return renderLogin(r.needsSetup);
  if (!state.stats) state.stats = await api('GET', '/api/stats').catch(() => null);
  route();
}
window.addEventListener('hashchange', route);
window.route = route;
boot();

// ===================== שלב 1: מסכים חדשים =====================
const VOICE_ST = { sending: 'נשלחת עכשיו', queued: 'ממתין לשליחה', sent: 'מחייג…', answered: 'ענה ושמע', no_answer: 'לא נענתה', voicemail: 'תא קולי', replied: 'השאיר תגובה', failed: 'נכשלה', cancelled: 'בוטלה' };
const VOICE_CLS = { queued: 'pill-mid', sent: 'pill-mid', answered: 'pill-ok', no_answer: 'pill-off', voicemail: 'pill-mid', replied: 'pill-ok', failed: 'pill-off', cancelled: 'st-unresolvable' };
const nextDays = (n) => { const d = new Date(); d.setDate(d.getDate() + n); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };

// תיעוד שיחה: לחיצה על התוצאה, והמערכת קובעת את המעקב הבא
function outcomeDialog(c, done) {
  const phones = [c.phone1, c.phone2, c.phone3].filter(Boolean);
  const ids = c.multiIds || [c.id];
  const m = modal(`<h2>תיעוד שיחה – ${esc(c.full_name || '')}</h2>
    <p class="small muted">${phones.map((p) => `<a class="ltr" href="tel:${esc(p)}">${esc(p)}</a>`).join(' · ') || 'אין טלפון'} · ${money(c.multiIds ? c._amt : caseOpenAmt(c))}${c.multiIds ? ' · <b>על כל הסוגים: ' + c.multiNames.map(esc).join(' + ') + '</b>' : c.source_name ? ' · ' + esc(c.source_name) : ''}</p>
    <div class="field"><label>מה הייתה תוצאת השיחה?</label><div class="row" id="oc">${Object.entries(OUTCOMES).map(([k, v]) => `<button type="button" class="btn sm" data-o="${k}">${v}</button>`).join('')}</div></div>
    <div id="ocX"></div>
    <div class="field"><label>הערה (לא חובה)</label><textarea name="text" placeholder="לדוגמה: דיברתי איתו, התחייב לשלם את כל החוב בחודש הבא."></textarea></div>
    <div class="modal-actions"><button class="btn primary" id="ok" disabled>שמירה</button><button class="btn" data-close>ביטול</button></div>`, 'wide');
  let sel = null;
  m.querySelectorAll('[data-o]').forEach((b) => (b.onclick = () => {
    sel = b.dataset.o;
    m.querySelectorAll('[data-o]').forEach((x) => x.classList.toggle('primary', x === b));
    const x = m.querySelector('#ocX');
    const hints = { no_answer: 'המערכת תקבע מעקב ליום העבודה הבא. אחרי 3 ניסיונות היא תציע לשלוח הודעה קולית.', updated_method: 'התיק יעבור ל"ממתין" עד אחרי החיוב הבא (ברירת מחדל: 30 יום).', cancel_request: 'המנהל יקבל התראה ויחליט.' };
    if (sel === 'callback') x.innerHTML = `<div class="grid2"><div class="field"><label>מתי לחזור אליו?</label><input type="date" name="date" min="${todayIso()}" value="${nextDays(1)}"></div><div class="field"><label>שעה (לא חובה)</label><input type="time" name="time"></div></div>`;
    else if (sel === 'promised') x.innerHTML = `<div class="field"><label>עד איזה תאריך התחייב לשלם?</label><input type="date" name="date" min="${todayIso()}" value="${nextDays(7)}"></div><p class="small muted">המערכת תבדוק יום עבודה אחד אחרי התאריך.</p>`;
    else if (sel === 'updated_method') x.innerHTML = `<div class="field"><label>מתי לבדוק שהחיוב עבר?</label><input type="date" name="date" min="${todayIso()}" value="${nextDays(30)}"></div>`;
    else if (sel === 'paid') x.innerHTML = `<div class="notice warn">"שילם" סוגר את התיק כ"טופל". יש לסמן רק כשיש אישור שהחוב הוסדר.</div><label class="check"><input type="checkbox" name="confirm_settled"> אני מאשר/ת שהחוב בסך ${money(c.total_amount)} הוסדר</label><br>`;
    else if (sel === 'wrong_number') x.innerHTML = `<div class="field"><label>איזה מספר שגוי?</label><select name="phone">${phones.map((p) => `<option>${esc(p)}</option>`).join('')}</select></div>`;
    else x.innerHTML = hints[sel] ? `<p class="small muted">${hints[sel]}</p>` : '';
    m.querySelector('#ok').disabled = false;
  }));
  m.querySelector('#ok').onclick = async (ev) => {
    ev.target.disabled = true;
    try {
      let r = {};
      for (const cid of ids) r = await api('POST', `/api/cases/${cid}/outcome`, { outcome: sel, ...formData(m) });
      m.remove(); toast((ids.length > 1 ? `נשמר על ${ids.length} הסוגים. ` : 'נשמר. ') + (r.followup ? `מעקב הבא: ${fdate(r.followup)}` : '')); done && done();
    } catch (e) { ev.target.disabled = false; toast(e.message, true); }
  };
}

function todayRows(list, empty, late) {
  if (!list.length) return `<div class="empty">${empty}</div>`;
  return `<div class="table-wrap"><table><thead><tr><th>שם</th><th>טלפון</th><th class="num">סכום</th><th>סוג / סעיף</th><th>${late ? 'היה אמור' : 'שעה'}</th><th>מה סוכם בפעם הקודמת</th><th></th></tr></thead><tbody>
    ${list.map((r) => `<tr class="clickable" data-id="${r.id}"><td><strong>${esc(r.full_name || '')}</strong>${r.attempts ? `<div class="small muted">${r.attempts} ניסיונות</div>` : ''}</td>
      <td class="nowrap">${phone(r.phone1 || r.phone2 || r.phone3)}</td><td class="num">${money(caseOpenAmt(r))}</td><td class="small">${esc(srcLabel(r))}</td>
      <td class="nowrap small ${late ? 'overdue' : ''}">${late ? fdate(r.next_followup_date) : esc(r.followup_time || '')}</td>
      <td class="small"><div class="reasons">${esc(r.last_note || (r.status === 'new' ? 'תיק חדש – עדיין לא נוצר קשר' : ''))}</div></td>
      <td onclick="event.stopPropagation()"><button class="btn sm primary" data-call="${r.id}">תיעוד שיחה</button></td></tr>`).join('')}</tbody></table></div>`;
}
async function renderToday() {
  const [d, stats] = await Promise.all([api('GET', '/api/dashboard/me'), api('GET', '/api/stats')]);
  state.stats = stats;
  const all = [...d.today, ...d.late, ...d.fresh];
  const pct = d.month.received ? Math.round(100 * (d.month.resolved || 0) / d.month.received) : 0;
  $app.innerHTML = shell('today', `
    <div class="page-head"><div><h1>היום שלי</h1><p class="sub">שלום ${esc(state.me.full_name)} · ${new Date().toLocaleDateString('he-IL', { weekday: 'long', day: 'numeric', month: 'long' })}</p></div>
      <a class="btn" href="#/cases">כל התיקים</a></div>
    <div class="kpis">
      <div class="kpi"><div class="label">לדבר היום</div><div class="value">${d.today.length}</div><div class="hint">לפי מועדי המעקב</div></div>
      <div class="kpi"><div class="label">באיחור</div><div class="value ${d.late.length ? 'overdue' : ''}">${d.late.length}</div><div class="hint">מועד המעקב עבר</div></div>
      <div class="kpi"><div class="label">חדשים – טרם נוצר קשר</div><div class="value">${d.fresh.length}</div><div class="hint">&nbsp;</div></div>
      <div class="kpi"><div class="label">שיחות שתיעדת היום</div><div class="value">${d.callsToday}</div><div class="hint">החודש: ${d.month.resolved || 0} מתוך ${d.month.received || 0} הוסדרו (${pct}%)</div></div>
    </div>
    <div class="card"><h2>לדבר היום (${d.today.length})</h2>${todayRows(d.today, 'אין שיחות מתוכננות להיום')}</div>
    <div class="card"><h2>באיחור (${d.late.length})</h2>${todayRows(d.late, 'אין תיקים באיחור', true)}</div>
    <div class="card"><h2>חדשים – עדיין לא נוצר קשר (${d.fresh.length})</h2>${todayRows(d.fresh, 'אין תיקים חדשים')}</div>`);
  bindShell();
  document.querySelectorAll('tr.clickable').forEach((tr) => tr.addEventListener('click', () => { location.hash = '#/case/' + tr.dataset.id; }));
  document.querySelectorAll('[data-call]').forEach((b) => b.addEventListener('click', () => outcomeDialog(all.find((x) => x.id === +b.dataset.call), renderToday)));
}

async function renderAdminDash() {
  const d = await api('GET', '/api/dashboard/admin');
  $app.innerHTML = shell('admin', `
    <div class="page-head"><div><h1>דשבורד מנהל</h1><p class="sub">מצב הטיפול לפי סוג קובץ ולפי מטפל</p></div><a class="btn primary" href="#/import">ייבוא קובץ חודשי</a></div>
    <div class="card"><h2>לפי סוג קובץ</h2>${d.sources.length ? `<div class="table-wrap"><table><thead><tr><th>סוג קובץ</th><th>אחראי</th><th class="num">פתוחים</th><th class="num">סכום פתוח</th><th class="num">באיחור</th><th class="num">ללא מגע 3+ ימים</th><th class="num">אחוז הסדרה</th><th class="num">הוסדר החודש</th></tr></thead><tbody>
      ${d.sources.map((r) => `<tr class="clickable" data-src="${r.id}"><td><strong>${esc(r.name)}</strong><div class="small muted">${KIND[r.kind]}</div></td><td>${esc(r.assignee || '—')}</td><td class="num">${r.open_n || 0}</td><td class="num">${money(r.open_amount)}</td>
        <td class="num ${r.late_n ? 'overdue' : ''}">${r.late_n || 0}</td><td class="num ${r.idle_n ? 'overdue' : ''}">${r.idle_n || 0}</td><td class="num">${r.total_n ? Math.round(100 * (r.resolved_n || 0) / r.total_n) : 0}%</td><td class="num">${money(r.resolved_month)}</td></tr>`).join('')}</tbody></table></div>`
      : '<div class="empty">עדיין לא הוגדרו סוגי קבצים. <a href="#/sources">הגדרת סוגי קבצים</a></div>'}</div>
    <div class="card"><h2>לפי מטפל</h2><div class="table-wrap"><table><thead><tr><th>מטפל</th><th class="num">תיקים פתוחים</th><th class="num">באיחור</th><th class="num">שיחות היום</th></tr></thead><tbody>
      ${d.workers.map((w) => `<tr class="clickable" data-w="${w.id}"><td><strong>${esc(w.full_name)}</strong></td><td class="num">${w.open_n || 0}</td><td class="num ${w.late_n ? 'overdue' : ''}">${w.late_n || 0}</td><td class="num">${w.calls_today}</td></tr>`).join('')}</tbody></table></div></div>`);
  bindShell();
  document.querySelectorAll('[data-src]').forEach((tr) => tr.addEventListener('click', () => { state.source = tr.dataset.src; state.assignee = ''; state.view = 'open'; location.hash = '#/cases'; }));
  document.querySelectorAll('[data-w]').forEach((tr) => tr.addEventListener('click', () => { state.assignee = tr.dataset.w; state.source = ''; state.view = 'open'; location.hash = '#/cases'; }));
}

async function renderSources() {
  await Promise.all([loadSources(), loadUsers()]);
  $app.innerHTML = shell('settings', settingsFrame('sources', `
    <div class="page-head"><div><h1 style="font-size:19px">מוסדות וסוגי קבצים</h1><p class="sub">כל סוג קובץ חודשי מקבל אחראי קבוע. תיקים חדשים משויכים אליו אוטומטית בייבוא.</p></div><button class="btn primary" id="addS">הוספת סוג קובץ</button></div>
    ${state.sources.length ? `<div class="table-wrap"><table><thead><tr><th>שם</th><th>סוג מעקב</th><th>אחראי</th><th class="num">תיקים פתוחים</th><th class="num">סכום פתוח</th><th>מיפוי עמודות</th><th></th></tr></thead><tbody>
      ${state.sources.map((x) => `<tr ${x.active ? '' : 'style="opacity:.55"'}><td><strong>${esc(x.name)}</strong></td><td>${KIND[x.kind]}</td><td>${esc(x.assignee_name || '—')}</td><td class="num">${x.open_cases}</td><td class="num">${money(x.open_amount)}</td>
        <td class="small">${x.mapping_json ? '<span class="badge pill-ok">נשמר</span>' : '<span class="muted">ייקבע בייבוא הראשון</span>'}</td>
        <td class="nowrap"><button class="btn sm" data-ed="${x.id}">עריכה</button> <button class="btn sm" data-act="${x.id}" data-v="${x.active ? 0 : 1}">${x.active ? 'השבתה' : 'הפעלה'}</button></td></tr>`).join('')}</tbody></table></div>`
      : '<div class="notice info">עדיין אין סוגי קבצים. הוסיפו סוג לכל קובץ חודשי (למשל "שכר לימוד ישיבה", "מעלים בקודש", "חסרי אמצעי תשלום").</div>'}`));
  bindShell(); bindSetNav();
  document.getElementById('addS').onclick = () => sourceDialog();
  document.querySelectorAll('[data-ed]').forEach((b) => b.addEventListener('click', () => sourceDialog(state.sources.find((x) => x.id === +b.dataset.ed))));
  document.querySelectorAll('[data-act]').forEach((b) => b.addEventListener('click', async () => { await api('POST', `/api/sources/${b.dataset.act}/active`, { active: b.dataset.v === '1' }); renderSources(); }));
}
function sourceDialog(x) {
  const extra = x && x.extra_users ? x.extra_users.split(',').map(Number) : [];
  let c = {}; try { c = x && x.config_json ? JSON.parse(x.config_json) : {}; } catch (_) { c = {}; }
  const v = (k, d = '') => esc(c[k] != null ? c[k] : d);
  const chk = (k, d) => ((c[k] != null ? c[k] : d) ? 'checked' : '');
  const m = modal(`<h2>${x ? 'עריכת מוסד / סוג קובץ' : 'מוסד / סוג קובץ חדש'}</h2>
    <div class="grid2">
      <div class="field"><label>שם *</label><input type="text" name="name" value="${esc(x ? x.name : '')}" placeholder="החזרות ישיבה"></div>
      <div class="field"><label>סוג מעקב</label><select name="kind"><option value="returns">החזרות חיובים (יש סכום)</option><option value="payment_methods" ${x && x.kind === 'payment_methods' ? 'selected' : ''}>מעקב אמצעי תשלום (חסר / פג תוקף)</option></select></div>
      <div class="field"><label>אחראי קבוע</label><select name="default_assignee_id">${userOptions(x ? x.default_assignee_id : '', { noneLabel: '— ללא —' })}</select></div>
      <div class="field"><label>שם המוסד כפי שיוקרא בטלפון</label><input type="text" data-c="institution" value="${v('institution')}" placeholder="ישיבת נתיבות שלום סלונים"></div>
    </div>
    ${x ? '<label class="check"><input type="checkbox" name="move_open_cases"> להעביר גם את התיקים הפתוחים לאחראי שנבחר</label><br>' : ''}
    <div class="field"><label>עובדים נוספים שיראו את התיקים, ההודעות וההקלטות של המוסד</label><div class="row">${state.users.filter((u) => u.active).map((u) => `<label class="check"><input type="checkbox" data-xu="${u.id}" ${extra.includes(u.id) ? 'checked' : ''}> ${esc(u.full_name)}</label>`).join('')}</div></div>
    <h3>תפריט טלפוני של המוסד</h3>
    <p class="small muted">אפשר להשתמש ב-[מוסד] ו-[הקשה]. מספר ריק = המספר הכללי מההגדרות.</p>
    <div class="grid3">
      <div class="field"><label>טלפון המשרד לניתוב</label><input type="text" data-c="office_phone" value="${v('office_phone')}" placeholder="025804581"></div>
      <div class="field"><label>הקשה למעבר למשרד</label><input type="text" data-c="office_digit" value="${v('office_digit', '2')}" maxlength="1"></div>
      <div class="field"><label>הקשה בתפריט הראשי (למתקשר לא מזוהה)</label><input type="text" data-c="main_digit" value="${v('main_digit')}" maxlength="1" placeholder="ריק = לא מופיע"></div>
    </div>
    <h3 style="margin-top:8px">ניתוב לפי שעות</h3>
    <p class="small muted">בימים ובשעות שמוגדרים כאן, מי שמקיש למעבר למשרד יועבר ישירות לאדם שנבחר. מחוץ לשעות – לטלפון המשרד. הכלל הראשון שמתאים הוא שקובע.</p>
    <div id="rules"></div>
    <button type="button" class="btn sm" id="addRule">הוספת כלל ניתוב</button>
    <div style="height:10px"></div>
    <label class="check"><input type="checkbox" data-c="allow_record" ${chk('allow_record', true)}> אפשרות להשאיר הודעה קולית (ההודעה נשמרת ומשויכת למוסד ולאחראי)</label>
    <div class="notice info" style="margin-top:12px">✏️ <b>כל הנוסחים של המוסד</b> (ההודעה, משפט הבקשה, הפתיח, התפריט ונוסחי התזכורות) נערכים במקום אחד: <a href="#/settings/voice" data-vmgo>הגדרות ← 🗣️ ניהול הודעות קוליות</a>.</div>
    <h3>תזכורות אוטומטיות כשאין התקדמות</h3>
    <label class="check"><input type="checkbox" data-c="reminders_enabled" ${chk('reminders_enabled', false)}> מופעל</label>
    <div class="grid3">
      <div class="field"><label>לשלוח תזכורת אחרי (ימים)</label><input type="number" data-c="reminder_days" min="1" max="60" value="${v('reminder_days', 5)}"></div>
      <div class="field"><label>כמה תזכורות לכל היותר</label><input type="number" data-c="reminder_max" min="1" max="10" value="${v('reminder_max', 2)}"></div>
      <div class="field"><label>לספור את הימים מ-</label><select data-c="reminder_base"><option value="manual">ההודעה האחרונה שנשלחה</option><option value="action" ${c.reminder_base === 'action' ? 'selected' : ''}>הטיפול האחרון בתיק</option></select></div>
    </div>
    <p class="small muted">תזכורת לא תישלח אם עובד תיעד שיחה או פעולה, נקבע מעקב עתידי, האדם הגיב בטלפון, או שההוראה הוסדרה.</p>
    <div class="modal-actions"><button class="btn primary" id="ok">שמירה</button><button class="btn" data-close>ביטול</button></div>`, 'wide');
  m.querySelectorAll('[data-vmgo]').forEach((a) => (a.onclick = () => { state.vmScope = x && x.id ? String(x.id) : ''; m.remove(); }));
  // עורך כללי הניתוב
  const dayN = ['א׳', 'ב׳', 'ג׳', 'ד׳', 'ה׳', 'ו׳', 'ש׳'];
  const rules = (Array.isArray(c.routing_rules) ? c.routing_rules : []).map((r) => ({ ...r }));
  const drawRules = () => {
    m.querySelector('#rules').innerHTML = rules.map((r, i) => `<div class="card" style="padding:10px;margin-bottom:8px" data-rule="${i}">
      <div class="grid3">
        <div class="field"><label>עובד (ממלא שם וטלפון)</label><select data-rw="${i}"><option value="">— בחירה —</option>${state.users.filter((u) => u.active).map((u) => `<option value="${u.id}">${esc(u.full_name)}</option>`).join('')}</select></div>
        <div class="field"><label>שם שיוקרא ("מעביר אותך ל...")</label><input type="text" data-rf="label" data-i="${i}" value="${esc(r.label || '')}"></div>
        <div class="field"><label>טלפון</label><input type="text" data-rf="phone" data-i="${i}" value="${esc(r.phone || '')}"></div>
      </div>
      <div class="row">${dayN.map((n, di) => `<label class="check"><input type="checkbox" data-rd="${i}" value="${di}" ${String(r.days == null ? '0,1,2,3,4' : r.days).split(',').includes(String(di)) ? 'checked' : ''}> ${n}</label>`).join('')}
        <label class="small" style="margin:0">משעה</label><input type="time" data-rf="from" data-i="${i}" value="${esc(r.from || '09:00')}" style="width:auto">
        <label class="small" style="margin:0">עד</label><input type="time" data-rf="to" data-i="${i}" value="${esc(r.to || '13:00')}" style="width:auto">
        <button type="button" class="btn sm danger" data-rdel="${i}">מחיקה</button></div></div>`).join('') || '<p class="small muted">אין כללים – כל השיחות מגיעות לטלפון המשרד.</p>';
    m.querySelectorAll('[data-rf]').forEach((el) => (el.oninput = () => (rules[+el.dataset.i][el.dataset.rf] = el.value)));
    m.querySelectorAll('[data-rd]').forEach((el) => (el.onchange = () => { const i = +el.dataset.rd; rules[i].days = [...m.querySelectorAll(`[data-rd="${i}"]`)].filter((x) => x.checked).map((x) => x.value).join(','); }));
    m.querySelectorAll('[data-rdel]').forEach((b) => (b.onclick = () => { rules.splice(+b.dataset.rdel, 1); drawRules(); }));
    m.querySelectorAll('[data-rw]').forEach((el) => (el.onchange = () => { const u = state.users.find((x) => x.id === +el.value); if (!u) return; const i = +el.dataset.rw; rules[i].label = u.full_name; if (u.phone) rules[i].phone = u.phone; else toast('לעובד הזה לא מוגדר טלפון – הקלידו אותו', true); drawRules(); }));
  };
  m.querySelector('#addRule').onclick = () => { rules.push({ days: '0,1,2,3,4', from: '09:00', to: '13:00' }); drawRules(); };
  drawRules();
  m.querySelector('#ok').onclick = async (ev) => {
    const d = formData(m);
    d.extra_user_ids = [...m.querySelectorAll('[data-xu]')].filter((cb) => cb.checked).map((cb) => +cb.dataset.xu);
    d.config = Object.fromEntries([...m.querySelectorAll('[data-c]')].map((el) => [el.dataset.c, el.type === 'checkbox' ? el.checked : el.value.trim()]));
    d.config.routing_rules = rules.filter((r) => r.phone);
    if (x) { d.voice_message = x.voice_message; d.nedarim_target = x.nedarim_target; d.callback_days = x.callback_days; d.callback_phone = x.callback_phone; }
    ev.target.disabled = true;
    try { await api(x ? 'PUT' : 'POST', x ? `/api/sources/${x.id}` : '/api/sources', d); m.remove(); toast('נשמר'); renderSources(); } catch (e) { ev.target.disabled = false; toast(e.message, true); }
  };
}
// סידור החלקים במסך ההודעות הקוליות (מה למעלה, מה למטה, מה מוסתר) – נקבע ע"י המנהל
const VOICE_SECS = [['replies', 'תגובות שלא טופלו'], ['allmsgs', 'כל ההודעות שהשאירו'], ['unknown', 'הודעות ממספרים שאין להם תיק'], ['calls', 'כל ההודעות שנשלחו (עם סינון)']];
const voiceLayout = (saved) => { const list = Array.isArray(saved) ? saved.filter((x) => VOICE_SECS.some(([k]) => k === x.k)) : [];
  for (const [k] of VOICE_SECS) if (!list.some((x) => x.k === k)) list.push({ k, show: true }); return list; };
function applyVoiceLayout(saved) {
  const lay = voiceLayout(saved); const secs = {}; document.querySelectorAll('[data-sec]').forEach((el) => (secs[el.dataset.sec] = el));
  const first = Object.values(secs)[0]; if (!first) return;
  const anchor = document.createElement('div'); first.parentNode.insertBefore(anchor, first);
  for (const x of lay) { const el = secs[x.k]; if (!el) continue; el.hidden = x.show === false; anchor.parentNode.insertBefore(el, anchor); }
  anchor.remove();
}
function voiceLayoutDialog(saved, onSave) {
  const lay = voiceLayout(saved); const L = Object.fromEntries(VOICE_SECS);
  const m = modal(`<h2>⚙️ סידור מסך ההודעות הקוליות</h2><p class="small muted">החלק הראשון ברשימה יופיע הכי למעלה. אפשר להסתיר חלק שלא צריך. הסידור חל על כל המשתמשים.</p>
    <div id="lay"></div><div class="modal-actions"><button class="btn primary" id="ok">שמירה</button><button class="btn" data-close>ביטול</button></div>`);
  const draw = () => { m.querySelector('#lay').innerHTML = lay.map((x, i) => `<div class="lay-row"><label class="check"><input type="checkbox" data-show="${i}" ${x.show === false ? '' : 'checked'}> ${esc(L[x.k])}</label>
      <span><button type="button" class="btn sm" data-up="${i}" ${i ? '' : 'disabled'}>▲</button> <button type="button" class="btn sm" data-down="${i}" ${i < lay.length - 1 ? '' : 'disabled'}>▼</button></span></div>`).join('');
    m.querySelectorAll('[data-show]').forEach((c) => (c.onchange = () => (lay[+c.dataset.show].show = c.checked)));
    m.querySelectorAll('[data-up]').forEach((b) => (b.onclick = () => { const i = +b.dataset.up; [lay[i - 1], lay[i]] = [lay[i], lay[i - 1]]; draw(); }));
    m.querySelectorAll('[data-down]').forEach((b) => (b.onclick = () => { const i = +b.dataset.down; [lay[i + 1], lay[i]] = [lay[i], lay[i + 1]]; draw(); })); };
  draw();
  m.querySelector('#ok').onclick = async () => { try { await api('PUT', '/api/settings', { voice_layout: JSON.stringify(lay) }); m.remove(); toast('הסידור נשמר'); onSave(); } catch (e) { toast(e.message, true); } };
}
async function renderVoice() {
  // לחיצה על התראה: #/voice?q=<טלפון> – פותח את מסך ההודעות מסונן לאותו אדם
  { const m = location.hash.match(/\?q=([^&]*)/); if (m) { Object.assign(state, { vq: decodeURIComponent(m[1]), vst: '', vls: '', vtr: '', vdg: '', vsr: '', vh: '', vfrom: '', vto: '' }); history.replaceState(null, '', '#/voice'); } }
  const [d, unk] = await Promise.all([api('GET', '/api/voice'), api('GET', '/api/voice/unknown').catch(() => []), loadSources()]);
  const unkOpen = (unk || []).filter((m) => !m.handled);
  const connected = d.status.state !== 'not_configured';
  const replies = d.calls.filter((v) => (v.status === 'replied' || v.recording_url) && !v.handled);
  $app.innerHTML = shell('voice', `
    <div class="page-head"><div><h1>הודעות קוליות</h1><p class="sub">מי קיבל הודעה, מה הקיש, ומי השאיר תגובה ${isAdmin() ? '<button type="button" class="btn sm" id="vLayout">⚙️ סידור המסך</button>' : ''}</p></div>
      </div>
    <div class="card vfilters">
      <div class="vsearch"><input type="search" id="vtop" class="search" placeholder="🔍 חיפוש בכל ההודעות: שם, מזהה איש קשר, טלפון או מילה מהתמלול" value="${esc(state.vq || '')}"><span class="small muted" id="vtopN"></span></div>
      <div class="row vf-row">
        <select id="ftSrc" class="inline-select"><option value="">כל סוגי החזרות</option>${state.sources.map((x) => `<option value="${x.id}" ${String(x.id) === String(state.vsr || '') ? 'selected' : ''}>${esc(x.name)}</option>`).join('')}</select>
        <select id="ftTr" class="inline-select"><option value="">כל סוגי השיחות</option>${Object.entries(TRIGGER).filter(([k]) => k !== 'warmup').map(([k, l]) => `<option value="${k}" ${state.vtr === k ? 'selected' : ''}>${l === 'ידנית' ? 'נשלחה ידנית' : l}</option>`).join('')}<option value="unknown" ${state.vtr === 'unknown' ? 'selected' : ''}>📵 ממספר שאין לו תיק</option></select>
        <select id="ftH" class="inline-select"><option value="">טופל / לא טופל – הכל</option><option value="open" ${state.vh === 'open' ? 'selected' : ''}>🎙️ תגובות שלא טופלו</option><option value="done" ${state.vh === 'done' ? 'selected' : ''}>✓ תגובות שטופלו</option><option value="unreached" ${state.vh === 'unreached' ? 'selected' : ''}>🔕 לא ענו וגם לא התקשרו חזרה</option><option value="called_back" ${state.vh === 'called_back' ? 'selected' : ''}>↩️ התקשרו חזרה בעצמם</option></select>
        <span class="vf-chips">
          <button type="button" class="badge pill-mid vchip" data-q='{"vh":"open"}'>🎙️ לא טופלו</button>
          <button type="button" class="badge st-new vchip" data-q='{"vtr":"inbound"}'>📥 שיחות נכנסות</button>
          <button type="button" class="badge st-in_progress vchip" data-q='{"vtr":"manual"}'>📤 נשלחו ידנית</button>
          <button type="button" class="badge pill-off vchip" data-q='{"vtr":"unknown"}'>📵 מספרים בלי תיק</button>
          <button type="button" class="badge pill-off vchip" data-q='{"vh":"unreached"}'>🔕 לא ענו ולא חזרו</button>
          <button type="button" class="btn sm" id="vfClear">ניקוי כל הסינונים</button>
          ${densityToggle()}
        </span>
      </div>
    </div>
    ${connected ? `<div class="notice info">${esc(d.status.label)}</div>` : `<div class="notice warn"><strong>שירות החיוג עדיין לא מחובר.</strong> בקשות שליחה נשמרות בתור, אבל לא מתבצעת שום שיחה עד לחיבור ספק (למשל ימות המשיח).</div>`}
    ${(() => {
      const q = d.calls.filter((v) => v.status === 'queued' && v.trigger !== 'warmup');
      if (!q.length) return '';
      return `<div class="card queued-card" data-sec="queued"><h2>⏳ שיחות שממתינות ליציאה (${q.length})</h2>
        <p class="small muted">עד שהשיחה יוצאת אפשר לערוך מה יוקרא בה, לשנות את מועד השליחה, או לבטל.</p>
        <div class="table-wrap"><table><thead><tr><th>שם</th><th>טלפון</th><th>מתי תצא</th><th>מה יוקרא</th><th></th></tr></thead><tbody>
        ${q.map((v) => `<tr><td><strong>${esc(v.full_name || '')}</strong></td><td class="nowrap"><span class="ltr">${esc(v.phone || '')}</span></td>
          <td class="nowrap small">${v.scheduled_for ? fAt(v.scheduled_for.length > 10 ? v.scheduled_for : v.scheduled_for + ' 09:00') : 'בהקדם (בשעות השליחה)'}</td>
          <td class="small"><div class="reasons">${esc(String(v.message_text || '').slice(0, 160))}${String(v.message_text || '').length > 160 ? '…' : ''}</div></td>
          <td class="nowrap">${can('send_voice') ? `<button class="btn sm" data-vedit="${v.id}">✏️ עריכה / תאריך</button> <button class="btn sm danger" data-vx="${v.id}">ביטול</button>` : ''}</td></tr>`).join('')}
        </tbody></table></div></div>`;
    })()}
    ${unkOpen.length ? `<div class="card" data-sec="unknown"><h2>הודעות ממספרים שאין להם תיק (${unkOpen.length})</h2><div class="table-wrap"><table><thead><tr><th>מתי</th><th>טלפון</th><th>מוסד</th><th>תמלול</th><th>הקלטה</th><th></th></tr></thead><tbody>
      ${unkOpen.map((m) => `<tr data-src="${m.source_id || ''}" data-tr="unknown" data-h="${m.handled ? 1 : 0}"><td class="small nowrap">${fdate(m.created_at)}</td><td><span class="ltr">${esc(m.phone)}</span></td><td class="small">${esc(m.source_name || '—')}</td>
        <td class="small" style="max-width:320px">${transcriptCell(m, 'unknown')}</td>
        <td>${can('listen_recordings') && (m.recording_url || m.local_file) ? `<audio controls class="vp" preload="none" src="/api/voice/unknown/${m.id}/recording" style="height:32px;max-width:200px"></audio>` : ''}</td><td><button class="btn sm" data-uh="${m.id}">טופל</button></td></tr>`).join('')}</tbody></table></div></div>` : ''}
    ${replies.length ? `<div class="card" data-sec="replies"><h2>תגובות שלא טופלו (${replies.length})</h2>${voiceTable(replies)}</div>` : ''}
    ${(() => {
      // כל ההודעות שאנשים השאירו – גם אלה שכבר טופלו, גם ממספרים לא מוכרים
      const all = [
        ...d.calls.filter((v) => v.recording_url || v.local_file || v.transcript).map((v) => ({ ext: v.external_id, srcId: v.source_id, tr: v.trigger, when: v.updated_at || v.created_at, who: v.contact_id ? `<a href="#/person/${v.contact_id}">${esc(v.full_name || '')}</a>` : esc(v.full_name || ''), phone: v.phone, src: v.source_name, tr: transcriptCell(v, 'call'), audio: `/api/voice/${v.id}/recording`, handled: v.handled })),
        ...(unk || []).map((m) => ({ srcId: m.source_id, tr: 'unknown', when: m.created_at, who: '<span class="muted">מספר לא מוכר</span>', phone: m.phone, src: m.source_name, tr: transcriptCell(m, 'unknown'), audio: (m.recording_url || m.local_file) ? `/api/voice/unknown/${m.id}/recording` : '', handled: m.handled })),
      ].sort((a, b) => String(b.when).localeCompare(String(a.when)));
      return `<div class="card" data-sec="allmsgs"><h2>כל ההודעות שהשאירו (${all.length})</h2>${all.length ? `<div class="table-wrap"><table><thead><tr><th>מתי</th><th>מי</th><th>טלפון</th><th>מוסד</th><th>תמלול</th><th>הקלטה</th><th>מצב</th></tr></thead><tbody>
        ${all.map((r) => `<tr data-s="${esc(r.ext || '')}" data-src="${r.srcId || ''}" data-tr="${esc(r.tr || '')}" data-h="${r.handled ? 1 : 0}"><td class="small nowrap">${fdate(r.when)}</td><td>${r.who}</td><td><span class="ltr">${esc(r.phone || '')}</span></td><td class="small">${esc(r.src || '—')}</td>
          <td class="small" style="max-width:340px">${r.tr}</td><td>${can('listen_recordings') && r.audio ? `<audio controls class="vp" preload="none" src="${r.audio}" style="height:32px;max-width:200px"></audio>` : ''}</td>
          <td>${r.handled ? '<span class="badge st-resolved">טופל</span>' : '<span class="badge pill-mid">ממתין</span>'}</td></tr>`).join('')}</tbody></table></div>` : '<div class="empty">עדיין לא השאירו הודעות</div>'}</div>`;
    })()}
    <div class="card" data-sec="calls"><h2>כל ההודעות (${d.calls.length})</h2>
      ${(() => { const c = (k) => d.calls.filter((v) => v.status === k).length; return `<div class="row small" style="margin-bottom:10px">
        ${[
          ['pill-ok', `ענו: ${c('answered') + c('replied')}`, { vst: 'answered_any' }], ['pill-ok', `שמעו הכל: ${d.calls.filter((v) => v.listen_status === 'full').length}`, { vls: 'full' }],
          ['pill-mid', `שמעו חלק: ${d.calls.filter((v) => v.listen_status === 'partial').length}`, { vls: 'partial' }], ['pill-off', `ניתקו בהתחלה: ${d.calls.filter((v) => v.listen_status === 'early').length}`, { vls: 'early' }],
          ['pill-off', `לא ענו: ${c('no_answer')}`, { vst: 'no_answer' }], ['pill-mid', `מחייג / ממתין: ${c('sent') + c('queued') + c('sending')}`, { vst: 'pending_any' }], ['pill-off', `נכשלו: ${c('failed')}`, { vst: 'failed' }],
          ['st-in_progress', `השאירו הודעה: ${d.calls.filter((v) => v.digit_pressed === '1').length}`, { vdg: '1' }], ['st-new', `עברו למשרד: ${d.calls.filter((v) => v.digit_pressed === '2').length}`, { vdg: '2' }],
        ].map(([cls, label, f]) => `<button type="button" class="badge ${cls} vfilter" data-f='${JSON.stringify(f)}' title="להציג רק את אלה">${label}</button>`).join('')}</div>`; })()}
      <div class="toolbar">
        <select id="vst" class="inline-select"><option value="">כל המצבים</option><option value="answered_any" ${state.vst === 'answered_any' ? 'selected' : ''}>ענו (כולל השאירו תגובה)</option><option value="pending_any" ${state.vst === 'pending_any' ? 'selected' : ''}>מחייג / ממתין</option>${Object.entries(VOICE_ST).map(([k, l]) => `<option value="${k}" ${state.vst === k ? 'selected' : ''}>${l}</option>`).join('')}</select>
        <select id="vls" class="inline-select"><option value="">כל ההאזנות</option>${[['full', 'שמע הכל'], ['partial', 'שמע חלק'], ['early', 'ניתק בהתחלה']].map(([k, l]) => `<option value="${k}" ${state.vls === k ? 'selected' : ''}>${l}</option>`).join('')}</select>
        <select id="vdg" class="inline-select"><option value="">כל ההקשות</option><option value="1" ${state.vdg === '1' ? 'selected' : ''}>השאיר הודעה</option><option value="2" ${state.vdg === '2' ? 'selected' : ''}>עבר למשרד</option><option value="none" ${state.vdg === 'none' ? 'selected' : ''}>לא הקיש</option></select>
        <label class="small" style="margin:0">מתאריך</label><input type="date" id="vfrom" value="${esc(state.vfrom || '')}" style="width:auto">
        <label class="small" style="margin:0">עד</label><input type="date" id="vto" value="${esc(state.vto || '')}" style="width:auto">
        <button class="btn sm" id="vclr">ניקוי</button>
      </div>
      <div id="vlist"></div></div>`);
  bindShell();
  applyVoiceLayout(d.layout);
  { const vl = document.getElementById('vLayout'); if (vl) vl.onclick = () => voiceLayoutDialog(d.layout, renderVoice); }
  const drawList = () => {
    const q = (state.vq || '').trim().toLowerCase().replace(/[-\s]/g, '');
    // אנשים ש"הגענו אליהם": ענו לשיחה כלשהי או התקשרו חזרה בעצמם
    const reached = new Set(d.calls.filter((v) => v.trigger === 'inbound' || v.answered_at || ['answered', 'replied'].includes(v.status)).map((v) => v.contact_id));
    const seenUnreached = new Set();
    const list = d.calls.filter((v) => {
      if (q && ![v.full_name, v.phone, v.external_id, v.transcript].some((x) => String(x || '').toLowerCase().replace(/[-\s]/g, '').includes(q))) return false;
      if (state.vst === 'answered_any' ? !['answered', 'replied'].includes(v.status) : state.vst === 'pending_any' ? !['sent', 'queued', 'sending'].includes(v.status) : state.vst && v.status !== state.vst) return false;
      if (state.vtr && v.trigger !== state.vtr) return false;
      const hasReply = v.status === 'replied' || v.recording_url || v.local_file || v.transcript;
      if (state.vh === 'open' && !(hasReply && !v.handled)) return false;
      if (state.vh === 'done' && !(hasReply && v.handled)) return false;
      if (state.vh === 'unreached') { if (v.trigger === 'inbound' || reached.has(v.contact_id) || ['queued', 'sending'].includes(v.status) || seenUnreached.has(v.contact_id)) return false; seenUnreached.add(v.contact_id); }
      if (state.vh === 'called_back' && !(v.trigger === 'inbound')) return false;
      if (state.vls && v.listen_status !== state.vls) return false;
      if (state.vdg === 'none' ? v.digit_pressed : state.vdg && v.digit_pressed !== state.vdg) return false;
      if (state.vsr && String(v.source_id) !== state.vsr) return false;
      const day = String(v.created_at).slice(0, 10);
      if (state.vfrom && day < state.vfrom) return false;
      if (state.vto && day > state.vto) return false;
      return true;
    });
    const shown = list.slice(0, 300);
    document.getElementById('vlist').innerHTML = !d.calls.length ? '<div class="empty">עדיין לא נשלחו הודעות</div>' : !list.length ? '<div class="empty">לא נמצאו הודעות לפי החיפוש</div>'
      : `<p class="small muted">${list.length} תוצאות${list.length > 300 ? ' (מוצגות 300 הראשונות – צמצמו את החיפוש)' : ''}</p>${voiceTable(shown)}`;
    document.querySelectorAll('#vlist [data-vh]').forEach((b) => b.addEventListener('click', async () => { await api('POST', `/api/voice/${b.dataset.vh}/handled`); renderVoice(); }));
    document.querySelectorAll('#vlist [data-vx]').forEach((b) => b.addEventListener('click', async () => { await api('DELETE', `/api/voice/${b.dataset.vx}`); renderVoice(); }));
  };
  let vt;
  // חיפוש אחד למעלה – מסנן את כל החלקים במסך (וגם את הרשימה עם הסינונים)
  const norm = (x) => String(x || '').toLowerCase().replace(/[-\s"'״׳]/g, '');
  const filterSecs = () => {
    const q = norm(state.vq); let shown = 0, total = 0;
    const any = q || state.vsr || state.vtr || state.vh;
    document.querySelectorAll('[data-sec]:not([data-sec="calls"]) tbody tr').forEach((tr) => {
      total++;
      const ok = (!q || norm(tr.textContent + ' ' + (tr.dataset.s || '')).includes(q)) && (!state.vsr || tr.dataset.src === String(state.vsr))
        && (!state.vtr || tr.dataset.tr === state.vtr) && (!state.vh || (state.vh === 'open' ? tr.dataset.h === '0' : state.vh === 'done' ? tr.dataset.h === '1' : false));
      tr.hidden = !ok; if (ok) shown++;
    });
    const n = document.getElementById('vtopN'); if (n) n.textContent = any ? `נמצאו ${shown} הודעות שהשאירו` : '';
    document.querySelectorAll('.vchip').forEach((c) => { const f = JSON.parse(c.dataset.q); c.classList.toggle('on', Object.entries(f).every(([k, v]) => state[k] === v)); });
  };
  const setF = (k, v) => { state[k] = v; const map = { vsr: 'ftSrc', vtr: 'ftTr', vh: 'ftH' }; const el = document.getElementById(map[k]); if (el) el.value = v; };
  [['ftSrc', 'vsr'], ['ftTr', 'vtr'], ['ftH', 'vh']].forEach(([id, k]) => (document.getElementById(id).onchange = (e) => { state[k] = e.target.value; drawList(); filterSecs(); }));
  document.querySelectorAll('.vchip').forEach((c) => (c.onclick = () => { const f = JSON.parse(c.dataset.q); const on = c.classList.contains('on'); for (const [k, v] of Object.entries(f)) setF(k, on ? '' : v); drawList(); filterSecs(); }));
  document.getElementById('vfClear').onclick = () => { ['vsr', 'vtr', 'vh'].forEach((k) => setF(k, '')); state.vq = ''; document.getElementById('vtop').value = ''; drawList(); filterSecs(); };
  filterSecs();
  document.getElementById('vtop').oninput = (e) => { clearTimeout(vt); vt = setTimeout(() => { state.vq = e.target.value; drawList(); filterSecs(); }, 200); };
  [['vst', 'vst'], ['vls', 'vls'], ['vdg', 'vdg'], ['vfrom', 'vfrom'], ['vto', 'vto']].forEach(([id, k]) => (document.getElementById(id).onchange = (e) => { state[k] = e.target.value; drawList(); }));
  // לחיצה על תגית צבעונית / על סוג ההודעה / על המוסד = סינון לפיהם
  const applyFilter = (f) => { Object.assign(state, { vst: '', vls: '', vdg: '', vtr: '', vsr: '' }, f); renderVoice().then(() => { const l = document.getElementById('vlist'); if (l) l.scrollIntoView({ behavior: 'smooth', block: 'start' }); }); };
  document.querySelectorAll('.vfilter').forEach((b) => (b.onclick = () => applyFilter(JSON.parse(b.dataset.f))));
  document.getElementById('vlist').addEventListener('click', (e) => { const t = e.target.closest('[data-ftr],[data-fsrc]'); if (!t) return; e.preventDefault(); applyFilter(t.dataset.ftr ? { vtr: t.dataset.ftr } : { vsr: t.dataset.fsrc }); });
  document.getElementById('vclr').onclick = () => { Object.assign(state, { vq: '', vst: '', vls: '', vtr: '', vdg: '', vsr: '', vh: '', vfrom: '', vto: '' }); renderVoice(); };
  drawList();
  const vb = document.getElementById('vBulk');
  if (vb) vb.onclick = async () => { const sid = document.getElementById('vSrc').value; const g = await warmGate({ source_id: sid }); if (!g) return; try { const r = await api('POST', '/api/voice/bulk', { source_id: sid, ...g }); toast(`${r.queued} הודעות – ${r.window.label}`); setTimeout(renderVoice, 4000); } catch (e) { toast(e.message, true); } };
  document.querySelectorAll('[data-uh]').forEach((b) => b.addEventListener('click', async () => { await api('POST', `/api/voice/unknown/${b.dataset.uh}/handled`); renderVoice(); }));
  document.querySelectorAll('[data-vh]').forEach((b) => { if (!b.closest('#vlist')) b.addEventListener('click', async () => { await api('POST', `/api/voice/${b.dataset.vh}/handled`); renderVoice(); }); });
  document.querySelectorAll('[data-vx]').forEach((b) => { if (!b.closest('#vlist')) b.addEventListener('click', async () => { if (!confirm('לבטל את השיחה? היא לא תצא.')) return; await api('DELETE', `/api/voice/${b.dataset.vx}`); toast('השיחה בוטלה'); renderVoice(); }); });
  document.querySelectorAll('[data-vedit]').forEach((b) => (b.onclick = () => editQueuedCall(d.calls.find((v) => v.id === +b.dataset.vedit), renderVoice)));
}
function transcriptCell(v, kind) {
  if (!can('listen_recordings')) return '';
  if (v.transcript) return `<div class="tr-text" style="white-space:pre-wrap">${esc(v.transcript)}</div>`;
  if (v.transcript_status === 'failed') return `<span class="badge pill-off">התמלול נכשל</span> <button class="btn sm" data-retr="${kind}:${v.id}">ניסיון חוזר</button>`;
  if (v.transcript_status === 'pending') return '<span class="badge pill-mid">מתמלל…</span>';
  return '';
}
// האם שמע את כל ההודעה
function listenBadge(v) {
  if (!v.listen_status) return '';
  const L = { full: ['pill-ok', 'שמע הכל'], partial: ['pill-mid', 'שמע חלק'], early: ['pill-off', 'ניתק בהתחלה'] }[v.listen_status];
  if (!L) return '';
  const pct = v.message_seconds && v.listened_seconds != null ? Math.min(100, Math.round((v.listened_seconds / v.message_seconds) * 100)) : null;
  return `<div style="margin-top:3px"><span class="badge ${L[0]}" title="הקשיב כ-${v.listened_seconds || 0} שניות${v.message_seconds ? ' מתוך כ-' + v.message_seconds : ''}">${L[1]}${pct != null && v.listen_status !== 'full' ? ` · ${pct}%` : ''}</span></div>`;
}
function voiceTable(list) {
  const DIG = (v) => (v.digit_pressed ? (v.recording_url || v.local_file || v.transcript ? 'השאיר הודעה' : 'עבר למשרד') : '');
  return `<div class="table-wrap"><table><thead><tr><th>נשלח</th><th>אדם</th><th>סוג</th><th>אופן</th><th>טלפון</th><th>מצב</th><th>הקשה</th><th>תמלול</th><th>הקלטה</th><th></th></tr></thead><tbody>
    ${list.map((v) => `<tr data-s="${esc(v.external_id || '')}" data-src="${v.source_id || ''}" data-tr="${esc(v.trigger || '')}" data-h="${v.handled ? 1 : 0}"><td class="nowrap small">${fdate(v.created_at)}${v.sent_by ? `<div class="muted">${esc(v.sent_by)}</div>` : ''}</td><td><a href="#/case/${v.case_id}">${esc(v.full_name)}</a></td><td class="small">${v.source_id ? `<a href="#" data-fsrc="${v.source_id}" title="להציג רק את המוסד הזה">${esc(v.source_name || '')}</a>` : esc(v.source_name || '')}</td>
      <td class="small"><a href="#" data-ftr="${esc(v.trigger || '')}" title="להציג רק את סוג ההודעה הזה">${esc(TRIGGER[v.trigger] || v.trigger || '')}</a>${v.reminder_no ? ' ' + v.reminder_no : ''}${(() => { try { const n = JSON.parse(v.event_ids || '[]').length; return n > 1 ? `<div class="muted">מאוחדת: ${n} הוראות</div>` : ''; } catch (_) { return ''; } })()}</td>
      <td><span class="ltr">${esc(v.phone)}</span></td>
      <td><span class="badge ${VOICE_CLS[v.status] || ''}">${esc(VOICE_ST[v.status] || v.status)}</span>${listenBadge(v)}${v.error ? `<div class="small" style="color:var(--danger)">${esc(v.error)}</div>` : ''}</td><td class="small">${DIG(v)}</td>
      <td class="small" style="max-width:300px">${transcriptCell(v, 'call')}</td>
      <td>${can('listen_recordings') && (v.recording_url || v.local_file) ? `<audio controls class="vp" preload="none" src="/api/voice/${v.id}/recording" style="height:32px;max-width:200px"></audio>` : ''}</td>
      <td class="nowrap">${(v.status === 'replied' || v.recording_url || v.transcript) && !v.handled ? `<button class="btn sm" data-vh="${v.id}">טופל</button>` : ''}${v.status === 'queued' && can('send_voice') ? `<button class="btn sm danger" data-vx="${v.id}">ביטול</button>` : ''}</td></tr>`).join('')}</tbody></table></div>`;
}


// ---------- הוספה ידנית ----------
function eventFields() {
  return `<div class="grid3">
    <div class="field"><label>סכום (₪)</label><input type="number" name="amount" min="0" step="0.01"></div>
    <div class="field"><label>תאריך</label><input type="date" name="date" value="${todayIso()}"></div>
    <div class="field"><label>סעיף / סיווג תרומה</label><input type="text" name="charge_item" placeholder="למשל: שכר לימוד"></div>
    <div class="field"><label>אמצעי תשלום</label><input type="text" name="payment_method" list="pmList" placeholder="למשל: מזומן"><datalist id="pmList"><option>מזומן</option><option>צ'ק</option><option>אשראי</option><option>הוראת קבע</option><option>העברה בנקאית</option></datalist></div>
    <div class="field"><label>סיבה / הערה</label><input type="text" name="reason" placeholder="למשל: צ'ק חזר"></div>
    <div class="field"><label>אסמכתא (לא חובה)</label><input type="text" name="reference"></div>
  </div>`;
}
async function manualDialog() {
  await Promise.all([loadSources(), loadUsers()]);
  const m = modal(`<h2>הוספת תיק ידנית</h2>
    <p class="small muted">לחיוב שלא הגיע מקובץ Excel – למשל מזומן או צ'ק שחזר. אם המזהה כבר קיים, החיוב יתווסף לתיק הפתוח של אותו אדם.</p>
    <h3>פרטי האדם</h3>
    <div class="grid3">
      <div class="field"><label>שם מלא *</label><input type="text" name="full_name"></div>
      <div class="field"><label>מזהה איש קשר (לא חובה)</label><input type="text" name="external_id" placeholder="ריק = מזהה אוטומטי"></div>
      <div class="field"><label>טלפון</label><input type="text" name="phone1"></div>
      <div class="field"><label>טלפון נוסף</label><input type="text" name="phone2"></div>
      <div class="field"><label>כתובת</label><input type="text" name="address"></div>
      <div class="field"><label>עיר</label><input type="text" name="city"></div>
    </div>
    <h3>סוג העדכון</h3>
    <div class="row" style="margin-bottom:12px">
      <label class="check"><input type="radio" name="update_kind" value="return" checked> החזרת הוראת קבע / חיוב</label>
      <label class="check"><input type="radio" name="update_kind" value="expiry"> פקיעת תוקף אמצעי תשלום</label>
    </div>
    <div id="expf" hidden><div class="grid3">
      <div class="field"><label>סעיף חיוב (על איזו הוראה) *</label><input type="text" name="x_charge_item" placeholder="למשל: תורה הקדושה"></div>
      <div class="field"><label>חודש ושנה של פקיעת התוקף *</label><input type="month" name="x_expiry_month"></div>
      <div class="field"><label>אמצעי תשלום (לא חובה)</label><input type="text" name="x_payment_method" placeholder="למשל: אשראי"></div>
    </div></div>
    <div id="retf"><h3>החיוב</h3>
    <div class="grid2">
      <div class="field"><label>סוג קובץ</label><select name="source_id"><option value="">— ללא —</option>${state.sources.filter((x) => x.active).map((x) => `<option value="${x.id}">${esc(x.name)}</option>`).join('')}</select></div>
      <div class="field"><label>מטפל (ריק = האחראי של הסוג)</label><select name="assignee_id">${userOptions('', { noneLabel: '— אוטומטי —' })}</select></div>
    </div>
    <div id="evf">${eventFields()}</div></div>
    <div class="modal-actions"><button class="btn primary" id="ok">שמירה</button><button class="btn" data-close>ביטול</button></div>`, 'wide');
  m.querySelectorAll('[name=update_kind]').forEach((r) => (r.onchange = () => { const x = m.querySelector('[name=update_kind]:checked').value === 'expiry'; m.querySelector('#expf').hidden = !x; m.querySelector('#retf').hidden = x; }));
  m.querySelector('#ok').onclick = async (ev) => {
    const all = formData(m);
    const isExp = m.querySelector('[name=update_kind]:checked').value === 'expiry';
    const evf = isExp ? { charge_item: all.x_charge_item, expiry_month: all.x_expiry_month, payment_method: all.x_payment_method } : formData(m.querySelector('#evf'));
    const body = { ...all, update_kind: isExp ? 'expiry' : 'return', event: evf };
    if (isExp) delete body.source_id;
    ev.target.disabled = true;
    try { const r = await api('POST', '/api/cases/manual', body); m.remove(); toast(r.created ? 'התיק נוצר' : 'החיוב נוסף לתיק הקיים'); location.hash = '#/case/' + r.case_id; }
    catch (e) { ev.target.disabled = false; toast(e.message, true); }
  };
}


// ---------- אנשים ----------
async function renderPeople() {
  $app.innerHTML = shell('people', `
    <div class="page-head"><div><h1>אנשי קשר</h1><p class="sub">כל אדם עם כל מה שחזר לו – מכל סוגי הקבצים</p></div></div>
    <div class="toolbar"><input type="search" id="pq" class="search" placeholder="חיפוש: שם, מזהה או טלפון" value="${esc(state.pq || '')}"></div>
    <div id="plist"><div class="empty">טוען…</div></div>`);
  bindShell();
  const load = async () => {
    const rows = await api('GET', '/api/people?q=' + encodeURIComponent(state.pq || ''));
    const el = document.getElementById('plist'); if (!el) return;
    el.innerHTML = !rows.length ? '<div class="empty">לא נמצאו אנשי קשר</div>' : `<div class="table-wrap"><table><thead><tr><th>שם</th><th>מזהה</th><th>טלפון</th><th>סוגי קבצים</th><th class="num">תיקים פתוחים</th><th class="num">סכום פתוח</th><th>מטפלים</th><th class="num">הודעות קוליות</th><th>טיפול אחרון</th></tr></thead><tbody>
      ${rows.map((r) => `<tr class="clickable" data-p="${r.id}"><td><strong>${esc(r.full_name || '')}</strong></td><td>${esc(r.external_id)}</td><td><span class="ltr">${esc(r.phone1 || '')}</span></td>
        <td class="small">${esc((r.sources || '').split(',').join(' · '))}</td><td class="num">${r.open_n || 0} / ${r.cases_n}</td><td class="num">${money(r.open_amount)}</td>
        <td class="small">${esc((r.workers || '').split(',').join(' · '))}</td><td class="num">${r.voice_n}</td><td class="small nowrap">${r.last_action ? fdate(r.last_action.slice(0, 10)) : '—'}</td></tr>`).join('')}
      </tbody></table></div><p class="small muted">${rows.length} אנשי קשר${rows.length >= 500 ? ' (מוצגים 500 – צמצמו בחיפוש)' : ''}</p>`;
    el.querySelectorAll('[data-p]').forEach((tr) => tr.addEventListener('click', () => { location.hash = '#/person/' + tr.dataset.p; }));
  };
  let t; document.getElementById('pq').oninput = (e) => { clearTimeout(t); t = setTimeout(() => { state.pq = e.target.value; load(); }, 250); };
  load();
}

async function renderPerson(id) {
  if (can('assign') && !state.users) await loadUsers().catch(() => {});
  const pickSel = (state.personPick || (state.personPick = {}))[id];
  const d = await api('GET', `/api/people/${id}${pickSel && pickSel.length ? '?cases=' + pickSel.join(',') : ''}`);
  const ct = d.contact;
  const open = d.cases.filter((c) => !['resolved', 'unresolvable'].includes(c.status));
  const openAmt = open.reduce((a, c) => a + (c.total_amount || 0), 0);
  const DIG = { 1: 'השאיר הודעה', 2: 'עבר למשרד' };
  $app.innerHTML = shell('people', `
    <div class="page-head"><div><a href="#/people" class="small">→ לכל אנשי הקשר</a><h1>${esc(ct.full_name || '')} ${can('edit_contacts') ? '<button class="btn sm" id="pEdit">עריכת פרטים</button>' : ''} <a class="btn sm" href="#/statement/${ct.id}" title="מכתב מסודר: מה חזר, מה הוסדר ומה נשאר – להדפסה או PDF">📄 דף חשבון</a></h1>
      <p class="sub">מזהה ${esc(ct.external_id)} · ${[ct.phone1, ct.phone2, ct.phone3].filter(Boolean).map((p) => `<span class="ltr">${esc(p)}</span>`).join(' · ') || 'אין טלפון'}${ct.city ? ' · ' + esc(ct.city) : ''}</p></div></div>
    <div class="kpis">
      <div class="kpi"><div class="label">תיקים פתוחים</div><div class="value">${open.length}</div><div class="hint">מתוך ${d.cases.length} תיקים</div></div>
      <div class="kpi"><div class="label">סכום פתוח</div><div class="value">${money(openAmt)}</div><div class="hint">${d.events.length} שורות חיוב</div></div>
      <div class="kpi"><div class="label">הודעות קוליות</div><div class="value">${d.voice.length}</div><div class="hint">${d.voice.filter((v) => ['answered', 'replied'].includes(v.status)).length} נענו</div></div>
      <div class="kpi"><div class="label">טיפול אחרון</div><div class="value" style="font-size:20px">${d.actions[0] ? fdate(d.actions[0].created_at.slice(0, 10)) : '—'}</div><div class="hint">${esc(d.actions[0] ? (d.actions[0].user_name || 'מערכת') : '')}</div></div>
    </div>
    ${d.preview && d.preview.count && can('send_voice') ? `<div class="card" style="border:2px solid var(--primary)">
      <div class="row" style="justify-content:space-between"><h2 style="margin:0">📞 ${open.length > 1 && d.preview.caseIds.length < open.length ? `הודעה קולית רק על ${esc(open.filter((c) => d.preview.caseIds.includes(c.id)).map((c) => c.source_name || 'תיק ' + c.id).join(' + '))}` : 'הודעה קולית אחת על כל מה שפתוח'} (${d.preview.count} הוראות · ${money(d.preview.total)})</h2>
      <button class="btn primary" id="pSend" ${[ct.phone1, ct.phone2, ct.phone3].some(Boolean) ? '' : 'disabled title="אין טלפון"'}>שליחת הודעה קולית עכשיו</button>
      <button class="btn" id="pHear" title="הטלפון שלך יצלצל ותשמע בדיוק מה האדם יקבל">🎧 לשמוע בטלפון שלי</button></div>
      ${open.length > 1 ? `<div class="row vpick" style="margin-top:10px"><span class="small"><b>על מה לדבר:</b></span>${open.map((c) => `<label class="check"><input type="checkbox" data-vpick="${c.id}" ${d.preview.caseIds.includes(c.id) ? 'checked' : ''}> ${esc(c.source_name || 'תיק ' + c.id)} ${c.status === 'in_progress' ? '<span class="small muted">(בטיפול)</span>' : ''}</label>`).join('')}</div>` : ''}
      <p class="small muted" style="margin:10px 0 4px">זה מה שהוא ישמע:</p><div style="background:var(--surface-2);border-radius:8px;padding:12px;white-space:pre-wrap">${esc(d.preview.text)}</div>
      ${d.preview.queued ? '<p class="small" style="color:var(--warn);margin:8px 0 0">כבר יש לו הודעה שממתינה לשליחה.</p>' : ''}</div>` : ''}
    <div class="card"><h2>התיקים שלו – עריכה מהירה (${d.cases.length})</h2><div class="table-wrap"><table><thead><tr><th>סוג קובץ</th><th class="num">סכום</th><th>סטטוס</th><th>מטפל</th><th>מעקב הבא</th><th>פעולות</th></tr></thead><tbody>
      ${d.cases.map((c) => `<tr><td><strong>${esc(c.source_name || '—')}</strong><div class="small muted">${esc(c.charge_items || '')}</div></td><td class="num">${money(c.total_amount)}</td>
        <td>${badge(c.status)}</td>
        <td>${can('assign') && state.users ? `<select class="inline-select" data-pas="${c.id}">${userOptions(c.assigned_user_id)}</select>` : esc(c.assignee || '—')}</td>
        <td class="small nowrap">${c.next_followup_date ? fdate(c.next_followup_date) : '—'}</td>
        <td class="nowrap">${can('change_status') ? `<button class="btn sm" data-pst="${c.id}">שינוי סטטוס</button> <button class="btn sm" data-poc="${c.id}">תיעוד שיחה</button> ` : ''}<a class="btn sm" href="#/case/${c.id}">לתיק המלא</a></td></tr>`).join('')}
    </tbody></table></div></div>
    <div class="card"><h2>פירוט מלא – כל הוראת קבע שחזרה (${d.events.length})</h2><div class="table-wrap"><table><thead><tr><th>תאריך</th><th>סוג קובץ</th><th>סעיף חיוב</th><th class="num">סכום</th><th>סיבה</th><th>מצב</th><th>מטפל</th><th>מעקב הבא</th><th></th></tr></thead><tbody>
      ${d.events.map((e) => { const c = d.cases.find((x) => x.id === e.case_id) || {}; const done = e.status === 'resolved' || ['resolved', 'unresolvable'].includes(c.status);
        return `<tr><td class="small nowrap">${fdate(e.charge_date)}</td><td><strong>${esc(e.source_name || c.source_name || '—')}</strong></td><td>${esc(e.charge_item || '—')}</td><td class="num">${money(e.amount)}</td>
        <td class="small">${esc(e.reason || e.method_status || '')}</td><td>${done ? '<span class="badge st-resolved">טופל</span>' : '<span class="badge st-new">פתוח</span>'}</td>
        <td class="small">${esc(c.assignee || '—')}</td><td class="small nowrap">${c.next_followup_date ? fdate(c.next_followup_date) : '—'}</td><td><a class="btn sm" href="#/case/${e.case_id}">לתיק</a></td></tr>`; }).join('')}
      ${d.events.length ? `<tr><td colspan="3"><strong>סה"כ פתוח</strong></td><td class="num"><strong>${money(d.events.filter((e) => e.status !== 'resolved').reduce((x, e) => x + (e.amount || 0), 0))}</strong></td><td colspan="5"></td></tr>` : ''}
    </tbody></table></div></div>
    <div class="card"><h2>פירוט הודעות קוליות (${d.voice.length})</h2><p class="small muted" style="margin-top:-6px">ההודעות שנשלחו אליו, ובכל שורה – גם מה שהוא השאיר בתגובה (הקלטה ותמלול).</p>${d.voice.length ? `<div class="table-wrap"><table><thead><tr><th>מתי</th><th>סוג</th><th>טלפון</th><th>מצב</th><th>הקשה</th><th>הקלטה</th><th>תמלול</th></tr></thead><tbody>
      ${d.voice.map((v) => `<tr><td class="small nowrap">${fdate(v.created_at)}</td><td class="small">${esc(v.source_name || '')}</td><td><span class="ltr">${esc(v.phone)}</span></td><td><span class="badge ${VOICE_CLS[v.status] || ''}">${esc(VOICE_ST[v.status] || v.status)}</span>${listenBadge(v)}</td>
        <td class="small">${esc(DIG[v.digit_pressed] || '')}</td><td>${v.recording_url || v.local_file ? `<audio controls class="vp" preload="none" src="/api/voice/${v.id}/recording" style="height:32px;max-width:200px"></audio>` : ''}</td><td class="small" style="max-width:320px">${transcriptCell(v, 'call')}</td></tr>`).join('')}</tbody></table></div>` : '<div class="empty">לא נשלחו הודעות</div>'}</div>
    <div class="card"><h2>כל מה שנעשה – מכל המטפלים</h2>${d.actions.length ? `<ul class="timeline">${d.actions.map((a) => `<li class="${ACTION_TYPES[a.type] ? '' : 'sys'}">
      <div class="meta">${fdate(a.created_at)}<br>${esc(a.user_name || 'מערכת')}<div class="kind">${esc(a.source_name || '')}${a.source_name ? ' · ' : ''}${esc(ACTION_TYPES[a.type] || SYS_TYPES[a.type] || a.type)}</div></div>
      <div class="txt">${esc(a.text)}</div></li>`).join('')}</ul>` : '<div class="empty">עדיין לא נעשה כלום</div>'}</div>`);
  bindShell();
  const reloadP = () => renderPerson(id);
  const caseOf = (cid) => ({ ...ct, ...d.cases.find((x) => x.id === +cid), id: +cid });
  document.querySelectorAll('[data-pst]').forEach((b) => (b.onclick = () => statusDialog(caseOf(b.dataset.pst), reloadP)));
  document.querySelectorAll('[data-poc]').forEach((b) => (b.onclick = () => outcomeDialog(caseOf(b.dataset.poc), reloadP)));
  document.querySelectorAll('[data-pas]').forEach((sel) => (sel.onchange = async () => { try { await api('POST', `/api/cases/${sel.dataset.pas}/assign`, { user_id: sel.value || null }); toast('השיוך עודכן'); reloadP(); } catch (err) { toast(err.message, true); } }));
  const pe = document.getElementById('pEdit');
  if (pe) pe.onclick = () => {
    const f = [['full_name', 'שם מלא'], ['phone1', 'טלפון 1'], ['phone2', 'טלפון 2'], ['phone3', 'טלפון 3'], ['email', 'דוא"ל'], ['address', 'כתובת'], ['city', 'עיר']];
    const m = modal(`<h2>עריכת פרטי איש קשר</h2><div class="grid2">${f.map(([k, l]) => `<div class="field"><label>${l}</label><input type="text" name="${k}" value="${esc(ct[k] || '')}"></div>`).join('')}</div>
      <div class="modal-actions"><button class="btn primary" id="ok">שמירה</button><button class="btn" data-close>ביטול</button></div>`, 'wide');
    m.querySelector('#ok').onclick = async () => { try { await api('PUT', `/api/contacts/${ct.id}`, formData(m)); m.remove(); toast('נשמר'); reloadP(); } catch (err) { toast(err.message, true); } };
  };
  const ph2 = document.getElementById('pHear'); if (ph2) ph2.onclick = () => hearOnMyPhone(id);
  document.querySelectorAll('[data-vpick]').forEach((cb) => (cb.onchange = () => {
    const sel = [...document.querySelectorAll('[data-vpick]')].filter((x) => x.checked).map((x) => +x.dataset.vpick);
    if (!sel.length) { cb.checked = true; return toast('צריך לבחור לפחות סוג אחד', true); }
    state.personPick[id] = sel; renderPerson(id);
  }));
  const ps = document.getElementById('pSend');
  if (ps) ps.addEventListener('click', async () => {
    const m = modal(`<h2>שליחת הודעה קולית ל${esc(ct.full_name || '')}</h2><p>הודעה אחת על ${d.preview.count} הוראות.</p>${sendWhenField()}
      <div class="modal-actions"><button class="btn primary" id="ok">אישור ושליחה</button><button class="btn" data-close>ביטול</button></div>`);
    m.querySelector('#ok').onclick = async (ev) => {
      ev.target.disabled = true;
      try {
        const when = sendWhenOf(m);
        const g = when.send_at ? {} : await warmGate({ contact_id: id }); if (!g) { ev.target.disabled = false; return; }
        const r = await api('POST', `/api/people/${id}/voice`, { ...g, ...when, case_ids: d.preview.caseIds }); m.remove();
        sentUndo(r, r.window ? r.window.label : 'ההודעה נשלחה', () => renderPerson(id)); renderPerson(id);
      } catch (e) { ev.target.disabled = false; toast(e.message, true); }
    };
  });
}

// ---------- דוח מסודר להדפסה / שמירה כ-PDF ----------
async function renderReport() {
  await loadSources();
  const f = state.rep || (state.rep = { status: 'open', source: '' });
  const d = await api('GET', '/api/report?' + new URLSearchParams(f));
  const groups = new Map();
  for (const c of d.cases) { const k = c.source_name || 'ללא סוג'; if (!groups.has(k)) groups.set(k, []); groups.get(k).push(c); }
  const sum = (list) => list.reduce((a, c) => a + (caseOpenAmt(c) || 0), 0);
  const byStatus = Object.keys(STATUSES).map((k) => [k, d.cases.filter((c) => c.status === k).length]).filter(([, n]) => n);
  $app.innerHTML = shell('cases', `
    <div class="page-head no-print"><div><h1>דוח מסודר – הדפסה / PDF</h1><p class="sub">בוחרים מה להציג ולוחצים "שמירה כ-PDF". בחלון שנפתח בוחרים ביעד: "שמירה כ-PDF".</p></div>
      <div class="row"><select id="rSt" class="inline-select"><option value="open">רק תיקים פתוחים</option><option value="all" ${f.status === 'all' ? 'selected' : ''}>כל התיקים</option></select>
      <select id="rSrc" class="inline-select"><option value="">כל המוסדות</option>${state.sources.map((x) => `<option value="${x.id}" ${String(x.id) === f.source ? 'selected' : ''}>${esc(x.name)}</option>`).join('')}</select>
      <button class="btn primary" id="rPrint">🖨️ שמירה כ-PDF / הדפסה</button></div></div>
    <div class="report">
      <div class="rep-head rep-head2"><img class="rep-logo" src="/favicon.ico" alt="" onerror="this.remove()"><div><h1>${esc(d.org || state.orgName)} – דוח החזרות הוראות קבע</h1><p>${d.onlyOpen ? 'תיקים פתוחים' : 'כל התיקים'} · הופק ב-${fdate(d.generated_at)}${state.heb ? ' · ' + esc(state.heb.date) : ''}</p></div></div>
      <div class="stat-row"><div class="stat"><div class="v">${d.cases.length}</div><div class="l">תיקים</div></div><div class="stat"><div class="v">${money(d.onlyOpen ? sum(d.cases) : d.cases.reduce((a, c) => a + (c.total_amount || 0), 0))}</div><div class="l">${d.onlyOpen ? 'סכום פתוח לתשלום' : 'סכום כולל (כל התיקים)'}</div></div>
        ${byStatus.map(([k, n]) => `<div class="stat"><div class="v">${n}</div><div class="l">${STATUSES[k]}</div></div>`).join('')}</div>
      ${(d.summary || []).length ? `<h2 class="rep-group">סיכום לפי מוסד – פתוח מול הוסדר</h2>
        <table class="rep-table rep-sum"><thead><tr><th>מוסד</th><th class="num">חזר</th><th class="num">הוסדר</th><th class="num">הוסדר החודש</th><th class="num">עוד פתוח</th></tr></thead><tbody>
        ${d.summary.map((r) => `<tr><td><strong>${esc(r.name)}</strong></td><td class="num">${money(r.total_amt)}<div class="small muted">${r.total_n} הוראות</div></td>
          <td class="num ok-txt">${money(r.done_amt)}<div class="small">${r.done_n} הוראות</div></td><td class="num ok-txt">${money(r.month_amt)}<div class="small">${r.month_n} הוראות</div></td>
          <td class="num"><strong>${money(r.open_amt)}</strong><div class="small muted">${r.open_n} הוראות</div></td></tr>`).join('')}
        ${d.summary.length > 1 ? (() => { const t = (k) => d.summary.reduce((a, r) => a + (r[k] || 0), 0); return `<tr class="rep-sum-total"><td><strong>סה״כ</strong></td><td class="num">${money(t('total_amt'))}</td><td class="num ok-txt">${money(t('done_amt'))}</td><td class="num ok-txt">${money(t('month_amt'))}</td><td class="num"><strong>${money(t('open_amt'))}</strong></td></tr>`; })() : ''}
        </tbody></table>` : ''}
      ${[...groups.entries()].map(([name, list]) => `<h2 class="rep-group">${esc(name)} · ${list.length} תיקים · ${money(sum(list))}</h2>
        <table class="rep-table"><thead><tr><th>שם</th><th>מזהה</th><th>טלפון</th><th>מה חזר (סעיף · סכום · סיבה)</th><th class="num">סה"כ</th><th>סטטוס</th><th>מטפל</th></tr></thead><tbody>
        ${list.map((c) => `<tr><td><strong>${esc(c.full_name || '')}</strong></td><td>${esc(c.external_id || '')}</td><td><span class="ltr">${esc(c.phone1 || '')}</span></td>
          <td class="small">${c.events.map((e) => `${esc(e.charge_item || 'הוראת קבע')} · ${money(e.amount)}${e.reason ? ' · ' + esc(e.reason) : ''}${e.status === 'resolved' ? ' (הוסדר)' : ''}`).join('<br>')}</td>
          <td class="num">${money(caseOpenAmt(c))}${!caseClosed(c) && c.resolved_events ? `<div class="small ok-txt">✓ הוסדר ${money(c.resolved_amount)}</div>` : ''}</td><td>${esc(STATUSES[c.status] || c.status)}</td><td>${esc(c.assignee || '—')}</td></tr>`).join('')}
        </tbody></table>`).join('') || '<div class="empty">אין תיקים</div>'}
    </div>`);
  bindShell();
  document.getElementById('rSt').onchange = (e) => { f.status = e.target.value; renderReport(); };
  document.getElementById('rSrc').onchange = (e) => { f.source = e.target.value; renderReport(); };
  document.getElementById('rPrint').onclick = () => {
    // כותרת תחתונה בכל עמוד: תאריך ההפקה ומספר עמוד
    let st = document.getElementById('printFoot'); if (!st) { st = document.createElement('style'); st.id = 'printFoot'; document.head.appendChild(st); }
    const when = `${new Date().toLocaleDateString('he-IL')}${state.heb ? ' · ' + state.heb.date : ''}`.replace(/"/g, '');
    st.textContent = `@media print { @page { @bottom-right { content: "${(state.orgName || '').replace(/"/g, '')} · הופק ${when}"; font-size: 8.5pt; color: #6b7280; } @bottom-left { content: "עמוד " counter(page) " מתוך " counter(pages); font-size: 8.5pt; color: #6b7280; } } }`;
    window.print();
  };
}

// ---------- 🩺 בדיקת תקינות + גיבוי מחוץ לשרת ----------
async function renderHealth() {
  const [d, sd] = await Promise.all([api('GET', '/api/health'), api('GET', '/api/settings')]);
  const S = sd.settings || {};
  const ST = { ok: ['✓ תקין', 'pill-ok'], warn: ['כדאי לבדוק', 'pill-mid'], bad: ['תקלה', 'pill-off'], off: ['כבוי', ''] };
  const L = d.last;
  const opt = (k, arr, def = '') => `<select name="${k}">${arr.map(([v, t]) => `<option value="${v}" ${String(S[k] ?? def) === v ? 'selected' : ''}>${t}</option>`).join('')}</select>`;
  const hours = Array.from({ length: 24 }, (_, h) => [String(h), `${String(h).padStart(2, '0')}:00`]);
  $app.innerHTML = shell('settings', settingsFrame('health', `
    <div class="card"><div class="row" style="justify-content:space-between"><h2 style="margin:0">🩺 בדיקת תקינות</h2><button class="btn primary" id="hRun">בדיקה עכשיו</button></div>
      <p class="small muted">כל בוקר (בשעת הבוקר שבהגדרות) המערכת בודקת שהכל עובד. אם משהו לא תקין – מגיעה התראה בפעמון ומייל למנהלים.</p>
      ${L ? `<table class="health-t"><tbody>${L.items.map((x) => `<tr><td><b>${esc(x.label)}</b></td><td><span class="badge ${ST[x.state][1]}">${ST[x.state][0]}</span></td><td class="small">${esc(x.msg)}</td></tr>`).join('')}</tbody></table>
        <p class="small muted" style="margin:6px 0 0">נבדק לאחרונה: ${fdate(L.at)}</p>` : '<div class="empty">עוד לא נבדק – לוחצים "בדיקה עכשיו"</div>'}
    </div>
    <form class="card" id="hf"><h2>🩺 הגדרות הבדיקה</h2>
      <p class="small muted">הגיבויים עברו למסך משלהם: <a href="#/settings/backups">🗄️ גיבויים</a>.</p>
      <div class="grid3">
        <div class="field"><label>בדיקה יומית</label>${opt('health_enabled', [['1', 'פעילה'], ['0', 'כבויה']], '1')}</div>
        <div class="field"><label>להזהיר כשנשארות פחות יחידות בימות מ-</label><input name="health_units_min" type="number" min="0" value="${esc(S.health_units_min || '100')}"></div>
      </div>
      <div class="row"><button class="btn primary">שמירה</button></div>
    </form>`));
  bindShell(); bindSetNav();
  document.getElementById('hRun').onclick = async (e) => { e.target.disabled = true; e.target.textContent = 'בודק...'; try { await api('POST', '/api/health/run'); renderHealth(); } catch (err) { toast(err.message, true); e.target.disabled = false; } };
  document.getElementById('hf').onsubmit = async (e) => { e.preventDefault(); const f = e.target; await api('PUT', '/api/settings', { ...formData(f), _labels: { backup_offsite: 'גיבוי מחוץ לשרת', backup_offsite_hour: 'שעת הגיבוי', backup_email: 'מייל לגיבוי', health_enabled: 'בדיקת תקינות יומית', health_units_min: 'מינימום יחידות' } }); toast('נשמר'); };
}
// ---------- 🗄️ גיבויים – מסך פשוט: הכל נשמר לבד, ואפשר להוריד כל גיבוי ----------
async function renderBackups() {
  const d = await api('GET', '/api/backups');
  const fsize = (b) => (b > 1048576 ? (b / 1048576).toFixed(1) + ' MB' : Math.max(1, Math.round(b / 1024)) + ' KB');
  const when = (iso) => { const x = new Date(iso); return `${fdate(iso.slice(0, 10))} · ${x.toLocaleTimeString('he-IL', { hour: '2-digit', minute: '2-digit' })}`; };
  const last = d.files[0];
  const fresh = last && Date.now() - new Date(last.at).getTime() < 36 * 3600e3;
  const on = d.mode !== 'off';
  const F = { monthly: 'פעם בחודש (בתחילת החודש)', weekly: 'פעם בשבוע', daily: 'כל לילה' };
  $app.innerHTML = shell('settings', settingsFrame('backups', `
    <div class="card bk-hero ${fresh ? 'ok' : 'warn'}">
      <div class="bk-big">${fresh ? '✅' : '⚠️'}</div>
      <div><h2 style="margin:0">${fresh ? 'המערכת מגובה' : 'אין גיבוי מהיממה האחרונה'}</h2>
        <p class="muted" style="margin:4px 0 0">${last ? `הגיבוי האחרון: <b>${when(last.at)}</b>` : 'עוד אין גיבויים'} · כל לילה נשמר גיבוי לבד, ונשמרים ${d.keep} הלילות האחרונים. אין צורך לעשות כלום.</p></div>
      <div class="row bk-act"><button class="btn primary" id="bkNow">💾 גיבוי עכשיו</button></div>
    </div>
    <div class="card"><h2>📧 עותק במייל ליתר ביטחון</h2>
      <p class="small muted">חוץ מהגיבוי שבמערכת, אפשר לקבל עותק מלא של המערכת למייל – כך שגם אם יקרה משהו לשרת, שום דבר לא ילך לאיבוד.</p>
      <div class="bk-choice">
        <label class="bk-opt"><input type="radio" name="bkm" value="email" ${on ? 'checked' : ''}><span><b>📧 לשלוח לי עותק במייל</b><small>${d.email ? `אל ${esc(d.email)}` : 'למייל של המנהל'}</small></span></label>
        <label class="bk-opt"><input type="radio" name="bkm" value="off" ${on ? '' : 'checked'}><span><b>🚫 בלי עותק במייל</b><small>רק הגיבוי שבמערכת</small></span></label>
      </div>
      ${on ? `<div class="field" style="max-width:320px"><label>כל כמה זמן?</label><select id="bkFreq">${Object.entries(F).map(([k, l]) => `<option value="${k}" ${d.freq === k ? 'selected' : ''}>${l}</option>`).join('')}</select></div>` : ''}
      ${on && !d.gas ? '<div class="notice warn small">כדי לשלוח במייל צריך חיבור Gmail (✉️ ניהול מיילים).</div>' : ''}
      ${on ? `<div class="row"><button type="button" class="btn" id="bkMail">📧 לשלוח לי עותק עכשיו</button><span class="small">${d.offsite.last ? `✓ נשלח לאחרונה: <b>${fdate(d.offsite.last)}</b>` : 'עוד לא נשלח עותק במייל.'}${d.offsite.error ? ` <span class="overdue">· הפעם האחרונה לא הצליחה: ${esc(d.offsite.error)}</span>` : ''}</span></div>` : ''}
    </div>
    <div class="card"><h2>🗂️ הגיבויים השמורים</h2>
      <p class="small muted">כל שורה – העתק מלא של כל המערכת. לשחזור – פונים לתמיכה הטכנית עם התאריך הרצוי.</p>
      ${d.files.length ? `<div class="table-wrap"><table><thead><tr><th>מתי</th><th>סוג</th><th>גודל</th><th></th></tr></thead><tbody>
        ${d.files.map((f) => `<tr><td>${when(f.at)}</td><td>${f.kind === 'auto' ? '<span class="badge pill-ok">אוטומטי – לילי</span>' : '<span class="badge pill-mid">ידני</span>'}</td><td class="small">${fsize(f.size)}</td><td><a class="btn sm" href="/api/backups/file/${encodeURIComponent(f.name)}">⬇ הורדה למחשב</a></td></tr>`).join('')}
      </tbody></table></div>` : '<div class="empty">עוד אין גיבויים – לוחצים "גיבוי עכשיו"</div>'}
    </div>`));
  bindShell(); bindSetNav();
  const save = async (o, label) => { try { await api('PUT', '/api/settings', { ...o, _labels: label }); toast('נשמר ✓'); renderBackups(); } catch (err) { toast(err.message, true); } };
  document.getElementById('bkNow').onclick = async (e) => { e.target.disabled = true; e.target.textContent = 'מגבה...'; try { await api('POST', '/api/backups/now'); toast('הגיבוי נשמר ✓'); renderBackups(); } catch (err) { toast(err.message, true); e.target.disabled = false; } };
  document.querySelectorAll('[name=bkm]').forEach((r) => (r.onchange = () => save({ backup_offsite: r.value }, { backup_offsite: 'עותק גיבוי במייל' })));
  const fq = document.getElementById('bkFreq'); if (fq) fq.onchange = () => save({ backup_offsite_freq: fq.value }, { backup_offsite_freq: 'תדירות עותק הגיבוי במייל' });
  const bm = document.getElementById('bkMail'); if (bm) bm.onclick = async () => { bm.disabled = true; bm.textContent = 'שולח...'; try { const r = await api('POST', '/api/backup/offsite'); toast(`העותק נשלח למייל ✓ (${r.size})`); renderBackups(); } catch (err) { toast(err.message, true); bm.disabled = false; bm.textContent = '📧 לשלוח לי עותק עכשיו'; } };
}
// ---------- 📜 יומן שינויים: מי שינה מה ומתי ----------
async function renderAudit() {
  const f = state.auditF || (state.auditF = { user: '', area: '', from: '', to: '', q: '' });
  const d = await api('GET', '/api/audit?' + new URLSearchParams(Object.fromEntries(Object.entries(f).filter(([, v]) => v))));
  const AREA_IC = { 'תיק': '🗂️', 'איש קשר': '👤', 'הודעות קוליות': '🎙️', 'הגדרות': '⚙️', 'משתמשים': '👥', 'ייבוא': '📥', 'מיילים': '✉️', 'ימות המשיח': '📞', 'אוטומציות': '🤖', 'כניסה': '🔑', 'מערכת': '🩺' };
  const link = (r) => { const [k, id] = String(r.ref || '').split(':'); return k === 'case' ? `#/case/${id}` : k === 'contact' ? `#/person/${id}` : ''; };
  const who = [['', `רק ${d.owner.full_name || 'המנהל הראשי'} (המנהל הראשי)`], ['admins', 'כל המנהלים'], ...d.users.filter((u) => u.active && u.id !== d.owner.id).map((u) => [String(u.id), `רק ${u.full_name}`]), ['off', 'כבוי – בלי התראות']];
  $app.innerHTML = shell('settings', settingsFrame('audit', `
    <div class="card"><h2>🔔 התראה בפעמון על עדכונים של עובדים</h2>
      <p class="small muted">כל פעם שעובד כותב הערה, מתעד שיחה, משנה סטטוס, מעביר תיק או שולח הודעה – מופיעה שורה ברשימת ההתראות של הפעמון 🔔 (בלחיצה – עוברים לתיק).</p>
      <div class="row"><label class="small" style="margin:0">מי מקבל</label><select id="wuTo" class="inline-select">${who.map(([v, t]) => `<option value="${v}" ${d.updatesTo === v ? 'selected' : ''}>${esc(t)}</option>`).join('')}</select></div>
    </div>
    <div class="card"><h2>📜 יומן שינויים</h2>
      <p class="small muted">כל פעולה שמשנה משהו באתר נרשמת כאן: מי, מה ומתי – בתיקים, אנשי קשר, הגדרות, משתמשים, ייבוא ושליחות. נשמר ${esc(d.keepDays)} ימים אחורה.</p>
      <div class="row au-filters">
        <input type="search" id="auQ" placeholder="חיפוש (שם, פעולה, הערה...)" value="${esc(f.q)}" style="max-width:260px">
        <select id="auU" class="inline-select"><option value="">כל המשתמשים</option>${d.users.map((u) => `<option value="${u.id}" ${String(f.user) === String(u.id) ? 'selected' : ''}>${esc(u.full_name)}</option>`).join('')}</select>
        <select id="auA" class="inline-select"><option value="">כל התחומים</option>${d.areas.map((a) => `<option ${f.area === a ? 'selected' : ''}>${esc(a)}</option>`).join('')}</select>
        <label class="small" style="margin:0">מתאריך</label><input type="date" id="auF" value="${esc(f.from)}" style="width:auto"><label class="small" style="margin:0">עד</label><input type="date" id="auT" value="${esc(f.to)}" style="width:auto">
      </div>
      <div class="table-wrap"><table class="au-t"><thead><tr><th>מתי</th><th>מי</th><th>תחום</th><th>מה</th><th>פרטים</th></tr></thead><tbody>
        ${d.rows.map((r) => { const h = link(r); return `<tr ${h ? `class="au-link" data-href="${h}"` : ''}><td class="nowrap small">${fdate(r.created_at)}</td><td class="nowrap"><b>${esc(r.user_name || 'מערכת')}</b></td><td class="nowrap">${AREA_IC[r.area] || '•'} ${esc(r.area)}</td><td>${esc(r.action)}</td><td class="small au-d">${esc(r.detail || '').replace(/ \| /g, '<br>')}</td></tr>`; }).join('') || '<tr><td colspan="5" class="empty">עוד אין שינויים ביומן (היומן מתחיל לרשום מעכשיו)</td></tr>'}
      </tbody></table></div>
      ${d.rows.length >= 300 ? '<p class="small muted">מוצגים 300 האחרונים – אפשר לצמצם בחיפוש ובתאריכים.</p>' : ''}
    </div>`));
  bindShell(); bindSetNav();
  document.getElementById('wuTo').onchange = async (e) => { await api('PUT', '/api/settings', { worker_updates_to: e.target.value, _labels: { worker_updates_to: 'התראה בפעמון על עדכוני עובדים' } }); toast('נשמר'); };
  const set = (id, k) => { document.getElementById(id).onchange = () => { f[k] = document.getElementById(id).value; renderAudit(); }; };
  set('auU', 'user'); set('auA', 'area'); set('auF', 'from'); set('auT', 'to');
  let qt; document.getElementById('auQ').oninput = (e) => { clearTimeout(qt); qt = setTimeout(() => { f.q = e.target.value.trim(); renderAudit().then(() => { const q = document.getElementById('auQ'); q.focus(); q.setSelectionRange(q.value.length, q.value.length); }); }, 500); };
  document.querySelectorAll('.au-link').forEach((tr) => (tr.onclick = () => { location.hash = tr.dataset.href; }));
}
// ---------- מחולל דוחות: בוחרים סוג, תקופה ומסננים – PDF להדפסה או Excel ----------
const REP_TYPES = [['progress', '📈 התקדמות לפי תיקים'], ['period', '💰 גבייה לתקופה'], ['workers', '👷 לפי עובד'], ['monthly', '📅 השוואה חודשית']];
const STATE_HE = { done: ['הושלם לגמרי', 's-ok'], partial: ['הוסדר חלקית', 's-part'], open: ['לא הוסדר', 's-open'], closed: ['נסגר ללא תשלום', 's-closed'] };
function printWithFooter() {
  let st = document.getElementById('printFoot'); if (!st) { st = document.createElement('style'); st.id = 'printFoot'; document.head.appendChild(st); }
  const when = `${new Date().toLocaleDateString('he-IL')}${state.heb ? ' · ' + state.heb.date : ''}`.replace(/"/g, '');
  st.textContent = `@media print { @page { @bottom-right { content: "${(state.orgName || '').replace(/"/g, '')} · הופק ${when}"; font-size: 8.5pt; color: #6b7280; } @bottom-left { content: "עמוד " counter(page) " מתוך " counter(pages); font-size: 8.5pt; color: #6b7280; } } }`;
  window.print();
}
const repHead = (title, sub) => `<div class="rep-head rep-head2"><img class="rep-logo" src="/favicon.ico" alt="" onerror="this.remove()"><div><h1>${esc(state.orgName || '')} – ${esc(title)}</h1><p>${sub}${state.heb ? ' · ' + esc(state.heb.date) : ''}</p></div></div>`;
const kpiBox = (v, l, cls = '') => `<div class="stat ${cls}"><div class="v">${v}</div><div class="l">${l}</div></div>`;
const pbarHtml = (pct) => `<span class="pbar rep-pbar"><i style="width:${Math.max(0, Math.min(100, pct))}%"></i></span> ${pct}%`;
async function renderReports() {
  await Promise.all([loadSources(), loadUsers()]);
  const f = state.reps || (state.reps = { type: 'progress', source: '', worker: '', state: '', from: '', to: '', month: '' });
  const q = new URLSearchParams(Object.fromEntries(Object.entries(f).filter(([k, v]) => k !== 'type' && v)));
  const d = await api('GET', `/api/reports/${f.type}?` + q);
  const range = (a, b) => (a || b ? `${a ? fdate(a) : 'מההתחלה'} – ${b ? fdate(b) : 'היום'}` : 'כל התקופה');
  const srcName = f.source ? ((state.sources.find((x) => String(x.id) === f.source) || {}).name || '') : 'כל המוסדות';
  let body = '';
  if (f.type === 'progress') {
    const k = d.kpi;
    const byPerson = (f.layout || 'person') === 'person', showNotes = f.notes !== '0';
    const notesRow = (r, cols) => (showNotes && r.notes && r.notes.length ? `<tr class="rep-notes"><td colspan="${cols}">${r.notes.map((n) => `<div>📝 <b>${fdate(n.at)}${n.who ? ' · ' + esc(n.who) : ''}:</b> ${esc(n.text).replace(/\n/g, ' · ')}</div>`).join('')}</td></tr>` : '');
    const stBadge = (st) => `<span class="rep-st ${STATE_HE[st][1]}">${STATE_HE[st][0]}</span>`;
    const head = `${repHead('דוח התקדמות לפי תיקים', `${esc(srcName)} · תיקים שנפתחו: ${range(f.from, f.to)} · הופק ${fdate(d.generated_at)}`)}
      <div class="stat-row">${kpiBox(k.cases, 'תיקים')}${kpiBox(k.done, 'הושלמו לגמרי', 'st-ok')}${kpiBox(k.partial, 'הוסדרו חלקית', 'st-part')}${kpiBox(k.open, 'לא הוסדרו', 'st-open')}
        ${kpiBox(money(k.done_amt), `הוסדר מתוך ${money(k.total)}`, 'st-ok')}${kpiBox(money(k.open_amt), 'עוד פתוח', 'st-open')}${kpiBox(k.pct + '%', 'מהסכום הוסדר')}</div>`;
    if (byPerson) {
      // כל אדם פעם אחת (לפי א׳–ב׳), ומתחתיו שורה לכל סוג
      const people = [], idx = new Map();
      for (const r of d.rows) { let p = idx.get(r.contact_id); if (!p) { p = { name: r.full_name || '', rows: [] }; idx.set(r.contact_id, p); people.push(p); } p.rows.push(r); }
      people.sort((a, b2) => a.name.localeCompare(b2.name, 'he'));
      const tot = (p, key) => p.rows.reduce((a2, r) => a2 + (r[key] || 0), 0);
      body = `${head}
        <table class="rep-table rep-person"><thead><tr><th>שם</th><th>מזהה</th><th>טלפון</th><th>מוסד</th><th>מצב</th><th class="num">חזר</th><th class="num">הוסדר</th><th class="num">נשאר</th><th>התקדמות</th><th>מה נשאר / הוסדר ב</th><th>מטפל</th></tr></thead>
        ${people.map((p) => { const span = p.rows.reduce((a2, r) => a2 + 1 + (showNotes && r.notes && r.notes.length ? 1 : 0), 0); return `<tbody class="rp-person">${p.rows.map((r, i) => `<tr>
            ${i === 0 ? `<td rowspan="${span}" class="rp-name"><strong>${esc(p.name)}</strong>${p.rows.length > 1 ? `<div class="small muted">${p.rows.length} סוגים · נשאר ${money(tot(p, 'open_amt'))}</div>` : ''}</td><td rowspan="${span}">${esc(r.external_id || '')}</td><td rowspan="${span}" class="nowrap"><span class="ltr">${esc(r.phone1 || '')}</span></td>` : ''}
            <td>${esc(r.source_name || '')}</td><td>${stBadge(r.state)}</td>
            <td class="num">${money(r.total)}<div class="small muted">${r.n} הוראות</div></td><td class="num ok-txt">${money(r.done_amt)}</td><td class="num">${r.open_amt ? `<strong>${money(r.open_amt)}</strong>` : '—'}</td>
            <td class="nowrap">${pbarHtml(r.pct)}</td><td class="small">${r.state === 'done' ? (r.done_at ? fdate(String(r.done_at).slice(0, 10)) : '') : esc(r.open_items || '')}</td><td>${esc(r.worker || '—')}</td></tr>${notesRow(r, 8)}`).join('')}</tbody>`; }).join('') || '<tbody><tr><td colspan="11" class="muted">אין תיקים לפי הסינון</td></tr></tbody>'}</table>`;
    } else {
      const groups = ['done', 'partial', 'open', 'closed'].map((st) => [st, d.rows.filter((r) => r.state === st).sort((x, y) => String(x.full_name).localeCompare(String(y.full_name), 'he'))]).filter(([, l]) => l.length);
      body = `${head}
      ${groups.map(([st, list]) => `<h2 class="rep-grp rg-${st}">${STATE_HE[st][0]} · ${list.length} תיקים · ${st === 'done' ? money(list.reduce((a, r) => a + r.done_amt, 0)) : `נשאר ${money(list.reduce((a, r) => a + r.open_amt, 0))}`}</h2>
        <table class="rep-table"><thead><tr><th>שם</th><th>מזהה</th><th>טלפון</th><th>מוסד</th><th class="num">חזר</th><th class="num">הוסדר</th><th class="num">נשאר</th><th>התקדמות</th><th>${st === 'done' ? 'הוסדר ב' : 'מה נשאר'}</th><th>מטפל</th></tr></thead><tbody>
        ${list.map((r) => `<tr><td><strong>${esc(r.full_name || '')}</strong></td><td>${esc(r.external_id || '')}</td><td class="nowrap"><span class="ltr">${esc(r.phone1 || '')}</span></td><td>${esc(r.source_name || '')}</td>
          <td class="num">${money(r.total)}<div class="small muted">${r.n} הוראות</div></td><td class="num ok-txt">${money(r.done_amt)}</td><td class="num">${r.open_amt ? `<strong>${money(r.open_amt)}</strong>` : '—'}</td>
          <td class="nowrap">${pbarHtml(r.pct)}</td><td class="small">${st === 'done' ? (r.done_at ? fdate(String(r.done_at).slice(0, 10)) : '') : esc(r.open_items || '')}</td><td>${esc(r.worker || '—')}</td></tr>${notesRow(r, 10)}`).join('')}</tbody></table>`).join('') || '<div class="empty">אין תיקים לפי הסינון</div>'}`;
    }
  } else if (f.type === 'period') {
    const k = d.kpi, max = Math.max(1, ...d.days.map((x) => x.amt));
    body = `${repHead('דוח גבייה לתקופה', `${esc(srcName)} · מה הוסדר בין ${fdate(d.from)} ל-${fdate(d.to)} · הופק ${fdate(d.generated_at)}`)}
      <div class="stat-row">${kpiBox(money(k.amt), 'הוסדר בתקופה', 'st-ok')}${kpiBox(k.n, 'הוראות שהוסדרו')}${kpiBox(k.cases, 'אנשים / תיקים ששילמו')}${kpiBox(k.closed, 'תיקים שנסגרו לגמרי')}</div>
      ${d.days.length ? `<h2 class="rep-grp">לפי ימים</h2><div class="day-chart">${d.days.map((x) => `<div class="dc" title="${fdate(x.k)}: ${money(x.amt)} (${x.n})"><div class="dcb" style="height:${Math.round((x.amt / max) * 100)}%"></div><span>${x.k.slice(8, 10)}/${x.k.slice(5, 7)}</span></div>`).join('')}</div>` : ''}
      <div class="rep-2col"><div><h2 class="rep-grp">לפי מוסד</h2><table class="rep-table"><thead><tr><th>מוסד</th><th class="num">הוסדר</th><th class="num">הוראות</th></tr></thead><tbody>${d.bySource.map((x) => `<tr><td>${esc(x.k)}</td><td class="num ok-txt">${money(x.amt)}</td><td class="num">${x.n}</td></tr>`).join('') || '<tr><td colspan="3" class="muted">אין</td></tr>'}</tbody></table></div>
        <div><h2 class="rep-grp">לפי עובד</h2><table class="rep-table"><thead><tr><th>עובד</th><th class="num">הוסדר</th><th class="num">הוראות</th></tr></thead><tbody>${d.byWorker.map((x) => `<tr><td>${esc(x.k)}</td><td class="num ok-txt">${money(x.amt)}</td><td class="num">${x.n}</td></tr>`).join('') || '<tr><td colspan="3" class="muted">אין</td></tr>'}</tbody></table></div></div>
      <h2 class="rep-grp">פירוט ההסדרות</h2><table class="rep-table"><thead><tr><th>תאריך</th><th>שם</th><th>מוסד</th><th>סעיף</th><th class="num">סכום</th><th>מטפל</th></tr></thead><tbody>
        ${d.list.map((x) => `<tr><td class="nowrap">${fdate(x.day)}</td><td><strong>${esc(x.full_name || '')}</strong></td><td>${esc(x.source_name || '')}</td><td>${esc(x.item)}</td><td class="num ok-txt">${money(x.amount)}</td><td>${esc(x.worker || '—')}</td></tr>`).join('') || '<tr><td colspan="6" class="muted">לא הוסדר כלום בתקופה הזו</td></tr>'}</tbody></table>`;
  } else if (f.type === 'workers') {
    body = `${repHead('דוח לפי עובד', `${esc(srcName)} · ${range(f.from, f.to)} · הופק ${fdate(d.generated_at)}`)}
      <table class="rep-table"><thead><tr><th>עובד</th><th class="num">תיקים</th><th class="num">פתוחים</th><th class="num">נסגרו${f.from || f.to ? ' בתקופה' : ''}</th><th class="num">הוסדר${f.from || f.to ? ' בתקופה' : ''}</th><th>אחוז הסדרה (מסכום התיקים שלו)</th><th class="num">שיחות שתיעד</th><th class="num">באיחור</th></tr></thead><tbody>
      ${d.rows.map((r) => `<tr><td><strong>${esc(r.name)}</strong></td><td class="num">${r.cases}</td><td class="num">${r.open}</td><td class="num">${r.closed}</td><td class="num ok-txt">${money(r.done_amt)}</td><td class="nowrap">${pbarHtml(r.pct)}</td><td class="num">${r.calls}</td><td class="num ${r.late ? 'overdue' : ''}">${r.late}</td></tr>`).join('') || '<tr><td colspan="8" class="muted">אין נתונים</td></tr>'}</tbody></table>`;
  } else {
    const a = d.prev, b = d.cur;
    const ch = (x, y, good = 'up', pts = false) => { if (!x && !y) return '—'; const diff = pts ? y - x : x ? Math.round(((y - x) / x) * 100) : 100; const up = diff > 0; const ok = good === 'up' ? up : !up;
      return diff === 0 ? '<span class="muted">ללא שינוי</span>' : `<span class="${ok ? 'ok-txt' : 'overdue'}">${up ? '▲' : '▼'} ${Math.abs(diff)}${pts ? ' נק׳' : '%'}</span>`; };
    body = `${repHead('השוואה חודשית', `${esc(srcName)} · ${esc(b.label)} מול ${esc(a.label)} · הופק ${fdate(d.generated_at)}`)}
      <table class="rep-table rep-cmp"><thead><tr><th></th><th class="num">${esc(a.label)}</th><th class="num">${esc(b.label)}</th><th class="num">שינוי</th></tr></thead><tbody>
        <tr><td><strong>חזרו (הוראות)</strong></td><td class="num">${a.ret_n} · ${money(a.ret_amt)}</td><td class="num">${b.ret_n} · ${money(b.ret_amt)}</td><td class="num">${ch(a.ret_amt, b.ret_amt, 'down')}</td></tr>
        <tr><td><strong>הוסדרו בחודש</strong></td><td class="num ok-txt">${a.done_n} · ${money(a.done_amt)}</td><td class="num ok-txt">${b.done_n} · ${money(b.done_amt)}</td><td class="num">${ch(a.done_amt, b.done_amt)}</td></tr>
        <tr><td><strong>אחוז הסדרה של חזרות החודש</strong></td><td class="num">${a.pct}%</td><td class="num">${b.pct}%</td><td class="num">${ch(a.pct, b.pct, 'up', true)}</td></tr>
        <tr><td><strong>תיקים חדשים</strong></td><td class="num">${a.opened}</td><td class="num">${b.opened}</td><td class="num">${ch(a.opened, b.opened, 'down')}</td></tr>
        <tr><td><strong>תיקים שנסגרו</strong></td><td class="num">${a.closed}</td><td class="num">${b.closed}</td><td class="num">${ch(a.closed, b.closed)}</td></tr>
      </tbody></table><p class="small muted">▲ ירוק = שיפור, ▼ אדום = הרעה (למשל: יותר חזרות זה אדום, יותר הסדרות זה ירוק).</p>`;
  }
  const opt = (arr, v) => arr.map(([k, l]) => `<option value="${k}" ${String(v) === String(k) ? 'selected' : ''}>${esc(l)}</option>`).join('');
  $app.innerHTML = shell('cases', `
    <div class="page-head no-print"><div><h1>📑 דוחות</h1><p class="sub">בוחרים סוג דוח ומסננים – ומדפיסים / שומרים כ-PDF, או מורידים Excel מלא</p></div></div>
    <div class="card no-print rep-gen">
      <div class="rep-types">${REP_TYPES.map(([k, l]) => `<button type="button" class="btn ${f.type === k ? 'primary' : ''}" data-rt="${k}">${l}</button>`).join('')}</div>
      <div class="row rep-filters">
        <select id="rfSrc" class="inline-select"><option value="">כל המוסדות</option>${opt(state.sources.filter((x) => x.kind !== 'payment_methods').map((x) => [x.id, x.name]), f.source)}</select>
        <select id="rfW" class="inline-select"><option value="">כל העובדים</option>${opt(state.users.filter((u) => u.active).map((u) => [u.id, u.full_name]), f.worker)}</select>
        ${f.type === 'progress' ? `<select id="rfSt" class="inline-select"><option value="">כל המצבים</option>${opt([['done', '✅ הושלם לגמרי'], ['partial', '🔵 הוסדר חלקית'], ['open', '🔴 לא הוסדר']], f.state)}</select>
          <select id="rfLay" class="inline-select" title="איך לסדר את הדוח">${opt([['person', '👤 מסודר לפי אדם (א׳–ב׳)'], ['state', '📊 מחולק לפי מצב']], f.layout || 'person')}</select>
          <select id="rfNotes" class="inline-select" title="הערות ותיעודי שיחה של העובדים">${opt([['1', '📝 עם הערות העובדים'], ['0', 'בלי הערות']], f.notes === '0' ? '0' : '1')}</select>` : ''}
        ${f.type === 'monthly' ? `<label class="small" style="margin:0">חודש</label><input type="month" id="rfM" value="${esc(f.month || todayIso().slice(0, 7))}" style="width:auto">`
          : `<label class="small" style="margin:0">${f.type === 'progress' ? 'תיקים שנפתחו מ' : 'מתאריך'}</label><input type="date" id="rfFrom" value="${esc(f.from)}" style="width:auto"><label class="small" style="margin:0">עד</label><input type="date" id="rfTo" value="${esc(f.to)}" style="width:auto">
          <span class="rep-quick">${[['month', 'החודש'], ['prev', 'חודש שעבר'], ['week', '7 ימים'], ['all', 'הכל']].map(([k, l]) => `<button type="button" class="btn sm" data-rq="${k}">${l}</button>`).join('')}</span>`}
        <span class="spacer"></span>
        <button type="button" class="btn primary" id="rPdf">🖨️ PDF / הדפסה</button>
        <a class="btn" style="background:#217346;color:#fff;border-color:#217346" href="/api/reports/excel?${q}">📊 Excel מלא</a>
      </div>
      <p class="small muted" style="margin:6px 0 0">ב-PDF: בחלון ההדפסה בוחרים "שמירה כ-PDF". ה-Excel כולל לשוניות: סיכום · הושלם לגמרי · הוסדר חלקית · לא הוסדר · כל התיקים · כל ההוראות. דף חשבון לאדם – בכרטיס של כל איש קשר.</p>
    </div>
    <div class="report">${body}</div>`);
  bindShell();
  const go = () => renderReports();
  document.querySelectorAll('[data-rt]').forEach((b) => (b.onclick = () => { f.type = b.dataset.rt; go(); }));
  const bind = (id, k) => { const el = document.getElementById(id); if (el) el.onchange = () => { f[k] = el.value; go(); }; };
  bind('rfSrc', 'source'); bind('rfW', 'worker'); bind('rfSt', 'state'); bind('rfLay', 'layout'); bind('rfNotes', 'notes'); bind('rfFrom', 'from'); bind('rfTo', 'to'); bind('rfM', 'month');
  document.querySelectorAll('[data-rq]').forEach((b) => (b.onclick = () => {
    const t = new Date(), iso = (x) => `${x.getFullYear()}-${String(x.getMonth() + 1).padStart(2, '0')}-${String(x.getDate()).padStart(2, '0')}`;
    if (b.dataset.rq === 'month') { f.from = iso(new Date(t.getFullYear(), t.getMonth(), 1)); f.to = iso(t); }
    else if (b.dataset.rq === 'prev') { f.from = iso(new Date(t.getFullYear(), t.getMonth() - 1, 1)); f.to = iso(new Date(t.getFullYear(), t.getMonth(), 0)); }
    else if (b.dataset.rq === 'week') { f.from = iso(new Date(t.getTime() - 6 * 864e5)); f.to = iso(t); }
    else { f.from = ''; f.to = ''; }
    go();
  }));
  document.getElementById('rPdf').onclick = printWithFooter;
}
// ---------- דף חשבון לאדם (מכתב להדפסה / PDF) ----------
async function renderStatement(id) {
  const d = await api('GET', `/api/statement/${id}`);
  const c = d.contact;
  $app.innerHTML = shell('people', `
    <div class="page-head no-print"><div><a href="#/person/${c.id}" class="small">→ חזרה לכרטיס</a><h1>📄 דף חשבון – ${esc(c.full_name || '')}</h1><p class="sub">מכתב מסודר עם מה שחזר, מה הוסדר ומה נשאר. להדפסה או לשמירה כ-PDF ושליחה.</p></div>
      <button class="btn primary" id="stPrint">🖨️ PDF / הדפסה</button></div>
    <div class="report statement">
      ${repHead('דף חשבון', `הופק ${fdate(d.generated_at)}`)}
      <p class="st-to">לכבוד<br><strong>${esc(c.full_name || '')}</strong>${c.address || c.city ? `<br>${esc([c.address, c.city].filter(Boolean).join(', '))}` : ''}</p>
      <p>שלום וברכה,<br>להלן מצב הוראות הקבע שלך אצלנו:</p>
      <table class="rep-table"><thead><tr><th>מוסד</th><th>סעיף</th><th>תאריך חיוב</th><th class="num">סכום</th><th>מצב</th></tr></thead><tbody>
        ${d.events.map((e) => `<tr><td>${esc(e.source_name || '')}</td><td>${esc(e.item)}</td><td class="nowrap">${fdate(e.charge_date)}</td><td class="num">${money(e.amount)}</td>
          <td>${e.done ? `<span class="ok-txt">✓ הוסדר${e.done_at ? ' ב-' + fdate(String(e.done_at).slice(0, 10)) : ''} – תודה!</span>` : '<strong class="overdue">נשאר לתשלום</strong>'}</td></tr>`).join('') || '<tr><td colspan="5" class="muted">אין חיובים</td></tr>'}
      </tbody></table>
      <div class="st-sum"><div>הוסדר: <span class="ok-txt">${money(d.done)}</span></div><div class="st-open">סה״כ לתשלום: <strong>${money(d.open)}</strong></div></div>
      ${d.open ? `<p>נשמח מאוד אם תסדיר את התשלום או תעדכן אמצעי תשלום בהקדם.${d.office ? ` לכל שאלה: <span class="ltr">${esc(d.office)}</span>.` : ''}</p>` : '<p>כל החיובים הוסדרו – תודה רבה!</p>'}
      <p class="st-sign">בברכה ובתודה,<br><strong>${esc(d.org || state.orgName || '')}</strong></p>
    </div>`);
  bindShell();
  document.getElementById('stPrint').onclick = printWithFooter;
}

// ---------- מסך בקרה ----------
// גרפים במסך הבקרה (מימין לשמאל: החודש הישן בצד ימין)
function drawCtlCharts(c) {
  const el = document.getElementById('ctlCharts'); if (!el) return;
  const cs = getComputedStyle(document.documentElement), P = cs.getPropertyValue('--primary').trim() || '#1d4e89', M = cs.getPropertyValue('--muted').trim() || '#888', B = cs.getPropertyValue('--border').trim() || '#ddd';
  const max = Math.max(5, ...c.months.flatMap((m) => [m.returned, m.resolved]));
  const step = Math.ceil(max / 4 / 5) * 5 || 5, top = step * 4;
  const W = 520, H = 190, T = 14, bw = 24, gap = (W - 50) / c.months.length;
  let svg = `<svg class="ctl-bars" viewBox="0 ${-T} ${W} ${H + 26 + T}" width="100%" role="img" aria-label="חזרות מול הסדרות לפי חודש">`;
  for (let v = 0; v <= top; v += step) { const y = H - (v / top) * H; svg += `<line x1="0" x2="${W - 36}" y1="${y}" y2="${y}" stroke="${B}"/><text x="${W - 30}" y="${y + 4}">${v}</text>`; }
  c.months.forEach((m, i) => {
    const x = W - 50 - (i + 1) * gap + (gap - 2 * bw - 4) / 2, ha = (m.returned / top) * H, hb = (m.resolved / top) * H;
    svg += `<rect x="${x + bw + 4}" y="${H - ha}" width="${bw}" height="${ha}" rx="3" fill="${M}" opacity=".4"><title>${m.label}: חזרו ${m.returned} (₪${m.returnedAmt.toLocaleString('he-IL')})</title></rect>`
      + `<rect x="${x}" y="${H - hb}" width="${bw}" height="${hb}" rx="3" fill="${P}"><title>${m.label}: הוסדרו ${m.resolved} (₪${m.resolvedAmt.toLocaleString('he-IL')})</title></rect>`
      + `<text x="${x + bw + 2}" y="${H + 18}" text-anchor="middle">${m.label}</text>`;
  });
  svg += '</svg>';
  const hb = (rows) => rows.length ? rows.map((r) => `<div class="hbar" title="${r.done} מתוך ${r.total} תיקים הוסדרו"><span>${esc(r.label)}</span><div class="track"><div class="fill" style="width:${r.pct}%"></div></div><b>${r.pct}%</b></div>`).join('') : '<div class="small muted">אין נתונים</div>';
  el.innerHTML = `<div class="chartbox"><b>חזרות מול הסדרות (מספר הוראות)</b>${svg}<div class="legend"><span><i style="background:${M};opacity:.4"></i>חזרו</span><span><i style="background:${P}"></i>הוסדרו</span></div></div>
    <div class="chartbox"><b>אחוז תיקים שהוסדרו – לפי מוסד</b>${hb(c.perSource)}<b style="display:block;margin-top:12px">לפי עובד</b>${hb(c.perWorker)}</div>`;
}
async function renderControl() {
  await Promise.all([loadSources(), loadUsers()]);
  const f = state.ctl || (state.ctl = { source: '', worker: '', from: '', to: '', status: '', q: '', tab: 'multiPeople' });
  const d = await api('GET', '/api/control?' + new URLSearchParams({ source: f.source, worker: f.worker, from: f.from, to: f.to, status: f.status, q: f.q }));
  const m = d.metrics;
  const K = [
    ['returned', 'הוראות קבע שחזרו', `${m.returned} (${money(m.returned_amount)})`, null],
    ['multiPeople', 'אנשים עם יותר מהוראה אחת', m.multi_people, 'multiPeople'],
    ['unpaid', 'אנשים שעדיין לא הסדירו', m.unpaid_people, null],
    ['manual', 'הודעות ידניות', m.manual_msgs, 'manual'],
    ['auto', 'הודעות אוטומטיות', m.auto_msgs, 'auto'],
    ['due', 'אמורים לקבל תזכורת', m.due_reminders, 'due'],
    ['noMethod', 'ללא אמצעי תשלום', m.no_method, 'noMethod'],
    ['expiring', 'אמצעי תשלום עומד לפוג (60 יום)', m.expiring, 'expiring'],
    ['recordings', 'הקלטות שהתקבלו', m.recordings, 'recordings'],
    ['transcribed', 'תומללו בהצלחה', `${m.transcribed}${m.transcribe_failed ? ` · ${m.transcribe_failed} נכשלו` : ''}`, 'recordings'],
    ['pending', 'ממתינות לטיפול העובדים', m.pending_handling, 'recordings'],
  ];
  const L = d.lists;
  const row = (cells) => `<tr>${cells.map((c) => `<td class="small">${c}</td>`).join('')}</tr>`;
  const tbl = (head, rows) => rows.length ? `<div class="table-wrap"><table><thead><tr>${head.map((h) => `<th>${h}</th>`).join('')}</tr></thead><tbody>${rows.join('')}</tbody></table></div>` : '<div class="empty">אין נתונים</div>';
  const P = (name, id) => (id ? `<a href="#/person/${id}">${esc(name || '')}</a>` : esc(name || ''));
  const views = {
    multiPeople: () => tbl(['אדם', 'טלפון', 'הוראות פתוחות', 'סכום'], L.multiPeople.map((r) => row([P(r.full_name, r.id), `<span class="ltr">${esc(r.phone1 || '')}</span>`, r.n, money(r.amt)]))),
    manual: () => tbl(['מתי', 'אדם', 'מצב', 'נשלח ע"י'], L.manual.map((r) => row([fdate(r.created_at), `<a href="#/case/${r.case_id}">${esc(r.full_name)}</a>`, esc(VOICE_ST[r.status] || r.status), esc(r.sent_by || '')]))),
    auto: () => tbl(['מתי', 'אדם', 'סוג', 'מצב'], L.auto.map((r) => row([fdate(r.created_at), `<a href="#/case/${r.case_id}">${esc(r.full_name)}</a>`, esc(TRIGGER[r.trigger] || r.trigger) + (r.reminder_no ? ' ' + r.reminder_no : ''), esc(VOICE_ST[r.status] || r.status)]))),
    due: () => tbl(['אדם', 'טלפון', 'תזכורת מס\'', 'מחושב מ-'], L.due.map((r) => row([`<a href="#/case/${r.case_id}">${esc(r.full_name)}</a>`, `<span class="ltr">${esc(r.phone1 || '')}</span>`, r.reminder_no, fdate(r.base)]))),
    noMethod: () => tbl(['אדם', 'מזהה', 'טלפון'], L.noMethod.map((r) => row([`<a href="#/case/${r.case_id}">${esc(r.full_name)}</a>`, esc(r.external_id), `<span class="ltr">${esc(r.phone1 || '')}</span>`]))),
    expiring: () => tbl(['אדם', 'תוקף', 'תאריך פקיעה', 'ימים שנותרו'], L.expiring.map((r) => row([`<a href="#/case/${r.case_id}">${esc(r.full_name)}</a>`, esc(r.expiry), fdate(r.expiry_date), r.days_left < 0 ? '<span class="overdue">פג</span>' : r.days_left]))),
    recordings: () => tbl(['מתי', 'אדם', 'תמלול', 'מצב'], [...L.recordings.map((r) => row([fdate(r.created_at), `<a href="#/case/${r.case_id}">${esc(r.full_name)}</a>`, esc(r.transcript || TR_STATUS[r.transcript_status] || ''), r.handled ? 'טופל' : '<span class="overdue">ממתין</span>'])),
      ...L.unknown.map((r) => row([fdate(r.created_at), `<span class="ltr">${esc(r.phone)}</span> (ללא תיק)`, esc(r.transcript || TR_STATUS[r.transcript_status] || ''), r.handled ? 'טופל' : '<span class="overdue">ממתין</span>']))]),
  };
  $app.innerHTML = shell('control', `
    <div class="page-head"><div><h1>מסך בקרה</h1><p class="sub">כל המנגנונים במקום אחד · שליחה: ${d.automation.send_mode === 'unified' ? 'הודעה מאוחדת לאדם' : 'הודעה לכל תיק'} · הודעה חודשית: ${d.automation.monthly_enabled ? 'מופעלת' : 'כבויה'} · התראות תוקף: ${d.automation.expiry_enabled ? 'מופעלות' : 'כבויות'}</p></div>
      ${isAdmin() ? '<div class="row"><button class="btn" data-run="reminders">הרצת תזכורות עכשיו</button><button class="btn" data-run="monthly">הודעה חודשית עכשיו</button><button class="btn" data-run="expiry">התראות תוקף עכשיו</button></div>' : ''}</div>
    <div class="toolbar">
      <input type="search" id="cq" class="search" placeholder="חיפוש: שם, מזהה או טלפון" value="${esc(f.q)}">
      <select id="cs" class="inline-select"><option value="">כל המוסדות</option>${state.sources.map((x) => `<option value="${x.id}" ${String(x.id) === f.source ? 'selected' : ''}>${esc(x.name)}</option>`).join('')}</select>
      <select id="cw" class="inline-select"><option value="">כל העובדים</option>${state.users.filter((u) => u.active).map((u) => `<option value="${u.id}" ${String(u.id) === f.worker ? 'selected' : ''}>${esc(u.full_name)}</option>`).join('')}</select>
      <select id="cst" class="inline-select"><option value="">כל הסטטוסים</option>${Object.entries(STATUSES).map(([k, l]) => `<option value="${k}" ${f.status === k ? 'selected' : ''}>${l}</option>`).join('')}</select>
      <label class="small" style="margin:0">מתאריך</label><input type="date" id="cf" value="${esc(f.from)}" style="width:auto"><label class="small" style="margin:0">עד</label><input type="date" id="ct" value="${esc(f.to)}" style="width:auto">
    </div>
    <div class="kpis" style="grid-template-columns:repeat(auto-fill,minmax(190px,1fr))">${K.map(([k, l, val, tab]) => `<div class="kpi" ${tab ? `data-tab="${tab}"` : ''} style="${tab === f.tab ? 'border-color:var(--primary)' : ''}"><div class="label">${l}</div><div class="value" style="font-size:24px">${val}</div></div>`).join('')}</div>
    <div class="card ctl-charts"><h2>📊 מגמות – 6 חודשים אחרונים</h2><div id="ctlCharts" class="charts-grid"><div class="empty">טוען גרפים…</div></div></div>
    <div class="card"><h2>${(K.find((x) => x[3] === f.tab) || [])[1] || ''}</h2>${(views[f.tab] || views.multiPeople)()}</div>`);
  bindShell();
  api('GET', '/api/control/charts').then(drawCtlCharts).catch(() => { const el = document.getElementById('ctlCharts'); if (el) el.innerHTML = ''; });
  const upd = (k) => (e) => { f[k] = e.target.value; renderControl(); };
  document.getElementById('cs').onchange = upd('source'); document.getElementById('cw').onchange = upd('worker'); document.getElementById('cst').onchange = upd('status');
  document.getElementById('cf').onchange = upd('from'); document.getElementById('ct').onchange = upd('to');
  let t; document.getElementById('cq').oninput = (e) => { clearTimeout(t); t = setTimeout(() => { f.q = e.target.value; renderControl(); }, 400); };
  document.querySelectorAll('[data-tab]').forEach((el) => el.addEventListener('click', () => { f.tab = el.dataset.tab; renderControl(); }));
  document.querySelectorAll('[data-run]').forEach((b) => b.addEventListener('click', async () => {
    b.disabled = true;
    try { const r = await api('POST', '/api/automations/run', { kind: b.dataset.run }); const x = r.result || {}; toast(x.skipped === 'disabled' ? 'המנגנון כבוי בהגדרות' : `נכנסו לשליחה: ${x.queued || 0}${x.due != null ? ` (מתוך ${x.due} שזכאים)` : ''} · ${r.window.label}`); renderControl(); }
    catch (e) { b.disabled = false; toast(e.message, true); }
  }));
}
