'use strict';
// 会社の株価と業績を取得して site/companies.json に書く。1日1回、日本の取引終了後に更新する。
// --force を付けると、更新済みでも取り直す
const fs = require('node:fs');
const path = require('node:path');
const Companies = require('../site/companies.js');

const FILE = path.join(__dirname, '..', 'site', 'companies.json');
const DAY = 86400;
const TYPES = ['annualOperatingRevenue', 'annualOperatingIncome', 'annualNetIncome', 'annualStockholdersEquity', 'annualTotalAssets',
  'quarterlyOperatingRevenue', 'quarterlyNetIncome', 'quarterlyOrdinarySharesNumber', 'annualOrdinarySharesNumber', 'trailingNetIncome'];
const wait = (ms) => new Promise((ok) => setTimeout(ok, ms));

async function get(pathname) {
  let last;
  for (let i = 0; i < 3; i++) {
    try {
      const res = await fetch(`https://${i % 2 ? 'query2' : 'query1'}.finance.yahoo.com${pathname}`, { headers: { 'User-Agent': 'Mozilla/5.0' }, signal: AbortSignal.timeout(15000) });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      return await res.json();
    } catch (e) { last = e; if (i < 2) await wait(2000 * 2 ** i); }
  }
  throw last;
}

// いちばん最近の16時(日本時間)。これより後に取得済みなら取り直さない
function cutoff(now) {
  const shift = 9 * 3600 - 16 * 3600;
  return Math.floor((now + shift) / DAY) * DAY - shift;
}

// 株数は分割を反映済みで届く。最新だけ大きく違うのは元データの誤りなので、直前の値を使う
function soundShares(counts) {
  const [last, prev] = counts.slice(-2).reverse();
  return last && prev && Math.max(last.n / prev.n, prev.n / last.n) > 1.5 ? prev : last;
}

function build(c, chart, series, now) {
  const m = chart.meta;
  const closes = chart.indicators.quote[0].close.filter(Number.isFinite);
  const date = (sec) => new Date(sec * 1000).toLocaleDateString('en-CA', { timeZone: m.exchangeTimezoneName });
  const day = date(m.regularMarketTime);
  const before = chart.timestamp.map((t, i) => [date(t), chart.indicators.quote[0].close[i]]).filter(([d, v]) => Number.isFinite(v) && d < day);
  const v = {};
  for (const x of series) v[x.meta.type[0]] = (x[x.meta.type[0]] || []).filter(Boolean).map((p) => ({ end: p.asOfDate, n: p.reportedValue.raw, currency: p.currencyCode }));
  const at = (k, end) => v[k]?.find((p) => p.end === end)?.n ?? null;
  const lastOf = (k) => v[k]?.at(-1);
  const currency = c.us ? 'USD' : 'JPY';
  const sales = v.annualOperatingRevenue || [];
  if (!(m.regularMarketPrice > 0) || !before.length || !sales.length) throw new Error('株価か業績のデータが欠けています');
  if (m.currency !== currency || sales.some((p) => p.currency !== currency)) throw new Error('通貨が想定と違います');

  const years = sales.slice(-4).map((p) => ({ end: p.end, sales: p.n, operating: at('annualOperatingIncome', p.end), net: at('annualNetIncome', p.end) }));
  const q = lastOf('quarterlyOperatingRevenue');
  const prior = q && v.quarterlyOperatingRevenue.find((p) => p.end.slice(0, 7) === `${q.end.slice(0, 4) - 1}${q.end.slice(4, 7)}`);
  const counts = [...(v.annualOrdinarySharesNumber || []), ...(v.quarterlyOrdinarySharesNumber || [])].sort((a, b) => a.end.localeCompare(b.end));
  const shares = soundShares(counts);
  // 株数を調べた後に分割があると割安さの計算が狂うので、その間は出さない
  const split = Object.values(chart.events?.splits || {}).some((s) => shares && date(s.date) > shares.end);
  const end = years.at(-1).end;
  return {
    price: m.regularMarketPrice, prev: before.at(-1)[1], date: day, yearAgo: closes[0], currency, years,
    quarter: q && prior ? { end: q.end, sales: q.n, prior: prior.n } : null,
    // 権利日は毎年ほぼ同じ時期なので、同じ回を二重に数えないよう360日で区切る
    dividend: Number(Object.values(chart.events?.dividends || {}).filter((d) => d.date > now - 360 * DAY).reduce((s, d) => s + d.amount, 0).toFixed(4)),
    shares: split ? null : shares?.n ?? null,
    profit: (lastOf('trailingNetIncome') || lastOf('annualNetIncome'))?.n ?? null,
    equity: at('annualStockholdersEquity', end), assets: at('annualTotalAssets', end),
  };
}

async function main() {
  const now = Math.floor(Date.now() / 1000);
  let old = { rows: {} };
  try { old = JSON.parse(fs.readFileSync(FILE, 'utf8')); } catch { /* 初回 */ }
  if (!process.argv.includes('--force') && old.updatedAt >= cutoff(now)) { console.log('会社のデータは更新済みです'); return; }
  const rows = {};
  let failed = 0;
  for (const c of Companies.list) {
    const s = encodeURIComponent(Companies.yahoo(c));
    try {
      const [a, b] = await Promise.all([
        get(`/v8/finance/chart/${s}?range=1y&interval=1d&events=div%2Csplit`),
        get(`/ws/fundamentals-timeseries/v1/finance/timeseries/${s}?symbol=${s}&type=${TYPES.join(',')}&period1=1500000000&period2=${now}`),
      ]);
      const chart = a.chart.result[0], series = b.timeseries.result;
      rows[c.id] = build(c, chart, series, now);
      console.log(`${c.id} ${c.name} | ${chart.meta.longName} | ${rows[c.id].price}`);
    } catch (e) {
      failed++;
      if (old.rows[c.id]) rows[c.id] = old.rows[c.id]; // 取れなかった会社は前回の内容を残す
      console.error(`${c.id} ${c.name} は取得できませんでした: ${e.message}`);
    }
    await wait(300);
  }
  if (failed > Companies.list.length / 2) throw new Error('半分以上の会社を取得できなかったため、保存しません');
  fs.writeFileSync(FILE, JSON.stringify({ updatedAt: now, rows }) + '\n');
}

module.exports = { build, cutoff, soundShares };
if (require.main === module) main().catch((e) => { console.error(e.message); process.exitCode = 1; });
