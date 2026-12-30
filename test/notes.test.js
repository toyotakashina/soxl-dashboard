'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { check } = require('../scripts/check-notes.js');

const item = () => ({ summary: '状況', good: ['良い点'], risk: ['注意点'], events: [{ date: '2026-01-05', text: '決算' }], sources: [{ title: '資料', url: 'https://example.com/a' }] });
const notes = (o = {}) => ({ updated: '2026-01-03', market: { points: ['全体'], events: [], sources: [{ title: '資料', url: 'https://example.com' }] }, items: { SOXL: { ...item(), ...o } } });

test('正しい形は通る', () => assert.deepEqual(check(notes()), []));
test('前回からの変化', () => {
  assert.deepEqual(check({ ...notes({ change: '決算を発表' }), previous: '2025-12-27', changes: ['利上げ'] }), []);
  assert.deepEqual(check({ ...notes(), previous: '2025-12-27', changes: [] }), []);
  assert.ok(check({ ...notes(), changes: ['利上げ'] }).length);
  assert.ok(check(notes({ change: '決算を発表' })).length);
  assert.ok(check({ ...notes(), previous: '2026-02-01' }).length);
  assert.ok(check({ ...notes(), previous: '2025-12-27', changes: ['a', 'b', 'c', 'd'] }).length);
});
test('形や内容の誤りは通さない', () => {
  for (const o of [
    { summary: '' }, { summary: '今が買い時です' }, { good: ['<b>x</b>'] }, { risk: [] }, { memo: 'x' },
    { events: [{ date: '1/5', text: '決算' }] }, { sources: [{ title: 'x', url: 'javascript:alert(1)' }] },
  ]) assert.ok(check(notes(o)).length, JSON.stringify(o));
  assert.ok(check({ ...notes(), items: { XXXX: item() } }).length);
  assert.ok(check(null).length);
});
