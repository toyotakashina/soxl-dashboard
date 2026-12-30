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
  assert.deepEqual(Object.keys(d).sort(), ['bars', 'fx', 'prevClose', 'price', 'quoteTime', 'splits', 'updatedAt', 'usdJpy']);
});

const sim = { budget: 300000, buy: 20, sell: 30, buyRate: 150, sellRate: 150, spread: 0 };
test('シミュレーション: 手計算と一致する', () => {
  const r = C.simulate(sim); // 99口: 1980ドル+手数料9.801ドル、売却2970ドル−手数料14.7015ドル
  assert.equal(r.shares, 99);
  assert.ok(Math.abs(r.paid - 1989.801 * 150) < 0.01);
  assert.ok(Math.abs(r.received - 2955.2985 * 150) < 0.01);
  assert.ok(Math.abs(r.net - (2955.2985 - 1989.801) * 150 * 0.79685) < 0.01);
});
test('シミュレーション: 損失に税はかからず、同値でも費用の分だけ負ける', () => {
  const r = C.simulate({ ...sim, sell: 20, spread: 0.25 });
  assert.equal(r.tax, 0);
  assert.ok(Math.abs(r.profit + r.buyFee + r.sellFee + r.fxCost) < 0.01);
});
test('シミュレーション: 手数料は上限22ドル、投資額以内で買える最大の口数', () => {
  const r = C.simulate({ ...sim, budget: 3000000 });
  assert.ok(Math.abs(r.buyFee - 22 * 150) < 0.01);
  for (const budget of [3100, 50000, 299999, 700000, 1234567, 3000000, 1e12]) {
    const x = C.simulate({ ...sim, budget, buy: 37.2, buyRate: 160.33, spread: 0.25 });
    const next = (x.shares + 1) * 37.2;
    assert.ok(x.paid <= budget && (next + Math.min(next * 0.00495, 22)) * 160.58 > budget, String(budget));
  }
});
test('シミュレーション: 損益ゼロの株価と全損', () => {
  const i = { ...sim, spread: 0.25 };
  assert.ok(Math.abs(C.simulate({ ...i, sell: C.simulate(i).breakEven }).profit) < 0.01);
  const zero = C.simulate({ ...i, sell: 0 });
  assert.equal(zero.net, -zero.paid);
});
test('購入日の為替', () => {
  const fx = [['2026-01-08', 150], ['2026-01-09', 151], ['2026-01-12', 152]];
  assert.equal(C.rateOn(fx, 155, '2026-01-09'), 151);
  assert.equal(C.rateOn(fx, 155, '2026-01-11'), 151); // 週末は直前の営業日
  assert.equal(C.rateOn(fx, 155, ''), 155);
  assert.equal(C.rateOn(fx, 155, '2025-12-31'), null);
  assert.equal(C.rateOn(undefined, 155, '2026-01-09'), null);
});
test('シミュレーション: 入力の検証', () => {
  assert.equal(C.validateSim(sim), null);
  assert.match(C.validateSim({ ...sim, budget: 1000 }), /1口も/);
  for (const o of [{ budget: NaN }, { buy: 0 }, { sell: NaN }, { buyRate: 0 }]) assert.ok(C.validateSim({ ...sim, ...o }));
});

test('状況の数字', () => {
  const day = (i) => new Date(Date.UTC(2026, 0, 1 + i)).toISOString().slice(0, 10);
  const t = C.stats(Array.from({ length: 250 }, (_, i) => [day(i), i === 249 ? 90 : 100]));
  assert.ok(Math.abs(t.fromHigh + 10) < 1e-9 && Math.abs(t.month + 10) < 1e-9 && Math.abs(t.worst + 10) < 1e-9);
  assert.ok(Math.abs(t.ma50 - (90 / 99.8 - 1) * 100) < 1e-9);
  assert.ok(Math.abs(t.move - 10 / 63) < 1e-9);
  assert.equal(t.worstDate, day(249));
  assert.match(C.trend(t), /下向き/);
  assert.match(C.trend({ ma50: -0.2, ma200: -0.2 }), /横ばい/);
  assert.match(C.trend({ ma50: 5, ma200: 8 }), /上向き/);
  assert.match(C.trend({ ma50: 5, ma200: -8 }), /50日の平均より高く、200日の平均より安い/);
  assert.equal(C.stats([['2026-01-01', 10], ['2026-01-02', 11]]).ma200, null);
});

test('損失から口数: 上限以内で最大の口数になる', () => {
  for (const [maxLoss, stopPercent, spread] of [[10000, 20, 0.25], [50000, 30, 0], [300000, 30, 0.25], [1000000, 5, 0.25]]) {
    const i = { maxLoss, stopPercent, buy: 37.2, buyRate: 162.45, sellRate: 162.45, spread };
    const r = C.sharesForLoss(i);
    const s = C.simulate({ ...i, budget: Math.ceil(r.paid), sell: r.stop });
    assert.equal(s.shares, r.shares); // 投資額に入れても同じ口数になる
    assert.ok(Math.abs(-s.net - r.loss) < 0.01 && r.loss <= maxLoss);
    const more = C.simulate({ ...i, budget: Math.ceil(r.paid * (r.shares + 1) / r.shares) + 10, sell: r.stop });
    assert.ok(more.shares > r.shares && -more.net > maxLoss);
  }
});
test('損失から口数: 1口も買えない場合と入力の誤り', () => {
  const i = { maxLoss: 100, stopPercent: 20, buy: 37.2, buyRate: 160, sellRate: 160, spread: 0 };
  assert.equal(C.sharesForLoss(i).shares, 0);
  assert.equal(C.sharesForLoss({ ...i, sellRate: 300 }), null);
  assert.equal(C.validateRisk(i), null);
  for (const o of [{ maxLoss: NaN }, { stopPercent: 0 }, { stopPercent: 100 }, { buy: 0 }, { buyRate: 1 }]) assert.ok(C.validateRisk({ ...i, ...o }));
});
