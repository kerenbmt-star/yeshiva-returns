// דוחות: התקדמות לפי תיקים, גבייה לתקופה, לפי עובד, השוואה חודשית, דף חשבון לאדם, וקובץ Excel מלא.
// "הוסדר" = הוראה שסומנה כהוסדרה, או שהתיק שלה נסגר כ"טופל". תאריך ההסדרה = מתי ההוראה / התיק סומנו.
const ExcelJS = require('exceljs');
const { db, getSetting, today } = require('./db');

const OPEN = "('new','in_progress','waiting')";
const DONE_E = "(COALESCE(e.status,'open') <> 'open' OR c.status = 'resolved')";
const DONE_AT = 'COALESCE(e.resolved_at, c.resolved_at)';
const STATE_LABEL = { done: 'הושלם לגמרי', partial: 'הוסדר חלקית', open: 'לא הוסדר', closed: 'נסגר ללא תשלום' };
const HE_M = ['ינואר', 'פברואר', 'מרץ', 'אפריל', 'מאי', 'יוני', 'יולי', 'אוגוסט', 'ספטמבר', 'אוקטובר', 'נובמבר', 'דצמבר'];
const r2 = (x) => Math.round((x || 0) * 100) / 100;

// תנאי סינון משותפים: הרשאות (scope), מוסד, עובד
function baseWhere(sc, f) {
  const w = [sc.sql], p = [...sc.params];
  if (f.source) { w.push('c.source_id = ?'); p.push(+f.source); }
  if (f.worker) { w.push('c.assigned_user_id = ?'); p.push(+f.worker); }
  w.push("COALESCE(s.kind,'returns') = 'returns'");
  return { w, p };
}
const FROM = 'FROM cases c JOIN contacts ct ON ct.id = c.contact_id LEFT JOIN sources s ON s.id = c.source_id LEFT JOIN users u ON u.id = c.assigned_user_id';

// 1. התקדמות לפי תיקים
function progress(sc, f) {
  const { w, p } = baseWhere(sc, f);
  if (f.from) { w.push('substr(c.created_at,1,10) >= ?'); p.push(f.from); }
  if (f.to) { w.push('substr(c.created_at,1,10) <= ?'); p.push(f.to); }
  const rows = db.prepare(`SELECT c.id, c.contact_id, c.status, ct.full_name, ct.external_id, ct.phone1, s.name source_name, u.full_name worker,
      (SELECT COUNT(*) FROM return_events e WHERE e.case_id = c.id) n, (SELECT COALESCE(SUM(e.amount),0) FROM return_events e WHERE e.case_id = c.id) total,
      (SELECT COUNT(*) FROM return_events e WHERE e.case_id = c.id AND ${DONE_E}) done_n, (SELECT COALESCE(SUM(e.amount),0) FROM return_events e WHERE e.case_id = c.id AND ${DONE_E}) done_amt,
      (SELECT MAX(${DONE_AT}) FROM return_events e WHERE e.case_id = c.id AND ${DONE_E}) done_at,
      (SELECT GROUP_CONCAT(DISTINCT COALESCE(e.charge_item,'הוראת קבע')) FROM return_events e WHERE e.case_id = c.id AND NOT ${DONE_E}) open_items
    ${FROM} WHERE ${w.join(' AND ')}`).all(...p);
  // הערות ותיעודי שיחה שהעובדים כתבו (3 האחרונים לכל תיק)
  const noteQ = db.prepare(`SELECT a.text, a.created_at, u.full_name who FROM actions a LEFT JOIN users u ON u.id = a.user_id
    WHERE a.case_id = ? AND a.user_id IS NOT NULL AND a.type IN ('note','call','call_no_answer','email','sms','meeting','payment_promise','payment') ORDER BY a.id DESC LIMIT 3`);
  for (const r of rows) {
    r.notes = noteQ.all(r.id).map((x) => ({ at: String(x.created_at || '').slice(0, 10), who: x.who || '', text: String(x.text || '').trim() }));
    r.open_amt = r2(r.total - r.done_amt); r.pct = r.total ? Math.round((100 * r.done_amt) / r.total) : 0;
    r.state = r.status === 'unresolvable' ? 'closed' : r.done_n >= r.n && r.n ? 'done' : r.done_n ? 'partial' : 'open';
  }
  const st = f.state ? rows.filter((r) => r.state === f.state) : rows;
  const order = { done: 0, partial: 1, open: 2, closed: 3 };
  st.sort((a, b) => order[a.state] - order[b.state] || b.open_amt - a.open_amt || String(a.full_name).localeCompare(String(b.full_name), 'he'));
  const sum = (k, list = st) => r2(list.reduce((a, r) => a + (r[k] || 0), 0));
  const cnt = (s) => st.filter((r) => r.state === s).length;
  return { rows: st, kpi: { cases: st.length, done: cnt('done'), partial: cnt('partial'), open: cnt('open'), closed: cnt('closed'), total: sum('total'), done_amt: sum('done_amt'), open_amt: sum('open_amt'), pct: sum('total') ? Math.round((100 * sum('done_amt')) / sum('total')) : 0 } };
}

// 3. גבייה לתקופה (לפי תאריך ההסדרה)
function period(sc, f) {
  const from = f.from || today().slice(0, 8) + '01', to = f.to || today();
  const { w, p } = baseWhere(sc, f);
  const W = `${w.join(' AND ')} AND ${DONE_E} AND substr(${DONE_AT},1,10) BETWEEN ? AND ?`;
  const P = [...p, from, to];
  const tot = db.prepare(`SELECT COUNT(*) n, COALESCE(SUM(e.amount),0) amt, COUNT(DISTINCT c.id) cases FROM return_events e JOIN cases c ON c.id = e.case_id JOIN contacts ct ON ct.id = c.contact_id LEFT JOIN sources s ON s.id = c.source_id LEFT JOIN users u ON u.id = c.assigned_user_id WHERE ${W}`).get(...P);
  const closed = db.prepare(`SELECT COUNT(*) n ${FROM} WHERE ${w.join(' AND ')} AND c.status = 'resolved' AND substr(c.resolved_at,1,10) BETWEEN ? AND ?`).get(...p, from, to).n;
  const g = (col) => db.prepare(`SELECT ${col} k, COUNT(*) n, COALESCE(SUM(e.amount),0) amt FROM return_events e JOIN cases c ON c.id = e.case_id JOIN contacts ct ON ct.id = c.contact_id LEFT JOIN sources s ON s.id = c.source_id LEFT JOIN users u ON u.id = c.assigned_user_id WHERE ${W} GROUP BY k ORDER BY amt DESC`).all(...P);
  const days = db.prepare(`SELECT substr(${DONE_AT},1,10) k, COUNT(*) n, COALESCE(SUM(e.amount),0) amt FROM return_events e JOIN cases c ON c.id = e.case_id JOIN contacts ct ON ct.id = c.contact_id LEFT JOIN sources s ON s.id = c.source_id LEFT JOIN users u ON u.id = c.assigned_user_id WHERE ${W} GROUP BY k ORDER BY k`).all(...P);
  const list = db.prepare(`SELECT substr(${DONE_AT},1,10) day, ct.full_name, s.name source_name, COALESCE(e.charge_item,'הוראת קבע') item, e.amount, u.full_name worker FROM return_events e JOIN cases c ON c.id = e.case_id JOIN contacts ct ON ct.id = c.contact_id LEFT JOIN sources s ON s.id = c.source_id LEFT JOIN users u ON u.id = c.assigned_user_id WHERE ${W} ORDER BY day DESC, ct.full_name LIMIT 1000`).all(...P);
  return { from, to, kpi: { n: tot.n, amt: r2(tot.amt), cases: tot.cases, closed }, bySource: g("COALESCE(s.name,'ללא סוג')"), byWorker: g("COALESCE(u.full_name,'ללא מטפל')"), days, list };
}

// 4. לפי עובד (בתקופה, אם נבחרה; אחרת – הכל)
function workers(sc, f) {
  const from = f.from || '0000-00-00', to = f.to || '9999-12-31';
  const { w, p } = baseWhere(sc, { ...f, worker: '' });
  const t = today();
  const us = db.prepare('SELECT id, full_name FROM users WHERE active = 1 ORDER BY full_name').all().filter((u) => !f.worker || +f.worker === u.id);
  const rows = us.map((u) => {
    const W = `${w.join(' AND ')} AND c.assigned_user_id = ?`, P = [...p, u.id];
    const c = db.prepare(`SELECT COUNT(*) n, SUM(CASE WHEN c.status IN ${OPEN} THEN 1 ELSE 0 END) open_n, SUM(CASE WHEN c.status = 'resolved' AND substr(c.resolved_at,1,10) BETWEEN ? AND ? THEN 1 ELSE 0 END) closed_n,
        SUM(CASE WHEN c.status IN ('new','in_progress') AND c.next_followup_date IS NOT NULL AND c.next_followup_date < ? THEN 1 ELSE 0 END) late_n ${FROM} WHERE ${W}`).get(from, to, t, ...P);
    const m = db.prepare(`SELECT COALESCE(SUM(e.amount),0) total, COALESCE(SUM(CASE WHEN ${DONE_E} THEN e.amount END),0) done_all,
        COALESCE(SUM(CASE WHEN ${DONE_E} AND substr(${DONE_AT},1,10) BETWEEN ? AND ? THEN e.amount END),0) done_amt
        FROM return_events e JOIN cases c ON c.id = e.case_id JOIN contacts ct ON ct.id = c.contact_id LEFT JOIN sources s ON s.id = c.source_id LEFT JOIN users u ON u.id = c.assigned_user_id WHERE ${W}`).get(from, to, ...P);
    const calls = db.prepare("SELECT COUNT(*) n FROM actions a WHERE a.user_id = ? AND a.type IN ('call','call_no_answer') AND substr(a.created_at,1,10) BETWEEN ? AND ?").get(u.id, from, to).n;
    return { name: u.full_name, cases: c.n || 0, open: c.open_n || 0, closed: c.closed_n || 0, late: c.late_n || 0, done_amt: r2(m.done_amt), total: r2(m.total), pct: m.total ? Math.round((100 * m.done_all) / m.total) : 0, calls };
  }).filter((r) => r.cases || r.calls);
  return { from: f.from || '', to: f.to || '', rows };
}

// 5. השוואה חודשית: חודש נבחר מול החודש שלפניו
function monthStats(sc, f, ym) {
  const { w, p } = baseWhere(sc, f);
  const W = w.join(' AND ');
  const ret = db.prepare(`SELECT COUNT(*) n, COALESCE(SUM(e.amount),0) amt, COALESCE(SUM(CASE WHEN ${DONE_E} THEN e.amount END),0) done_of FROM return_events e JOIN cases c ON c.id = e.case_id JOIN contacts ct ON ct.id = c.contact_id LEFT JOIN sources s ON s.id = c.source_id LEFT JOIN users u ON u.id = c.assigned_user_id WHERE ${W} AND substr(e.created_at,1,7) = ?`).get(...p, ym);
  const done = db.prepare(`SELECT COUNT(*) n, COALESCE(SUM(e.amount),0) amt FROM return_events e JOIN cases c ON c.id = e.case_id JOIN contacts ct ON ct.id = c.contact_id LEFT JOIN sources s ON s.id = c.source_id LEFT JOIN users u ON u.id = c.assigned_user_id WHERE ${W} AND ${DONE_E} AND substr(${DONE_AT},1,7) = ?`).get(...p, ym);
  const cases = db.prepare(`SELECT SUM(CASE WHEN substr(c.created_at,1,7) = ? THEN 1 ELSE 0 END) opened, SUM(CASE WHEN c.status = 'resolved' AND substr(c.resolved_at,1,7) = ? THEN 1 ELSE 0 END) closed ${FROM} WHERE ${W}`).get(ym, ym, ...p);
  const [y, m] = ym.split('-').map(Number);
  return { ym, label: `${HE_M[m - 1]} ${y}`, ret_n: ret.n, ret_amt: r2(ret.amt), done_n: done.n, done_amt: r2(done.amt), opened: cases.opened || 0, closed: cases.closed || 0, pct: ret.amt ? Math.round((100 * ret.done_of) / ret.amt) : 0 };
}
function monthly(sc, f) {
  const ym = /^\d{4}-\d{2}$/.test(f.month || '') ? f.month : today().slice(0, 7);
  const [y, m] = ym.split('-').map(Number); const pd = new Date(y, m - 2, 1);
  const prev = `${pd.getFullYear()}-${String(pd.getMonth() + 1).padStart(2, '0')}`;
  return { cur: monthStats(sc, f, ym), prev: monthStats(sc, f, prev) };
}

// 7. דף חשבון לאדם
function statement(contactId) {
  const ct = db.prepare('SELECT id, full_name, external_id, phone1, address, city FROM contacts WHERE id = ?').get(contactId);
  if (!ct) return null;
  const ev = db.prepare(`SELECT e.charge_date, COALESCE(e.charge_item,'הוראת קבע') item, e.amount, e.reason, s.name source_name, ${DONE_E} done, ${DONE_AT} done_at, c.status case_status
    FROM return_events e JOIN cases c ON c.id = e.case_id LEFT JOIN sources s ON s.id = c.source_id WHERE e.contact_id = ? AND c.status <> 'unresolvable' ORDER BY e.charge_date, e.id`).all(contactId);
  const done = r2(ev.filter((e) => e.done).reduce((a, e) => a + e.amount, 0)), open = r2(ev.filter((e) => !e.done).reduce((a, e) => a + e.amount, 0));
  return { contact: ct, events: ev, done, open, office: getSetting('office_phone') || '', org: getSetting('org_name') || '' };
}

// 6. Excel מלא: סיכום · הושלם · חלקית · לא הוסדר · כל ההוראות
async function excel(sc, f) {
  const pr = progress(sc, { ...f, state: '' });
  const wb = new ExcelJS.Workbook(); wb.creator = getSetting('org_name') || '';
  const sheet = (name, cols, rows, money = []) => {
    const ws = wb.addWorksheet(name, { views: [{ rightToLeft: true, state: 'frozen', ySplit: 1 }] });
    ws.columns = cols.map(([header, key, width]) => ({ header, key, width: width || 16 }));
    ws.getRow(1).font = { bold: true, color: { argb: 'FFFFFFFF' } };
    ws.getRow(1).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF' + (/^#[0-9a-f]{6}$/i.test(getSetting('rep_color') || '') ? getSetting('rep_color').slice(1).toUpperCase() : (getSetting('rep_style') === 'bw' ? '333333' : '0B3B8C')) } };
    rows.forEach((r) => ws.addRow(r));
    for (const k of money) ws.getColumn(k).numFmt = '₪#,##0.00';
    ws.autoFilter = { from: { row: 1, column: 1 }, to: { row: 1, column: cols.length } };
    return ws;
  };
  // סיכום לפי מוסד
  const bySrc = new Map();
  for (const r of pr.rows) { const k = r.source_name || 'ללא סוג'; const x = bySrc.get(k) || { source: k, cases: 0, done_cases: 0, partial: 0, open_cases: 0, total: 0, done_amt: 0, open_amt: 0 };
    x.cases++; x[r.state === 'done' ? 'done_cases' : r.state === 'partial' ? 'partial' : 'open_cases']++; x.total += r.total; x.done_amt += r.done_amt; x.open_amt += r.open_amt; bySrc.set(k, x); }
  const sumRows = [...bySrc.values()].map((x) => ({ ...x, pct: x.total ? Math.round((100 * x.done_amt) / x.total) / 100 : 0 }));
  const ws0 = sheet('סיכום', [['מוסד', 'source', 22], ['תיקים', 'cases', 9], ['הושלמו', 'done_cases', 9], ['חלקית', 'partial', 9], ['לא הוסדרו', 'open_cases', 11], ['חזר', 'total', 13], ['הוסדר', 'done_amt', 13], ['נשאר', 'open_amt', 13], ['% הוסדר', 'pct', 10]], sumRows, ['total', 'done_amt', 'open_amt']);
  ws0.getColumn('pct').numFmt = '0%';
  const caseCols = [['שם', 'full_name', 22], ['מזהה', 'external_id', 11], ['טלפון', 'phone1', 14], ['מוסד', 'source_name', 16], ['מטפל', 'worker', 15], ['הוראות', 'n', 8], ['חזר', 'total', 12], ['הוסדר', 'done_amt', 12], ['נשאר', 'open_amt', 12], ['% הוסדר', 'pct', 9], ['מצב', 'state_label', 14], ['מה נשאר', 'open_items', 30]];
  const rowsOf = (st) => pr.rows.filter((r) => !st || r.state === st).map((r) => ({ ...r, state_label: STATE_LABEL[r.state], pct: r.pct / 100 }));
  for (const [name, st] of [['הושלם לגמרי', 'done'], ['הוסדר חלקית', 'partial'], ['לא הוסדר', 'open'], ['כל התיקים', '']]) sheet(name, caseCols, rowsOf(st), ['total', 'done_amt', 'open_amt']).getColumn('pct').numFmt = '0%';
  const { w, p } = baseWhere(sc, f);
  const evs = db.prepare(`SELECT ct.full_name, ct.external_id, s.name source_name, u.full_name worker, e.charge_date, COALESCE(e.charge_item,'הוראת קבע') item, e.amount, e.reason,
      CASE WHEN ${DONE_E} THEN 'הוסדר' ELSE 'פתוח' END st, substr(${DONE_AT},1,10) done_at FROM return_events e JOIN cases c ON c.id = e.case_id JOIN contacts ct ON ct.id = c.contact_id LEFT JOIN sources s ON s.id = c.source_id LEFT JOIN users u ON u.id = c.assigned_user_id
      WHERE ${w.join(' AND ')} ORDER BY ct.full_name, e.charge_date`).all(...p);
  sheet('כל ההוראות', [['שם', 'full_name', 22], ['מזהה', 'external_id', 11], ['מוסד', 'source_name', 16], ['מטפל', 'worker', 15], ['תאריך חיוב', 'charge_date', 12], ['סעיף', 'item', 22], ['סכום', 'amount', 11], ['סיבה', 'reason', 22], ['מצב', 'st', 9], ['תאריך הסדרה', 'done_at', 12]], evs, ['amount']);
  return wb.xlsx.writeBuffer();
}

module.exports = { progress, period, workers, monthly, statement, excel, STATE_LABEL };
