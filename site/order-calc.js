'use strict';
// 注文メモの中身と注意を作る(画面・保存なし)。注文のルールはSBI証券の米国株の案内による
(function (root) {
  const Calc = typeof module !== 'undefined' ? require('./calc.js') : root.Calc;
  const TYPES = { buy: '買い', stop: '売り(損切りの逆指値)', take: '売り(利益確定の指値)' };
  const ACCOUNTS = { toku: '特定預り', ippan: '一般預り', nisa: 'NISA預り' };
  const MAX_DAYS = 90; // 期間指定の上限(発注日を含む米国の営業日)

  // 全角の数字、カンマ、単位が混ざっていても読む。空欄は null、読めなければ NaN
  function parse(text) {
    const t = String(text ?? '').normalize('NFKC').replace(/[,\s円$ドル口株]/g, '');
    if (!t) return null;
    const man = t.match(/^(\d+(?:\.\d+)?)万$/);
    return man ? Math.round(Number(man[1]) * 10000) : /^\d*\.?\d+$/.test(t) ? Number(t) : NaN;
  }
  const usd = (n) => `$${n.toFixed(2)}`;
  const yen = (n) => `${Math.round(Math.abs(n)).toLocaleString('ja-JP')}円`;
  const cents = (n) => Number.isFinite(n) && n > 0 && Math.abs(n * 100 - Math.round(n * 100)) < 1e-6;

  // 発注日を含む平日の数。米国の休みは数えに入れてしまうので、実際の上限より短めに止まる
  function weekdays(from, to) {
    let n = 0;
    for (let t = Date.parse(from); t <= Date.parse(to); t += 86400000) if (![0, 6].includes(new Date(t).getUTCDay())) n++;
    return n;
  }
  // すぐ約定する側へ、これ以上離れた指値は原則失効する(%)
  const band = (price) => (price <= 25 ? 10 : price <= 50 ? 5 : 3);

  const spread = (i) => (i.settle === 'yen' ? 0.25 : 0);
  function autoShares(i, rate) {
    if (!(i.budget > 0) || !(i.price > 0) || !(rate > 0)) return null;
    return Calc.simulate({ budget: i.budget, buy: i.price, sell: i.price, buyRate: rate, sellRate: rate, spread: spread(i) }).shares;
  }

  // i: 入力 { type, budget, shares, price, stopKind, stopLimit, expiry, account, settle }
  // c: 状況 { id, leveraged, price, rate, today, held(設定に保存した保有。なければ null) }
  function build(i, c) {
    const buy = i.type === 'buy';
    const label = { buy: '買いたい値段', stop: '損切りする値段', take: '売りたい値段' }[i.type];
    for (const n of [i.budget, i.shares, i.price, i.stopLimit]) if (Number.isNaN(n)) return { error: '数字として読めない欄があります。「35」や「10万」のように入力してください。' };
    if (i.price === null) return { error: `${label}を入力すると、ここにメモが出ます。` };
    if (!cents(i.price)) return { error: `${label}は「35.50」のように、小数点以下2けたまでで入力してください。` };
    const shares = i.shares ?? (buy ? autoShares(i, c.rate) : null);
    if (shares === null) return { error: buy ? '予算か口数を入力すると、ここにメモが出ます。' : '口数を入力すると、ここにメモが出ます。' };
    if (buy && i.shares === null && shares < 1) return { error: 'この予算では1口も買えません。' };
    if (!Number.isInteger(shares) || shares < 1) return { error: '口数は1以上の整数で入力してください。' };
    const limitStop = i.type === 'stop' && i.stopKind === 'limit';
    if (limitStop && !(cents(i.stopLimit) && i.stopLimit <= i.price)) return { error: '発注後の指値は、損切りする値段以下で、小数点以下2けたまでで入力してください。' };
    if (i.expiry) {
      if (!/^\d{4}-\d{2}-\d{2}$/.test(i.expiry) || i.expiry < c.today) return { error: '注文の期限は今日以降の日付にしてください。' };
      if (weekdays(c.today, i.expiry) > MAX_DAYS) return { error: '期限が長すぎます。指定できるのは、発注日を含めて米国の営業日で90日までです。' };
    }
    if (i.account === 'nisa' && c.leveraged) return { error: `${c.id}のようなレバレッジ型のETFは、NISAでは買えません。預り区分を変えてください。` };

    const price = i.type === 'stop'
      ? ['逆指値を選ぶ', `参照価格 ${usd(i.price)}`, limitStop ? `注文は 指値 ${usd(i.stopLimit)}` : '注文は 成行']
      : ['指値を選ぶ', usd(i.price)];
    const rows = [
      ['取引', buy ? '現物買' : '現物売'],
      ['ティッカー', c.id],
      ['数量', `${shares.toLocaleString('ja-JP')}口(株)`],
      ['価格', ...price],
      ['期間', i.expiry ? `期間指定 ${i.expiry.replaceAll('-', '/')}まで` : '当日中'],
      ['預り区分', ACCOUNTS[i.account]],
      ['決済方法', i.settle === 'yen' ? '円貨決済' : '外貨決済'],
    ];

    // 約定したときの金額の目安
    const at = limitStop ? i.stopLimit : i.price;
    const gross = shares * at, fee = Calc.fee(gross);
    const total = !(c.rate > 0) ? null : buy ? (gross + fee) * (c.rate + spread(i)) : (gross - fee) * (c.rate - spread(i));

    const notes = [];
    const note = (level, text) => notes.push({ level, text });
    if (c.price > 0) {
      const gap = (i.price / c.price - 1) * 100;
      const passive = buy ? -gap : gap; // 約定しにくい側への離れ具合
      if (i.type === 'stop') {
        if (i.price >= c.price) note('critical', `損切りする値段が、いまの株価 ${usd(c.price)} 以上です。出すとすぐに売れてしまうおそれがあります。`);
      } else if (-passive >= band(c.price)) note('critical', `いまの株価 ${usd(c.price)} より${Math.abs(gap).toFixed(1)}%${buy ? '高い' : '安い'}指値です。離れすぎているため、原則として注文が失効します。打ち間違いがないか確かめてください。`);
      else if (passive <= 0) note('warning', `いまの株価 ${usd(c.price)} ${buy ? '以上' : '以下'}の指値なので、取引時間中なら、すぐに約定することがあります。`);
      else if (passive >= 20) note('warning', `いまの株価 ${usd(c.price)} から${passive.toFixed(0)}%離れています。大きく離れた指値は失効することがあるため、出した後に「注文照会」で残っているか確かめてください。`);
    }
    if (buy && i.budget > 0 && total > i.budget) note('warning', `必要な金額の目安が、予算 ${yen(i.budget)}を超えています。`);
    if (!buy && c.held) {
      if (shares > c.held.shares) note('critical', `設定に保存した保有 ${c.held.shares}口より多い口数です。`);
      else if (c.rate > 0) {
        const pl = Calc.profitJpy({ ...c.held, shares }, at, c.rate);
        note(i.type === 'stop' && -pl > c.held.maxLoss ? 'warning' : 'info', `この値段で売れた場合の損益は、約${pl < 0 ? '−' : '+'}${yen(pl)}です(税を引く前)。${i.type === 'stop' && -pl > c.held.maxLoss ? '設定した損失上限を超えます。' : ''}`);
      }
    }
    if (i.type === 'stop' && !i.expiry) note('warning', '期限が「当日中」なので、この取引日が終わると損切りの注文は消えます。続けて守りたいときは、期限を入力してください。');
    if (i.type === 'stop') note('info', limitStop ? '発注後の指値より下へ株価が飛ぶと、売れずに残ることがあります。' : '急落した日は、参照価格よりかなり安く売れることがあります。');
    if (!buy) note('info', '同じ口数に、損切りと利益確定の両方の売り注文は出せないことがあります。SBI証券の画面で確かめてください。');
    return { rows, total, notes, shares };
  }

  const api = { TYPES, ACCOUNTS, parse, weekdays, band, autoShares, build, usd, yen };
  if (typeof module !== 'undefined') module.exports = api; else root.Order = api;
})(globalThis);
