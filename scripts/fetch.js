'use strict';
// 株価と為替だけを取得して site/ に書く。個人の設定は扱わない。
const fs = require('node:fs');
const path = require('node:path');
const Symbols = require('../site/symbols.js');
const { stats } = require('../site/calc.js');

async function chart(symbol, range) {
  let last;
  for (let i = 0; i < 4; i++) {
    try {
      const res = await fetch(
        `https://${i % 2 ? 'query2' : 'query1'}.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(symbol)}?range=${range}&interval=1d&events=split`,
        { headers: { 'User-Agent': 'Mozilla/5.0' }, signal: AbortSignal.timeout(15000) });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const r = (await res.json()).chart?.result?.[0];
      if (!r) throw new Error('応答が空です');
      return r;
    } catch (e) {
      last = e;
      if (i < 3) await new Promise((ok) => setTimeout(ok, 2000 * 2 ** i));
    }
  }
  throw new Error(`${symbol} の取得に失敗: ${last.message}`);
}

const nyDate = (sec) => new Date(sec * 1000).toLocaleDateString('en-CA', { timeZone: 'America/New_York' });
const round = (n, d) => Number(n.toFixed(d));

const write = (name, data) => fs.writeFileSync(path.join(__dirname, '..', 'site', name), JSON.stringify(data) + '\n');

function build(s, fx) {
  const price = s.meta.regularMarketPrice;
  const usdJpy = fx.meta.regularMarketPrice;
  const date = nyDate(s.meta.regularMarketTime);
  const closes = s.indicators.quote[0].close;
  const bars = s.timestamp
    .map((t, i) => [nyDate(t), closes[i]])
    .filter(([d, c]) => Number.isFinite(c) && d < date)
    .map(([d, c]) => [d, round(c, 2)]);
  if (!(price > 0) || !(usdJpy > 0) || !bars.length) throw new Error('株価か為替のデータが欠けています');
  bars.push([date, round(price, 2)]);
  // 日ごとの為替。購入日から当時の為替を調べるために使う
  const rates = fx.indicators.quote[0].close;
  const fxBars = fx.timestamp
    .map((t, i) => [new Date(t * 1000).toLocaleDateString('en-CA', { timeZone: 'Europe/London' }), rates[i]])
    .filter(([, c]) => Number.isFinite(c))
    .map(([d, c]) => [d, round(c, 2)]);
  return {
    price: round(price, 2),
    prevClose: bars.at(-2)[1],
    quoteTime: s.meta.regularMarketTime,
    updatedAt: Math.floor(Date.now() / 1000),
    usdJpy: round(usdJpy, 2),
    splits: Object.values(s.events?.splits || {}).map((x) => ({ date: nyDate(x.date), ratio: x.splitRatio })),
    bars,
    fx: fxBars,
  };
}

async function main() {
  const fx = await chart('JPY=X', '1y');
  const rows = {};
  for (const { id } of Symbols.list) {
    try {
      const data = build(await chart(id, '1y'), fx);
      write(Symbols.file(id), data);
      const t = stats(data.bars);
      rows[id] = { month: t.month, year: t.year, fromHigh: t.fromHigh, move: t.move };
      console.log(`${id} ${data.price} (${data.bars.at(-1)[0]})`);
    } catch (e) {
      if (id === 'SOXL') throw e;
      console.error(`${id} は飛ばします: ${e.message}`); // 1銘柄の失敗で全体を止めない
    }
  }
  write('summary.json', { updatedAt: Math.floor(Date.now() / 1000), rows });
}

main().catch((e) => { console.error(e.message); process.exitCode = 1; });
