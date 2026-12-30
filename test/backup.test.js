'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const B = require('../site/backup.js');

const store = (o = {}) => { const m = new Map(Object.entries(o)); return { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => m.set(k, v), m }; };
const settings = { zoneLow: 10, zoneHigh: 20, target: 50, maxLoss: 100000, shares: 5, cost: 15, buyDate: '2026-01-05', buyRate: 150, stopPrice: 12, stopExpiry: '2026-06-30', savedOn: '2026-01-05' };
const full = () => store({ 'soxl-settings-v1': JSON.stringify(settings), 'settings-v1-NVDA': JSON.stringify({ ...settings, target: 60 }), 'soxl-sim-v1': JSON.stringify({ budget: '10万', sell: '30' }), other: 'x' });

test('控えを取って戻すと同じ内容になる', () => {
  const from = full();
  const { data } = B.parse(JSON.stringify(B.collect(from, '2026-01-06')));
  const to = store({ 'settings-v1-AMD': '残る' });
  B.restore(to, data);
  for (const k of ['soxl-settings-v1', 'settings-v1-NVDA', 'soxl-sim-v1']) assert.deepEqual(JSON.parse(to.getItem(k)), JSON.parse(from.getItem(k)));
  assert.equal(to.getItem('settings-v1-AMD'), '残る');
  assert.equal(to.m.size, 4); // 関係のない保存内容は含まない
});
test('空の端末と壊れた保存内容', () => {
  assert.ok(B.isEmpty(B.collect(store(), '2026-01-06')));
  assert.ok(B.isEmpty(B.collect(store({ 'soxl-settings-v1': '{壊れ' }), '2026-01-06')));
});
test('使えない控えは読まない', () => {
  const base = B.collect(full(), '2026-01-06');
  for (const t of ['abc', 'null', '[]', '{}', JSON.stringify({ ...base, app: 'x' }), JSON.stringify({ ...base, version: 2 }), JSON.stringify({ ...base, settings: {}, sim: {} })]) assert.ok(B.parse(t).error, t);
  const { data } = B.parse(JSON.stringify({ ...base, settings: { SOXL: { ...settings, stopExpiry: 5 }, NVDA: { ...settings, memo: '<b>' }, XXXX: settings }, sim: { SOXL: { budget: 'x'.repeat(99) } } }));
  assert.deepEqual(Object.keys(data.settings), ['NVDA']); // 期限の壊れた設定と、一覧にない銘柄は除く
  assert.equal(data.settings.NVDA.memo, undefined);
  assert.deepEqual(data.sim, {});
});
