// דוגמאות קול: כמה צינתוקים קצרים לטלפון אחד, כל אחד בקול אחר – כדי לבחור את הקול שאוהבים.
// 1 = הקראת קמפיין (כמו בהתחלה), 2..N = שלוחות דוגמה נפרדות (ivr2:/98/N), כל אחת עם קול אחר.
const { getSetting, setSetting } = require('./db');
const Y = () => require('./yemot');
const VOICES = [
  { n: 2, voice: '', label: 'הקול הרגיל של ימות המשיח' },
  { n: 3, voice: 'Jacob', label: 'קול יעקב' },
  { n: 4, voice: 'Gilad', label: 'קול גלעד' },
];
const sampleText = (n) => `שלום וברכה. זוהי דוגמת קול מספר ${n}. לידיעתך, הוראת הקבע שלך לתלמוד תורה סלונים לא כובדה, והתשלום על סך 354 שקלים לא הושלם. נשמח שתסדיר בהקדם. תודה רבה. להשארת הודעה הקישו 1. למעבר למשרד הקישו 2.`;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let running = false;

async function setupFolders(site) {
  // לא דורסים שלוחה קיימת שאינה שלנו
  for (const v of VOICES) {
    let cur = ''; try { cur = String((await Y().call('GetTextFile', { what: `ivr2:/98/${v.n}/ext.ini` })).contents || ''); } catch (_) { cur = ''; }
    if (cur && !cur.includes('sample=')) throw new Error(`שלוחה 98/${v.n} כבר בשימוש – לא דורסים`);
  }
  for (const v of VOICES) {
    const ini = ['type=api', `api_link=${site}/api/yemot/ivr`, `api_add_0=key=${Y().ivrSecret()}`, `api_add_1=sample=${v.n}`, 'api_hangup_send=yes', 'api_say_tts=no', ...(v.voice ? [`voice=${v.voice}`] : [])].join('\n');
    await Y().call('UploadTextFile', { what: `ivr2:/98/${v.n}/ext.ini`, contents: ini });
  }
}
// מחכים שהדוגמה הסתיימה (ניתוק) לפני הבאה – שלא יצלצלו שתי שיחות יחד
async function waitDone(n, ms = 120000) {
  const t = Date.now();
  while (Date.now() - t < ms) { await sleep(3000); if (getSetting('voice_sample_done') === String(n)) return true; }
  return false;
}
async function run(phone) {
  if (running) throw new Error('דוגמאות הקול כבר בשליחה');
  running = true;
  try {
    const site = (getSetting('site_url') || '').replace(/\/$/, '');
    if (!site) throw new Error('חסרה כתובת האתר');
    await setupFolders(site);
    const ph = Y().normPhone(phone);
    // 1 – הקראת קמפיין (הדרך של ההתחלה)
    try {
      const tid = (getSetting('yemot_template_pool') || '').split(',').filter(Boolean)[0] || getSetting('yemot_template_id');
      if (tid) { console.log('[samples] 1 campaign'); await Y().sendOne(tid, ph, sampleText(1)); await sleep(5000); }
      else console.log('[samples] no campaign template – skipping 1');
    } catch (e) { console.error('[samples] campaign failed', e.message); }
    for (const v of VOICES) {
      setSetting('voice_sample_done', '');
      console.log('[samples]', v.n, v.voice || 'default');
      await Y().call('CallExtensionBridging', { phones: ph, ivrPath: `ivr2:/98/${v.n}`, callsTimeOut: '30', ...(getSetting('yemot_caller_id') ? { callerId: getSetting('yemot_caller_id') } : {}) });
      await waitDone(v.n);
      await sleep(5000);
    }
    console.log('[samples] done');
  } finally { running = false; }
}
// מה שימות שואלים בשלוחת הדוגמה
function handle(q) {
  const n = String(q.sample).replace(/\D/g, '');
  if (q.hangup === 'yes') { setSetting('voice_sample_done', n); return 'ok'; }
  return `id_list_message=t-${sampleText(n).replace(/[.,]/g, ' ').replace(/\s+/g, ' ')}&go_to_folder=hangup`;
}
module.exports = { run, handle, VOICES };
