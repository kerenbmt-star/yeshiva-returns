// חיובים שנמחקו בעבר וחזרו אחר כך בייבוא (לפני התיקון). קריאה בלבד – לא מוחק כלום.
// before: רק מחיקות שנעשו לפני התאריך הזה (מחיקות של היום עצמו אולי היו מחיקה+ייבוא מחדש בכוונה)
const { db } = require('./db');
const { coreKey } = require('./importer');
function find({ before }) {
  const recs = db.prepare("SELECT kind, snapshot_json, created_at FROM deleted_records WHERE kind IN ('event','case') AND created_at < ?").all(before);
  const ext = db.prepare('SELECT external_id, full_name FROM contacts WHERE id = ?');
  const deleted = new Map(); let noDate = 0;
  for (const r of recs) {
    let evs = []; try { const j = JSON.parse(r.snapshot_json || '{}'); evs = r.kind === 'event' ? [j] : (j.events || []); } catch (_) { /* */ }
    for (const e of evs) {
      const c = ext.get(e.contact_id); if (!c) continue;
      const k = coreKey(e.source_id, c.external_id, e.charge_date, e.amount, e.charge_item);
      if (!k) { noDate++; continue; }
      if (!deleted.has(k) || deleted.get(k) > r.created_at) deleted.set(k, r.created_at);
    }
  }
  const out = [];
  const rows = db.prepare(`SELECT e.id, e.case_id, e.source_id, e.charge_date, e.amount, e.charge_item, e.created_at, c.external_id, c.full_name
    FROM return_events e JOIN contacts c ON c.id = e.contact_id WHERE e.charge_date IS NOT NULL`).all();
  for (const e of rows) {
    const k = coreKey(e.source_id, e.external_id, e.charge_date, e.amount, e.charge_item);
    const at = deleted.get(k);
    if (at && e.created_at > at) out.push({ id: e.id, case_id: e.case_id, name: e.full_name, ext: e.external_id, date: e.charge_date, amount: e.amount, item: e.charge_item, deleted_at: at, back_at: e.created_at });
  }
  return { list: out, noDate, deletedKeys: deleted.size };
}
module.exports = { find };
