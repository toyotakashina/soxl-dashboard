'use strict';
const $ = (id) => document.getElementById(id);
const C = CompanyCalc;
const el = (tag, text, cls) => {
  const e = document.createElement(tag);
  if (text !== undefined) e.textContent = text;
  if (cls) e.className = cls;
  return e;
};
const signed = (n) => `${n >= 0 ? '+' : '−'}${Math.abs(n).toFixed(1)}%`;
let data = null;
let id = new URLSearchParams(location.search).get('c');
if (!Companies.get(id)) id = Companies.list[0].id;

for (const g of new Set(Companies.list.map((c) => c.group))) {
  const og = el('optgroup');
  og.label = g;
  for (const c of Companies.list.filter((x) => x.group === g)) og.append(new Option(`${c.name}(${c.id})`, c.id));
  $('pick').append(og);
}

function select(next) {
  id = next;
  history.replaceState(null, '', `?c=${id}`);
  $('q').value = '';
  $('hits').replaceChildren();
  render();
}
$('pick').addEventListener('change', (e) => select(e.target.value));
$('q').addEventListener('input', () => {
  const q = $('q').value;
  const hits = Companies.search(q);
  $('hits').replaceChildren(...(!q.trim() ? [] : hits.length ? hits.slice(0, 12).map((c) => {
    const b = el('button', `${c.name}(${c.id})`);
    b.type = 'button';
    b.addEventListener('click', () => select(c.id));
    return b;
  }) : [el('p', '見つかりませんでした。このページには主要な会社だけを載せています。', 'sub')]));
});

// 項目ごとに棒を並べる。0の線をそろえ、赤字は線より下に描く
function bars(title, years, key, currency) {
  const box = el('figure');
  box.append(el('figcaption', title));
  const values = years.map((y) => y[key]);
  const max = Math.max(0, ...values), min = Math.min(0, ...values);
  const row = el('div', undefined, 'barRow');
  for (const y of years) {
    const v = y[key];
    const col = el('div');
    const plot = el('div', undefined, 'plot');
    const scale = 78 / (max - min || 1); // 単位はpx
    plot.style.paddingBottom = `${-min * scale + (min < 0 ? 20 : 0)}px`;
    const bar = el('div', undefined, v < 0 ? 'bar minus' : 'bar');
    const size = Math.max(Math.abs(v) * scale, 2);
    bar.style.height = `${size}px`;
    if (v < 0) bar.style.marginBottom = `${-size}px`;
    bar.append(el('span', C.money(v, currency)));
    plot.append(bar);
    col.append(plot, el('div', C.term(y.end), 'sub'));
    row.append(col);
  }
  box.append(row);
  return box;
}

function termRow(name, value, text) {
  const d = el('details'), s = el('summary');
  s.append(el('span', `${name} ▾`), el('b', value));
  d.append(s, el('p', text));
  return d;
}

function render() {
  const c = Companies.get(id);
  const r = data?.rows[id];
  $('pick').value = id;
  $('body').hidden = !r;
  $('notice').hidden = !!r || !data;
  if (data && !r) $('notice').textContent = `${c.name}のデータはまだ取得できていません。時間をおいて開き直してください。`;
  if (!r) return;
  const jpy = r.currency === 'JPY';
  const price = (n) => (jpy ? `${n.toLocaleString('ja-JP', { maximumFractionDigits: 1 })}円` : `$${n.toFixed(2)}`);
  document.title = `${c.name} | 会社を調べる`;
  $('name').textContent = c.name;
  $('group').textContent = `${c.us ? '' : '証券コード '}${c.id}・${c.group}`;
  $('about').textContent = c.about;
  $('price').textContent = price(r.price);
  $('change').textContent = `前日比 ${signed(C.pct(r.price, r.prev))}・1年前と比べて ${signed(C.pct(r.price, r.yearAgo))}`;
  const old = Date.now() - Date.parse(r.date) > 10 * 86400000;
  $('time').textContent = `${r.date.replaceAll('-', '/')} の株価${old ? '。更新が止まっている可能性があります' : ''}`;

  $('summary').textContent = C.summary(r.years);
  const has = (k) => r.years.every((y) => Number.isFinite(y[k]));
  $('bars').replaceChildren(...[['売上', 'sales'], ['営業利益(本業のもうけ)', 'operating'], ['純利益(最後に残る利益)', 'net']]
    .filter(([, k]) => has(k)).map(([t, k]) => bars(t, r.years, k, r.currency)));
  const q = r.quarter;
  $('quarter').textContent = q ? `直近の3か月(${q.end.slice(0, 4)}年${Number(q.end.slice(5, 7))}月まで)の売上は${C.money(q.sales, r.currency)}で、1年前の同じ時期と比べて${signed(C.pct(q.sales, q.prior))}でした。` : '';
  $('bank').hidden = c.group !== '銀行・保険・金融';

  const m = C.metrics(r);
  const times = (n, d) => (n === null ? (r.shares ? '—' : '分割の反映待ち') : `${n.toFixed(d)}倍`);
  const percent = (n) => (n === null ? '—' : `${n.toFixed(1)}%`);
  $('terms').replaceChildren(
    ...(jpy ? [termRow('100株を買う金額', `${Math.round(r.price * 100).toLocaleString('ja-JP')}円`, '日本の株は、ふつう100株単位で売買します。1株から買える証券会社のサービスもあります。手数料は含みません。')] : []),
    termRow('PER(利益から見た株価)', m.loss ? '赤字のため出ません' : times(m.per, 1), '株価が、1株あたりの年間の利益の何倍かを表します。数字が大きいほど、今の利益に対して株価が高い状態です。成長の期待で高くなることも、一時的な利益の増減で大きく変わることもあるため、同じ業種の会社と比べて使います。'),
    termRow('PBR(財産から見た株価)', times(m.pbr, 2), '株価が、1株あたりの会社の純粋な財産(借金などを引いた残り)の何倍かを表します。1倍は、株価と帳簿上の財産が同じという意味です。1倍より低いのは、もうける力への期待が低いためのこともあります。'),
    termRow('配当利回り', r.dividend ? percent(m.yield) : '配当なし', '株価に対して、過去1年に受け取れた配当(会社が株主に配るお金)の割合です。税を引く前の数字です。将来の配当は減ることも、なくなることもあります。'),
    termRow('営業利益率', percent(m.margin), '売上のうち、本業のもうけとして残った割合です。業種によって大きく違います。銀行などは計算しません。'),
    termRow('自己資本比率', percent(m.equityRatio), '会社の全財産のうち、返す必要のないお金の割合です。高いほど借金などに頼っていません。銀行や保険は、預金などを預かる仕事のため低くなります。'),
  );
  $('more').href = c.us ? `https://finance.yahoo.co.jp/quote/${c.id}` : `https://finance.yahoo.co.jp/quote/${c.id}.T`;
}

(async () => {
  try {
    const res = await fetch('companies.json', { cache: 'no-store' });
    if (!res.ok) throw new Error();
    data = await res.json();
    render();
  } catch {
    $('notice').textContent = '会社のデータを読み込めませんでした。通信状態を確認して開き直してください。';
    $('notice').hidden = false;
  }
})();
