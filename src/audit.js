// יומן שינויים: מי שינה מה ומתי – כל פעולה שמשנה משהו באתר (תיקים, אנשי קשר, הגדרות, משתמשים, ייבוא, שליחות)
const { db, getSetting, now } = require('./db');

db.exec(`CREATE TABLE IF NOT EXISTS audit_log (
  id INTEGER PRIMARY KEY, user_id INTEGER, area TEXT, action TEXT, detail TEXT, ref TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now','localtime')));
CREATE INDEX IF NOT EXISTS idx_audit_created ON audit_log(created_at);`);

// [שיטה, נתיב, תחום, תיאור, סוג הפניה]
const RULES = [
  ['POST', /^\/cases\/(\d+)\/actions$/, 'תיק', 'תיעד שיחה / הערה', 'case'],
  ['POST', /^\/cases\/(\d+)\/status$/, 'תיק', 'שינה סטטוס', 'case'],
  ['POST', /^\/cases\/(\d+)\/outcome$/, 'תיק', 'תיעד תוצאת שיחה', 'case'],
  ['POST', /^\/cases\/(\d+)\/followup$/, 'תיק', 'קבע מועד מעקב', 'case'],
  ['POST', /^\/cases\/(\d+)\/assign$/, 'תיק', 'העביר למטפל אחר', 'case'],
  ['POST', /^\/cases\/(\d+)\/events$/, 'תיק', 'הוסיף חיוב ידני', 'case'],
  ['POST', /^\/cases\/(\d+)\/auto-call$/, 'הודעות קוליות', 'הפעיל / עצר חיוג אוטומטי', 'case'],
  ['DELETE', /^\/cases\/(\d+)$/, 'תיק', 'מחק תיק', 'case'],
  ['POST', /^\/cases\/bulk-delete$/, 'תיק', 'מחק כמה תיקים'],
  ['POST', /^\/cases\/bulk-assign$/, 'תיק', 'העביר כמה תיקים למטפל'],
  ['POST', /^\/cases\/manual$/, 'תיק', 'הוסיף תיק ידני'],
  ['PUT', /^\/events\/(\d+)$/, 'תיק', 'ערך חיוב', 'event'],
  ['POST', /^\/events\/(\d+)\/status$/, 'תיק', 'שינה מצב של חיוב (הוסדר / פתוח)', 'event'],
  ['POST', /^\/events\/(\d+)\/voice$/, 'הודעות קוליות', 'שלח הודעה קולית על חיוב', 'event'],
  ['DELETE', /^\/events\/(\d+)$/, 'תיק', 'מחק חיוב', 'event'],
  ['PUT', /^\/contacts\/(\d+)$/, 'איש קשר', 'ערך פרטי איש קשר', 'contact'],
  ['POST', /^\/people\/(\d+)\/voice$/, 'הודעות קוליות', 'שלח הודעה קולית', 'contact'],
  ['POST', /^\/people\/(\d+)\/voice\/self$/, 'הודעות קוליות', 'השמיע לעצמו בטלפון', 'contact'],
  ['POST', /^\/voice\/(import\/\d+|cases|bulk)$/, 'הודעות קוליות', 'שלח הודעות קוליות לכמה אנשים'],
  ['POST', /^\/voice\/(unknown\/)?\d+\/handled$/, 'הודעות קוליות', 'סימן הודעה שהשאירו כמטופלת'],
  ['DELETE', /^\/voice\/\d+$/, 'הודעות קוליות', 'מחק / ביטל הודעה קולית'],
  ['POST', /^\/voice\/\w+\/\d+\/retranscribe$/, 'הודעות קוליות', 'תמלול מחדש'],
  ['POST', /^\/voice\/transcribe-all$/, 'הודעות קוליות', 'תמלול כל ההקלטות'],
  ['POST', /^\/voice-texts\/call$/, 'הודעות קוליות', 'שיחת בדיקה לנוסח'],
  ['PUT', /^\/voice-texts\/extras$/, 'הגדרות', 'ערך תוספות להודעות הקוליות'],
  ['POST', /^\/sources$/, 'הגדרות', 'הוסיף מוסד / סוג קובץ'],
  ['PUT', /^\/sources\/\d+$/, 'הגדרות', 'ערך מוסד / סוג קובץ'],
  ['PUT', /^\/sources\/\d+\/texts$/, 'הגדרות', 'ערך נוסחי הודעה של מוסד'],
  ['POST', /^\/sources\/\d+\/active$/, 'הגדרות', 'הפעיל / השבית מוסד'],
  ['POST', /^\/yemot\/(setup|warmup|voice-samples|test-call)$/, 'ימות המשיח', 'פעולה בימות המשיח'],
  ['POST', /^\/automations?\/(run|digest)$/, 'אוטומציות', 'הריץ אוטומציות ידנית'],
  ['DELETE', /^\/outbox\/\d+$/, 'מיילים', 'מחק מייל מהתור'],
  ['DELETE', /^\/calls\/\d+$/, 'הודעות קוליות', 'ביטל שיחה מהתור'],
  ['POST', /^\/users$/, 'משתמשים', 'הוסיף משתמש'],
  ['PUT', /^\/users\/\d+$/, 'משתמשים', 'ערך משתמש / הרשאות'],
  ['POST', /^\/users\/\d+\/remove$/, 'משתמשים', 'הסיר משתמש'],
  ['POST', /^\/users\/\d+\/transfer$/, 'משתמשים', 'העביר את התיקים של משתמש'],
  ['POST', /^\/import\/commit$/, 'ייבוא', 'ייבא קובץ'],
  ['PUT', /^\/settings$/, 'הגדרות', 'שינה הגדרות'],
  ['POST', /^\/settings\/test-email$/, 'מיילים', 'שלח מייל בדיקה'],
  ['POST', /^\/settings\/favicon$/, 'הגדרות', 'החליף סמל'],
  ['POST', /^\/settings\/disable-email$/, 'מיילים', 'כיבה שליחת מיילים'],
  ['POST', /^\/me\/password$/, 'כניסה', 'שינה סיסמה'],
  ['POST', /^\/health\/run$/, 'מערכת', 'הריץ בדיקת תקינות'],
  ['POST', /^\/backup\/offsite$/, 'מערכת', 'שלח גיבוי מחוץ לשרת'],
];
// בקשות שלא משנות כלום (תצוגות, בדיקות, קריאת התראות) – לא נרשמות
const SKIP = [/^\/push\//, /^\/notifications\/read/, /preview/, /^\/voice\/warm-(check|first)/, /^\/mail\/sample/, /^\/import\/analyze/, /^\/logout/, /^\/login/, /^\/setup/, /^\/tts\//];
const SECRET = /pass|secret|key|token|code|hash|_data$|favicon/i;
const FIELD = { text: 'הערה', note: 'הערה', status: 'סטטוס', outcome: 'תוצאה', date: 'תאריך', time: 'שעה', amount: 'סכום', full_name: 'שם', phone1: 'טלפון', phone2: 'טלפון 2', phone3: 'טלפון 3', email: 'מייל',
  city: 'עיר', address: 'כתובת', user_id: 'מטפל', to_user_id: 'למטפל', reason: 'סיבה', charge_item: 'סעיף', charge_date: 'תאריך חיוב', ids: 'תיקים', role: 'תפקיד', username: 'שם משתמש', name: 'שם' };

function refName(kind, id) {
  try {
    if (kind === 'case') return (db.prepare('SELECT ct.full_name n FROM cases c JOIN contacts ct ON ct.id = c.contact_id WHERE c.id = ?').get(id) || {}).n;
    if (kind === 'event') return (db.prepare('SELECT ct.full_name n, e.case_id FROM return_events e JOIN contacts ct ON ct.id = e.contact_id WHERE e.id = ?').get(id) || {}).n;
    if (kind === 'contact') return (db.prepare('SELECT full_name n FROM contacts WHERE id = ?').get(id) || {}).n;
  } catch (_) { /* */ }
  return null;
}
function caseOfEvent(id) { try { return (db.prepare('SELECT case_id FROM return_events WHERE id = ?').get(id) || {}).case_id; } catch (_) { return null; } }

function summarize(body) {
  if (!body || typeof body !== 'object' || Buffer.isBuffer(body)) return '';
  const out = [];
  for (const [k, v] of Object.entries(body)) {
    if (k.startsWith('_') || k === 'type' || SECRET.test(k) || v === '' || v == null || typeof v === 'object' && !Array.isArray(v)) continue;
    const val = Array.isArray(v) ? `${v.length} פריטים` : String(v).slice(0, 120);
    out.push(`${FIELD[k] || k}: ${val}`);
    if (out.length >= 8) break;
  }
  return out.join(' · ');
}

function write(userId, area, action, detail, ref) {
  try { return db.prepare('INSERT INTO audit_log (user_id, area, action, detail, ref, created_at) VALUES (?,?,?,?,?,?)').run(userId || null, area, action, String(detail || '').slice(0, 1500), ref || null, now()).lastInsertRowid; }
  catch (e) { console.error('[audit]', e.message); return null; }
}

// middleware: רושם כל בקשה שמשנה משהו והצליחה
function middleware(req, res, next) {
  if (req.method === 'GET' || req.method === 'HEAD' || !req.path.startsWith('/api/')) return next();
  const p = req.path.slice(4);
  if (SKIP.some((r) => r.test(p))) return next();
  const body = req.body;
  // השם נשלף לפני הפעולה (כדי שגם אחרי מחיקה יופיע במי מדובר)
  const rule = RULES.find(([m, r]) => m === req.method && r.test(p));
  let area = 'אחר', action = `${req.method} ${p}`, ref = null, name = null;
  if (rule) {
    [, , area, action] = rule;
    const id = +(p.match(/\d+/) || [])[0];
    if (rule[4] && id) { name = refName(rule[4], id); const ce = rule[4] === 'event' ? caseOfEvent(id) : null; ref = rule[4] === 'event' ? (ce ? `case:${ce}` : null) : `${rule[4]}:${id}`; }
  }
  res.on('finish', () => {
    if (res.statusCode >= 400 || !req.user) return;
    const detail = [name, req.auditDetail || summarize(body)].filter(Boolean).join(' – ');
    const id = write(req.user.id, area, action, detail, ref);
    if (id && WORK_AREAS.includes(area)) notifyUpdate(id, req.user, action, name, body, ref);
  });
  next();
}

// התראה בפעמון למנהל על כל עדכון / הערה שעובד כותב (מי מקבל – בהגדרות; ברירת מחדל: המנהלים)
const WORK_AREAS = ['תיק', 'איש קשר', 'הודעות קוליות'];
function updateRecipients() {
  const v = getSetting('worker_updates_to') || '';
  if (v === 'off') return [];
  if (v === 'admins') return db.prepare("SELECT id FROM users WHERE role = 'admin' AND active = 1").all().map((u) => u.id);
  if (v) return v.split(',').map(Number).filter(Boolean);
  // ברירת מחדל: רק המנהל הראשי (הראשון שנרשם)
  const o = db.prepare("SELECT id FROM users WHERE role = 'admin' AND active = 1 ORDER BY id LIMIT 1").get();
  return o ? [o.id] : [];
}
function notifyUpdate(auditId, actor, action, name, body, ref) {
  try {
    const to = updateRecipients().filter((id) => id !== actor.id);
    if (!to.length) return;
    const note = body && typeof body === 'object' ? String(body.text || body.note || '').trim().replace(/\s+/g, ' ').slice(0, 140) : '';
    const msg = `${actor.full_name || 'עובד'}: ${action}${name ? ' – ' + name : ''}${note ? ` · "${note}"` : ''}`;
    const caseId = ref && ref.startsWith('case:') ? +ref.slice(5) : null;
    const ins = db.prepare('INSERT OR IGNORE INTO notifications (user_id, case_id, kind, message, dedup_key) VALUES (?,?,?,?,?)');
    for (const uid of to) ins.run(uid, caseId, 'worker_update', msg, `wu-${auditId}-${uid}`);
  } catch (e) { console.error('[audit notify]', e.message); }
}

// ניקוי ישן (ברירת מחדל: שנה)
function cleanup() {
  const days = Math.max(30, parseInt(getSetting('audit_keep_days') || '365', 10) || 365);
  db.prepare("DELETE FROM audit_log WHERE created_at < datetime('now','localtime', ?)").run(`-${days} day`);
}

function list(f = {}) {
  const w = ['1=1'], p = [];
  if (f.user) { w.push('a.user_id = ?'); p.push(+f.user); }
  if (f.area) { w.push('a.area = ?'); p.push(f.area); }
  if (f.from) { w.push('a.created_at >= ?'); p.push(f.from); }
  if (f.to) { w.push('a.created_at < date(?, \'+1 day\')'); p.push(f.to); }
  if (f.q) { w.push('(a.action LIKE ? OR a.detail LIKE ?)'); p.push(`%${f.q}%`, `%${f.q}%`); }
  const rows = db.prepare(`SELECT a.*, u.full_name user_name FROM audit_log a LEFT JOIN users u ON u.id = a.user_id WHERE ${w.join(' AND ')} ORDER BY a.id DESC LIMIT 300`).all(...p);
  const areas = db.prepare('SELECT DISTINCT area FROM audit_log ORDER BY area').all().map((r) => r.area);
  return { rows, areas };
}

module.exports = { middleware, write, cleanup, list, summarize };
