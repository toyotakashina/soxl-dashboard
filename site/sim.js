'use strict';
const SIM_KEY = 'soxl-sim-v1';
const FIELDS = ['budget', 'buy', 'sell', 'buyRate', 'sellRate', 'settle'];
const $ = (id) => document.getElementById(id);
const yen = (n) => `${Math.round(Math.abs(n)).toLocaleString('ja-JP')}円`;
const signedYen = (n) => (Math.round(n) === 0 ? '0円' : `${n > 0 ? '+' : '−'}${yen(n)}`);
let rate = 0;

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
    budget: number('budget'), buy: number('buy'), sell: number('sell'),
    buyRate: number('buyRate') ?? rate, sellRate: number('sellRate') ?? rate,
    spread: $('settle').value === 'yen' ? 0.25 : 0,
  };
  $('rateText').textContent = i.buyRate > 0 && i.sellRate > 0 ? `購入時 1ドル=${i.buyRate}円、売却時 1ドル=${i.sellRate}円で計算` : '';
  const missing = i.budget === null || i.buy === null || i.sell === null;
  const error = missing ? '投資額、購入時の株価、売却時の株価を入力してください。' : Calc.validateSim(i);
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

try {
  const s = JSON.parse(localStorage.getItem(SIM_KEY)) || {};
  for (const k of FIELDS) if (typeof s[k] === 'string') $(k).value = s[k];
  if (!$('settle').value) $('settle').value = 'yen';
  $('fx').open = !!(s.buyRate || s.sellRate || s.settle === 'usd');
} catch { /* 保存が使えなくても計算はできる */ }

$('sim').addEventListener('input', () => {
  try { localStorage.setItem(SIM_KEY, JSON.stringify(Object.fromEntries(FIELDS.map((k) => [k, $(k).value])))); } catch { /* 同上 */ }
  update();
});
$('sim').addEventListener('submit', (e) => e.preventDefault());

fetch('data.json', { cache: 'no-store' }).then((r) => (r.ok ? r.json() : Promise.reject())).then((d) => {
  rate = d.usdJpy;
  $('buy').placeholder = `今 ${d.price}`;
  $('buyRate').placeholder = $('sellRate').placeholder = `今 ${rate}`;
}).catch(() => { $('fx').open = true; }).finally(update);
