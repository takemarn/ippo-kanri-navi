# 一歩管理ナビ GAS（本体）

経費・勤怠・承認・シフト・タスク・相談AI・駐車場などを受け取る Apps Script です。`Code.gs` 1ファイルを貼って使います（まだ本番にはつないでいない）。

- 前は非公開リポジトリ kiroku-app の `gas/src`（14ファイル）にあり、それをまとめたのがこの `Code.gs` です。kiroku-app は削除したので、今はこのファイルを直接直します
- 設置の手順は「本番開始の手順書」（Claude のアーティファクト）にあります。`appsscript.json` も一緒に貼ります
- 秘密の値（スプレッドシートID・LINE のチャネルID・Discord のウェブフックURLなど）はスクリプト プロパティに入れ、ここには書きません
- Discord への通知は `gas/discord/README.md` を見てください
