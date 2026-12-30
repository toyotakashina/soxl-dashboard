'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { build, fold } = require('../scripts/calendar.js');
const { reminderUrl } = require('../site/calc.js');

const tsmc = { date: '2027-01-14', text: 'TSMCの決算説明会, 半導体; 需要' };
const notes = { updated: '2026-12-30', market: { events: [{ date: '2027-01-08', text: '雇用統計' }, { date: '2027-01-18', text: '米国市場は休場' }] }, items: { SOXL: { events: [tsmc] }, SOXX: { events: [tsmc] }, QQQ: { events: [] } } };
const unfold = (t) => t.replace(/\r\n /g, '');

test('予定表: 形と中身', () => {
  const raw = build(notes, '20261230T000000Z');
  const t = unfold(raw);
  assert.ok(raw.startsWith('BEGIN:VCALENDAR\r\n') && raw.endsWith('END:VCALENDAR\r\n'));
  assert.ok(raw.split('\r\n').every((l) => Buffer.byteLength(l) <= 75 && !l.includes('\n')));
  assert.equal(t.split('BEGIN:VEVENT').length, t.split('END:VEVENT').length);
  assert.match(t, /DTSTART;VALUE=DATE:20270114\r\nDTEND;VALUE=DATE:20270115\r\nSUMMARY:\[SOXL・SOXX\] TSMCの決算説明会\\, 半導体\\; 需要/);
  assert.equal(t.split('TSMC').length, 2); // 銘柄が違っても1つにまとめる
  assert.ok(!t.includes('休場')); // 市場の休みは重ねない
  const ids = t.match(/UID:.*/g);
  assert.equal(new Set(ids).size, ids.length);
  assert.deepEqual(unfold(build(notes, 'x')).match(/UID:.*/g), ids); // 毎回同じ番号
});
test('予定表: 判断材料がなくても休みは入る', () => {
  assert.equal(build(null, 'x').split('BEGIN:VEVENT').length - 1, 12);
  assert.equal(fold('a'.repeat(100)).split('\r\n ').join(''), 'a'.repeat(100));
});
test('逆指値の期限のリンク', () => {
  const q = (e, t) => { const u = reminderUrl('SOXL', e, t); return u && new URL(u).searchParams; };
  assert.equal(q('2027-05-10', '2027-01-05').get('dates'), '20270503/20270504');
  assert.match(q('2027-05-10', '2027-01-05').get('text'), /SOXL.*5\/10/);
  assert.equal(q('2027-01-08', '2027-01-05').get('dates'), '20270105/20270106'); // 7日を切っていれば今日
  assert.equal(q('2027-01-04', '2027-01-05'), null);
  assert.equal(q('', '2027-01-05'), null);
});
