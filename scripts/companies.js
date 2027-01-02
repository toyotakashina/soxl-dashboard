'use strict';
// 会社の株価と業績を取得して site/co/ に書く。1日1回、日本の取引終了後に動く。
//   株価: 毎日、全社をまとめて取得  業績: 古い順に1日 MAX 社ずつ(およそ1週間で一巡)
// --all を付けると、全社の業績を一度に取り直す
const fs = require('node:fs');
const path = require('node:path');
const Companies = require('../site/companies.js');

const SITE = path.join(__dirname, '..', 'site');
const DIR = path.join(SITE, 'co');
const DAY = 86400;
const MAX = 800;
const LIMIT_MS = 6 * 60 * 1000; // 1回の実行で業績の取得に使う時間の上限
const TYPES = ['annualOperatingRevenue', 'annualOperatingIncome', 'annualNetIncome', 'annualStockholdersEquity', 'annualTotalAssets',
  'quarterlyOperatingRevenue', 'quarterlyOrdinarySharesNumber', 'annualOrdinarySharesNumber', 'trailingNetIncome'];
const wait = (ms) => new Promise((ok) => setTimeout(ok, ms));

async function get(pathname) {
  let last;
  for (let i = 0; i < 3; i++) {
    try {
      const res = await fetch(`https://${i % 2 ? 'query2' : 'query1'}.finance.yahoo.com${pathname}`, { headers: { 'User-Agent': 'Mozilla/5.0' }, signal: AbortSignal.timeout(15000) });
      if (res.status === 404) throw Object.assign(new Error('取扱いなし'), { missing: true });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      return await res.json();
    } catch (e) {
      if (e.missing) throw e;
      last = e;
      if (i < 2) await wait(2000 * 2 ** i);
    }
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

// 日足から、最新の株価とその前の取引日の終値を取り出す
function quote(chart) {
  const m = chart.meta;
  const date = (sec) => new Date(sec * 1000).toLocaleDateString('en-CA', { timeZone: m.exchangeTimezoneName });
  const day = date(m.regularMarketTime);
  const closes = chart.indicators.quote[0].close || [];
  const before = (chart.timestamp || []).map((t, i) => [date(t), closes[i]]).filter(([d, v]) => v > 0 && d < day);
  return { price: m.regularMarketPrice, prev: before.at(-1)?.[1] ?? null, date: day };
}

function build(c, chart, series, now) {
  const m = chart.meta;
  const q0 = quote(chart);
  const closes = (chart.indicators.quote[0].close || []).filter((n) => n > 0);
  const v = {};
  for (const x of series) v[x.meta.type[0]] = (x[x.meta.type[0]] || []).filter(Boolean).map((p) => ({ end: p.asOfDate, n: p.reportedValue.raw, currency: p.currencyCode }));
  const at = (k, end) => v[k]?.find((p) => p.end === end)?.n ?? null;
  const lastOf = (k) => v[k]?.at(-1);
  const currency = c.us ? 'USD' : 'JPY';
  const sales = v.annualOperatingRevenue || [];
  if (!(q0.price > 0)) throw new Error('株価のデータが欠けています');
  if (m.currency !== currency || sales.some((p) => p.currency !== currency)) throw new Error('通貨が想定と違います');

  const years = sales.slice(-4).map((p) => ({ end: p.end, sales: p.n, operating: at('annualOperatingIncome', p.end), net: at('annualNetIncome', p.end) }));
  const q = lastOf('quarterlyOperatingRevenue');
  const prior = q && v.quarterlyOperatingRevenue.find((p) => p.end.slice(0, 7) === `${q.end.slice(0, 4) - 1}${q.end.slice(4, 7)}`);
  const shares = soundShares([...(v.annualOrdinarySharesNumber || []), ...(v.quarterlyOrdinarySharesNumber || [])].sort((a, b) => a.end.localeCompare(b.end)));
  // 株数を調べた後に分割があると割安さの計算が狂うので、その間は出さない
  const iso = (sec) => new Date(sec * 1000).toISOString().slice(0, 10);
  const split = Object.values(chart.events?.splits || {}).some((s) => shares && iso(s.date) > shares.end);
  const end = years.at(-1)?.end;
  return {
    ...q0, yearAgo: closes.length > 200 ? closes[0] : null, currency, years,
    quarter: q && prior ? { end: q.end, sales: q.n, prior: prior.n } : null,
    // 権利日は毎年ほぼ同じ時期なので、同じ回を二重に数えないよう360日で区切る
    dividend: Number(Object.values(chart.events?.dividends || {}).filter((d) => d.date > now - 360 * DAY).reduce((s, d) => s + d.amount, 0).toFixed(4)),
    shares: split ? null : shares?.n ?? null,
    profit: (lastOf('trailingNetIncome') || lastOf('annualNetIncome'))?.n ?? null,
    equity: at('annualStockholdersEquity', end), assets: at('annualTotalAssets', end), got: now,
  };
}

// 株価が前回から大きく飛んだら、分割などの可能性があるので業績も取り直す
const jumped = (a, b) => a > 0 && b > 0 && Math.max(a / b, b / a) > 1.45;

async function workers(items, n, fn) {
  const queue = [...items];
  await Promise.all(Array.from({ length: n }, async () => { while (queue.length) if (await fn(queue.shift()) === false) queue.length = 0; }));
}

function load() {
  const rows = {};
  let meta = {};
  if (!fs.existsSync(DIR)) return { rows, meta };
  for (const f of fs.readdirSync(DIR)) {
    const d = JSON.parse(fs.readFileSync(path.join(DIR, f), 'utf8'));
    if (f === 'meta.json') meta = d; else Object.assign(rows, d);
  }
  return { rows, meta };
}

async function main() {
  const now = Math.floor(Date.now() / 1000);
  const all = process.argv.includes('--all');
  const { rows, meta } = load();
  if (!all && meta.updatedAt >= cutoff(now)) { console.log('会社のデータは更新済みです'); return; }
  const list = Companies.merge(JSON.parse(fs.readFileSync(path.join(SITE, 'listed.json'), 'utf8')).rows);
  const missing = meta.missing || {}; // 取扱いのない会社と、調べた日時

  // 1. 株価
  const urgent = new Set();
  const held = list.filter((c) => rows[c.id]?.price);
  const groups = [];
  for (let i = 0; i < held.length; i += 20) groups.push(held.slice(i, i + 20));
  let priced = 0;
  await workers(all ? [] : groups, 2, async (g) => {
    try {
      const d = await get(`/v7/finance/spark?symbols=${g.map((c) => encodeURIComponent(Companies.yahoo(c, rows[c.id].place))).join(',')}&range=5d&interval=1d`);
      const found = new Map(d.spark.result.map((x) => [x.symbol, x.response?.[0]]));
      for (const c of g) {
        const r = found.get(Companies.yahoo(c, rows[c.id].place));
        if (!r) continue;
        const q = quote(r);
        if (!(q.price > 0)) continue;
        if (jumped(q.price, rows[c.id].price)) { urgent.add(c.id); continue; }
        Object.assign(rows[c.id], q, { prev: q.prev ?? rows[c.id].prev });
        priced++;
      }
    } catch (e) { console.error(`株価: ${g[0].id}からの${g.length}社は取得できませんでした: ${e.message}`); }
    await wait(150);
  });
  if (held.length && !all) console.log(`株価 ${priced}/${held.length}社`);

  // 2. 業績。まだない会社、株価が飛んだ会社、よく見られる会社、古い順
  const known = new Set(Companies.known.map((c) => c.id));
  const age = (c) => (urgent.has(c.id) ? -2 : rows[c.id] ? rows[c.id].got : missing[c.id] ? missing[c.id] : known.has(c.id) ? -1 : 0);
  const targets = [...list].sort((a, b) => age(a) - age(b)).slice(0, all ? undefined : MAX);
  const start = Date.now();
  let ok = 0, bad = 0, streak = 0;
  await workers(targets, 2, async (c) => {
    if (!all && Date.now() - start > LIMIT_MS) return false;
    const fetchAt = async (place) => {
      const s = encodeURIComponent(Companies.yahoo(c, place));
      const [a, b] = await Promise.all([
        get(`/v8/finance/chart/${s}?range=1y&interval=1d&events=div%2Csplit`),
        get(`/ws/fundamentals-timeseries/v1/finance/timeseries/${s}?symbol=${s}&type=${TYPES.join(',')}&period1=1500000000&period2=${now}`),
      ]);
      const r = build(c, a.chart.result[0], b.timeseries.result, now);
      return place ? { ...r, place } : r;
    };
    try {
      let r = null;
      for (const place of c.us ? [''] : [rows[c.id]?.place || '', 'S', 'F']) {
        try { r = await fetchAt(place); break; } catch (e) { if (!e.missing || place === 'F' || c.us) throw e; }
      }
      rows[c.id] = r;
      delete missing[c.id];
      ok++; streak = 0;
    } catch (e) {
      bad++;
      if (e.missing) { missing[c.id] = now; streak = 0; } else streak++;
      if (bad <= 30) console.error(`${c.id} ${c.name}: ${e.message}`);
      if (streak >= 20) { console.error('続けて失敗したため、残りは次回にします'); return false; }
    }
    if ((ok + bad) % 500 === 0) console.log(`${ok + bad}/${targets.length}`);
    await wait(100);
    return true;
  });
  console.log(`業績 ${ok}社を更新、${bad}社は取得できず(前回の内容があれば残します)`);
  if (!priced && !ok) throw new Error('何も取得できなかったため、保存しません');

  const files = {};
  for (const c of list) if (rows[c.id]) (files[Companies.shard(c)] ??= {})[c.id] = rows[c.id];
  fs.rmSync(DIR, { recursive: true, force: true });
  fs.mkdirSync(DIR);
  for (const [k, d] of Object.entries(files)) fs.writeFileSync(path.join(DIR, `${k}.json`), JSON.stringify(d) + '\n');
  fs.writeFileSync(path.join(DIR, 'meta.json'), JSON.stringify({ updatedAt: now, missing }) + '\n');
  if (process.env.GITHUB_OUTPUT) fs.appendFileSync(process.env.GITHUB_OUTPUT, 'updated=true\n');
}

module.exports = { build, cutoff, soundShares, quote, jumped };
if (require.main === module) main().catch((e) => { console.error(e.message); process.exitCode = 1; });
