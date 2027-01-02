'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const O = require('../site/order-calc.js');
const base = { type: 'buy', budget: 100000, shares: null, price: 33, stopKind: 'market', stopLimit: null, expiry: '', account: 'toku', settle: 'yen' };
const ctx = { id: 'SOXL', leveraged: true, price: 34, rate: 160, today: '2027-01-04', held: null };
const make = (i, c) => O.build({ ...base, ...i }, { ...ctx, ...c });
const levels = (r) => r.notes.map((n) => n.level);

test('数字の読み取り', () => {
  assert.deepEqual(['', '10万', '３５.５', '$1,200', '12口', '1.25万'].map(O.parse), [null, 100000, 35.5, 1200, 12, 12500]);
  assert.ok(Number.isNaN(O.parse('abc')));
});
test('買いの口数は予算に収まり、1口増やすと超える', () => {
  const r = make();
  assert.ok(r.total <= 100000);
  assert.ok(make({ shares: r.shares + 1 }).total > 100000);
  assert.equal(r.notes.length, 0);
  assert.deepEqual(r.rows.map((x) => x[0]), ['取引', 'ティッカー', '数量', '価格', '期間', '預り区分', '決済方法']);
  assert.match(make({ shares: r.shares + 1 }).notes[0].text, /予算/);
});
test('買いの指値の位置による注意', () => {
  assert.deepEqual(levels(make({ price: 34 })), ['warning']);
  assert.deepEqual(levels(make({ price: 35.69 })), ['warning']); // +4.97%
  assert.deepEqual(levels(make({ price: 35.7 })), ['critical']); // +5%
  assert.match(make({ price: 20 }).notes[0].text, /注文照会/);
});
test('基準値ごとの離れ具合', () => assert.deepEqual([25, 25.01, 50, 50.01].map(O.band), [10, 5, 5, 3]));
test('利益確定の指値が安すぎる・遠すぎる', () => {
  assert.equal(levels(make({ type: 'take', shares: 5, price: 32 }))[0], 'critical');
  assert.match(make({ type: 'take', shares: 5, price: 130 }).notes[0].text, /失効/);
  assert.ok(!levels(make({ type: 'take', shares: 5, price: 36 })).includes('warning'));
});
test('損切りの逆指値', () => {
  assert.match(make({ type: 'stop', shares: 5, price: 34 }).notes[0].text, /すぐに売れて/);
  const r = make({ type: 'stop', shares: 5, price: 24.5, expiry: '2027-03-31' });
  assert.match(make({ type: 'stop', shares: 5, price: 24.5 }).notes[0].text, /当日中/);
  assert.deepEqual(r.rows[3], ['価格', '逆指値を選ぶ', '参照価格 $24.50', '注文は 成行']);
  assert.deepEqual(levels(r), ['info', 'info']);
  assert.ok(make({ type: 'stop', shares: 5, price: 24.5, stopKind: 'limit', stopLimit: 25 }).error);
  assert.equal(make({ type: 'stop', shares: 5, price: 24.5, stopKind: 'limit', stopLimit: 24 }).rows[3][3], '注文は 指値 $24.00');
});
test('保有と損失上限との照合', () => {
  const held = { shares: 100, cost: 35, buyRate: 160, maxLoss: 100000 };
  assert.ok(levels(make({ type: 'stop', shares: 101, price: 24.5 }, { held })).includes('critical'));
  assert.match(make({ type: 'stop', shares: 100, price: 24.5 }, { held }).notes[0].text, /損失上限を超えます/);
  assert.equal(levels(make({ type: 'stop', shares: 100, price: 30 }, { held }))[0], 'info');
});
test('期限は平日90日まで', () => {
  assert.equal(O.weekdays('2027-01-04', '2027-01-08'), 5);
  assert.equal(O.weekdays('2027-01-02', '2027-01-04'), 1); // 土日は数えない
  assert.equal(O.weekdays('2027-01-04', '2027-05-07'), 90);
  assert.ok(!make({ expiry: '2027-05-07' }).error);
  assert.match(make({ expiry: '2027-05-10' }).error, /90日/);
  assert.match(make({ expiry: '2027-01-03' }).error, /今日以降/);
});
test('使えない入力は理由を出す', () => {
  for (const i of [{ price: null }, { price: 33.333 }, { price: 0 }, { price: NaN }, { budget: null }, { budget: 100 }, { shares: 1.5 }, { shares: 0 }, { account: 'nisa' }, { type: 'stop', shares: null }]) assert.ok(make(i).error, JSON.stringify(i));
  assert.ok(!make({ account: 'nisa' }, { id: 'VOO', leveraged: false }).error);
});
test('株価を読めなくても、口数を入れればメモは出る', () => {
  const r = make({ shares: 3 }, { price: undefined, rate: undefined });
  assert.equal(r.total, null);
  assert.equal(r.rows[2][1], '3口(株)');
});
