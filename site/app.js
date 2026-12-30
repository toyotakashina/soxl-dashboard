'use strict';
const $ = (id) => document.getElementById(id);
let symbol = Symbols.current();
const key = () => Symbols.settingsKey(symbol);
const usd = (n) => `$${n.toFixed(2)}`;
const signed = (n) => `${n >= 0 ? '+' : '−'}${Math.abs(n).toFixed(1)}%`;
const man = (n) => `${(Math.abs(n) / 10000).toFixed(1)}万円`;
const signedMan = (n) => `${n >= 0 ? '+' : '−'}${man(n)}`;
const tokyo = (sec, o) => new Date(sec * 1000).toLocaleString('ja-JP', { timeZone: 'Asia/Tokyo', ...o });
const todayJst = () => new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Tokyo' });

let data = null;
let notes = null;
let summary = null;
let days = 65;
let settings = load();

function load() {
  try {
    const s = JSON.parse(localStorage.getItem(key()));
    return s && Calc.validate(s) === null ? s : null;
  } catch { return null; }
}

function status(el, level, text) { el.dataset.level = level; el.textContent = text; }

function render() {
  const s = settings;
  $('setup').hidden = !!s;
  $('about').textContent = Symbols.get(symbol).about;
  $('simLink').href = `sim.html?s=${symbol}`;
  renderNotes();
  renderCompare();
  $('state').hidden = !data;
  if (!data) {
    $('price').textContent = '—';
    $('change').textContent = $('time').textContent = '';
    $('position').hidden = $('stop').hidden = $('plan').hidden = true;
    $('chart').replaceChildren(); $('rows').replaceChildren();
    return;
  }
  renderState();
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
  calendarLink('stopCalendar', s.stopPrice ? s.stopExpiry : '');
}

// 期限があるときだけ、カレンダーへのリンクを出す
function calendarLink(id, expiry) {
  const url = Calc.reminderUrl(symbol, expiry || '', todayJst());
  $(id).hidden = !url;
  if (url) $(id).href = url; else $(id).removeAttribute('href');
}

function renderPlan(s) {
  const z = Calc.zoneStatus(data.price, s.zoneLow, s.zoneHigh);
  const zone = z.state === 'inside' ? 'ゾーン内' : z.state === 'above' ? `上限まで ${signed(z.percent)}` : 'ゾーンより下';
  const target = data.price >= s.target ? '到達' : `あと ${signed((s.target / data.price - 1) * 100)}`;
  fillList($('planList'), [
    [`購入ゾーン $${s.zoneLow}〜$${s.zoneHigh}`, zone],
    [`売却目標 $${s.target}`, target],
  ]);
}

const el = (tag, text, cls) => {
  const e = document.createElement(tag);
  if (text !== undefined) e.textContent = text;
  if (cls) e.className = cls;
  return e;
};
function fillList(dl, items) {
  dl.replaceChildren(...items.map(([k, v]) => {
    const row = el('div');
    row.append(el('dt', k), el('dd', v));
    return row;
  }));
}
const orDash = (n) => (n === null || n === undefined ? '—' : signed(n));

function renderState() {
  const t = Calc.stats(data.bars);
  $('trend').textContent = Calc.trend(t);
  fillList($('stateList'), [
    ['最近50日の平均と比べて', orDash(t.ma50)],
    ['最近200日の平均と比べて', orDash(t.ma200)],
    ['1か月前と比べて', orDash(t.month)],
    ['1年前と比べて', orDash(t.year)],
    ['1年で最も高い終値から', orDash(t.fromHigh)],
    ['1日の平均的な動き', `±${t.move.toFixed(1)}%`],
    ['10万円分なら、1日に動く額', `約${(Math.round(t.move * 10) * 100).toLocaleString('ja-JP')}円`],
    [`1年で最も下げた日(${t.worstDate.slice(2).replaceAll('-', '/')})`, signed(t.worst)],
  ]);
}

function renderNotes() {
  const it = notes?.items?.[symbol];
  $('notes').hidden = !it;
  if (!it) return;
  const old = Date.now() - Date.parse(notes.updated) > 10 * 86400000;
  $('notesDate').textContent = `${notes.updated.replaceAll('-', '/')} にClaudeが調べた内容(毎週土曜に更新)${old ? '。更新が止まっていて、古い可能性があります' : ''}`;
  const ul = (items) => { const u = el('ul'); u.append(...items.map((t) => el('li', t))); return u; };
  const today = todayJst();
  const events = [...it.events, ...notes.market.events].filter((e) => e.date >= today).sort((a, b) => a.date.localeCompare(b.date));
  const links = el('ul');
  links.append(...[...it.sources, ...notes.market.sources].map((s) => {
    const a = el('a', s.title);
    if (s.url.startsWith('https://')) a.href = s.url;
    a.rel = 'noopener noreferrer'; a.target = '_blank';
    const li = el('li'); li.append(a);
    return li;
  }));
  const more = el('details');
  more.append(el('summary', '参照したページ ▾'), links);
  // previous は、比べた前回の日付。なければ比べる相手がまだない
  const changes = [...(it.change ? [it.change] : []), ...(notes.changes || [])];
  $('notesBody').replaceChildren(
    el('h3', notes.previous ? `前回(${notes.previous.slice(5).replace('-', '/')})から変わった点` : '前回から変わった点'),
    !notes.previous ? el('p', '比べる前回の記録がまだないため、次の更新から表示します。', 'sub')
      : changes.length ? ul(changes) : el('p', '大きな変化は見つかりませんでした。', 'sub'),
    el('h3', 'いまの要点'), el('p', it.summary),
    el('h3', '支えになりうること'), ul(it.good),
    el('h3', '気をつけること'), ul(it.risk),
    el('h3', '市場全体'), ul(notes.market.points),
    ...(events.length ? [el('h3', 'これからの予定(米国の日付)'), ul(events.map((e) => `${e.date.slice(5).replace('-', '/')} ${e.text}`))] : []),
    more, el('p', '自動で作った文章のため、誤りがありえます。大事な点は参照元で確かめてください。', 'sub'),
  );
}

function renderCompare() {
  $('compare').hidden = !summary;
  if (!summary) return;
  $('compareRows').replaceChildren(...Symbols.list.filter((s) => summary.rows[s.id]).map((s) => {
    const r = summary.rows[s.id];
    const tr = el('tr');
    const b = el('button', s.id); b.type = 'button'; b.setAttribute('aria-pressed', s.id === symbol);
    b.addEventListener('click', () => { select(s.id); window.scrollTo(0, 0); });
    const td = el('td'); td.append(b);
    const pct = (n) => (n === null ? '—' : (Math.round(n) === 0 ? '0%' : `${n > 0 ? '+' : '−'}${Math.abs(n).toFixed(0)}%`));
    tr.append(td, el('td', pct(r.month)), el('td', pct(r.year)), el('td', pct(r.fromHigh)), el('td', `±${r.move.toFixed(1)}%`));
    return tr;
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
  const root = svg('svg', { viewBox: `0 0 ${W} ${H}`, height: H, role: 'img', 'aria-label': `${symbol}の終値。${bars[0][0]}の${usd(bars[0][1])}から${bars.at(-1)[0]}の${usd(bars.at(-1)[1])}まで。` });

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
  calendarLink('formCalendar', f.stopExpiry.value);
  $('settingsTitle').textContent = `${symbol} の設定`;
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
$('form').elements.stopExpiry.addEventListener('change', (e) => calendarLink('formCalendar', e.target.value));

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
  try { localStorage.setItem(key(), JSON.stringify(s)); }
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

const getJson = async (name) => {
  const res = await fetch(name, { cache: 'no-store' });
  if (!res.ok) throw new Error();
  return res.json();
};

function select(id) {
  symbol = id;
  $('symbol').value = id;
  Symbols.remember(id);
  data = null;
  settings = load();
  $('notice').hidden = true;
  render();
  refresh();
}
Symbols.fill($('symbol'), symbol);
$('symbol').addEventListener('change', (e) => select(e.target.value));

async function refresh() {
  const id = symbol;
  // 判断材料と比較表は、なくても株価は表示する
  getJson('notes.json').then((n) => { notes = n; renderNotes(); }).catch(() => {});
  getJson('summary.json').then((s) => { summary = s; renderCompare(); }).catch(() => {});
  try {
    const next = await getJson(Symbols.file(id));
    if (id !== symbol) return; // 読み込み中に別の銘柄へ切り替えた
    data = next;
    render();
  } catch {
    if (id !== symbol) return;
    render();
    $('notice').textContent = '株価を読み込めませんでした。通信状態を確認して開き直してください。';
    $('notice').hidden = false;
  }
}
// ---- 市場の予定表
$('calendarUrl').textContent = new URL('calendar.ics', location.href).href;
$('calendarCopy').addEventListener('click', async () => {
  try {
    await navigator.clipboard.writeText($('calendarUrl').textContent);
    $('calendarMessage').textContent = 'コピーしました。';
  } catch { $('calendarMessage').textContent = '自動でコピーできませんでした。上のURLを長押しするか選んで、コピーしてください。'; }
});

// ---- 設定の控え
const say = (t) => { $('backupMessage').textContent = t; };
function makeBackup() {
  const d = Backup.collect(localStorage, todayJst());
  if (Backup.isEmpty(d)) { say('控えを取る設定がまだありません。設定か損益計算を入力してからお試しください。'); return null; }
  return JSON.stringify(d);
}
$('backupCopy').addEventListener('click', async () => {
  const text = makeBackup();
  if (!text) return;
  $('backupOut').value = text;
  $('backupOut').hidden = false;
  try {
    await navigator.clipboard.writeText(text);
    say('コピーしました。メモアプリなどに貼り付けて保存してください。');
  } catch {
    $('backupOut').select();
    say('自動でコピーできませんでした。上の文字を全部選んでコピーしてください。');
  }
});
$('backupSave').addEventListener('click', () => {
  const text = makeBackup();
  if (!text) return;
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([text], { type: 'application/json' }));
  a.download = `soxl-kanri-${todayJst().replaceAll('-', '')}.json`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 60000);
  say('ファイルの保存を始めました。保存されない場合は「文字でコピー」を使ってください。');
});

let found = null;
function readBackup(text) {
  const r = text.trim() ? Backup.parse(text) : {};
  found = r.data || null;
  $('backupFound').hidden = !found && !r.error;
  $('backupRestore').hidden = !found;
  say('');
  if (r.error) status($('backupFound'), 'critical', r.error);
  if (!found) return;
  const names = [['設定', found.settings], ['損益計算の入力', found.sim]].filter(([, o]) => Object.keys(o).length)
    .map(([n, o]) => `${n}(${Object.keys(o).join('、')})`).join('と');
  status($('backupFound'), 'warning', `${found.date ? `${found.date.replaceAll('-', '/')}の控えです。` : ''}${names}を戻します。この端末にある同じ銘柄の内容は上書きされます。`);
}
$('backupIn').addEventListener('input', (e) => readBackup(e.target.value));
$('backupFile').addEventListener('change', async (e) => {
  const f = e.target.files[0];
  if (!f) return;
  $('backupIn').value = '';
  readBackup(f.size > 100000 ? '大きすぎるファイル' : await f.text());
});
$('backupRestore').addEventListener('click', () => {
  if (!found) return;
  try { Backup.restore(localStorage, found); }
  catch { say('保存できませんでした。シークレットモードでは使えないことがあります。'); return; }
  $('backupIn').value = $('backupFile').value = '';
  readBackup('');
  settings = load();
  render();
  say('控えから戻しました。');
});

let resizeTimer;
window.addEventListener('resize', () => { clearTimeout(resizeTimer); resizeTimer = setTimeout(render, 150); });
document.addEventListener('visibilitychange', () => { if (!document.hidden) refresh(); });
refresh();
