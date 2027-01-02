'use strict';
// 上場会社の一覧 site/listed.json を作る。
// EDINET(金融庁)の「EDINETコードリスト」を手でダウンロードし、そのzipを渡す:
//   node scripts/listed.js Edinetcode.zip
// EDINETは機械的な取得を禁じているため、自動では取りに行かない。年に数回、手で更新する。
const fs = require('node:fs');
const path = require('node:path');
const { unzip } = require('./zip.js');

const clean = (t) => t.normalize('NFKC').replace(/株式会社|\(株\)/g, '').replace(/\s+/g, ' ').trim();
const reading = (t) => t.normalize('NFKC').replace(/カブシキ[ガカ]イシ[ャヤ]/g, '').replace(/[\s・]/g, '');

function parse(csv) {
  const lines = csv.split(/\r?\n/).map((l) => [...l.matchAll(/("(?:[^"]|"")*"|[^,]*)(?:,|$)/g)].map((m) => m[1].replace(/^"|"$/g, '').replaceAll('""', '"')));
  const head = lines[1];
  const at = Object.fromEntries(['上場区分', '提出者名', '提出者名(ヨミ)', '提出者業種', '証券コード'].map((k) => [k, head.findIndex((h) => h.normalize('NFKC') === k)]));
  if (Object.values(at).includes(-1)) throw new Error('一覧の列の名前が変わっています');
  const rows = lines.slice(2).filter((r) => r[at['上場区分']] === '上場' && /^[0-9][0-9A-Z]{3}0$/.test(r[at['証券コード']]))
    .map((r) => [r[at['証券コード']].slice(0, 4), clean(r[at['提出者名']]), reading(r[at['提出者名(ヨミ)']]), r[at['提出者業種']]]);
  return { asOf: lines[0][1].match(/(\d+)年(\d+)月(\d+)日/).slice(1).join('-'), rows: [...new Map(rows.map((r) => [r[0], r])).values()].sort((a, b) => (a[0] < b[0] ? -1 : 1)) };
}
module.exports = { parse };
if (require.main === module) {
  const files = unzip(fs.readFileSync(process.argv[2]));
  const out = parse(new TextDecoder('shift_jis').decode(Object.values(files)[0]));
  if (out.rows.length < 3000) throw new Error(`会社が少なすぎます: ${out.rows.length}社`);
  fs.writeFileSync(path.join(__dirname, '..', 'site', 'listed.json'), JSON.stringify(out).replaceAll('],[', '],\n[') + '\n');
  console.log(`${out.asOf} 時点 ${out.rows.length}社`);
}
