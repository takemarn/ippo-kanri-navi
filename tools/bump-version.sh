#!/bin/sh
# 画面を直したら、このフォルダの一つ上（リポジトリのいちばん上）で  sh tools/bump-version.sh  を1回動かす。
# index.html の版（meta ippo-version と、JS・CSS の ?v=）と version.txt を、今の日時の新しい版にそろえる。
# これで、スマホの LINE に古い画面が残っていても、開いたときに新しい画面へ1回だけ自動で開き直す（core.js の checkVersion）。
set -e
V=$(date +%Y%m%d-%H%M)
sed -i.bak -E "s/\?v=[A-Za-z0-9._-]+\"/?v=$V\"/g; s/(name=\"ippo-version\" content=\")[^\"]*/\1$V/" index.html && rm -f index.html.bak
echo "$V" > version.txt
echo "版を $V にしました"
