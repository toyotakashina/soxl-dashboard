'use strict';
// 設定と計算の入力を、控えの文字にまとめたり、控えから戻したりする(画面なし)。
(function (root) {
  const node = typeof module !== 'undefined';
  const Symbols = node ? require('./symbols.js') : root.Symbols;
  const Calc = node ? require('./calc.js') : root.Calc;
  const APP = 'soxl-kanri';
  const NUMBERS = ['zoneLow', 'zoneHigh', 'target', 'maxLoss', 'shares', 'cost', 'buyRate', 'stopPrice'];
  const DATES = ['buyDate', 'stopExpiry', 'savedOn'];
  const SIM = ['budget', 'buy', 'sell', 'buyRate', 'sellRate', 'settle', 'maxLoss', 'stopPercent'];

  // 決めた項目だけを、決めた型で取り出す。おかしければ null
  function cleanSettings(s) {
    if (!s || typeof s !== 'object') return null;
    const out = {};
    for (const k of NUMBERS) out[k] = Number.isFinite(s[k]) ? s[k] : 0;
    for (const k of DATES) out[k] = /^\d{4}-\d{2}-\d{2}$/.test(s[k]) ? s[k] : '';
    return out.savedOn && Calc.validate(out) === null ? out : null;
  }
  function cleanSim(s) {
    if (!s || typeof s !== 'object') return null;
    const out = {};
    for (const k of SIM) if (typeof s[k] === 'string' && s[k].length <= 30) out[k] = s[k];
    return Object.values(out).some(Boolean) ? out : null;
  }

  function collect(storage, date) {
    const read = (key) => { try { return JSON.parse(storage.getItem(key)); } catch { return null; } };
    const data = { app: APP, version: 1, date, settings: {}, sim: {} };
    for (const { id } of Symbols.list) {
      const s = cleanSettings(read(Symbols.settingsKey(id)));
      const m = cleanSim(read(Symbols.simKey(id)));
      if (s) data.settings[id] = s;
      if (m) data.sim[id] = m;
    }
    return data;
  }

  const isEmpty = (d) => !Object.keys(d.settings).length && !Object.keys(d.sim).length;

  // 控えの文字を読む。使えないときは error に理由を入れる
  function parse(text) {
    let raw;
    try { raw = JSON.parse(text); } catch { return { error: '控えとして読めませんでした。最初の { から最後の } まで、全部を貼り付けてください。' }; }
    if (!raw || raw.app !== APP) return { error: 'この画面の控えではないようです。' };
    if (raw.version !== 1) return { error: '控えの形が新しいため、読めませんでした。画面を開き直してください。' };
    const data = { date: /^\d{4}-\d{2}-\d{2}$/.test(raw.date) ? raw.date : '', settings: {}, sim: {} };
    const own = (o, id) => (o && Object.hasOwn(o, id) ? o[id] : null);
    for (const { id } of Symbols.list) {
      const s = cleanSettings(own(raw.settings, id));
      const m = cleanSim(own(raw.sim, id));
      if (s) data.settings[id] = s;
      if (m) data.sim[id] = m;
    }
    return isEmpty(data) ? { error: '控えの中に、読み込める設定がありませんでした。' } : { data };
  }

  // 控えにある銘柄だけを上書きする
  function restore(storage, data) {
    for (const [id, s] of Object.entries(data.settings)) storage.setItem(Symbols.settingsKey(id), JSON.stringify(s));
    for (const [id, s] of Object.entries(data.sim)) storage.setItem(Symbols.simKey(id), JSON.stringify(s));
  }

  const api = { collect, isEmpty, parse, restore };
  if (node) module.exports = api; else root.Backup = api;
})(globalThis);
