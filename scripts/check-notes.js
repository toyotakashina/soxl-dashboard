'use strict';
// 判断材料(notes.json)の形を確かめる。公開ページに出すため、決めた形以外は通さない。
// 使い方: node scripts/check-notes.js notes.json
const fs = require('node:fs');
const { get } = require('../site/symbols.js');

function check(n) {
  const errors = [];
  const bad = (t) => errors.push(t);
  const only = (o, keys, at) => { for (const k of Object.keys(o)) if (!keys.includes(k)) bad(`${at}: 不明な項目 ${k}`); };
  const isDate = (d) => /^\d{4}-\d{2}-\d{2}$/.test(d) && !Number.isNaN(Date.parse(d));
  const text = (t, at, max = 160) => {
    if (typeof t !== 'string' || !t.trim() || t.length > max) return bad(`${at}: 1〜${max}文字の文章にする`);
    if (/[<>]/.test(t)) bad(`${at}: < と > は使えない`);
    if (/おすすめ|お勧め|推奨|買い時|売り時|買うべき|売るべき|買いましょう|売りましょう|必ず(儲|上が|利益)/.test(t)) bad(`${at}: 売買を勧める表現がある`);
  };
  const list = (a, at, min, max, fn) => {
    if (!Array.isArray(a) || a.length < min || a.length > max) return bad(`${at}: ${min}〜${max}件にする`);
    a.forEach((x, i) => fn(x, `${at}[${i}]`));
  };
  const events = (x, at) => { if (!x || !isDate(x.date)) return bad(`${at}: date は YYYY-MM-DD`); only(x, ['date', 'text'], at); text(x.text, at, 80); };
  const sources = (x, at) => {
    if (!x || !/^https:\/\/[^\s]+$/.test(x.url)) return bad(`${at}: url は https`);
    only(x, ['title', 'url'], at); text(x.title, at, 80);
  };

  if (!n || typeof n !== 'object' || !n.items) return ['全体の形が違う'];
  only(n, ['updated', 'previous', 'changes', 'market', 'items'], '全体');
  if (!isDate(n.updated)) bad('updated は YYYY-MM-DD');
  // 前回と比べたときだけ previous(前回の日付)を入れる。changes は全体、change は銘柄ごとの変化
  if (n.previous !== undefined && !(isDate(n.previous) && n.previous <= n.updated)) bad('previous は前回の updated の日付');
  if (n.changes !== undefined) list(n.changes, 'changes', 0, 3, (t, at) => text(t, at, 100));
  if (n.previous === undefined && (n.changes?.length || Object.values(n.items).some((it) => it?.change))) bad('変化を書くときは previous が要る');
  const m = n.market || {};
  only(m, ['points', 'events', 'sources'], 'market');
  list(m.points, 'market.points', 1, 4, text);
  list(m.events, 'market.events', 0, 5, events);
  list(m.sources, 'market.sources', 1, 5, sources);
  for (const [id, it] of Object.entries(n.items)) {
    if (!get(id)) { bad(`${id}: 一覧にない銘柄`); continue; }
    only(it, ['summary', 'change', 'good', 'risk', 'events', 'sources'], id);
    text(it.summary, `${id}.summary`);
    if (it.change !== undefined) text(it.change, `${id}.change`, 100);
    list(it.good, `${id}.good`, 1, 3, text);
    list(it.risk, `${id}.risk`, 1, 3, text);
    list(it.events, `${id}.events`, 0, 3, events);
    list(it.sources, `${id}.sources`, 1, 4, sources);
  }
  return errors;
}

module.exports = { check };
if (require.main === module) {
  let errors;
  try { errors = check(JSON.parse(fs.readFileSync(process.argv[2], 'utf8'))); } catch (e) { errors = [e.message]; }
  console.log(errors.length ? errors.join('\n') : 'OK');
  process.exitCode = errors.length ? 1 : 0;
}
