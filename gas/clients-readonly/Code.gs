/** 一歩管理ナビ 利用者の読み出し（見るだけ）
 *
 *  管理シートの「利用者」シートを読んで、利用者一覧の画面に必要な項目だけを返す。
 *  ・書き込みは一切しない（appsscript.json で権限を「スプレッドシートを見るだけ」にしてあるので、書こうとしても失敗する）
 *  ・LINE でログインした人のうち、スクリプト プロパティ STAFF_LINE_IDS に入っている職員だけに返す
 *  ・料金・請求・敷金・備考などのお金や契約の列は読んでも返さない（返すのは下の PICK の列だけ）
 *
 *  スクリプト プロパティ（値はこのリポジトリに書かない）:
 *    SHEET_ID         管理シートのID（URL の /d/ と /edit の間）
 *    SHEET_NAME       利用者の一覧があるシート名（無ければ「利用者」）
 *    LINE_CHANNEL_ID  LIFF を作った LINE ログインチャネルのチャネルID
 *    STAFF_LINE_IDS   見てよい職員の LINE ユーザーID（U から始まる）。改行かカンマで区切る
 *    FACILITY         施設名（無ければ「モア一津屋」）
 *
 *  画面とのやりとり: POST 本文(JSON, text/plain) { action, idToken, data }
 *    → { ok: true, data } / { ok: false, code, message, reason? }
 */
var P = PropertiesService.getScriptProperties();

// 返してよい列（シートの見出し → 画面の項目名）。これ以外の列は読んでも返さない
var PICK = { '利用者名': '氏名', 'カナ': 'ふりがな', '部屋番号': '部屋番号', '介護度': '介護度', '入居日': '入居日', '逝去日': '逝去日', '退去日': '退去日' };
var READ_ACTIONS = ['searchClients', 'clientInfo', 'clientPhoto', 'clientRecords', 'searchRecords'];

function doPost(e) {
  try {
    var req = JSON.parse((e && e.postData && e.postData.contents) || '{}');
    auth_(req.idToken);
    var data = req.data || {};
    if (READ_ACTIONS.indexOf(req.action) < 0) {
      throw fail_(400, '今は利用者の情報を見るだけです。記録や登録・写真は、まだこのアプリからはできません。');
    }
    switch (req.action) {
      case 'searchClients': return ok_(searchClients_(data));
      case 'clientInfo': return ok_(clientInfo_(data));
      case 'clientPhoto': return ok_({ 利用者ID: String(data.利用者ID || ''), 写真: null });
      case 'clientRecords': return ok_({ 一覧: [] });
      case 'searchRecords': return ok_({ 一覧: [] });
    }
  } catch (err) {
    // 中身（利用者の情報）はエラーにも記録にも出さない。決まった言葉だけ返す
    if (err && err.isFail) return out_({ ok: false, code: err.code, message: err.message, reason: err.reason || '' });
    // エラーの種類と文だけ記録（シートの中身は入らない）
    console.error('予期しないエラー: ' + (err && err.name) + ' ' + (err && err.message));
    return out_({ ok: false, code: 500, message: 'サーバーでエラーが起きました。少し待ってからやり直してください' });
  }
}

// エディタの「実行」で確かめる用。読めた人数だけを記録する（名前などは出さない）
function checkRead() {
  var all = readClients_();
  console.log('読めた人数: ' + all.list.length + '（居住中 ' + all.list.filter(function (c) { return c.ステータス === '居住中'; }).length + '）');
}

function doGet() {
  return out_({ ok: true, data: '一歩管理ナビ 利用者の読み出し（見るだけ）' });
}

// ---------- 本人確認 ----------
// LINE の IDトークンを LINE に確かめてもらい、STAFF_LINE_IDS に入っている人だけ通す
function auth_(idToken) {
  if (!idToken) throw fail_(401, 'LINE のログインが確認できませんでした。LINE から開き直してください', 'token');
  var res = UrlFetchApp.fetch('https://api.line.me/oauth2/v2.1/verify', {
    method: 'post', muteHttpExceptions: true,
    payload: { id_token: idToken, client_id: P.getProperty('LINE_CHANNEL_ID') || '' }
  });
  if (res.getResponseCode() !== 200) throw fail_(401, 'LINE の本人確認の期限が切れました', 'token');
  var sub = String(JSON.parse(res.getContentText()).sub || '');
  var allow = String(P.getProperty('STAFF_LINE_IDS') || '').split(/[\s,、]+/).filter(String);
  if (!sub || allow.indexOf(sub) < 0) {
    throw fail_(403, '利用者の情報を見られる職員として、まだ登録されていません。管理者にこの番号を伝えてください: ' + sub, 'notStaff');
  }
  return sub;
}

// ---------- 管理シートを読む（読むだけ） ----------
function readClients_() {
  var id = P.getProperty('SHEET_ID');
  if (!id) throw fail_(500, '管理シートの設定がまだです（SHEET_ID）');
  // SpreadsheetApp は書き込みもできる権限を求めるので使わない。Sheets API の「値を読む」だけを使う（見るだけの権限で動く）
  var tab = P.getProperty('SHEET_NAME') || '利用者', v;
  try {
    v = Sheets.Spreadsheets.Values.get(id, "'" + tab.replace(/'/g, "''") + "'").values || [];
  } catch (e) {
    console.error('管理シートを読めませんでした: ' + e.message);
    throw fail_(500, '管理シートに利用者のシートが見つかりません');
  }
  // 見出しの行: 上から5行の中で「利用者名」がある行
  var hr = -1;
  for (var i = 0; i < Math.min(5, v.length) && hr < 0; i++) if (v[i].map(String).indexOf('利用者名') >= 0) hr = i;
  if (hr < 0) throw fail_(500, '管理シートの見出し（利用者名）が見つかりません');
  var head = v[hr].map(function (x) { return String(x).trim(); });
  var col = {};
  Object.keys(PICK).forEach(function (k) { col[PICK[k]] = head.indexOf(k); });
  var fac = P.getProperty('FACILITY') || 'モア一津屋', td = Utilities.formatDate(new Date(), 'Asia/Tokyo', 'yyyy-MM-dd');
  var list = [];
  for (var r = hr + 1; r < v.length; r++) {
    var row = v[r];
    var get = function (k) { var x = col[k] >= 0 ? row[col[k]] : ''; return x == null ? '' : x; };
    var name = String(get('氏名')).trim();
    if (!name) continue;
    // 利用者ID: A列の番号（見出しが空の通し番号の列）。無ければ行番号
    var no = head[0] === '' && String(row[0] == null ? '' : row[0]).trim() !== '' ? String(row[0]).trim() : 'r' + (r + 1);
    var c = { 利用者ID: no, 氏名: name, ふりがな: String(get('ふりがな')).trim(), 施設名: fac, 部屋番号: String(get('部屋番号')).trim(),
      介護度: String(get('介護度')).trim(), 入居日: day_(get('入居日')), 退居日: day_(get('退去日')), 逝去日: day_(get('逝去日')) };
    var end = [c.退居日, c.逝去日].filter(function (d) { return /^\d{4}-\d{2}-\d{2}$/.test(d); }).sort()[0];
    c.ステータス = end && end <= td ? '退居' : '居住中';
    list.push(c);
  }
  return { fac: fac, list: list };
}

// 日付は yyyy-MM-dd にそろえる（2024/2/20 や 2024.2.20 も）。日付でない書き込みはそのまま
function day_(x) {
  if (x instanceof Date) return Utilities.formatDate(x, 'Asia/Tokyo', 'yyyy-MM-dd');
  var s = String(x || '').trim(), m = /^(\d{4})[\/.\-年](\d{1,2})[\/.\-月](\d{1,2})日?$/.exec(s);
  return m ? m[1] + '-' + ('0' + m[2]).slice(-2) + '-' + ('0' + m[3]).slice(-2) : s;
}
function kata_(s) {
  return String(s || '').replace(/[\s　]/g, '').replace(/[ぁ-ゖ]/g, function (ch) { return String.fromCharCode(ch.charCodeAt(0) + 0x60); });
}
function card_(c) {
  return { 利用者ID: c.利用者ID, 氏名: c.氏名, ふりがな: c.ふりがな, 施設名: c.施設名, 部屋番号: c.部屋番号, ステータス: c.ステータス, タグ: [], 写真: false };
}

function searchClients_(q) {
  var all = readClients_(), name = kata_(q.氏名);
  return { 施設: [all.fac], 一覧: all.list.filter(function (c) {
    if (q.施設 && q.施設.length && q.施設.indexOf(c.施設名) < 0) return false;
    if (q.ステータス && q.ステータス.length && q.ステータス.indexOf(c.ステータス) < 0) return false;
    return !name || kata_(c.氏名).indexOf(name) >= 0 || kata_(c.ふりがな).indexOf(name) >= 0;
  }).map(card_) };
}

function clientInfo_(q) {
  var c = readClients_().list.filter(function (x) { return x.利用者ID === String(q.利用者ID || ''); })[0];
  if (!c) throw fail_(404, '利用者が見つかりません。一覧から選び直してください');
  function f(k, v) { return { 項目: k, 値: v || '' }; }
  return { 利用者: card_(c), カテゴリ: [
    { 名前: '利用者データ', 項目: [f('利用者ID', c.利用者ID), f('ステータス', c.ステータス), f('施設名', c.施設名), f('部屋番号', c.部屋番号),
      f('氏名', c.氏名), f('ふりがな', c.ふりがな), f('入居日', c.入居日), f('退居日', c.退居日), f('ご逝去', c.逝去日)] },
    { 名前: '介護保険情報', 項目: [f('介護度', c.介護度)] }
  ] };
}

// ---------- 小さな道具 ----------
function fail_(code, message, reason) { var e = new Error(message); e.isFail = true; e.code = code; e.reason = reason; return e; }
function ok_(data) { return out_({ ok: true, data: data }); }
function out_(o) { return ContentService.createTextOutput(JSON.stringify(o)).setMimeType(ContentService.MimeType.JSON); }
