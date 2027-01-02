'use strict';
const $ = (id) => document.getElementById(id);
const el = (tag, text, cls) => {
  const e = document.createElement(tag);
  if (text !== undefined) e.textContent = text;
  if (cls) e.className = cls;
  return e;
};
const today = () => new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Tokyo' });
const EACH = ['price', 'shares', 'expiry', 'stopKind', 'stopLimit', 'budget']; // 注文の種類ごとに覚える欄
const COMMON = ['account', 'settle'];
let symbol = Symbols.current();
let data = null;
let held = null;
let saved = {};
const key = () => `order-v1-${symbol}`;
const read = (k) => { try { const v = JSON.parse(localStorage.getItem(k)); return v && typeof v === 'object' ? v : null; } catch { return null; } };
const save = () => { try { localStorage.setItem(key(), JSON.stringify(saved)); } catch { /* 保存できなくてもメモは作れる */ } };

// 保存済みの入力を欄へ戻す。なければ「設定」の計画から入れる
function fillForm() {
  const type = $('type').value;
  const s = read(Symbols.settingsKey(symbol));
  const plan = s && Calc.validate(s) === null ? s : null;
  held = plan?.shares > 0 ? plan : null;
  const first = { price: plan ? { buy: plan.zoneHigh, stop: held?.stopPrice, take: plan.target }[type] : '', shares: type === 'buy' ? '' : held?.shares, stopKind: 'market', expiry: type === 'stop' && held?.stopExpiry >= today() ? held.stopExpiry : '' };
  for (const k of EACH) $(k).value = saved[type]?.[k] ?? (first[k] || '');
  for (const k of COMMON) if (saved[k]) $(k).value = saved[k];
  const buy = type === 'buy';
  $('priceLabel').textContent = { buy: '買いたい値段(ドル)', stop: '損切りする値段(ドル)', take: '売りたい値段(ドル)' }[type];
  $('priceHint').textContent = { buy: 'この値段以下で買う注文です。', stop: '株価がこの値段以下になると、売り注文が出ます。', take: 'この値段以上で売る注文です。' }[type];
  $('sharesLabel').textContent = buy ? '口数(空欄なら予算から計算)' : '口数';
  $('budgetBox').hidden = !buy;
  $('stopBox').hidden = type !== 'stop';
}

function render() {
  $('stopLimitBox').hidden = $('stopKind').value !== 'limit';
  const type = $('type').value;
  const i = { type, stopKind: $('stopKind').value, expiry: $('expiry').value, account: $('account').value, settle: $('settle').value };
  for (const k of ['price', 'shares']) i[k] = Order.parse($(k).value);
  i.budget = type === 'buy' ? Order.parse($('budget').value) : null;
  i.stopLimit = type === 'stop' && i.stopKind === 'limit' ? Order.parse($('stopLimit').value) : null;
  const split = held && data?.splits.some((x) => x.date > held.savedOn); // 分割後は保存済みの口数が合わない
  const r = Order.build(i, {
    id: symbol, leveraged: Symbols.get(symbol).group === '3倍型ETF', price: data?.price, rate: data?.usdJpy, today: today(), held: split ? null : held,
  });
  $('message').hidden = !r.error;
  $('message').textContent = r.error || '';
  $('result').hidden = !!r.error;
  if (r.error) return;

  const notes = [...r.notes];
  if (split) notes.unshift({ level: 'critical', text: '株式分割・併合がありました。口数と値段を、SBI証券の画面で確かめてください。' });
  if (!data) notes.unshift({ level: 'warning', text: '今の株価を読み込めていないため、値段の確認ができていません。' });
  else if (Date.now() / 1000 - data.updatedAt > 4 * 86400) notes.unshift({ level: 'warning', text: '株価が4日以上更新されていません。SBI証券の画面で、今の株価を確かめてください。' });
  $('notes').replaceChildren(...notes.map((n) => {
    const p = el('p', n.text, n.level === 'info' ? 'sub' : 'status');
    if (n.level !== 'info') p.dataset.level = n.level;
    return p;
  }));
  $('memoTitle').textContent = `${symbol}の${Order.TYPES[type]}`;
  const done = saved.done || [];
  $('memo').replaceChildren(...r.rows.map(([name, ...values], n) => {
    const label = el('label'), box = el('input'), text = el('span');
    box.type = 'checkbox';
    box.checked = done.includes(n);
    box.addEventListener('change', () => {
      saved.done = box.checked ? [...(saved.done || []), n] : (saved.done || []).filter((x) => x !== n);
      save();
    });
    text.append(el('small', `${n + 1}. ${name}`), ...values.map((v) => el('b', v)));
    label.append(box, text);
    return label;
  }));
  $('totalLabel').textContent = type === 'buy' ? '必要な金額の目安' : '受け取る金額の目安(税を引く前)';
  $('total').textContent = r.total === null ? '計算できません' : `約${Order.yen(r.total)}`;
}

$('order').addEventListener('submit', (e) => e.preventDefault());
$('order').addEventListener('input', (e) => {
  if (e.target.id === 'symbol') return;
  if (e.target.id === 'type') { saved.type = $('type').value; fillForm(); }
  else {
    saved.type = $('type').value;
    saved[saved.type] = Object.fromEntries(EACH.map((k) => [k, $(k).value]));
    for (const k of COMMON) saved[k] = $(k).value;
  }
  saved.done = []; // 内容が変わったら、入力済みの印を外す
  save();
  render();
});

async function open(id) {
  symbol = id;
  Symbols.remember(id);
  $('symbol').value = id;
  $('back').href = `./?s=${id}`;
  saved = read(key()) || {};
  $('type').value = Object.hasOwn(Order.TYPES, saved.type) ? saved.type : 'buy';
  data = null;
  $('now').textContent = '';
  fillForm();
  render();
  try {
    const res = await fetch(Symbols.file(id), { cache: 'no-store' });
    if (!res.ok) throw new Error();
    const d = await res.json();
    if (id !== symbol) return; // 読み込み中に別の銘柄へ切り替えた
    data = d;
    $('now').textContent = `${new Date(d.quoteTime * 1000).toLocaleString('ja-JP', { timeZone: 'Asia/Tokyo', month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' })} の株価 ${Order.usd(d.price)}・1ドル=${d.usdJpy.toFixed(1)}円`;
    render();
  } catch { if (id === symbol) $('now').textContent = '株価を読み込めませんでした。'; }
}
Symbols.fill($('symbol'), symbol);
$('symbol').addEventListener('change', (e) => open(e.target.value));
document.addEventListener('visibilitychange', () => { if (!document.hidden) open(symbol); });
open(symbol);
