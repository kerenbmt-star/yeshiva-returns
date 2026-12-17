// בדיקת תקינות יומית + גיבוי יומי מחוץ לשרת (במייל ו/או לתיקייה בגוגל דרייב דרך סקריפט ה-Gmail)
const fs = require('fs');
const path = require('path');
const zlib = require('zlib');
const { db, getSetting, setSetting, now, today, DATA_DIR } = require('./db');

const BACKUP_DIR = () => path.join(DATA_DIR || process.env.DATA_DIR || path.join(__dirname, '..', 'data'), 'backups');
const DRIVE_FOLDER = 'גיבויים – מערכת החזרות';
const ownerEmail = () => {
  const s = (getSetting('backup_email') || '').trim();
  if (s) return s;
  const a = db.prepare("SELECT email FROM users WHERE role = 'admin' AND active = 1 AND email IS NOT NULL AND email <> '' ORDER BY id LIMIT 1").get();
  return a ? a.email : '';
};
// תיקייה שפתחו בדרייב: מדביקים את הקישור שלה (או רק את המזהה)
const driveFolderId = () => { const v = String(getSetting('backup_drive_folder') || '').trim(); const m = v.match(/folders\/([\w-]{10,})/) || v.match(/[?&]id=([\w-]{10,})/) || v.match(/^([\w-]{20,})$/); return m ? m[1] : ''; };
const mode = () => getSetting('backup_offsite') || 'email'; // off | email | drive | both

// ---------- גיבוי מחוץ לשרת ----------
async function offsiteBackup({ force = false } = {}) {
  const m = mode();
  if (m === 'off' && !force) return { skipped: 'off' };
  const t = today();
  if (!force && getSetting('backup_offsite_last') === t) return { skipped: 'done_today' };
  if (!force && new Date().getHours() < (parseInt(getSetting('backup_offsite_hour') || '2', 10) || 0)) return { skipped: 'not_yet' };
  if (!force && getSetting('mail_shabbat') !== '0' && require('./calendar').status().blocked) return { skipped: 'shabbat' };
  if ((getSetting('email_provider') || '') !== 'gas' || !getSetting('gas_url')) { const m0 = 'צריך חיבור Gmail (✉️ ניהול מיילים) כדי לשלוח גיבוי'; setSetting('backup_offsite_error', m0); return { error: m0 }; }
  const db0 = require('./db').db;
  fs.mkdirSync(BACKUP_DIR(), { recursive: true });
  const tmp = path.join(BACKUP_DIR(), `offsite-${t}.db`);
  try {
    await db0.backup(tmp);
    const gz = zlib.gzipSync(fs.readFileSync(tmp), { level: 9 });
    if (gz.length > 20e6) throw new Error(`הגיבוי גדול מדי לשליחה (${Math.round(gz.length / 1e6)}MB)`);
    const to = m === 'drive' ? '' : ownerEmail();
    if (m !== 'drive' && !to) throw new Error('אין כתובת מייל לגיבוי – צריך להגדיר מייל למנהל או בהגדרות הגיבוי');
    const size = `${(gz.length / 1024 / 1024).toFixed(1)}MB`;
    const body = {
      secret: getSetting('gas_secret'), to,
      subject: `גיבוי יומי – מערכת החזרות – ${t}`,
      body: `מצורף גיבוי מלא של המערכת מ-${t} (${size}).\nכדאי לשמור את המיילים האלה – אפשר לשחזר מהם הכל אם יקרה משהו לשרת.\n(הקובץ פתוח רק עם המערכת.)`,
      name: getSetting('email_from_name') || '',
      attachments: [{ name: `returns-${t}.db.gz`, type: 'application/gzip', data: gz.toString('base64') }],
      ...(m === 'drive' || m === 'both' ? { drive: { folder: DRIVE_FOLDER, id: driveFolderId(), keep: Math.max(3, parseInt(getSetting('backup_keep') || '30', 10) || 30) } } : {}),
    };
    const r = await fetch(getSetting('gas_url'), { method: 'POST', headers: { 'Content-Type': 'text/plain;charset=utf-8' }, redirect: 'follow', body: JSON.stringify(body) });
    const I = require('./integrations');
    const txt = I.gasReply(await r.text());
    if (!r.ok || !/^ok/.test(txt)) throw new Error(I.gasError(r.status, txt));
    // סקריפט ישן לא מכיר קבצים מצורפים / דרייב – צריך לעדכן אותו
    if (!/^ok-v[45]$/.test(txt) && (m === 'drive' || m === 'both')) throw new Error('הסקריפט של Gmail ישן – צריך לעדכן אותו (ניהול מיילים ← הקוד המעודכן) כדי שישמור בדרייב');
    if (!/^ok-v[345]$/.test(txt)) throw new Error('הסקריפט של Gmail ישן – המייל יצא בלי הקובץ. צריך לעדכן אותו (ניהול מיילים ← הקוד המעודכן)');
    const acct = getSetting('gas_account') || 'החשבון המחובר';
    setSetting('backup_offsite_note', I.gasNote() === 'fallback' && body.drive ? `החשבון ${acct} לא מצליח להיכנס לתיקייה שבקישור, לכן הגיבוי נשמר בתיקייה "${DRIVE_FOLDER}" בדרייב של ${acct}. כדי שיישמר בתיקייה שלך – לשתף אותה עם ${acct} כ"עורך".` : '');
    setSetting('backup_offsite_last', t); setSetting('backup_offsite_error', ''); setSetting('backup_offsite_size', size);
    return { ok: true, size, to: to ? 'email' : '', drive: !!body.drive };
  } catch (e) {
    setSetting('backup_offsite_error', e.message);
    console.error('[offsite backup]', e.message);
    return { error: e.message };
  } finally { try { fs.unlinkSync(tmp); } catch (_) { /* */ } }
}

// ---------- בדיקת תקינות ----------
async function check() {
  const items = [];
  const add = (key, label, state, msg) => items.push({ key, label, state, msg }); // state: ok | warn | bad | off
  // 1. ימות המשיח – התחברות (לא עולה יחידות) + כמה יחידות נשארו
  try {
    const Y = require('./yemot');
    if (!Y.configured()) add('yemot', 'ימות המשיח', 'off', 'לא מחובר');
    else {
      const r = await Y.testConnection();
      const min = parseInt(getSetting('health_units_min') || '100', 10) || 0;
      if (r.units != null && r.units < min) add('yemot', 'ימות המשיח', 'warn', `מחובר, אבל נשארו רק ${r.units} יחידות`);
      else add('yemot', 'ימות המשיח', 'ok', `מחובר${r.units != null ? ` · ${r.units} יחידות` : ''}`);
    }
  } catch (e) { add('yemot', 'ימות המשיח', 'bad', `לא מצליח להתחבר: ${String(e.message).slice(0, 100)}`); }
  // 2. מיילים
  try {
    const st = require('./integrations').emailStatus();
    const failed = db.prepare("SELECT COUNT(*) n FROM email_outbox WHERE status = 'failed' AND created_at >= datetime('now','localtime','-1 day')").get().n;
    const stuck = db.prepare("SELECT COUNT(*) n FROM email_outbox WHERE status IN ('queued','draft') AND created_at < datetime('now','localtime','-1 day')").get().n;
    if (st.state !== 'active') add('email', 'מיילים', 'off', 'שליחת מיילים לא מחוברת');
    else if (failed) add('email', 'מיילים', 'bad', `${failed} מיילים נכשלו ביממה האחרונה`);
    else if (getSetting('gas_v3') !== '1') add('email', 'מיילים', 'warn', 'עובד, אבל הסקריפט של Gmail ישן – בלי קבצים מצורפים (הקלטות, Excel, גיבוי). כדאי לעדכן');
    else if (stuck > 5) add('email', 'מיילים', 'warn', `${stuck} מיילים ממתינים יותר מיום`);
    else add('email', 'מיילים', 'ok', 'עובד');
  } catch (e) { add('email', 'מיילים', 'bad', e.message); }
  // 3. גיבוי בשרת
  try {
    const files = fs.existsSync(BACKUP_DIR()) ? fs.readdirSync(BACKUP_DIR()).filter((x) => x.startsWith('auto-')).sort() : [];
    const last = files.length ? files[files.length - 1].slice(5, 15) : '';
    const yest = db.prepare("SELECT date('now','localtime','-1 day') d").get().d;
    add('backup', 'גיבוי בשרת', last >= yest ? 'ok' : 'bad', last ? `אחרון: ${last} (${files.length} שמורים)` : 'אין גיבויים');
  } catch (e) { add('backup', 'גיבוי בשרת', 'bad', e.message); }
  // 4. גיבוי מחוץ לשרת
  {
    const last = getSetting('backup_offsite_last') || '', err = getSetting('backup_offsite_error') || '';
    const old = db.prepare("SELECT date('now','localtime','-3 day') d").get().d;
    if (mode() === 'off') add('offsite', 'גיבוי מחוץ לשרת', 'off', 'כבוי');
    else if (err && (!last || last < today())) add('offsite', 'גיבוי מחוץ לשרת', 'bad', err);
    else if (!last || last < old) add('offsite', 'גיבוי מחוץ לשרת', 'warn', last ? `אחרון: ${last}` : 'עוד לא נשלח');
    else add('offsite', 'גיבוי מחוץ לשרת', 'ok', `אחרון: ${last}${getSetting('backup_offsite_size') ? ' · ' + getSetting('backup_offsite_size') : ''}`);
  }
  // 5. תמלול תקוע
  try {
    const n = db.prepare("SELECT (SELECT COUNT(*) FROM voice_calls WHERE transcript_status = 'pending' AND updated_at < datetime('now','localtime','-3 hour')) + (SELECT COUNT(*) FROM unknown_messages WHERE transcript_status = 'pending' AND created_at < datetime('now','localtime','-3 hour')) n").get().n;
    add('stt', 'תמלול', n ? 'warn' : 'ok', n ? `${n} הקלטות מחכות לתמלול יותר מ-3 שעות` : 'עובד');
  } catch (e) { add('stt', 'תמלול', 'warn', e.message); }
  // 6. שיחות: נכשלו אתמול / תקועות בתור
  try {
    const failed = db.prepare("SELECT COUNT(*) n FROM voice_calls WHERE status = 'failed' AND updated_at >= datetime('now','localtime','-1 day') AND trigger NOT IN ('login_code','warmup')").get().n;
    const stuck = db.prepare("SELECT COUNT(*) n FROM voice_calls WHERE status IN ('queued','sending') AND COALESCE(scheduled_for, created_at) < datetime('now','localtime','-1 day')").get().n;
    if (failed >= 5) add('calls', 'שיחות קוליות', 'bad', `${failed} שיחות נכשלו ביממה האחרונה`);
    else if (stuck) add('calls', 'שיחות קוליות', 'warn', `${stuck} שיחות ממתינות בתור יותר מיום`);
    else add('calls', 'שיחות קוליות', 'ok', failed ? `${failed} נכשלו ביממה האחרונה` : 'עובד');
  } catch (e) { add('calls', 'שיחות קוליות', 'warn', e.message); }
  // 7. מקום פנוי בשרת
  try {
    const s = fs.statfsSync(BACKUP_DIR().replace(/backups$/, ''));
    const free = (s.bavail * s.bsize) / 1024 / 1024;
    add('disk', 'מקום בשרת', free < 300 ? 'bad' : free < 1000 ? 'warn' : 'ok', `${free >= 1024 ? (free / 1024).toFixed(1) + 'GB' : Math.round(free) + 'MB'} פנויים`);
  } catch (_) { /* לא נתמך – מדלגים */ }
  const bad = items.filter((x) => x.state === 'bad' || x.state === 'warn');
  const res = { at: now(), items, problems: bad.length };
  setSetting('health_last', JSON.stringify(res));
  return res;
}

// פעם ביום בבוקר: בדיקה, ואם יש בעיה – התראה בפעמון + מייל למנהלים (פעם ביום)
async function daily() {
  const t = today();
  if (getSetting('health_enabled') === '0' || getSetting('health_last_day') === t) return null;
  if (new Date().getHours() < (parseInt(getSetting('morning_hour') || '8', 10) || 8)) return null;
  setSetting('health_last_day', t);
  const r = await check();
  const bad = r.items.filter((x) => x.state === 'bad' || x.state === 'warn');
  if (bad.length) {
    const msg = `🩺 בדיקת תקינות: ${bad.length} דברים לבדוק – ${bad.map((x) => x.label).join(', ')}`;
    const body = 'בבדיקת התקינות של הבוקר נמצאו דברים שכדאי לבדוק:\n\n' + bad.map((x) => `${x.state === 'bad' ? '🔴' : '🟠'} ${x.label}: ${x.msg}`).join('\n') + '\n\nהפרטים המלאים: הגדרות ← 🩺 בדיקת תקינות.';
    const ins = db.prepare('INSERT OR IGNORE INTO notifications (user_id, case_id, kind, message, dedup_key) VALUES (?,?,?,?,?)');
    for (const a of db.prepare("SELECT id, full_name, email FROM users WHERE role = 'admin' AND active = 1").all()) {
      ins.run(a.id, null, 'health', msg, `health-${a.id}-${t}`);
      require('./mailRules').toUser(a, 'failures', 'בדיקת תקינות – יש דברים לבדוק', body);
    }
  }
  return r;
}

const last = () => { try { return JSON.parse(getSetting('health_last') || 'null'); } catch (_) { return null; } };

module.exports = { driveFolderId, offsiteBackup, check, daily, last, DRIVE_FOLDER, ownerEmail };
