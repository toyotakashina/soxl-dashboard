'use strict';
const KEY = 'soxl-settings-v1';
const $ = (id) => document.getElementById(id);
const usd = (n) => `$${n.toFixed(2)}`;
const signed = (n) => `${n >= 0 ? '+' : '−'}${Math.abs(n).toFixed(1)}%`;
const man = (n) => `${(Math.abs(n) / 10000).toFixed(1)}万円`;
const signedMan = (n) => `${n >= 0 ? '+' : '−'}${man(n)}`;
const tokyo = (sec, o) => new Date(sec * 1000).toLocaleString('ja-JP', { timeZone: 'Asia/Tokyo', ...o });
const todayJst = () => new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Tokyo' });

let data = null;
let days = 65;
let settings = load();

function load() {
  try {
    const s = JSON.parse(localStorage.getItem(KEY));
    return s && Calc.validate(s) === null ? s : null;
  } catch { return null; }
}

function status(el, level, text) { el.dataset.level = level; el.textContent = text; }

function render() {
  const s = settings;
  $('setup').hidden = !!s;
  if (!data) return;
  const change = (data.price / data.prevClose - 1) * 100;
  $('price').textContent = usd(data.price);
  $('change').textContent = `前日比 ${signed(change)}`;
  $('time').textContent = `${tokyo(data.quoteTime, { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' })} 時点・1ドル=${data.usdJpy.toFixed(1)}円`;

  // 設定後に分割・併合があると、入力済みの価格や口数が合わなくなる
  const split = s && data.splits.find((x) => x.date > s.savedOn);
  const stale = Date.now() / 1000 - data.updatedAt > 4 * 86400;
  const notice = split ? `${split.date} に株式分割・併合(${split.ratio})がありました。設定の価格と口数を直して保存するまで、損益と距離の表示を止めています。`
    : stale ? '株価の更新が4日以上止まっています。SBI証券で確認してください。' : '';
  $('notice').textContent = notice;
  $('notice').hidden = !notice;

  const usable = s && !split;
  const holding = usable && s.shares > 0;
  $('position').hidden = $('stop').hidden = !holding;
  $('plan').hidden = !usable;
  if (holding) renderHolding(s);
  if (usable) renderPlan(s);
  renderChart(usable ? s : null);
  renderRows();
}

function renderHolding(s) {
  const pl = Calc.profitJpy(s, data.price, data.usdJpy);
  const used = Math.max(0, -pl / s.maxLoss * 100);
  const level = used >= 80 ? 'critical' : used >= 50 ? 'warning' : 'good';
  $('pl').textContent = signedMan(pl);
  $('plSub').textContent = `${s.shares}口 × ${usd(s.cost)}・株価は ${signed((data.price / s.cost - 1) * 100)}(為替・手数料込み、税は除く)`;
  $('meter').dataset.level = level;
  $('meter').setAttribute('aria-valuenow', Math.min(100, Math.round(used)));
  $('meterFill').style.width = `${Math.min(100, used)}%`;
  status($('meterText'), level, used >= 100 ? `損失上限 ${man(s.maxLoss)}を超えています`
    : `損失上限 ${man(s.maxLoss)}まで、あと${man(s.maxLoss + Math.min(0, pl))}`);
  const limit = Calc.limitPrice(s, data.usdJpy, s.maxLoss);
  $('limitText').textContent = limit ? `今の為替なら ${usd(limit)} で上限に達します。` : '全額を失っても上限以内です。';

  const st = Calc.stopStatus(s, data.price, data.usdJpy, todayJst());
  $('stopPrice').textContent = s.stopPrice ? usd(s.stopPrice) : '未登録';
  status($('stopText'), st.level, st.text);
  $('stopSub').textContent = s.stopPrice
    ? `有効期限 ${s.stopExpiry.replaceAll('-', '/')}${st.days >= 0 ? `(あと${st.days}日)` : '(期限切れ)'}。この価格で売れた場合の損益は約${signedMan(Calc.profitJpy(s, s.stopPrice, data.usdJpy))}。価格が飛ぶと、これより悪くなることがあります。`
    : 'SBI証券で注文を出したら、設定に価格と有効期限を入力してください。';
}

function renderPlan(s) {
  const z = Calc.zoneStatus(data.price, s.zoneLow, s.zoneHigh);
  const zone = z.state === 'inside' ? 'ゾーン内' : z.state === 'above' ? `上限まで ${signed(z.percent)}` : 'ゾーンより下';
  const target = data.price >= s.target ? '到達' : `あと ${signed((s.target / data.price - 1) * 100)}`;
  $('planList').replaceChildren(...[
    [`購入ゾーン $${s.zoneLow}〜$${s.zoneHigh}`, zone],
    [`売却目標 $${s.target}`, target],
  ].map(([k, v]) => {
    const row = document.createElement('div');
    const dt = document.createElement('dt'); dt.textContent = k;
    const dd = document.createElement('dd'); dd.textContent = v;
    row.append(dt, dd);
    return row;
  }));
}

function renderRows() {
  const last = data.bars.slice(-21);
  $('rows').replaceChildren(...last.slice(1).map(([d, c], i) => {
    const tr = document.createElement('tr');
    for (const t of [d.slice(5).replace('-', '/'), c.toFixed(2), signed((c / last[i][1] - 1) * 100)]) {
      const td = document.createElement('td'); td.textContent = t; tr.append(td);
    }
    return tr;
  }).reverse());
}

function svg(tag, attrs, text) {
  const e = document.createElementNS('http://www.w3.org/2000/svg', tag);
  for (const k in attrs) e.setAttribute(k, attrs[k]);
  if (text !== undefined) e.textContent = text;
  return e;
}

function renderChart(s) {
  const box = $('chart');
  const bars = data.bars.slice(-days);
  const W = box.clientWidth || 320;
  const H = 230;
  const L = 34, R = 10, T = 14, B = 24;
  const values = bars.map((b) => b[1]);
  let min = Math.min(...values), max = Math.max(...values);
  const pad = (max - min) * 0.08 || 1;
  min = Math.max(0, min - pad); max += pad;
  // 近くにある目安だけを縦軸に含める(遠い目標でグラフが潰れないように)
  const near = (v) => v > 0 && v > min - (max - min) * 0.4 && v < max + (max - min) * 0.4;
  const refs = !s ? [] : [
    ['売却目標', s.target],
    ...(s.shares > 0 ? [['購入単価', s.cost], ['逆指値', s.stopPrice]] : []),
  ].filter(([, v]) => near(v));
  const band = s && (near(s.zoneLow) || near(s.zoneHigh));
  for (const v of [...refs.map((r) => r[1]), ...(band ? [s.zoneLow, s.zoneHigh] : [])]) { min = Math.min(min, v); max = Math.max(max, v); }

  const x = (i) => L + (bars.length < 2 ? 0 : i / (bars.length - 1)) * (W - L - R);
  const y = (v) => T + (1 - (v - min) / (max - min)) * (H - T - B);
  const root = svg('svg', { viewBox: `0 0 ${W} ${H}`, height: H, role: 'img', 'aria-label': `SOXLの終値。${bars[0][0]}の${usd(bars[0][1])}から${bars.at(-1)[0]}の${usd(bars.at(-1)[1])}まで。` });

  const raw = (max - min) / 4;
  const mag = 10 ** Math.floor(Math.log10(raw));
  const step = [1, 2, 5, 10].map((m) => m * mag).find((m) => m >= raw);
  if (band) root.append(svg('rect', { class: 'band', x: L, width: W - L - R, y: y(s.zoneHigh), height: y(s.zoneLow) - y(s.zoneHigh) }));
  for (let v = Math.ceil(min / step) * step; v <= max; v += step) {
    root.append(svg('line', { class: 'gridline', x1: L, x2: W - R, y1: y(v), y2: y(v) }));
    root.append(svg('text', { x: L - 6, y: y(v) + 4, 'text-anchor': 'end' }, step < 1 ? v.toFixed(1) : Math.round(v)));
  }
  root.append(svg('text', { x: L, y: H - 6 }, bars[0][0].slice(2).replaceAll('-', '/')));
  root.append(svg('text', { x: W - R, y: H - 6, 'text-anchor': 'end' }, bars.at(-1)[0].slice(2).replaceAll('-', '/')));
  for (const [, v] of refs) root.append(svg('line', { class: 'ref', x1: L, x2: W - R, y1: y(v), y2: y(v) }));
  root.append(svg('path', { class: 'line', d: bars.map((b, i) => `${i ? 'L' : 'M'}${x(i).toFixed(1)} ${y(b[1]).toFixed(1)}`).join('') }));

  // 目安の名前。上下に重なるときは下へずらす
  const labels = refs.map(([n, v]) => [`${n} ${usd(v)}`, y(v) - 5]);
  if (band) labels.push(['購入ゾーン', y(s.zoneHigh) + 14]);
  labels.sort((a, b) => a[1] - b[1]);
  let prev = -99;
  for (const [text, at] of labels) {
    const ly = Math.max(at, prev + 15, 12);
    if (text === '購入ゾーン' && ly - at > 8) continue; // 混み合うときは省く(距離は上の一覧にある)
    prev = ly;
    root.append(svg('text', { class: 'refText', x: L + 4, y: ly }, text));
  }

  const cross = svg('line', { class: 'cross', y1: T, y2: H - B });
  const dot = svg('circle', { class: 'dot', r: 5 });
  const tip = document.createElement('div');
  tip.className = 'tip';
  const show = (i) => {
    const px = x(i);
    cross.setAttribute('x1', px); cross.setAttribute('x2', px);
    dot.setAttribute('cx', px); dot.setAttribute('cy', y(bars[i][1]));
    tip.textContent = `${bars[i][0].slice(5).replace('-', '/')}  ${usd(bars[i][1])}`;
    tip.hidden = false; cross.removeAttribute('visibility');
    tip.style.left = `${Math.max(0, Math.min(W - tip.offsetWidth, px - tip.offsetWidth / 2))}px`;
  };
  const rest = () => {
    tip.hidden = true; cross.setAttribute('visibility', 'hidden');
    dot.setAttribute('cx', x(bars.length - 1)); dot.setAttribute('cy', y(bars.at(-1)[1]));
  };
  root.append(cross, dot);
  box.replaceChildren(root, tip);
  rest();
  const move = (e) => {
    const px = e.clientX - box.getBoundingClientRect().left;
    show(Math.max(0, Math.min(bars.length - 1, Math.round((px - L) / (W - L - R) * (bars.length - 1)))));
  };
  box.onpointermove = move;
  box.onpointerdown = move;
  box.onpointerleave = rest;
}

function openSettings() {
  const f = $('form').elements;
  const s = settings || {};
  for (const k of ['zoneLow', 'zoneHigh', 'target', 'shares', 'cost', 'buyDate', 'buyRate', 'stopPrice', 'stopExpiry']) f[k].value = s[k] || '';
  f.maxLossMan.value = s.maxLoss ? s.maxLoss / 10000 : '';
  $('formError').textContent = '';
  $('settings').showModal();
}

// 購入日の為替を入れる。日付が空なら最新の為替
function fillRate() {
  const f = $('form').elements;
  const rate = data && Calc.rateOn(data.fx, data.usdJpy, f.buyDate.value);
  f.buyRate.value = rate || '';
  $('formError').textContent = rate ? '' : 'この日の為替は取得できませんでした。SBI証券の画面で確かめて入力してください。';
}
$('form').elements.buyDate.addEventListener('change', fillRate);

$('form').addEventListener('submit', (e) => {
  e.preventDefault();
  const f = e.target.elements;
  if (Number(f.shares.value) > 0 && !f.buyRate.value) fillRate();
  const n = (k) => Number(f[k].value) || 0;
  const s = {
    zoneLow: n('zoneLow'), zoneHigh: n('zoneHigh'), target: n('target'), maxLoss: n('maxLossMan') * 10000,
    shares: n('shares'), cost: n('cost'), buyDate: f.buyDate.value, buyRate: n('buyRate'), stopPrice: n('stopPrice'), stopExpiry: f.stopExpiry.value,
    savedOn: todayJst(),
  };
  const error = Calc.validate(s);
  if (error) { $('formError').textContent = error; return; }
  try { localStorage.setItem(KEY, JSON.stringify(s)); }
  catch { $('formError').textContent = '保存できませんでした。シークレットモードでは使えないことがあります。'; return; }
  settings = s;
  $('settings').close();
  render();
});
$('openSettings').addEventListener('click', openSettings);
$('openSetup').addEventListener('click', openSettings);
$('cancel').addEventListener('click', () => $('settings').close());
document.querySelectorAll('.ranges button').forEach((b) => b.addEventListener('click', () => {
  days = Number(b.dataset.days);
  document.querySelectorAll('.ranges button').forEach((o) => o.setAttribute('aria-pressed', o === b));
  render();
}));

async function refresh() {
  try {
    const res = await fetch('data.json', { cache: 'no-store' });
    if (!res.ok) throw new Error();
    data = await res.json();
    render();
  } catch {
    render();
    $('notice').textContent = '株価を読み込めませんでした。通信状態を確認して開き直してください。';
    $('notice').hidden = false;
  }
}
let resizeTimer;
window.addEventListener('resize', () => { clearTimeout(resizeTimer); resizeTimer = setTimeout(render, 150); });
document.addEventListener('visibilitychange', () => { if (!document.hidden) refresh(); });
refresh();
