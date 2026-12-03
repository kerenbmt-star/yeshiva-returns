// התראות על המסך (גם כשתוכנה אחרת פתוחה): Web Push דרך הדפדפן.
// כל משתמש שמאשר "התראות" מקבל חלון של Windows/הטלפון כשמישהו משאיר הודעה קולית.
const webpush = require('web-push');
const { db, getSetting, setSetting } = require('./db');

db.exec(`CREATE TABLE IF NOT EXISTS push_subs (id INTEGER PRIMARY KEY, user_id INTEGER NOT NULL, endpoint TEXT NOT NULL UNIQUE, sub_json TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now','localtime')))`);

function keys() {
  let pub = getSetting('vapid_public'), priv = getSetting('vapid_private');
  if (!pub || !priv) { const k = webpush.generateVAPIDKeys(); pub = k.publicKey; priv = k.privateKey; setSetting('vapid_public', pub); setSetting('vapid_private', priv); }
  webpush.setVapidDetails('mailto:noreply@example.com', pub, priv);
  return pub;
}
function subscribe(userId, sub) {
  if (!sub || !sub.endpoint || !sub.keys) throw new Error('בקשה לא תקינה');
  db.prepare('INSERT INTO push_subs (user_id, endpoint, sub_json) VALUES (?,?,?) ON CONFLICT(endpoint) DO UPDATE SET user_id = excluded.user_id, sub_json = excluded.sub_json')
    .run(userId, sub.endpoint, JSON.stringify(sub));
}
function unsubscribe(endpoint) { db.prepare('DELETE FROM push_subs WHERE endpoint = ?').run(String(endpoint || '')); }
const count = (userId) => db.prepare('SELECT COUNT(*) n FROM push_subs WHERE user_id = ?').get(userId).n;

// שולח לכל המכשירים של המשתמשים האלה. מנויים שפג תוקפם נמחקים.
async function send(userIds, payload) {
  if (getSetting('push_enabled') === '0') return 0;
  keys();
  const ids = [...new Set((userIds || []).filter(Boolean).map(Number))];
  if (!ids.length) return 0;
  const subs = db.prepare(`SELECT * FROM push_subs WHERE user_id IN (${ids.join(',')})`).all();
  let n = 0;
  await Promise.all(subs.map(async (s) => {
    try { await webpush.sendNotification(JSON.parse(s.sub_json), JSON.stringify(payload), { TTL: 3600 }); n++; }
    catch (e) { if (e.statusCode === 404 || e.statusCode === 410) unsubscribe(s.endpoint); else console.error('[push]', e.statusCode || '', String(e.message).slice(0, 120)); }
  }));
  return n;
}
module.exports = { keys, subscribe, unsubscribe, send, count };
