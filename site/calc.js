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

  const api = { profitJpy, limitPrice, zoneStatus, stopStatus, validate };
  if (typeof module !== 'undefined') module.exports = api; else root.Calc = api;
})(globalThis);
