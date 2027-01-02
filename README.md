# SOXL管理

SOXL などの米国株・ETFの株価を見るためのスマホ用画面です。株価と為替だけを公開し、入力した設定は端末のブラウザー内にのみ保存します。

- `scripts/fetch.js`: 株価と為替を取得して `site/data.json` に保存
- `site/order.html`: SBI証券の米国株の入力順に並べた「注文メモ」。計算と注意は `site/order-calc.js`
- `site/company.html`: 日本の上場会社などの業績を見る「会社を調べる」ページ
- `site/listed.json`: 上場会社の一覧。EDINET(金融庁)のコードリストのzipを手でダウンロードし、`node scripts/listed.js Edinetcode.zip` で作る。EDINETは機械的な取得を禁じているので自動化しない。出典: EDINET閲覧(提出)サイト、PDL1.0(加工して作成)
- `site/companies.js`: よく知られた会社の呼び名と説明、検索
- `scripts/companies.js`: 株価は毎日全社、業績は1日800社ずつ取得して `site/co/` に保存。`site/co/` は枝 `company-data` に履歴なしで置く
- `site/symbols.js`: 選べる銘柄の一覧
- `site/backup.js`: 端末内の設定を控えにまとめる、控えから戻す
- `scripts/calendar.js`: 市場の予定表 `site/calendar.ics` を作る(休みは年に1回、公式を見て足す)
- `scripts/check-notes.js`: 毎週の判断材料(枝 `claude/notes` の `notes.json`)の形を確かめる
- `site/`: 公開する画面
- `site/sim.html`: 投資額と株価から、手数料と税を引いた損益を計算するページ
- `test/`: `node --test`

株価は Yahoo Finance の非公式な取得口によるもので、遅れや誤りがありえます。投資の助言ではありません。
