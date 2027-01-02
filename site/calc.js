'use strict';
// 計算だけを行う(画面・保存なし)。ブラウザーとテストの両方で使う。
(function (root) {
  const fee = (usd) => Math.min(usd * 0.00495, 22); // SBI証券 0.495%(上限22ドル)

  // いま全部売った場合の円換算損益(往復手数料込み、税は除く)
  function profitJpy(h, price, rate) {
    const paid = h.shares * h.cost + fee(h.shares * h.cost);
    const received = h.shares * price - fee(h.shares * price);
    return received * rate - paid * h.buyRate;
  }

  // 損失がちょうど上限になる株価。全損でも上限以内なら 0
  function limitPrice(h, rate, maxLoss) {
    if (-profitJpy(h, 0, rate) <= maxLoss) return 0;
    let lo = 0;
    let hi = (h.cost * h.buyRate / rate) * 2;
    for (let i = 0; i < 60; i++) {
      const mid = (lo + hi) / 2;
      if (-profitJpy(h, mid, rate) > maxLoss) lo = mid; else hi = mid;
    }
    return hi;
  }

  function zoneStatus(price, low, high) {
    if (price > high) return { state: 'above', percent: (high / price - 1) * 100 };
    if (price < low) return { state: 'below', percent: (low / price - 1) * 100 };
    return { state: 'inside', percent: 0 };
  }

  // 逆指値の状態。today と expiry は YYYY-MM-DD(日本時間)
  function stopStatus(s, price, rate, today) {
    if (!(s.stopPrice > 0)) return { level: 'critical', text: '売りの逆指値が未登録です' };
    const days = Math.round((Date.parse(s.stopExpiry) - Date.parse(today)) / 86400000);
    if (days < 0) return { level: 'critical', text: '逆指値の有効期限が切れています', days };
    if (price <= s.stopPrice) return { level: 'critical', text: '株価が逆指値以下です。約定したか SBI証券で確認してください', days };
    if (-profitJpy(s, s.stopPrice, rate) > s.maxLoss) return { level: 'warning', text: 'この逆指値では、約定しても損失が上限を超えます', days };
    if (days <= 14) return { level: 'warning', text: `有効期限まであと${days}日です。出し直しを準備してください`, days };
    return { level: 'good', text: `有効期限まであと${days}日`, days };
  }

  // 逆指値の出し直しを思い出すための、Googleカレンダーの登録画面。期限の7日前(過ぎていれば今日)
  // 金額・口数・株価は外へ出さない
  function reminderUrl(symbol, expiry, today) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(expiry) || expiry < today) return null;
    const plus = (d, n) => new Date(Date.parse(d) + n * 86400000).toISOString().slice(0, 10);
    const week = plus(expiry, -7);
    const date = week < today ? today : week;
    const q = new URLSearchParams({
      action: 'TEMPLATE',
      text: `${symbol}の逆指値を出し直す(期限 ${Number(expiry.slice(5, 7))}/${Number(expiry.slice(8))})`,
      dates: `${date}/${plus(date, 1)}`.replaceAll('-', ''),
      details: '期限が切れると注文は消えます。SBI証券の「注文照会」で、注文が残っているか確かめてください。',
    });
    return `https://calendar.google.com/calendar/render?${q}`;
  }

  function validate(s) {
    const pos = (v) => Number.isFinite(v) && v > 0;
    if (!pos(s.zoneLow) || !pos(s.zoneHigh) || s.zoneLow >= s.zoneHigh) return '購入ゾーンは「下限 < 上限」で入力してください';
    if (!pos(s.target) || s.target <= s.zoneHigh) return '売却目標は購入ゾーンの上限より高くしてください';
    if (!pos(s.maxLoss)) return '損失上限を入力してください';
    if (!s.shares) return null;
    if (!Number.isInteger(s.shares) || s.shares < 0) return '口数は整数で入力してください';
    if (!pos(s.cost)) return '購入単価を入力してください';
    if (!pos(s.buyRate) || s.buyRate < 50 || s.buyRate > 500) return '購入時の為替は「160.5」のように1ドルの円額で入力してください';
    if (s.stopPrice && !s.stopExpiry) return '逆指値の有効期限を入力してください';
    return null;
  }

  // 終値の並びから、いまの状況を表す数字を出す(割合は%)
  function stats(bars) {
    const c = bars.map((b) => b[1]);
    const last = c.at(-1);
    const from = (v) => (v ? (last / v - 1) * 100 : null);
    const average = (n) => (c.length < n ? null : c.slice(-n).reduce((a, x) => a + x, 0) / n);
    const daily = c.slice(1).map((x, i) => (x / c[i] - 1) * 100);
    const recent = daily.slice(-63);
    const worst = daily.length ? Math.min(...daily) : null;
    return {
      ma50: from(average(50)), ma200: from(average(200)),
      month: from(c.at(-22)), year: from(c[0]), fromHigh: from(Math.max(...c)),
      move: recent.length ? recent.reduce((a, x) => a + Math.abs(x), 0) / recent.length : null,
      worst, worstDate: worst === null ? null : bars[daily.indexOf(worst) + 1][0],
    };
  }

  function trend(t) {
    if (t.ma50 === null || t.ma200 === null) return '記録が短いため、傾向は出せません。';
    const side = (v) => (Math.abs(v) < 2 ? 0 : Math.sign(v)); // 差が2%未満なら、ほぼ同じとみなす
    const a = side(t.ma50);
    const b = side(t.ma200);
    if (a === b) return ['最近50日と200日の平均より安く、これまでは下向きです。', '最近50日と200日の平均とほぼ同じで、横ばいに近い状態です。', '最近50日と200日の平均より高く、これまでは上向きです。'][a + 1];
    return `最近50日の平均${['より安く', 'とほぼ同じで', 'より高く'][a + 1]}、200日の平均${['より安い', 'とほぼ同じ', 'より高い'][b + 1]}状態です。方向ははっきりしません。`;
  }

  // その日の為替。休日は直前の値。日付がなければ最新、記録より古い日は null
  function rateOn(fx, latest, date) {
    if (!date) return latest;
    let rate = null;
    for (const [d, r] of fx || []) if (d <= date) rate = r;
    return rate;
  }

  // 投資額・購入時と売却時の株価から、手数料と税を引いた損益を出す(円)
  function simulate({ budget, buy, sell, buyRate, sellRate, spread }) {
    const inRate = buyRate + spread; // 円貨決済は、買うときに高く、売るときに安く替わる
    const outRate = sellRate - spread;
    const cost = (n) => (n * buy + fee(n * buy)) * inRate;
    let shares = Math.floor(budget / (buy * inRate));
    while (shares > 0 && cost(shares) > budget) shares = Math.min(shares - 1, Math.floor(shares * budget / cost(shares)) + 1);
    const proceeds = (price) => (shares * price - fee(shares * price)) * outRate;
    const paid = cost(shares);
    const received = proceeds(sell);
    const profit = received - paid;
    const tax = Math.max(0, profit) * 0.20315;
    let lo = 0;
    let hi = buy;
    while (shares > 0 && proceeds(hi) < paid) hi *= 2;
    for (let i = 0; i < 60; i++) {
      const mid = (lo + hi) / 2;
      if (proceeds(mid) < paid) lo = mid; else hi = mid;
    }
    return {
      shares, paid, received, profit, tax, net: profit - tax, breakEven: hi,
      buyFee: fee(shares * buy) * inRate, sellFee: fee(shares * sell) * outRate,
      fxCost: spread * shares * (buy + sell),
    };
  }

  // 株価が stopPercent% 下がって売ったとき、損失が maxLoss 円以内に収まる最大の口数
  function sharesForLoss({ maxLoss, stopPercent, buy, buyRate, sellRate, spread }) {
    const stop = buy * (1 - stopPercent / 100);
    const paid = (n) => (n * buy + fee(n * buy)) * (buyRate + spread);
    const loss = (n) => paid(n) - (n * stop - fee(n * stop)) * (sellRate - spread);
    let hi = 1;
    while (loss(hi) <= maxLoss && hi < 1e9) hi *= 2;
    if (hi >= 1e9) return null; // 円安などで、下がっても損にならない条件
    let lo = 0;
    while (hi - lo > 1) {
      const mid = Math.floor((lo + hi) / 2);
      if (loss(mid) <= maxLoss) lo = mid; else hi = mid;
    }
    return { shares: lo, stop, paid: paid(lo), loss: loss(lo), next: loss(1) };
  }

  function validateRisk(i) {
    const pos = (v) => Number.isFinite(v) && v > 0;
    if (!pos(i.maxLoss)) return '損してもよい金額は「50000」や「5万」のように入力してください。';
    if (!pos(i.stopPercent) || i.stopPercent >= 100) return '何%下がったら売るかは、1〜99の数字で入力してください。';
    if (!pos(i.buy)) return '購入時の株価は0より大きい数字で入力してください。';
    for (const r of [i.buyRate, i.sellRate]) if (!pos(r) || r < 50 || r > 500) return '為替は「160.5」のように1ドルの円額で入力してください。';
    return null;
  }

  function validateSim(i) {
    const pos = (v) => Number.isFinite(v) && v > 0;
    if (!pos(i.budget)) return '投資額は「100000」や「10万」のように入力してください。';
    if (!pos(i.buy)) return '購入時の株価は0より大きい数字で入力してください。';
    if (!Number.isFinite(i.sell) || i.sell < 0) return '売却時の株価は0以上の数字で入力してください。';
    for (const r of [i.buyRate, i.sellRate]) if (!pos(r) || r < 50 || r > 500) return '為替は「160.5」のように1ドルの円額で入力してください。';
    if (simulate(i).shares < 1) return 'この投資額では1口も買えません。投資額を増やすか、株価を確かめてください。';
    return null;
  }

  const api = { fee, profitJpy, limitPrice, zoneStatus, stopStatus, reminderUrl, validate, stats, trend, rateOn, simulate, validateSim, sharesForLoss, validateRisk };
  if (typeof module !== 'undefined') module.exports = api; else root.Calc = api;
})(globalThis);
