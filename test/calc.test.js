'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const C = require('../site/calc.js');

const base = { zoneLow: 10, zoneHigh: 20, target: 50, maxLoss: 100000, shares: 100, cost: 20, buyRate: 150, stopPrice: 15, stopExpiry: '2026-06-30' };

test('損益は手数料と為替を含む', () => {
  assert.ok(Math.abs(C.profitJpy(base, 20, 150) + 2 * 9.9 * 150) < 0.01);
  assert.ok(C.profitJpy(base, 21, 130) < 0);
});
test('上限価格で損失がちょうど上限になる', () => {
  assert.ok(Math.abs(C.profitJpy(base, C.limitPrice(base, 150, 100000), 150) + 100000) < 1);
  assert.equal(C.limitPrice(base, 150, 400000), 0);
});
test('購入ゾーンの判定', () => {
  assert.equal(C.zoneStatus(20, 10, 20).state, 'inside');
  assert.equal(C.zoneStatus(10, 10, 20).state, 'inside');
  assert.equal(C.zoneStatus(21, 10, 20).state, 'above');
  assert.equal(C.zoneStatus(9, 10, 20).state, 'below');
});
test('逆指値の警告', () => {
  const st = (o, price = 18, today = '2026-05-01') => C.stopStatus({ ...base, ...o }, price, 150, today);
  assert.equal(st({}).level, 'good');
  assert.match(st({ stopPrice: 0 }).text, /未登録/);
  assert.match(st({}, 18, '2026-07-01').text, /切れて/);
  assert.match(st({}, 18, '2026-06-20').text, /あと10日/);
  assert.match(st({}, 15).text, /確認/);
  assert.match(st({ stopPrice: 11 }).text, /上限を超え/);
});
test('入力の検証', () => {
  assert.equal(C.validate(base), null);
  assert.equal(C.validate({ ...base, shares: 0, cost: 0, buyRate: 0 }), null);
  assert.ok(C.validate({ ...base, zoneLow: 30 }));
  assert.ok(C.validate({ ...base, buyRate: 0 }));
  assert.ok(C.validate({ ...base, stopExpiry: '' }));
});
test('公開データに含むのは株価と為替だけ', () => {
  const d = JSON.parse(fs.readFileSync(path.join(__dirname, '../site/data.json'), 'utf8'));
  assert.deepEqual(Object.keys(d).sort(), ['bars', 'prevClose', 'price', 'quoteTime', 'splits', 'updatedAt', 'usdJpy']);
});
