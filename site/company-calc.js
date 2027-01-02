'use strict';
// 会社のカードに出す数字と文章の計算
(function (root) {
  const pct = (a, b) => (b > 0 && Number.isFinite(a) ? (a / b - 1) * 100 : null);

  // 大きな金額を、兆円・億円・億ドルで読めるようにする
  function money(n, currency) {
    if (!Number.isFinite(n)) return '—';
    const a = Math.abs(n), sign = n < 0 ? '−' : '';
    const num = (v) => (v < 10 ? v.toFixed(1) : Math.round(v).toLocaleString('ja-JP'));
    if (currency !== 'JPY') return `${sign}${num(a / 1e8)}億ドル`;
    return a >= 1e12 ? `${sign}${(a / 1e12).toFixed(a >= 1e13 ? 1 : 2)}兆円` : `${sign}${num(a / 1e8)}億円`;
  }
  const term = (end) => `${end.slice(2, 4)}年${Number(end.slice(5, 7))}月期`;

  function metrics(r) {
    const cap = r.shares > 0 ? r.price * r.shares : null;
    // 元データの誤りと思われる極端な値は出さない
    const within = (n, lo, hi) => (n !== null && n >= lo && n <= hi ? n : null);
    return {
      per: within(cap && r.profit > 0 ? cap / r.profit : null, 1, 2000),
      loss: r.profit !== null && r.profit <= 0,
      pbr: within(cap && r.equity > 0 ? cap / r.equity : null, 0.05, 200),
      yield: within(r.price > 0 ? r.dividend / r.price * 100 : null, 0, 15),
      equityRatio: r.equity > 0 && r.assets > 0 ? r.equity / r.assets * 100 : null,
      margin: margin(r.years.at(-1)),
    };
  }
  const margin = (y) => (y && y.sales > 0 && Number.isFinite(y.operating) ? y.operating / y.sales * 100 : null);

  function change(a, b) {
    const p = pct(a, b);
    if (p === null) return null;
    return Math.abs(p) < 1 ? 'ほぼ同じでした' : `約${Math.round(Math.abs(p))}%${p > 0 ? '増えました' : '減りました'}`;
  }
  // 直近の年度を前の年度と比べた事実だけを書く。良し悪しや予想は書かない
  function summary(years) {
    const [b, a] = years.slice(-2);
    if (!a) return '';
    const s = change(a.sales, b.sales);
    const out = [];
    if (s) out.push(`売上は前の年度と比べて${s}。`);
    if (Number.isFinite(a.net) && Number.isFinite(b.net)) {
      if (a.net < 0) out.push(b.net < 0 ? '最後に残る利益は、2年続けて赤字でした。' : '最後に残る利益は、黒字から赤字に変わりました。');
      else if (b.net <= 0) out.push('最後に残る利益は、赤字から黒字に変わりました。');
      else { const n = change(a.net, b.net); out.push(`最後に残る利益は${n}。`); }
    }
    return `${term(a.end)}の${out.join('')}`;
  }

  const api = { pct, money, term, metrics, summary };
  if (typeof module !== 'undefined') module.exports = api; else root.CompanyCalc = api;
})(globalThis);
