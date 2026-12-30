'use strict';
// Googleカレンダーなどで購読する予定表(site/calendar.ics)を作る。
// 誰でも読めるので、市場の予定だけを入れる。個人の設定は扱わない。
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');

// NYSEの公式の予定(https://www.nyse.com/markets/hours-calendars、2026-12-30に確認)。2028年分は公式を見て足す
const HOLIDAYS = [
  ['2027-01-01', '元日'], ['2027-01-18', 'キング牧師の日'], ['2027-02-15', 'ワシントン誕生日'], ['2027-03-26', '聖金曜日'],
  ['2027-05-31', '戦没者追悼記念日'], ['2027-06-18', '奴隷解放記念日の振替'], ['2027-07-05', '独立記念日の振替'],
  ['2027-09-06', '労働者の日'], ['2027-11-25', '感謝祭'], ['2027-12-24', 'クリスマスの振替'],
];
const SHORT_DAYS = [['2027-11-26', '感謝祭の翌日']];
const PAGE = 'https://toyotakashina.github.io/soxl-dashboard/';

const compact = (d) => d.replaceAll('-', '');
const nextDay = (d) => new Date(Date.parse(d) + 86400000).toISOString().slice(0, 10);
const escape = (t) => t.replace(/\\/g, '\\\\').replace(/;/g, '\\;').replace(/,/g, '\\,').replace(/\r?\n/g, '\\n');

// 1行は75バイトまで。文字の途中では切らない
function fold(line) {
  const out = [];
  let cur = '', size = 0;
  for (const ch of line) {
    const n = Buffer.byteLength(ch);
    if (size + n > 74) { out.push(cur); cur = ''; size = 0; }
    cur += ch; size += n;
  }
  out.push(cur);
  return out.join('\r\n ');
}

function build(notes, stamp) {
  const lines = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//SOXL kanri//JA', 'CALSCALE:GREGORIAN', 'METHOD:PUBLISH',
    'X-WR-CALNAME:SOXL管理 市場の予定', 'X-WR-TIMEZONE:Asia/Tokyo', 'REFRESH-INTERVAL;VALUE=DURATION:PT12H', 'X-PUBLISHED-TTL:PT12H'];
  const add = (key, when, title, note) => lines.push('BEGIN:VEVENT',
    `UID:${crypto.createHash('sha256').update(key).digest('hex').slice(0, 32)}@soxl-kanri`, `DTSTAMP:${stamp}`, ...when,
    `SUMMARY:${escape(title)}`, `DESCRIPTION:${escape(note)}`, 'TRANSP:TRANSPARENT', 'END:VEVENT');
  const day = (d) => [`DTSTART;VALUE=DATE:${compact(d)}`, `DTEND;VALUE=DATE:${compact(nextDay(d))}`];
  const usDate = '日付は米国のものです。日本では、その日の夜から翌朝にあたります。';

  for (const [d, name] of HOLIDAYS) add(`holiday ${d}`, day(d), `米国市場は休み(${name})`, usDate);
  for (const [d, name] of SHORT_DAYS) add(`short ${d}`, day(d), `米国市場は短縮取引(${name})`, `日本時間の翌午前3時に終わります。${usDate}`);
  add('weekly', ['DTSTART:20270102T050000Z', 'DTEND:20270102T051000Z', 'RRULE:FREQ=WEEKLY;BYDAY=SA'], 'SOXL管理の更新を見る', `判断材料と模擬運用は、土曜の午前中に更新されます。\n${PAGE}`);

  // 同じ予定が複数の銘柄にあるときは1つにまとめる
  const events = new Map();
  const put = (e, id) => {
    const key = `${e.date} ${e.text}`;
    if (!events.has(key)) events.set(key, { ...e, ids: [] });
    events.get(key).ids.push(id);
  };
  for (const e of notes?.market?.events || []) put(e, '米国');
  for (const [id, it] of Object.entries(notes?.items || {})) for (const e of it.events || []) put(e, id);
  const holidays = new Set(HOLIDAYS.map(([d]) => d));
  for (const [key, e] of events) {
    if (holidays.has(e.date) && /休場|休み/.test(e.text)) continue; // 休みは上で入れている
    add(`event ${key}`, day(e.date), `[${e.ids.join('・')}] ${e.text}`, `${usDate}\n${notes.updated.replaceAll('-', '/')} にClaudeが調べた予定です。変わることがあるため、大事な日は公式の発表で確かめてください。\n${PAGE}`);
  }
  lines.push('END:VCALENDAR');
  return lines.map(fold).join('\r\n') + '\r\n';
}

module.exports = { build, fold };
if (require.main === module) {
  const site = path.join(__dirname, '..', 'site');
  let notes = null;
  try { notes = JSON.parse(fs.readFileSync(path.join(site, 'notes.json'), 'utf8')); } catch { console.log('判断材料がないため、市場の休みだけを入れます'); }
  const stamp = new Date().toISOString().replace(/[-:]|\.\d+/g, '');
  const ics = build(notes, stamp);
  fs.writeFileSync(path.join(site, 'calendar.ics'), ics);
  console.log(`予定 ${ics.split('BEGIN:VEVENT').length - 1}件`);
}
