// אינטגרציות חיצוניות: מייל (SMTP) וחיוג אוטומטי.
// שום דבר לא מוצג כ"פעיל" עד שהוגדר ונבדק בהצלחה.
const nodemailer = require('nodemailer');
const { db, getSetting, setSetting, now } = require('./db');

function emailStatus() {
  const provider = getSetting('email_provider') || (getSetting('smtp_host') ? 'smtp' : '');
  const from = getSetting('smtp_from');
  const ready = provider === 'gas' ? !!getSetting('gas_url') : provider === 'brevo' ? !!(getSetting('brevo_api_key') && from) : !!(getSetting('smtp_host') && from);
  if (!ready) return { state: 'not_configured', label: 'לא מחובר – יש לחבר שירות מייל (Brevo)' };
  if (getSetting('email_enabled') !== '1') return { state: 'configured', label: 'הוגדר – טרם נבדק בהצלחה / כבוי' };
  return { state: 'active', label: 'פעיל – מיילים נשלחים בפועל' };
}

function transporter() {
  return nodemailer.createTransport({
    host: getSetting('smtp_host'),
    port: +getSetting('smtp_port') || 587,
    secure: getSetting('smtp_secure') === '1',
    auth: getSetting('smtp_user') ? { user: getSetting('smtp_user'), pass: getSetting('smtp_pass') } : undefined,
  });
}

// שליחה בפועל: Brevo (ממשק HTTP – עובד גם בשרתים שחוסמים SMTP) או SMTP רגיל
// תשובת שגיאה של גוגל (דף HTML) → הודעה ברורה בעברית עם מה לעשות
// תשובת הסקריפט (גרסה 5): "ok-v5|הערה|חשבון" – שומרים את החשבון שהסקריפט רץ בו ומחזירים רק את הקוד
let lastGasNote = '';
function gasReply(raw) {
  const txt = String(raw || '').trim();
  if (/<html|<!doctype/i.test(txt)) return txt;
  const parts = txt.split('|');
  if (parts.length < 2) { lastGasNote = ''; return txt; }
  const acct = parts.pop().trim();
  if (/@/.test(acct)) setSetting('gas_account', acct);
  lastGasNote = parts.length > 1 ? parts.slice(1).join('|').trim() : '';
  return parts[0].trim();
}
const gasNote = () => lastGasNote;
function gasError(status, t) {
  let msg = String(t || '');
  if (/^err:/.test(msg)) msg = msg.slice(4).trim();
  else if (/<html|<!doctype|<script/i.test(msg)) {
    const txt = msg.replace(/<script[\s\S]*?<\/script>|<style[\s\S]*?<\/style>/gi, ' ').replace(/<[^>]+>/g, ' ').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&amp;/g, '&').replace(/\s+/g, ' ').trim();
    const m = txt.match(/(Exception:[^]*?|Error:[^]*?|Authorization[^]*?|You do not have permission[^]*?|שגיאה[^]*?)(\(line \d+[^)]*\)|$)/i);
    msg = (m ? m[1] : txt).trim().slice(0, 220) || 'דף שגיאה של גוגל';
  }
  if (/no item with the given id|could not be found|access denied/i.test(msg)) return 'גוגל לא נותן לסקריפט להיכנס לתיקייה שבקישור. התיקייה צריכה להיות בחשבון ה-Gmail שמחובר למערכת' + (getSetting('gas_account') ? ` (${getSetting('gas_account')})` : ' (זה שהתקין את הסקריפט)') + ', או משותפת איתו כ"עורך". פתרון קל: למחוק את הקישור ולשמור – המערכת תיצור לבד תיקייה בשם "גיבויים – מערכת החזרות" בדרייב של החשבון המחובר.';
  if (/script function not found/i.test(msg)) return 'הקוד בסקריפט לא שלם – צריך להדביק את כל הקוד המעודכן מ"ניהול מיילים" ואז: פריסה ← ניהול פריסות ← ✏️ ← גרסה חדשה ← פריסה.';
  if (/permission|authoriz|הרשאה|auth\/drive|scopes?/i.test(msg)) return 'צריך לאשר לסקריפט גישה לדרייב (פעם אחת): ב-script.google.com בוחרים למעלה את הפונקציה authorize ← ▶ הפעלה (Run) ← מאשרים. אחר כך: פריסה ← ניהול פריסות ← ✏️ ← גרסה חדשה ← פריסה. (גוגל: ' + msg.slice(0, 120) + ')';
  if (/^bad secret/.test(msg)) return 'הסקריפט לא מזהה את המערכת – צריך להדביק שוב את הקוד המעודכן מ"ניהול מיילים" (הקוד כולל קוד סודי).';
  return `${status} ${msg.slice(0, 220)}`;
}
async function sendMail(to, subject, text, { kind = null, attachPath = null } = {}) {
  const provider = getSetting('email_provider') || 'smtp';
  const MH = require('./mailHtml');
  let html = null; try { html = MH.render(subject, text, {}, MH.groupOf(kind)); } catch (e) { console.error('[email] html', e.message); }
  const name = MH.fromName(kind);
  // קובץ מצורף (הקלטה) – מורידים מימות המשיח
  let attachments = [];
  if (attachPath) {
    try {
      const xl = /\.xlsx$/i.test(attachPath);
      const f = attachPath.startsWith('local:')
        ? { buf: require('fs').readFileSync(require('path').join(require('./yemot').REC_DIR, attachPath.slice(6).replace(/[\\/]/g, ''))), type: xl ? 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' : 'audio/wav' }
        : await require('./yemot').downloadFile(attachPath);
      if (f.buf.length < 15e6) attachments = [{ name: xl ? `דוח-שבועי-${attachPath.match(/\d{4}-\d\d-\d\d/)?.[0] || ''}.xlsx` : 'הקלטה.wav', type: f.type || 'audio/wav', data: f.buf.toString('base64') }];
    }
    catch (e) { console.error('[email] attach', e.message); }
  }
  // Gmail של הארגון דרך Google Apps Script – חינם, בלי SMS ובלי מפתחות (הסקריפט שולח מה-Gmail של מי שהתקין אותו)
  if (provider === 'gas') {
    const r = await fetch(getSetting('gas_url'), { method: 'POST', headers: { 'Content-Type': 'text/plain;charset=utf-8' }, redirect: 'follow',
      body: JSON.stringify({ secret: getSetting('gas_secret'), to, subject, body: text, html, name, attachments }) });
    const t = gasReply(await r.text());
    if (!r.ok || !/^ok/.test(t)) throw new Error(`Gmail (Apps Script): ${gasError(r.status, t)}`);
    // סקריפט ישן עונה "ok" (שולח בלי עיצוב); סקריפט מעודכן עונה "ok-html"
    if (html) setSetting('gas_html', /^ok-(html|v3|v4|v5)/.test(t) ? '1' : '0');
    setSetting('gas_v3', /^ok-v[345]$/.test(t) ? '1' : '0');
    setSetting('gas_v4', /^ok-v[45]$/.test(t) ? '1' : '0');
    setSetting('gas_v5', t === 'ok-v5' ? '1' : '0');
    return;
  }
  if (provider === 'brevo') {
    const r = await fetch('https://api.brevo.com/v3/smtp/email', {
      method: 'POST',
      headers: { 'api-key': getSetting('brevo_api_key'), 'Content-Type': 'application/json', accept: 'application/json' },
      body: JSON.stringify({ sender: { email: getSetting('smtp_from'), name }, to: [{ email: to }], subject, textContent: text, ...(html ? { htmlContent: html } : {}) }),
    });
    if (!r.ok) throw new Error(`Brevo ${r.status}: ${(await r.text()).slice(0, 200)}`);
    return;
  }
  await transporter().sendMail({ from: getSetting('smtp_from'), to, subject, text, ...(html ? { html } : {}) });
}

async function testEmail(to) {
  await sendMail(to, 'בדיקת חיבור – מערכת החזרות הוראות קבע', 'אם קיבלת הודעה זו, חיבור המייל פועל.');
  // בהפעלה הראשונה: מיילים ישנים שהצטברו בתור (כשהמייל עוד לא היה מחובר) לא נשלחים בבת אחת
  if (getSetting('email_enabled') !== '1') db.prepare("UPDATE email_outbox SET status='old' WHERE status IN ('draft','queued') AND julianday('now','localtime') - julianday(created_at) > 0.05").run();
  setSetting('email_enabled', '1');
}

// יצירת טיוטת מייל בתיבת היוצא. נשלחת בפועל רק אם המייל פעיל.
function queueEmail({ userId, toEmail, subject, body, kind = null, contactId = null, attachPath = null }) {
  return db.prepare('INSERT INTO email_outbox (to_user_id, to_email, subject, body, kind, contact_id, attach_path) VALUES (?,?,?,?,?,?,?)').run(userId || null, toEmail || null, subject, body, kind, contactId || null, attachPath || null).lastInsertRowid;
}

async function flushOutbox() {
  if (emailStatus().state !== 'active') return { sent: 0, skipped: 'email_not_active' };
  // שבת וחג – המיילים ממתינים ויוצאים אחרי (אם הוגדר)
  if (getSetting('mail_shabbat') !== '0' && require('./calendar').status().blocked) return { sent: 0, skipped: 'shabbat' };
  // מגבלה יומית (ב-Gmail עד 100 ביום)
  const limit = Math.max(1, +(getSetting('mail_daily_limit') || 90));
  const sentToday = db.prepare("SELECT COUNT(*) n FROM email_outbox WHERE status = 'sent' AND substr(sent_at,1,10) = date('now','localtime')").get().n;
  if (sentToday >= limit) return { sent: 0, skipped: 'daily_limit' };
  // מצב בדיקה: כל המיילים מגיעים רק למנהל, עם ציון למי היו אמורים להגיע
  const testMode = getSetting('mail_test_mode') !== '0';
  const adminMail = testMode ? (db.prepare("SELECT email FROM users WHERE role='admin' AND active=1 AND email IS NOT NULL AND email<>'' ORDER BY id LIMIT 1").get() || {}).email : null;
  if (testMode && !adminMail) return { sent: 0, skipped: 'test_mode_no_admin_email' };
  // השתקה זמנית: מיילים לכל מי שאינו מנהל לא נשלחים עד הזמן שנקבע (מסומנים "הושתק")
  const muteUntil = +(getSetting('mail_mute_until') || 0);
  if (muteUntil > Date.now()) {
    const adminIds = db.prepare("SELECT id FROM users WHERE role='admin' AND active=1").all().map((u) => u.id);
    db.prepare(`UPDATE email_outbox SET status='muted' WHERE status IN ('draft','queued') AND (to_user_id IS NULL OR to_user_id NOT IN (${adminIds.join(',') || 0}))`).run();
  }
  const rows = db.prepare("SELECT * FROM email_outbox WHERE status IN ('draft','queued') AND to_email IS NOT NULL AND to_email <> '' ORDER BY id LIMIT ?").all(Math.min(50, limit - sentToday));
  let sent = 0;
  for (const r of rows) {
    try {
      const opt = { kind: r.kind, attachPath: r.attach_path };
      if (testMode) await sendMail(adminMail, `[בדיקה – היה נשלח אל ${r.to_email}] ${r.subject}`, `⚠️ מצב בדיקה: המייל הזה היה נשלח אל ${r.to_email}. כדי שיישלח באמת – לכבות "מצב בדיקה" בהגדרות ← ניהול מיילים.\n\n${r.body}`, opt);
      else await sendMail(r.to_email, r.subject, r.body, opt);
      db.prepare("UPDATE email_outbox SET status='sent', sent_at=?, error=NULL WHERE id=?").run(now(), r.id);
      console.log('[email] sent', r.id, String(r.subject || '').slice(0, 60));
      sent++;
    } catch (e) {
      db.prepare("UPDATE email_outbox SET status='failed', error=? WHERE id=?").run(String(e.message).slice(0, 500), r.id);
      console.error('[email] failed', r.id, String(e.message).slice(0, 160));
    }
  }
  return { sent };
}

// ---- חיוג אוטומטי עם הודעה מוקלטת ----
// התשתית: תור שיחות (call_queue) + מתאם ספק. ספקים אפשריים: Twilio, ימות המשיח, Call2All וכד'.
// כל עוד לא הוגדר ספק וכתובת API – השיחות נשמרות בתור במצב "ממתין לחיבור ספק" ולא מתבצעת שום שיחה.
function phoneStatus() {
  if (getSetting('yemot_system') && getSetting('yemot_password')) {
    if (getSetting('yemot_verified') !== '1') return { state: 'configured', label: 'ימות המשיח הוגדר – יש ללחוץ "בדיקת חיבור והתקנת השלוחה"' };
    return { state: 'active', label: 'ימות המשיח מחובר – שיחות יוצאות בפועל' };
  }
  const provider = getSetting('phone_provider');
  const url = getSetting('phone_api_url');
  if (!provider || !url) return { state: 'not_configured', label: 'לא מחובר – נדרש ספק חיוג אוטומטי (ראו הגדרות)' };
  return { state: 'configured', label: `ספק "${provider}" הוגדר – שליחה דרך Webhook` };
}

// נוסח ההודעה הקולית לפי סוג הקובץ, עם תפריט: 1 נדרים פלוס, 2 הקלטת הודעה למזכירות, 3 תזכורת בעוד כמה ימים
// סדר ההקראה: שם → סכום → סיווג/סעיף
const DEFAULT_VOICE = 'שלום וברכה [שם]. הוראת הקבע שלך לא כובדה, והתשלום על סך [סכום] עבור [סעיף] לא הושלם. נשמח שתסדיר את התשלום בהקדם.';
const OLD_DEFAULTS = ['שלום [שם], כאן ישיבת נתיבות שלום סלונים. הוראת הקבע שלך עבור [סעיף] בסך [סכום] חזרה מהבנק. נודה לך אם תטפל בזה בהקדם.',
  'שלום וברכה, כאן ישיבת סלונים. הוראת הקבע שלך עבור [סעיף] בסך [סכום] חזרה מהבנק. נודה לך אם תטפל בזה בהקדם.'];
// ההקראה האישית: שם, סעיף חיוב וסכום – נלקחים אוטומטית מהתיק
function voiceText(kase) {
  const src = kase.source_id ? db.prepare('SELECT * FROM sources WHERE id = ?').get(kase.source_id) : null;
  const custom = getSetting('phone_message');
  const srcMsg = src && src.voice_message && !OLD_DEFAULTS.includes(src.voice_message.trim()) ? src.voice_message : null;
  const base = srcMsg || (custom && custom.includes('[') && !OLD_DEFAULTS.includes(custom.trim()) ? custom : DEFAULT_VOICE);
  const total = Math.round(kase.total_amount || 0);
  const amount = total ? `${total} שקלים` : '';
  const items = db.prepare('SELECT DISTINCT charge_item FROM return_events WHERE case_id = ? AND charge_item IS NOT NULL').all(kase.id).map((r) => r.charge_item);
  const item = items.length ? items.join(' ו') : (src && src.name) || '';
  let body = base.replace(/\[שם\]/g, kase.full_name || '');
  if (!amount) body = body.replace(/\s*(בסך|של)\s*\[סכום\]/g, '');
  if (!item) body = body.replace(/[,\s]*עבור\s*\[סעיף\]/g, '');
  return body.replace(/\[סכום\]/g, amount).replace(/\[סעיף\]/g, item).replace(/\s+/g, ' ').trim();
}
// הודעה יוצאת: הגוף + הזמנה לחזור לקו הישיבה (שם מחכה התפריט האישי)
function outboundText(body, srcId) {
  const src = srcId ? db.prepare('SELECT * FROM sources WHERE id = ?').get(srcId) : null;
  const line = (src && src.callback_phone) || getSetting('yemot_system') || '';
  const spoken = line.replace(/\D/g, '').replace(/^(\d{3})(\d{3})(\d+)$/, '$1 $2 $3');
  return `${body} להשארת הודעה או למעבר למשרדי הישיבה, חייגו ${spoken}. תודה ותזכו למצוות.`;
}
// התפריט בשיחה נכנסת לקו הישיבה
function menuText(body, srcId) {
  const src = srcId ? db.prepare('SELECT * FROM sources WHERE id = ?').get(srcId) : null;
  const days = (src && src.callback_days) || 3;
  return `${body} להשארת הודעה הקש 1. למעבר למשרדי הישיבה הקש 2.`;
}
function queueCall({ caseId, phone, userId }) {
  const kase = db.prepare(`SELECT c.*, ct.full_name, (SELECT COALESCE(SUM(amount),0) FROM return_events e WHERE e.case_id = c.id) total_amount
    FROM cases c JOIN contacts ct ON ct.id = c.contact_id WHERE c.id = ?`).get(caseId);
  const msg = voiceText(kase);
  db.prepare('INSERT INTO call_queue (case_id, phone, message_text, created_by) VALUES (?,?,?,?)').run(caseId, phone, msg, userId);
  return db.prepare("INSERT INTO voice_calls (case_id, phone, message_text, created_by, status) VALUES (?,?,?,?, 'queued')").run(caseId, phone, msg, userId).lastInsertRowid;
}

// מתאם כללי: שולח POST JSON לכתובת ה-API של הספק. יש להתאים לפי תיעוד הספק בפועל.
async function processCallQueue() {
  if (phoneStatus().state === 'active') return processYemot();
  if (phoneStatus().state === 'not_configured' || getSetting('yemot_system')) return { processed: 0, skipped: 'phone_not_configured' };
  const rows = db.prepare("SELECT * FROM call_queue WHERE status='pending' LIMIT 20").all();
  let processed = 0;
  for (const r of rows) {
    try {
      const resp = await fetch(getSetting('phone_api_url'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${getSetting('phone_api_key')}` },
        body: JSON.stringify({ to: r.phone, from: getSetting('phone_caller_id'), message: r.message_text, reference: `case-${r.case_id}` }),
      });
      if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
      const data = await resp.json().catch(() => ({}));
      db.prepare("UPDATE call_queue SET status='sent', provider_ref=?, done_at=? WHERE id=?").run(String(data.id || ''), now(), r.id);
      db.prepare("INSERT INTO actions (case_id, type, text, created_at) VALUES (?, 'auto_call', ?, ?)").run(r.case_id, `נשלחה שיחה אוטומטית למספר ${r.phone}`, now());
      processed++;
    } catch (e) {
      db.prepare("UPDATE call_queue SET status='failed', error=? WHERE id=?").run(String(e.message).slice(0, 500), r.id);
    }
  }
  return { processed };
}

// חלון שליחה (ניתן לשינוי בהגדרות): ימים ושעות
function inSendWindow(d = new Date()) {
  const days = String(getSetting('voice_days') || '0,1,2,3,4').split(',').map(Number);
  const start = +(getSetting('voice_hour_start') || 9), end = +(getSetting('voice_hour_end') || 20);
  const h = d.getHours() + d.getMinutes() / 60;
  // שבת, חג, חול המועד ותשעה באב – אף פעם לא שולחים (גם אם השעה בטווח)
  if (require('./calendar').status(d).blocked) return false;
  return days.includes(d.getDay()) && h >= start && h < end;
}
// שליחת השיחות שבתור דרך ימות המשיח
let yemotBusy = false;
async function processYemot() {
  if (yemotBusy) return { processed: 0, skipped: 'busy' };
  const yemot = require('./yemot');
  if (!inSendWindow()) return { processed: 0, skipped: 'outside_hours' };
  // שיחת חימום שלא יצאה תוך 4 דקות כבר לא רלוונטית – מבטלים (שלא יגיעו כמה צינתוקים מיותרים)
  db.prepare("UPDATE voice_calls SET status='cancelled', error='שיחת החימום לא יצאה בזמן', updated_at=? WHERE trigger='warmup' AND status='queued' AND julianday('now','localtime') - julianday(created_at) > 0.003").run(now());
  const rows = db.prepare("SELECT * FROM voice_calls WHERE status = 'queued' AND (scheduled_for IS NULL OR scheduled_for <= date('now','localtime')) ORDER BY id LIMIT 300").all();
  if (!rows.length) return { processed: 0 };
  // הודעה על החזרה – רק אם עדיין יש הוראה פתוחה (מי שהסדיר לא יקבל שיחה)
  const stillRelevant = (v) => {
    if (['monthly_no_method', 'expiry', 'warmup'].includes(v.trigger)) return true;
    let ids = []; try { ids = JSON.parse(v.event_ids || '[]'); } catch (_) { ids = []; }
    if (ids.length) return !!db.prepare(`SELECT 1 FROM return_events e JOIN cases c ON c.id = e.case_id WHERE e.id IN (${ids.map(() => '?').join(',')}) AND e.status = 'open' AND c.status IN ('new','in_progress','waiting')`).get(...ids);
    const c = db.prepare('SELECT status FROM cases WHERE id = ?').get(v.case_id);
    return c && ['new', 'in_progress', 'waiting'].includes(c.status);
  };
  const live = [];
  const seen = new Set();
  // שיחה שמחכה לשיחת חימום – יוצאת רק אחרי שהחימום הסתיים (או אחרי 20 דקות)
  const warmDone = (id) => { const w = db.prepare('SELECT status, listen_status, created_at FROM voice_calls WHERE id = ?').get(id);
    return !w || w.listen_status || ['replied', 'no_answer', 'failed', 'cancelled'].includes(w.status) || (Date.now() - new Date(String(w.created_at).replace(' ', 'T')).getTime()) > 6 * 60e3; };
  for (const v of rows) {
    if (v.wait_for && !warmDone(v.wait_for)) continue;
    if (!stillRelevant(v)) { db.prepare("UPDATE voice_calls SET status='cancelled', error='הטיפול הושלם לפני השליחה', updated_at=? WHERE id=?").run(now(), v.id); continue; }
    const ph = yemot.normPhone(v.phone);
    // שיחה אחת בכל פעם לכל מספר (שהתפריט יזהה את ההודעה הנכונה)
    if (seen.has(ph) || db.prepare("SELECT 1 FROM voice_calls WHERE replace(replace(phone,'-',''),' ','') = ? AND status IN ('sent','sending') AND julianday('now','localtime') - julianday(updated_at) < ?").get(ph, require('./db').numSetting('same_number_gap_minutes', 6, 1, 120) / 1440)) continue;
    seen.add(ph); live.push(v);
  }
  if (!live.length) {
    // יומן אבחון: למה הודעות שבתור לא יוצאות (בלי פרטים אישיים)
    console.log('[yemot] queued but held:', JSON.stringify(rows.slice(0, 10).map((v) => ({ id: v.id, trigger: v.trigger, wait_for: v.wait_for || null, warm_done: v.wait_for ? warmDone(v.wait_for) : null }))));
    return { processed: 0, held: rows.length };
  }
  // מגבלת שיחות ליום (חיסכון ביחידות) – 0 = בלי מגבלה
  const limit = +(getSetting('daily_call_limit') || 0);
  if (limit > 0) {
    const today = db.prepare("SELECT COUNT(*) n FROM voice_calls WHERE date(created_at) = date('now','localtime') AND status NOT IN ('queued','cancelled') AND trigger NOT IN ('login_code','warmup','inbound')").get().n;
    const left = Math.max(0, limit - today);
    if (!left) return { processed: 0, skipped: 'daily_limit' };
    live.splice(left);
  }
  yemotBusy = true;
  let processed = 0;
  try {
    for (const v of live) db.prepare("UPDATE voice_calls SET status='sending', updated_at=? WHERE id=?").run(now(), v.id);
    // הקלטה מוכנה לכל שיחה לפני החיוג (5 במקביל) – כדי שההודעה תתחיל מיד כשעונים
    if (require('./tts').enabled()) {
      const queue = [...live];
      await Promise.all(Array.from({ length: Math.min(5, queue.length) }, async () => { while (queue.length) await yemot.prepareAudio(queue.shift()); }));
    }
    const phones = live.map((v) => yemot.normPhone(v.phone));
    for (let i = 0; i < phones.length; i += 400) {
      const chunk = phones.slice(i, i + 400);
      const batch = live.filter((x) => chunk.includes(yemot.normPhone(x.phone)));
      try {
        const r = await yemot.bridgeCalls(chunk);
        if (!r.campaignId && r.responseStatus !== 'OK') throw new Error(r.message || 'ימות המשיח לא אישרו את החיוג');
        const errs = r.errors || {};
        for (const v of batch) {
          const e = errs[yemot.normPhone(v.phone)];
          db.prepare('UPDATE voice_calls SET status=?, campaign_id=?, error=?, updated_at=? WHERE id=?').run(e ? 'failed' : 'sent', r.campaignId || null, e || null, now(), v.id);
          if (!e) processed++;
        }
      } catch (e) {
        for (const v of batch) db.prepare("UPDATE voice_calls SET status='failed', error=?, updated_at=? WHERE id=?").run(String(e.message).slice(0, 300), now(), v.id);
      }
    }
  } finally { yemotBusy = false; }
  return { processed };
}
// שיחה שנשלחה ולא נענתה תוך 6 שעות – "לא נענתה"
// חיוג חוזר אוטומטי למי שלא ענה: אחרי X שעות, עד N פעמים (0 = כבוי)
// ---------- חיוג חוזר אוטומטי למי שלא ענה וגם לא התקשר חזרה ----------
// מצב "שעות": אחרי X שעות. מצב "יום ושעה": אחרי X ימים, בשעה מסוימת (למשל קיבל בצהריים – מחר בערב ב-19:00).
// לא מחייגים שוב אם: ענה לשיחה מאוחרת יותר / התקשר חזרה (כל שיחה חדשה לאותו אדם), התיק נסגר, או (לפי ההגדרה) עובד כבר תיעד שיחה איתו.
function retryUnanswered() {
  const max = +(getSetting('retry_unanswered_max') || 0);
  const mode = getSetting('retry_mode') || (+(getSetting('retry_unanswered_hours') || 0) > 0 ? 'hours' : 'daytime');
  const hours = +(getSetting('retry_unanswered_hours') || 0);
  if (!(max > 0) || (mode === 'hours' && !(hours > 0))) return 0;
  const n0 = new Date();
  let timeCond = '', tp = [];
  if (mode === 'daytime') {
    const days = Math.max(0, +(getSetting('retry_after_days') || 1));
    const [hh, mm] = String(getSetting('retry_time') || '19:00').split(':').map(Number);
    if (n0.getHours() * 60 + n0.getMinutes() < (hh || 0) * 60 + (mm || 0)) return 0; // עוד לא הגיעה השעה היום
    timeCond = "julianday(date('now','localtime')) - julianday(date(v.created_at)) >= ?"; tp = [days];
  } else { timeCond = "julianday('now','localtime') - julianday(v.updated_at) > ?"; tp = [hours / 24]; }
  const skip = getSetting('retry_skip_worker') || 'call';
  const workerTypes = skip === 'any' ? "('call','call_no_answer','note','payment_promise','payment','meeting','email','sms','status','followup','contact')" : "('call','call_no_answer')";
  const workerCond = skip === 'none' ? '' : `AND NOT EXISTS (SELECT 1 FROM actions a WHERE a.user_id IS NOT NULL AND a.type IN ${workerTypes} AND a.created_at > v.created_at
      AND (a.case_id = v.case_id OR instr(',' || replace(replace(replace(COALESCE(v.case_ids,''),'[',''),']',''),' ','') || ',', ',' || a.case_id || ',') > 0))`;
  const rows = db.prepare(`SELECT * FROM voice_calls v WHERE status = 'no_answer' AND trigger NOT IN ('login_code','warmup','inbound') AND COALESCE(attempt,1) <= ?
    AND ${timeCond} AND NOT EXISTS (SELECT 1 FROM voice_calls w WHERE w.contact_id = v.contact_id AND w.id > v.id) ${workerCond}`).all(max, ...tp);
  let n = 0;
  for (const v of rows) {
    db.prepare(`INSERT INTO voice_calls (case_id, contact_id, phone, message_text, parts_json, event_ids, case_ids, menu_json, trigger, reminder_no, status, attempt, created_by, created_at, updated_at)
      VALUES (?,?,?,?,?,?,?,?,?,?, 'queued', ?, ?, ?, ?)`).run(v.case_id, v.contact_id, v.phone, v.message_text, v.parts_json, v.event_ids, v.case_ids, v.menu_json, v.trigger, v.reminder_no, (v.attempt || 1) + 1, v.created_by, now(), now());
    n++;
  }
  if (n) console.log('[retry] queued', n);
  return n;
}
function markUnanswered() {
  db.prepare("UPDATE voice_calls SET status='no_answer', updated_at=? WHERE status='sent' AND julianday('now','localtime') - julianday(updated_at) > ?").run(now(), require('./db').numSetting('unanswered_after_minutes', 15, 3, 120) / 1440);
  db.prepare("UPDATE voice_calls SET status='failed', error='השליחה לא הושלמה', updated_at=? WHERE status='sending' AND julianday('now','localtime') - julianday(updated_at) > 0.006").run(now());
}

module.exports = { gasReply, gasNote, gasError, retryUnanswered, inSendWindow, outboundText, menuText, processYemot, markUnanswered, emailStatus, testEmail, sendMail, queueEmail, flushOutbox, phoneStatus, queueCall, processCallQueue, voiceText };
