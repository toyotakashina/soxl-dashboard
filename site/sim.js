'use strict';
let symbol = Symbols.current();
const simKey = () => (symbol === 'SOXL' ? 'soxl-sim-v1' : `sim-v1-${symbol}`);
const FIELDS = ['budget', 'buy', 'sell', 'buyRate', 'sellRate', 'settle'];
const $ = (id) => document.getElementById(id);
const yen = (n) => `${Math.round(Math.abs(n)).toLocaleString('ja-JP')}円`;
const signedYen = (n) => (Math.round(n) === 0 ? '0円' : `${n > 0 ? '+' : '−'}${yen(n)}`);
const latest = { buy: null, buyRate: null, sellRate: null }; // 自動で入れる最新の値
const auto = new Set(); // 自動で入れたままの欄(古い値が残らないよう保存しない)

// 全角の数字、カンマ、単位が混ざっていても読む。空欄は null、読めなければ NaN
function number(id) {
  const t = $(id).value.normalize('NFKC').replace(/[,\s円$ドル]/g, '');
  if (!t) return null;
  const man = t.match(/^(\d+(?:\.\d+)?)万$/);
  return man ? Number(man[1]) * 10000 : /^\d*\.?\d+$/.test(t) ? Number(t) : NaN;
}

function rows(list) {
  $('details').replaceChildren(...list.map(([k, v]) => {
    const row = document.createElement('div');
    const dt = document.createElement('dt'); dt.textContent = k;
    const dd = document.createElement('dd'); dd.textContent = v;
    row.append(dt, dd);
    return row;
  }));
}

function update() {
  const i = {
    budget: number('budget'), buy: number('buy') ?? latest.buy, sell: number('sell'),
    buyRate: number('buyRate') ?? latest.buyRate, sellRate: number('sellRate') ?? latest.sellRate,
    spread: $('settle').value === 'yen' ? 0.25 : 0,
  };
  const missing = [['budget', '投資額'], ['buy', '購入時の株価'], ['sell', '売却時の株価'], ['buyRate', '購入時の為替'], ['sellRate', '売却時の為替']]
    .filter(([k]) => i[k] === null).map(([, name]) => name);
  const error = missing.length ? `${missing.join('と')}を入力すると、ここに損益が出ます。` : Calc.validateSim(i);
  $('message').hidden = !error;
  $('message').textContent = error || '';
  $('result').hidden = !!error;
  if (error) return;

  const r = Calc.simulate(i);
  $('netLabel').textContent = r.net >= 0 ? '実際に得られる利益(手数料と税金を引いた後)' : '実際の損失(手数料を含む)';
  $('net').textContent = signedYen(r.net);
  $('netSub').textContent = `支払った金額に対して ${r.net >= 0 ? '+' : '−'}${Math.abs(r.net / r.paid * 100).toFixed(1)}%`;
  rows([
    ['買える口数', `${r.shares.toLocaleString('ja-JP')}口`],
    ['支払う金額(手数料込み)', yen(r.paid)],
    ['使わずに残る金額', yen(i.budget - r.paid)],
    ['売って受け取る金額(手数料を引いた後)', yen(r.received)],
    ['購入手数料', yen(r.buyFee)],
    ['売却手数料', yen(r.sellFee)],
    ['為替の費用', yen(r.fxCost)],
    ['税金を引く前の損益', signedYen(r.profit)],
    ['税金(20.315%)', r.tax ? `−${yen(r.tax)}` : '0円'],
    ['損も得もしない売却株価', `約$${r.breakEven.toFixed(2)}`],
  ]);
}

// 銘柄ごとに前回の入力を戻し、空の欄には最新の値を入れる。投資額は切り替えても引き継ぐ
async function open(id) {
  symbol = id;
  Symbols.remember(id);
  $('symbol').value = id;
  $('back').href = `./?s=${id}`;
  let saved = {};
  try { saved = JSON.parse(localStorage.getItem(simKey())) || {}; } catch { /* 保存が使えなくても計算はできる */ }
  for (const k of ['buy', 'sell', 'buyRate', 'sellRate']) $(k).value = typeof saved[k] === 'string' ? saved[k] : '';
  if (!$('budget').value && typeof saved.budget === 'string') $('budget').value = saved.budget;
  if (['yen', 'usd'].includes(saved.settle)) $('settle').value = saved.settle;
  auto.clear();
  Object.assign(latest, { buy: null, buyRate: null, sellRate: null });
  update();
  try {
    const res = await fetch(Symbols.file(id), { cache: 'no-store' });
    if (!res.ok) return;
    const d = await res.json();
    if (id !== symbol) return; // 読み込み中に別の銘柄へ切り替えた
    Object.assign(latest, { buy: d.price, buyRate: d.usdJpy, sellRate: d.usdJpy });
    for (const k in latest) {
      $(k).placeholder = `最新 ${latest[k]}`;
      if (!$(k).value) { $(k).value = latest[k]; auto.add(k); }
    }
    update();
  } catch { /* 取得できないときは手で入力してもらう */ }
}

$('sim').addEventListener('input', (e) => {
  if (e.target.id === 'symbol') return;
  auto.delete(e.target.id);
  try { localStorage.setItem(simKey(), JSON.stringify(Object.fromEntries(FIELDS.map((k) => [k, auto.has(k) ? '' : $(k).value])))); } catch { /* 同上 */ }
  update();
});
$('symbol').addEventListener('change', (e) => open(e.target.value));
$('sim').addEventListener('submit', (e) => e.preventDefault());
Symbols.fill($('symbol'), symbol);
open(symbol);
