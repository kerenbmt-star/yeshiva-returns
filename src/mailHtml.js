// עיצוב המייל (HTML) – לפי ההגדרות במסך "ניהול מיילים" ← עיצוב.
// המלל נכתב כטקסט רגיל; כאן הוא הופך למייל מעוצב: כותרת, גופן, צבעים, נקודות, קישורים ככפתורים, חתימה.
const { getSetting } = require('./db');

const DESIGN = {
  mail_style: 'classic', // classic = פס כותרת צבעוני | minimal = נקי עם קו דק | formal = רשמי במסגרת
  mail_font: 'Arial',
  mail_font_size: '16',
  mail_color: '#1d4ed8', // צבע ראשי (כותרת וכפתורים)
  mail_bg: '#f3f4f6', // רקע מסביב למייל
  mail_header_title: '', // ריק = שם השולח
  mail_header_sub: 'ישיבת נתיבות שלום סלונים',
  mail_logo: '1', // להציג את סמל המערכת בכותרת
  mail_footer: '', // ריק = שם השולח
  mail_footer_note: 'זהו מייל אוטומטי ממערכת ניהול החזרות.',
  mail_buttons: '1', // קישורים ככפתורים
};
const FONTS = {
  Arial: "Arial, 'Helvetica Neue', sans-serif",
  Heebo: "Heebo, Arial, sans-serif",
  Assistant: "Assistant, Arial, sans-serif",
  Rubik: "Rubik, Arial, sans-serif",
  'Frank Ruhl Libre': "'Frank Ruhl Libre', David, 'Times New Roman', serif",
  David: "David, 'Times New Roman', serif",
  Tahoma: 'Tahoma, Arial, sans-serif',
};
const GOOGLE_FONTS = ['Heebo', 'Assistant', 'Rubik', 'Frank Ruhl Libre'];
// קבוצות עיצוב: לכל קבוצה אפשר עיצוב משלה + שם שולח משלו (אחרת – כמו הכללי)
const GROUPS = {
  voicemail: ['voicemail'],
  worker: ['morning', 'nudge', 'urgent', 'stale', 'new_case', 'callback'],
  admin: ['dashboard', 'weekly', 'escalation', 'worker_alert', 'failures'],
  contact: ['contact_return', 'contact_reminder', 'contact_expiry'],
};
const groupOf = (kind) => Object.keys(GROUPS).find((g) => GROUPS[g].includes(kind)) || null;
function groupCfg(g) {
  if (!g) return null;
  try { const j = JSON.parse(getSetting('mail_design_' + g) || 'null'); return j && typeof j === 'object' ? j : null; } catch (_) { return null; }
}
// שם השולח לסוג מייל: של הקבוצה (אם הוגדר) או הכללי
const fromName = (kind) => { const c = groupCfg(groupOf(kind)); return (c && c.from_name) || getSetting('email_from_name') || getSetting('org_name') || ''; };
const design = (over = {}, group = null) => {
  const gc = groupCfg(group); const own = gc && gc.own ? gc : {};
  return Object.fromEntries(Object.keys(DESIGN).map((k) => [k, over[k] != null && over[k] !== '' ? String(over[k]) : own[k] != null && own[k] !== '' ? String(own[k]) : (getSetting(k) || DESIGN[k])]));
};
const escH = (s) => String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const color = (c, def) => (/^#[0-9a-f]{3,8}$/i.test(String(c || '')) ? c : def);

function render(subject, text, over = {}, group = null) {
  const d = design(over, group);
  const site = (getSetting('site_url') || '').replace(/\/$/, '');
  const from = (over && over.from_name) || ((groupCfg(group) || {}).from_name) || getSetting('email_from_name') || '';
  const c = color(d.mail_color, DESIGN.mail_color), bg = color(d.mail_bg, DESIGN.mail_bg);
  const size = Math.max(12, Math.min(22, +d.mail_font_size || 16));
  const font = FONTS[d.mail_font] || FONTS.Arial;
  const title = d.mail_header_title || from;
  const btn = (href, label) => `<a href="${escH(href)}" style="display:inline-block;background:${c};color:#ffffff;text-decoration:none;padding:10px 18px;border-radius:8px;font-weight:bold;margin:6px 0">${escH(label)}</a>`;
  // גוף: שורות, נקודות (•) כרשימה, קישורים
  const lines = String(text || '').split('\n');
  let html = '', inList = false;
  for (const raw of lines) {
    const line = raw.trimEnd();
    const bullet = /^\s*[•\-*]\s+/.test(line);
    if (bullet && !inList) { html += `<ul style="margin:6px 0 10px;padding-inline-start:22px">`; inList = true; }
    if (!bullet && inList) { html += '</ul>'; inList = false; }
    const urlM = line.match(/^(.*?)(https?:\/\/\S+)\s*$/);
    if (urlM && d.mail_buttons === '1') { html += `<p style="margin:10px 0">${btn(urlM[2], urlM[1].replace(/[:\s–-]+$/, '') || 'פתיחה במערכת')}</p>`; continue; }
    const content = escH(line.replace(/^\s*[•\-*]\s+/, '')).replace(/(https?:\/\/[^\s<]+)/g, `<a href="$1" style="color:${c}">$1</a>`);
    if (bullet) html += `<li style="margin:3px 0">${content}</li>`;
    else if (!line.trim()) html += '<div style="height:10px"></div>';
    else html += `<p style="margin:0 0 4px">${content}</p>`;
  }
  if (inList) html += '</ul>';
  const logo = d.mail_logo === '1' && site ? `<img src="${site}/favicon.ico" alt="" width="40" height="40" style="display:block;border-radius:8px;${d.mail_style === 'classic' ? 'background:#ffffff;padding:4px;' : ''}">` : '';
  const head = d.mail_style === 'classic'
    ? `<tr><td style="background:${c};padding:20px 26px;color:#ffffff"><table role="presentation" cellpadding="0" cellspacing="0"><tr>${logo ? `<td style="padding-inline-end:12px">${logo}</td>` : ''}<td><div style="font-size:${size + 4}px;font-weight:bold">${escH(title)}</div>${d.mail_header_sub ? `<div style="font-size:${size - 2}px;opacity:.9">${escH(d.mail_header_sub)}</div>` : ''}</td></tr></table></td></tr>`
    : d.mail_style === 'formal'
      ? `<tr><td style="padding:24px 26px 8px;text-align:center;border-bottom:2px solid ${c}">${logo ? `<div style="display:inline-block;margin-bottom:8px">${logo}</div>` : ''}<div style="font-size:${size + 5}px;font-weight:bold;color:${c}">${escH(title)}</div>${d.mail_header_sub ? `<div style="font-size:${size - 2}px;color:#6b7280;margin-bottom:10px">${escH(d.mail_header_sub)}</div>` : ''}</td></tr>`
      : `<tr><td style="border-top:4px solid ${c};padding:18px 26px 0"><table role="presentation" cellpadding="0" cellspacing="0"><tr>${logo ? `<td style="padding-inline-end:10px">${logo}</td>` : ''}<td style="font-size:${size + 1}px;font-weight:bold;color:#111827">${escH(title)}</td></tr></table></td></tr>`;
  const footer = `<tr><td style="padding:14px 26px 20px;border-top:1px solid #e5e7eb;color:#6b7280;font-size:${size - 3}px">${escH(d.mail_footer || from)}${d.mail_footer_note ? `<br>${escH(d.mail_footer_note)}` : ''}</td></tr>`;
  const gf = GOOGLE_FONTS.includes(d.mail_font) ? `<link href="https://fonts.googleapis.com/css2?family=${encodeURIComponent(d.mail_font)}:wght@400;700&display=swap" rel="stylesheet">` : '';
  return `<!doctype html><html dir="rtl" lang="he"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">${gf}<title>${escH(subject)}</title></head>
<body style="margin:0;padding:0;background:${bg}">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:${bg};padding:24px 10px" dir="rtl"><tr><td align="center">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:620px;background:#ffffff;border-radius:${d.mail_style === 'formal' ? '4px;border:1px solid #d1d5db' : '12px'};overflow:hidden;font-family:${font};font-size:${size}px;line-height:1.6;color:#111827;text-align:right" dir="rtl">
${head}
<tr><td style="padding:20px 26px 18px">${subject && d.mail_style !== 'formal' ? `<div style="font-size:${size + 2}px;font-weight:bold;margin-bottom:12px;color:#111827">${escH(subject)}</div>` : ''}${html}</td></tr>
${footer}
</table></td></tr></table></body></html>`;
}

module.exports = { DESIGN, FONTS, GROUPS, groupOf, groupCfg, fromName, render, design };
