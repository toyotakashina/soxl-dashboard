'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const Companies = require('../site/companies.js');
const C = require('../site/company-calc.js');
const { build, cutoff, soundShares, quote, jumped } = require('../scripts/companies.js');
const { parse } = require('../scripts/listed.js');
const listed = require('../site/listed.json');
Companies.merge(listed.rows);

test('一覧に重複がなく、Yahooのコードに直せる', () => {
  assert.equal(new Set(Companies.list.map((c) => c.id)).size, Companies.list.length);
  assert.equal(Companies.yahoo(Companies.get('7203')), '7203.T');
  assert.equal(Companies.yahoo(Companies.get('NVDA')), 'NVDA');
});
test('ひらがな、全角、コードで探せる', () => {
  assert.ok(Companies.search('とよた').map((c) => c.id).includes('7203'));
  for (const q of ['神戸物産', 'こうべぶっさん', 'コウベブツサン', '3038', '３０３８']) assert.equal(Companies.search(q)[0].id, '3038', q);
  assert.equal(Companies.search('ＮＴＴ')[0].id, '9432');
  assert.deepEqual(Companies.search('7203').map((c) => c.id), ['7203']);
  assert.equal(Companies.search('285a')[0].id, '285A');
  assert.ok(Companies.search('銀行').length >= 30);
  assert.equal(Companies.search(' ').length, 0);
});
test('一覧はコードの重複がなく、呼び名と説明を重ねる', () => {
  assert.ok(listed.rows.length > 3000);
  assert.equal(new Set(listed.rows.map((r) => r[0])).size, listed.rows.length);
  assert.deepEqual(Companies.known.filter((c) => !Companies.get(c.id)).map((c) => c.id), []);
  assert.match(Companies.get('7203').about, /ハイブリッド/);
  assert.equal(Companies.get('3038').sector, '卸売業');
  assert.deepEqual([Companies.shard(Companies.get('3038')), Companies.shard(Companies.get('285A')), Companies.shard(Companies.get('NVDA'))], ['30', '28', 'US']);
});
test('半導体の区分は、すべて一覧にある会社で重複がない', () => {
  const ids = Object.values(Companies.chips).flat();
  assert.equal(new Set(ids).size, ids.length);
  assert.deepEqual(ids.filter((id) => !Companies.get(id)?.chip), []);
  const hits = Companies.search('半導体').map((c) => c.id);
  assert.ok(ids.every((id) => hits.includes(id)));
});
test('EDINETの一覧から、上場会社の普通株だけを取り出す', () => {
  const row = (...v) => v.map((x) => `"${x}"`).join(',');
  const csv = ['ダウンロード実行日,2027年01月02日現在,件数,4件', 'ＥＤＩＮＥＴコード,上場区分,提出者名,提出者名（ヨミ）,提出者業種,証券コード',
    row('E1', '上場', '株式会社テスト, 社', 'カブシキガイシヤテスト', '小売業', '13010'), row('E2', '非上場', 'B', 'ビー', '小売業', '13020'),
    row('E3', '上場', 'C', 'シー', '小売業', ''), row('E4', '上場', 'Ａ　Ｂ株式会社', 'エービーカブシキガイシャ', '化学', '130A0')].join('\r\n');
  assert.deepEqual(parse(csv), { asOf: '2027-01-02', rows: [['1301', 'テスト, 社', 'テスト', '小売業'], ['130A', 'A B', 'エービー', '化学']] });
});
test('株価だけの更新と、分割らしい動きの見分け', () => {
  assert.deepEqual(quote(chart()), { price: 110, prev: 100, date: '2026-12-30' });
  assert.ok(jumped(100, 205) && jumped(300, 100));
  assert.ok(!jumped(100, 130));
});
test('金額の表示', () => {
  assert.equal(C.money(50.68e12, 'JPY'), '50.7兆円');
  assert.equal(C.money(2.44e12, 'JPY'), '2.44兆円');
  assert.equal(C.money(-326.87e9, 'JPY'), '−3,269億円');
  assert.equal(C.money(215.94e9, 'USD'), '2,159億ドル');
  assert.equal(C.money(null, 'JPY'), '—');
});
test('前の年度と比べた文章', () => {
  const y = (end, sales, net) => ({ end, sales, operating: null, net });
  assert.equal(C.summary([y('2025-03-31', 100, 10), y('2026-03-31', 120, 8)]), '26年3月期の売上は前の年度と比べて約20%増えました。最後に残る利益は約20%減りました。');
  assert.match(C.summary([y('2025-03-31', 100, 10), y('2026-03-31', 100.5, -5)]), /ほぼ同じでした。.*黒字から赤字/);
  assert.match(C.summary([y('2025-03-31', 100, -1), y('2026-03-31', 90, 5)]), /赤字から黒字/);
  assert.match(C.summary([y('2025-03-31', 100, -1), y('2026-03-31', 90, -5)]), /2年続けて赤字/);
});
test('指標。赤字ならPERを出さない', () => {
  assert.equal(C.metrics({ price: 1, shares: 10, profit: 500, equity: 5000, assets: 9000, dividend: 3, years: [] }).per, null); // 極端な値は出さない
  assert.equal(C.metrics({ price: 1, shares: null, profit: null, equity: null, assets: null, dividend: 0, years: [] }).loss, false);
  const r = { price: 100, shares: 10, profit: 50, equity: 500, assets: 1000, dividend: 3, years: [{ sales: 200, operating: 20 }] };
  assert.deepEqual(C.metrics(r), { per: 20, loss: false, pbr: 2, yield: 3, equityRatio: 50, margin: 10 });
  assert.equal(C.metrics({ ...r, profit: -5 }).per, null);
  assert.equal(C.metrics({ ...r, shares: null }).pbr, null);
});
test('更新は日本時間16時で区切る', () => {
  const t = (s) => Date.parse(s) / 1000;
  assert.equal(cutoff(t('2027-01-04T22:11:00+09:00')), t('2027-01-04T16:00:00+09:00'));
  assert.equal(cutoff(t('2027-01-05T06:00:00+09:00')), t('2027-01-04T16:00:00+09:00'));
});
test('最新の株数だけが大きく違うときは直前の値を使う', () => {
  assert.equal(soundShares([{ end: 'a', n: 1827 }, { end: 'b', n: 144 }]).n, 1827);
  assert.equal(soundShares([{ end: 'a', n: 1827 }, { end: 'b', n: 1830 }]).n, 1830);
  assert.equal(soundShares([]), undefined);
});

const day = (s) => Date.parse(`${s}T06:30:00Z`) / 1000;
const serie = (type, rows) => ({ meta: { type: [type] }, [type]: rows.map(([asOfDate, raw]) => ({ asOfDate, currencyCode: 'JPY', reportedValue: { raw } })) });
const chart = (events = {}) => ({
  meta: { regularMarketPrice: 110, regularMarketTime: day('2026-12-30'), currency: 'JPY', exchangeTimezoneName: 'Asia/Tokyo' },
  timestamp: [day('2026-01-05'), day('2026-12-29'), day('2026-12-30')],
  indicators: { quote: [{ close: [80, 100, 110] }] }, events,
});
const series = [
  serie('annualOperatingRevenue', [['2025-03-31', 900], ['2026-03-31', 1000]]), serie('annualNetIncome', [['2026-03-31', 90]]),
  serie('annualOrdinarySharesNumber', [['2026-03-31', 10]]),
  serie('quarterlyOperatingRevenue', [['2025-09-30', 200], ['2026-09-30', 250]]),
];
test('取得したデータの組み立て', () => {
  const r = build(Companies.get('7203'), chart({ dividends: { a: { amount: 2, date: day('2026-09-29') }, b: { amount: 5, date: day('2025-12-30') } } }), series, day('2027-01-02'));
  assert.equal(r.prev, 100);
  assert.equal(r.dividend, 2);
  assert.deepEqual(r.quarter, { end: '2026-09-30', sales: 250, prior: 200 });
  assert.deepEqual(r.years.map((y) => y.net), [null, 90]);
  assert.equal(r.shares, 10);
});
test('業績がなくても株価だけで組み立てる', () => {
  const r = build(Companies.get('3038'), chart(), [], day('2027-01-02'));
  assert.deepEqual([r.price, r.years.length, r.shares, r.profit, r.yearAgo], [110, 0, null, null, null]);
  assert.equal(C.summary(r.years), '');
});
test('株数を調べた後に分割があれば株数を使わない。通貨違いは止める', () => {
  const split = chart({ splits: { a: { date: day('2026-10-01') } } });
  assert.equal(build(Companies.get('7203'), split, series, day('2027-01-02')).shares, null);
  assert.throws(() => build(Companies.get('NVDA'), chart(), series, day('2027-01-02')), /通貨/);
});
