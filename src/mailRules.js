// מתי שולחים מייל – כל ההגדרות במקום אחד (הגדרות ← ✉️ מייל ← "מתי לשלוח מייל").
// כאן: (1) בדיקה אם סוג מייל מופעל, (2) מיילים חדשים: לעובדים, למנהל ולאנשים שחזרה להם הוראת קבע.
const { db, getSetting, now, today, heDate } = require('./db');

// סוג מייל → [מפתח הגדרה, ברירת מחדל]
const KINDS = {
  morning: ['mail_morning', '1'], // סיכום בוקר "היום שלך" לעובד
  nudge: ['mail_nudge', '1'], // צהריים: עוד לא דיברת עם...
  urgent: ['mail_urgent', '1'], // מועד מעקב עם שעה שעבר
  stale: ['mail_stale', '1'], // תיקים שלא טופלו X ימים
  new_case: ['mail_new_case', '1'], // תיק חדש הגיע אליך (ייבוא / העברה)
  callback: ['mail_callback', '1'], // אדם ביקש לעבור למשרד / לחזור אליו
  dashboard: ['mail_admin_daily', '1'], // דשבורד יומי למנהל
  weekly: ['mail_weekly', '1'], // סיכום שבועי למנהל
  escalation: ['mail_escalation', '1'], // הסלמה: תיקים באיחור
  worker_alert: ['mail_worker_alert', '1'], // עובד עם הרבה תיקים בלי טיפול
  failures: ['mail_failures', '1'], // תקלות: שיחות שנכשלו, ימות המשיח, ייבוא
  contact_return: ['mail_contact_return', '0'], // מייל לאדם שחזרה לו הוראת קבע
  contact_reminder: ['mail_contact_reminder', '0'], // תזכורת לאדם שלא הסדיר
  contact_expiry: ['mail_contact_expiry', '0'], // לאדם: תוקף אמצעי התשלום מסתיים
};
const mailOn = (kind) => { const k = KINDS[kind]; if (!k) return true; return (getSetting(k[0]) ?? k[1]) === '1'; };
const num = (k, def) => { const n = parseInt(getSetting(k) ?? '', 10); return Number.isFinite(n) ? n : def; };

// נוסחים למיילים לאנשים (ניתנים לעריכה בהגדרות). [שם] [פירוט] [סכום] [מוסד] [טלפון] [תוקף]
const TPL = {
  mail_contact_return_subject: 'עדכון על הוראת קבע – [מוסד]',
  mail_contact_return_body: 'שלום וברכה [שם],\n\nלידיעתך, הוראת הקבע שלך ל[מוסד] לא כובדה והתשלום לא הושלם:\n[פירוט]\nסה"כ: [סכום]\n\nנשמח מאוד שתסדיר את התשלום או תעדכן אמצעי תשלום בהקדם.\nלכל שאלה אפשר להתקשר אלינו: [טלפון]\n\nבברכה ובתודה,\n[מוסד]',
  mail_contact_reminder_subject: 'תזכורת: הוראת קבע שלא הושלמה – [מוסד]',
  mail_contact_reminder_body: 'שלום וברכה [שם],\n\nרצינו להזכיר שעדיין לא הוסדר התשלום של הוראת הקבע:\n[פירוט]\nסה"כ: [סכום]\n\nנשמח שתסדיר בהקדם. לכל שאלה: [טלפון]\n\nבברכה ובתודה,\n[מוסד]',
  mail_contact_expiry_subject: 'תוקף אמצעי התשלום מסתיים – [מוסד]',
  mail_contact_expiry_body: 'שלום וברכה [שם],\n\nלידיעתך, תוקף אמצעי התשלום של הוראת הקבע שלך ל[מוסד] מסתיים ב[תוקף].\nכדי שהתשלום יימשך כסדרו, נשמח שתעדכן אמצעי תשלום חדש בהקדם.\nלכל שאלה: [טלפון]\n\nבברכה ובתודה,\n[מוסד]',
};
const tpl = (k) => getSetting(k) || TPL[k];
const fillMail = (t, v) => String(t || '').replace(/\[שם\]/g, v.name || '').replace(/\[פירוט\]/g, v.detail || '').replace(/\[סכום\]/g, v.amount || '')
  .replace(/\[מוסד\]/g, v.institution || '').replace(/\[טלפון\]/g, v.phone || '').replace(/\[תוקף\]/g, v.expiry || '');
const money = (n) => `${Math.round(n || 0).toLocaleString('he-IL')} ₪`;
const integ = () => require('./integrations');
const admins = () => db.prepare("SELECT id, full_name, email FROM users WHERE role = 'admin' AND active = 1").all();
const siteLink = (hash = '') => { const s = (getSetting('site_url') || '').replace(/\/$/, ''); return s ? `${s}/${hash}` : ''; };
const once = (key, contactId, kind) => {
  if (db.prepare('SELECT 1 FROM auto_sends WHERE key = ?').get(key)) return false;
  db.prepare('INSERT INTO auto_sends (key, contact_id, kind) VALUES (?,?,?)').run(key, contactId || null, kind); return true;
};

// מייל לעובד/מנהל (עם בדיקת סוג)
function toUser(u, kind, subject, body) {
  if (!mailOn(kind) || !u || !u.email) return false;
  integ().queueEmail({ userId: u.id, toEmail: u.email, subject, body: `שלום ${u.full_name},\n\n${body}\n\nבברכה,\n${getSetting('email_from_name') || ''}`, kind });
  return true;
}

// ---------- מיילים לאנשים ----------
function contactVars(contactId, caseIds) {
  const ct = db.prepare('SELECT * FROM contacts WHERE id = ?').get(contactId);
  if (!ct || !ct.email || !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(String(ct.email).trim())) return null;
  const M = require('./messaging');
  const evs = db.prepare(`SELECT e.*, c.source_id case_source FROM return_events e JOIN cases c ON c.id = e.case_id
    WHERE e.contact_id = ? AND e.status = 'open' AND c.status IN ('new','in_progress','waiting') ${caseIds ? `AND e.case_id IN (${caseIds.map(Number).join(',') || 0})` : ''}`).all(contactId);
  if (!evs.length) return null;
  const src = db.prepare('SELECT * FROM sources WHERE id = ?').get(evs[0].case_source);
  const cfg = src ? M.sourceConfig(src) : {};
  const detail = evs.map((e) => `• ${e.charge_item || 'הוראת קבע'}${e.charge_date ? ` (${heDate(e.charge_date)})` : ''} – ${money(e.amount)}${e.reason ? ` – ${String(e.reason).replace(/^\s*\d+\s*[-–:]\s*/, '')}` : ''}`).join('\n');
  return { ct, evs, vars: { name: ct.full_name || '', detail, amount: money(evs.reduce((a, e) => a + (e.amount || 0), 0)), institution: cfg.institution || getSetting('org_name') || '', phone: cfg.office_phone || getSetting('office_phone') || '' } };
}
function queueContact(contactId, kind, subjectKey, bodyKey, caseIds, extra = {}) {
  if (!mailOn(kind)) return false;
  const c = contactVars(contactId, caseIds);
  if (!c) return false;
  const v = { ...c.vars, ...extra };
  integ().queueEmail({ toEmail: String(c.ct.email).trim(), subject: fillMail(tpl(subjectKey), v), body: fillMail(tpl(bodyKey), v), kind, contactId });
  return true;
}
// אחרי ייבוא: מייל לכל אדם עם תיק חדש
function onImport(newCaseIds) {
  if (!mailOn('contact_return') || !newCaseIds || !newCaseIds.length) return 0;
  const byContact = new Map();
  for (const id of newCaseIds) { const c = db.prepare('SELECT contact_id FROM cases WHERE id = ?').get(id); if (c) byContact.set(c.contact_id, [...(byContact.get(c.contact_id) || []), id]); }
  let n = 0;
  for (const [cid, ids] of byContact) if (once(`mail-return-${ids.join('-')}`, cid, 'contact_return') && queueContact(cid, 'contact_return', 'mail_contact_return_subject', 'mail_contact_return_body', ids)) n++;
  return n;
}
// תזכורת לאדם שלא הסדיר: X ימים אחרי המייל הקודם, עד Y תזכורות
function contactReminders() {
  if (!mailOn('contact_reminder')) return 0;
  const days = Math.max(1, num('mail_contact_reminder_days', 7)), max = Math.max(1, num('mail_contact_reminder_max', 2));
  let n = 0;
  const rows = db.prepare(`SELECT DISTINCT c.contact_id FROM cases c JOIN contacts ct ON ct.id = c.contact_id WHERE c.status IN ('new','in_progress') AND ct.email IS NOT NULL AND ct.email <> ''`).all();
  for (const r of rows) {
    const sent = db.prepare("SELECT COUNT(*) n, MAX(created_at) last, SUM(kind = 'contact_reminder') rem FROM email_outbox WHERE contact_id = ? AND kind IN ('contact_return','contact_reminder') AND status <> 'old'").get(r.contact_id);
    if (!sent.n || (sent.rem || 0) >= max) continue; // תזכורת רק אחרי שכבר נשלח מייל ראשון
    if ((Date.now() - new Date(String(sent.last).replace(' ', 'T')).getTime()) / 864e5 < days) continue;
    if (queueContact(r.contact_id, 'contact_reminder', 'mail_contact_reminder_subject', 'mail_contact_reminder_body')) n++;
  }
  return n;
}
// תוקף אמצעי תשלום מסתיים – מייל לאדם (פעם אחת לכל תוקף)
function contactExpiry() {
  if (!mailOn('contact_expiry')) return 0;
  const within = Math.max(1, num('mail_contact_expiry_days', 30));
  let n = 0;
  for (const r of require('./automations').expiringList(within)) {
    if (r.days_left < 0) continue;
    const ct = db.prepare('SELECT email FROM contacts WHERE id = ?').get(r.contact_id);
    if (!ct || !ct.email) continue;
    if (!once(`mail-expiry-${r.contact_id}-${r.expiry_date}`, r.contact_id, 'contact_expiry')) continue;
    const [y, mo] = r.expiry_date.split('-');
    const c = contactVars(r.contact_id, [r.case_id]) || (() => { // גם בלי הוראה פתוחה
      const x = db.prepare('SELECT * FROM contacts WHERE id = ?').get(r.contact_id);
      return { ct: x, vars: { name: x.full_name || '', institution: getSetting('org_name') || '', phone: getSetting('office_phone') || '' } };
    })();
    const v = { ...c.vars, expiry: `${+mo}/${y}` };
    integ().queueEmail({ toEmail: String(c.ct.email).trim(), subject: fillMail(tpl('mail_contact_expiry_subject'), v), body: fillMail(tpl('mail_contact_expiry_body'), v), kind: 'contact_expiry', contactId: r.contact_id });
    n++;
  }
  return n;
}

// ---------- למנהל ----------
// עובד עם הרבה תיקים בלי טיפול (פעם ביום)
function workerAlert() {
  if (!mailOn('worker_alert')) return 0;
  const days = Math.max(1, num('mail_worker_alert_days', 5)), min = Math.max(1, num('mail_worker_alert_min', 5));
  const t = today();
  const rows = db.prepare(`SELECT u.id, u.full_name, c.id case_id, ct.full_name name, ct.phone1,
      julianday('now','localtime') - julianday(COALESCE(c.last_action_at, c.created_at)) idle
    FROM cases c JOIN users u ON u.id = c.assigned_user_id JOIN contacts ct ON ct.id = c.contact_id
    WHERE c.status IN ('new','in_progress') AND u.active = 1 AND julianday('now','localtime') - julianday(COALESCE(c.last_action_at, c.created_at)) >= ?
    ORDER BY u.full_name, idle DESC`).all(days);
  const by = new Map(); for (const r of rows) by.set(r.id, [...(by.get(r.id) || []), r]);
  const bad = [...by.values()].filter((l) => l.length >= min);
  if (!bad.length) return 0;
  const body = `עובדים עם ${min} תיקים או יותר שלא טופלו ${days} ימים ומעלה:\n` + bad.map((l) => `\n${l[0].full_name} – ${l.length} תיקים:\n` +
    l.slice(0, 15).map((r) => `• ${r.name || ''}${r.phone1 ? ' – ' + r.phone1 : ''} – ${Math.floor(r.idle)} ימים בלי טיפול`).join('\n') + (l.length > 15 ? `\n...ועוד ${l.length - 15}` : '')).join('\n') +
    (siteLink() ? `\n\nלמערכת: ${siteLink('#/control')}` : '');
  let n = 0;
  for (const a of admins()) if (once(`mail-walert-${a.id}-${t}`, null, 'worker_alert') && toUser(a, 'worker_alert', `עובדים עם תיקים שלא טופלו (${bad.length})`, body)) n++;
  return n;
}
// תקלות של אתמול (פעם ביום): שיחות שנכשלו, ייבוא עם שגיאות
function failureDigest() {
  if (!mailOn('failures')) return 0;
  const t = today();
  const y = db.prepare("SELECT date('now','localtime','-1 day') d").get().d;
  const failed = db.prepare("SELECT COUNT(*) n FROM voice_calls WHERE status = 'failed' AND substr(updated_at,1,10) = ? AND trigger NOT IN ('login_code','warmup')").get(y).n;
  const imp = db.prepare('SELECT filename, rows_error FROM imports WHERE substr(created_at,1,10) = ? AND rows_error > 0').all(y);
  if (!failed && !imp.length) return 0;
  const body = `תקלות מאתמול (${heDate(y)}):\n` + (failed ? `\n• ${failed} שיחות קוליות נכשלו (במסך "הודעות קוליות" אפשר לראות ולשלוח שוב).` : '') +
    imp.map((i) => `\n• בייבוא "${i.filename}" היו ${i.rows_error} שורות שלא נקלטו.`).join('');
  let n = 0;
  for (const a of admins()) if (once(`mail-fail-${a.id}-${t}`, null, 'failures') && toUser(a, 'failures', 'תקלות במערכת מאתמול', body)) n++;
  return n;
}
// התראה מיידית למנהל (למשל ימות המשיח חסמו)
function alertAdmins(subject, body) { for (const a of admins()) toUser(a, 'failures', subject, body); }

// מתוזמן – פעם בעשר דקות מהמתזמן; כל אחד מהם שולח לכל היותר פעם ביום / פעם אחת לכל דבר
function runAll() {
  const out = {};
  const h = new Date().getHours(), wd = String(getSetting('work_days') || '0,1,2,3,4').split(',').map(Number).includes(new Date().getDay());
  const morning = num('morning_hour', 8);
  if (wd && h >= morning) {
    try { out.workerAlert = workerAlert(); } catch (e) { out.workerAlert = e.message; }
    try { out.failures = failureDigest(); } catch (e) { out.failures = e.message; }
    try { out.reminders = contactReminders(); } catch (e) { out.reminders = e.message; }
    try { out.expiry = contactExpiry(); } catch (e) { out.expiry = e.message; }
  }
  return out;
}

module.exports = { KINDS, TPL, mailOn, toUser, onImport, contactReminders, contactExpiry, workerAlert, failureDigest, alertAdmins, runAll, fillMail };
