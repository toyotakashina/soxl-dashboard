'use strict';
// 画面で選べる銘柄。並びは種類ごとで、おすすめ順ではない。増やすときはここに足す。
(function (root) {
  const list = [
    { id: 'SOXL', group: '3倍型ETF', name: '半導体3倍', about: '米国上場の半導体株の指数に対し、1日の値動きが約3倍になるよう作られたETF。上下を繰り返すだけでも目減りすることがあります。' },
    { id: 'TQQQ', group: '3倍型ETF', name: 'ナスダック100の3倍', about: 'ナスダック100指数に対し、1日の値動きが約3倍になるよう作られたETF。上下を繰り返すだけでも目減りすることがあります。' },
    { id: 'SOXX', group: '1倍のETF', name: '半導体', about: '米国上場の半導体株をまとめたETF。SOXLと同じ分野で、値動きは1倍です。' },
    { id: 'QQQ', group: '1倍のETF', name: 'ナスダック100', about: 'ナスダック市場の、金融を除く大手およそ100社をまとめたETF。IT企業の割合が高めです。' },
    { id: 'VOO', group: '1倍のETF', name: '米国の大手500社', about: '米国を代表するおよそ500社(S&P500)をまとめたETF。' },
    { id: 'VT', group: '1倍のETF', name: '世界の株', about: '先進国と新興国の数千社をまとめたETF。米国の割合が高めです。' },
    { id: 'NVDA', group: '個別企業', name: 'エヌビディア', about: 'AIの計算に使う半導体(GPU)の大手。1社だけなので、会社の出来事が株価に直接響きます。' },
    { id: 'AVGO', group: '個別企業', name: 'ブロードコム', about: '通信用やAI向けの専用半導体と、企業向けソフトの会社。1社だけなので、会社の出来事が株価に直接響きます。' },
    { id: 'AMD', group: '個別企業', name: 'エーエムディー', about: 'パソコンやサーバー向けの半導体の会社。1社だけなので、会社の出来事が株価に直接響きます。' },
    { id: 'MU', group: '個別企業', name: 'マイクロン', about: 'データを記憶する半導体(メモリー)の会社。メモリーの市況で業績が大きく動きます。' },
  ];
  const get = (id) => list.find((s) => s.id === id);
  const file = (id) => (id === 'SOXL' ? 'data.json' : `data-${id}.json`);

  // 端末に保存するときの名前(SOXLは最初からの名前を使い続ける)
  const settingsKey = (id) => (id === 'SOXL' ? 'soxl-settings-v1' : `settings-v1-${id}`);
  const simKey = (id) => (id === 'SOXL' ? 'soxl-sim-v1' : `sim-v1-${id}`);

  // 選択中の銘柄。URLの ?s= を優先し、なければ前回の選択
  function current() {
    const q = new URLSearchParams(location.search).get('s');
    if (get(q)) return q;
    try { const s = localStorage.getItem('symbol-v1'); if (get(s)) return s; } catch { /* 保存が使えない */ }
    return 'SOXL';
  }
  function remember(id) {
    try { localStorage.setItem('symbol-v1', id); } catch { /* 保存が使えない */ }
    history.replaceState(null, '', `?s=${id}`);
  }
  function fill(select, id) {
    for (const name of new Set(list.map((s) => s.group))) {
      const g = document.createElement('optgroup');
      g.label = name;
      for (const s of list.filter((x) => x.group === name)) g.append(new Option(`${s.id} ${s.name}`, s.id));
      select.append(g);
    }
    select.value = id;
  }

  const api = { list, get, file, settingsKey, simKey, current, remember, fill };
  if (typeof module !== 'undefined') module.exports = api; else root.Symbols = api;
})(globalThis);
