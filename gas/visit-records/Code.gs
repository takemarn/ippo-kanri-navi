/** 一歩管理ナビ 看護記録の保存
 *
 *  画面の「看護記録」（views/visit.js）から送られた記録を、このスクリプトが入っているスプレッドシートに1訪問1行で残す。
 *  ・スプレッドシートに付けて使う（拡張機能 → Apps Script）。触れるのはこのスプレッドシートだけ（appsscript.json の権限）
 *  ・写真は、このスクリプトが作った Google ドライブのフォルダ「看護記録の写真」に置く（ほかのファイルには触れない）
 *  ・LINE でログインした人のうち、「職員」シートで「使える」に ○ が付いた人だけが使える
 *    まだ載っていない人が開くと、その人の LINE の番号を「職員」シートの下に足す（名前と ○ を入れれば使えるようになる）
 *  ・管理シート（利用者の一覧）には触らない。利用者の一覧は gas/clients-readonly が見るだけで読む
 *
 *  シート（無ければ setup が作る）:
 *    職員      氏名 | LINE ID | 使える | 最初に開いた日時
 *    看護記録  1訪問1行。列は下の COLS。最後の「カイポケ反映」は RPA が入れたら印を付ける欄
 *
 *  スクリプト プロパティ（どれも無くてよい）:
 *    LINE_CHANNEL_ID  LINE ログインチャネルのID。無ければ LIFF ID のハイフンの前の数字（下の DEFAULT_CHANNEL）
 *    PHOTO_FOLDER_ID  写真のフォルダ。setup が作って入れる
 *
 *  画面とのやりとり: POST 本文(JSON, text/plain) { action, idToken, data } → { ok: true, data } / { ok: false, code, message, details?, reason? }
 *    visitMe          → { 氏名, 職員: [同行者に出す名前] }
 *    uploadVisitPhoto { ファイル: 'data:image/jpeg;base64,…', 利用者ID } → { 添付ファイルID }
 *    addVisitRecord   README「看護記録の形」 → { 記録ID }
 *    clientRecords    { 利用者ID, 開始日?, 終了日?, 単日?, 文字? } → { 一覧 }（過去の記録）
 *    searchRecords    { 種別?, 開始日?, 終了日?, 単日? } → { 一覧 }（記録検索）
 */
var DEFAULT_CHANNEL = '2012837301'; // config.js の LIFF_ID のハイフンの前（画面から見えてよい値）
var P = PropertiesService.getScriptProperties();
var TZ = 'Asia/Tokyo';
var STAFF_SHEET = '職員', REC_SHEET = '看護記録';
var STAFF_HEAD = ['氏名', 'LINE ID', '使える', '最初に開いた日時'];
var PSY = ['生活リズムの確立', '家事能力、社会技能等の獲得', '対人関係の改善（家族含む）', '社会資源活用の支援',
  '薬物療法継続への援助', '身体合併症の発症・悪化の防止', 'その他'];
var CARE = ['清拭', '入浴', '整容', '洗面等', '更衣介助・整衣', '排泄介助', '食事介助', '服薬介助', '環境整備', '管理・指導', '医療の実施'];

// 看護記録シートの列: [見出し, 受け取った data から値を取る関数]
var COLS = [
  ['記録ID', function (d) { return d._id; }],
  ['登録日時', function (d) { return d._at; }],
  ['職員名', function (d) { return d._staff; }],
  ['利用者ID', function (d) { return d.利用者ID; }],
  ['利用者名', function (d) { return d.利用者名; }],
  ['訪問日', function (d) { return d.訪問日; }],
  ['開始', function (d) { return d.開始; }],
  ['終了', function (d) { return d.終了; }],
  ['緊急訪問', function (d) { return mark_(d.緊急訪問); }],
  ['サービス内容', function (d) { return d.サービス内容; }],
  ['精神科', function (d) { return mark_(d.精神科); }],
  ['同行者', function (d) { return list_(d.同行者); }]
].concat(
  ['体温', '血圧高', '血圧低', '血圧測定不可', '脈拍', '脈拍測定不可', '不整脈', 'SpO2', 'SpO2測定不可', '呼吸', '呼吸測定不可',
    '血糖値', '血糖値測定不可', '副雑音', '体重'].map(function (k) { return [k, function (d) { var v = (d.バイタル || {})[k]; return typeof v === 'boolean' ? mark_(v) : v; }]; }),
  ['意識状態', '浮腫', '睡眠', '排便回数', '最終排便日区分', '最終排便日', '便性状', '腸蠕動音', '排尿回数', '尿量', '水分量', 'むせ込み', '疼痛スコア']
    .map(function (k) { return [k, function (d) { return list_((d.観察 || {})[k]); }]; }),
  CARE.map(function (k) { return [k, function (d) { return list_((d.ケア || {})[k]); }]; }),
  [['環境整備その他', function (d) { return (d.ケア || {}).環境整備その他; }],
    ['医療の実施メモ', function (d) { return (d.ケア || {}).医療の実施メモ; }],
    ['観察記録', function (d) { return d.観察記録; }]],
  PSY.map(function (k) { return ['精神科：' + k, function (d) { return (d.精神科記録 || {})[k]; }]; }),
  [['GAF', function (d) { return d.GAF; }],
    ['写真', function (d) { return (d._photos || []).join('\n'); }],
    ['まとめ', function (d) { return d.メモ; }],
    ['送信ID', function (d) { return d.送信ID; }],
    ['LINE ID', function (d) { return d._sub; }],
    ['カイポケ反映', function () { return ''; }]]
);

// ---------- 入口 ----------
function doPost(e) {
  try {
    var req = JSON.parse((e && e.postData && e.postData.contents) || '{}');
    var me = auth_(req.idToken), data = req.data || {};
    switch (req.action) {
      case 'visitMe': return ok_({ 氏名: me.氏名, 職員: staff_().filter(function (s) { return s.使える; }).map(function (s) { return s.氏名; }) });
      case 'uploadVisitPhoto': return ok_(uploadPhoto_(data));
      case 'addVisitRecord': return ok_(addRecord_(data, me));
      case 'clientRecords': return ok_({ 一覧: records_(data, String(data.利用者ID || '')) });
      case 'searchRecords': return ok_({ 一覧: records_(data, null) });
      default: throw fail_(400, 'この操作は、まだこのアプリではできません');
    }
  } catch (err) {
    if (err && err.isFail) return out_({ ok: false, code: err.code, message: err.message, details: err.details || [], reason: err.reason || '' });
    // 記録の中身はログに出さない。エラーの種類と文だけ
    console.error('予期しないエラー: ' + (err && err.name) + ' ' + (err && err.message));
    return out_({ ok: false, code: 500, message: 'サーバーでエラーが起きました。少し待ってからやり直してください' });
  }
}
function doGet() { return out_({ ok: true, data: '一歩管理ナビ 看護記録の保存' }); }

// エディタで最初に1回「実行」する: シートと写真のフォルダを作り、権限の許可を求める
function setup() {
  var ss = SpreadsheetApp.getActive();
  sheet_(ss, STAFF_SHEET, STAFF_HEAD);
  var rec = sheet_(ss, REC_SHEET, COLS.map(function (c) { return c[0]; }));
  rec.setFrozenColumns(5);
  folder_();
  console.log('準備ができました。次は「デプロイ → 新しいデプロイ → ウェブアプリ」です');
}

// ---------- 本人確認 ----------
function auth_(idToken) {
  if (!idToken) throw fail_(401, 'LINE のログインが確認できませんでした。LINE から開き直してください', 'token');
  var res = UrlFetchApp.fetch('https://api.line.me/oauth2/v2.1/verify', {
    method: 'post', muteHttpExceptions: true,
    payload: { id_token: idToken, client_id: P.getProperty('LINE_CHANNEL_ID') || DEFAULT_CHANNEL }
  });
  if (res.getResponseCode() !== 200) throw fail_(401, 'LINE の本人確認の期限が切れました', 'token');
  var sub = String(JSON.parse(res.getContentText()).sub || '');
  if (!sub) throw fail_(401, 'LINE の本人確認ができませんでした', 'token');
  var me = staff_().filter(function (s) { return s.LINEID === sub; })[0];
  if (!me) { askJoin_(sub); me = { 氏名: '', 使える: false }; }
  if (!me.使える || !me.氏名) {
    throw fail_(403, '看護記録を書ける職員として、まだ登録されていません。管理者に「職員」シートで名前と ○ を入れてもらってください（番号: ' + sub + '）', 'notStaff');
  }
  me.sub = sub;
  return me;
}
function staff_() {
  var sh = sheet_(SpreadsheetApp.getActive(), STAFF_SHEET, STAFF_HEAD), v = sh.getDataRange().getValues();
  var out = [];
  for (var r = 1; r < v.length; r++) {
    var id = String(v[r][1] || '').trim();
    if (!id) continue;
    out.push({ 氏名: String(v[r][0] || '').trim(), LINEID: id, 使える: /^[○〇◯oO]$/.test(String(v[r][2] || '').trim()) });
  }
  return out;
}
// 名簿に無い人が開いたら、LINE の番号だけを下に足す（名前と ○ は管理者が入れる）
function askJoin_(sub) {
  var lock = LockService.getScriptLock(); lock.waitLock(20000);
  try {
    if (staff_().some(function (s) { return s.LINEID === sub; })) return;
    sheet_(SpreadsheetApp.getActive(), STAFF_SHEET, STAFF_HEAD).appendRow(['', sub, '', now_()]);
  } finally { lock.releaseLock(); }
}

// ---------- 記録を足す ----------
function addRecord_(d, me) {
  var errs = [];
  if (!/^\d{4}-\d{2}-\d{2}$/.test(d.訪問日 || '')) errs.push('訪問日を入れてください');
  else if (d.訪問日 > Utilities.formatDate(new Date(), TZ, 'yyyy-MM-dd')) errs.push('訪問日は今日までの日付にしてください');
  if (!/^\d{2}:\d{2}$/.test(d.開始 || '') || !/^\d{2}:\d{2}$/.test(d.終了 || '')) errs.push('訪問の時間を入れてください');
  else if (d.開始 >= d.終了) errs.push('おわりの時刻は、はじめより後にしてください');
  if (['医療保険', '保険外'].indexOf(d.サービス内容) < 0) errs.push('サービス内容を選んでください');
  if (!String(d.利用者ID || '').trim()) errs.push('利用者を選び直してください');
  var v = d.バイタル || {}, hasVital = false;
  [['体温', 30, 45], ['血圧高', 40, 300], ['血圧低', 20, 200], ['脈拍', 20, 250], ['SpO2', 50, 100], ['呼吸', 4, 60], ['血糖値', 10, 800], ['体重', 10, 200]].forEach(function (r) {
    var n = v[r[0]];
    if (n === '' || n == null) return;
    hasVital = true;
    if (typeof n !== 'number' || isNaN(n) || n < r[1] || n > r[2]) errs.push(r[0] + 'の数字を確かめてください');
  });
  if (!hasVital && !String(d.観察記録 || '').trim()) errs.push('バイタルか観察記録のどちらかは入れてください');
  var photos = (d.写真 || []).map(String);
  if (photos.length > 4 || photos.some(function (id) { return !/^[\w-]{10,}$/.test(id); })) errs.push('写真を選び直してください');
  if (errs.length) { var x = fail_(400, '入力を確認してください'); x.details = errs; throw x; }

  var ss = SpreadsheetApp.getActive(), sh = sheet_(ss, REC_SHEET, COLS.map(function (c) { return c[0]; }));
  var lock = LockService.getScriptLock(); lock.waitLock(20000);
  try {
    // 同じ送信IDの2回目は、前に入れた記録のIDを返すだけ（通信が切れて押し直しても2件にしない）
    var sid = String(d.送信ID || '');
    if (sid) {
      var hit = sh.getRange(1, colOf_(sh, '送信ID'), sh.getLastRow(), 1).createTextFinder(sid).matchEntireCell(true).findNext();
      if (hit) return { 記録ID: String(sh.getRange(hit.getRow(), 1).getValue()) };
    }
    d._id = 'VIS-' + Utilities.formatDate(new Date(), TZ, 'yyyyMMdd-HHmmss') + '-' + Math.floor(Math.random() * 900 + 100);
    d._at = now_(); d._staff = me.氏名; d._sub = me.sub;
    d._photos = photos.map(function (id) { return 'https://drive.google.com/file/d/' + id + '/view'; });
    var head = sh.getRange(1, 1, 1, sh.getLastColumn()).getValues()[0].map(String);
    var row = head.map(function (h) {
      var c = COLS.filter(function (x) { return x[0] === h; })[0];
      return c ? safe_(c[1](d)) : '';
    });
    sh.appendRow(row);
    return { 記録ID: d._id };
  } finally { lock.releaseLock(); }
}

// ---------- 過去の記録・記録検索 ----------
function records_(q, clientId) {
  var sh = SpreadsheetApp.getActive().getSheetByName(REC_SHEET);
  if (!sh || sh.getLastRow() < 2) return [];
  if (q.種別 && q.種別.length && q.種別.indexOf('看護記録') < 0) return [];
  var v = sh.getDataRange().getValues(), head = v[0].map(String);
  function at(row, h) { var i = head.indexOf(h); return i < 0 ? '' : row[i]; }
  var from = q.単日 || q.開始日 || '', to = q.単日 || q.終了日 || '', word = String(q.文字 || '').trim();
  var out = [];
  for (var r = 1; r < v.length; r++) {
    var row = v[r], day = dayStr_(at(row, '訪問日'));
    if (clientId !== null && String(at(row, '利用者ID')) !== clientId) continue;
    if (from && day < from) continue;
    if (to && day > to) continue;
    var memo = String(at(row, 'まとめ') || at(row, '観察記録') || ''), who = String(at(row, '職員名') || '');
    if (word && (memo + ' ' + who).indexOf(word) < 0) continue;
    out.push({ 記録ID: String(at(row, '記録ID')), 利用者ID: String(at(row, '利用者ID')), 利用者氏名: String(at(row, '利用者名')), 施設名: '',
      種別: '看護記録', 記録日: day, 記録担当者: who, 記録者職員ID: '', メモ: memo, 更新日時: timeStr_(at(row, '登録日時')) });
  }
  return out.sort(function (a, b) { return (b.記録日 + b.更新日時).localeCompare(a.記録日 + a.更新日時); }).slice(0, 300);
}

// ---------- 写真（Google ドライブ。このスクリプトが作ったフォルダとファイルだけ） ----------
function folder_() {
  var id = P.getProperty('PHOTO_FOLDER_ID');
  if (id) return id;
  var res = UrlFetchApp.fetch('https://www.googleapis.com/drive/v3/files?fields=id', {
    method: 'post', contentType: 'application/json', muteHttpExceptions: true,
    headers: { Authorization: 'Bearer ' + ScriptApp.getOAuthToken() },
    payload: JSON.stringify({ name: '看護記録の写真', mimeType: 'application/vnd.google-apps.folder' })
  });
  if (res.getResponseCode() !== 200) throw fail_(500, '写真のフォルダを作れませんでした');
  id = JSON.parse(res.getContentText()).id;
  P.setProperty('PHOTO_FOLDER_ID', id);
  return id;
}
function uploadPhoto_(d) {
  var m = /^data:image\/jpeg;base64,([A-Za-z0-9+\/=]+)$/.exec(String(d.ファイル || ''));
  if (!m) throw fail_(400, 'JPEG の写真を送ってください');
  var bytes = Utilities.base64Decode(m[1]);
  if (bytes.length > 2 * 1024 * 1024) throw fail_(400, '写真が大きすぎます');
  var name = String(d.利用者ID || 'x').replace(/[^\w-]/g, '') + '_' + Utilities.formatDate(new Date(), TZ, 'yyyyMMdd-HHmmss') + '.jpg';
  var boundary = 'ippo' + Utilities.getUuid().replace(/-/g, '');
  var meta = JSON.stringify({ name: name, parents: [folder_()], mimeType: 'image/jpeg' });
  var body = Utilities.newBlob('--' + boundary + '\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n' + meta + '\r\n--' + boundary + '\r\nContent-Type: image/jpeg\r\n\r\n').getBytes()
    .concat(bytes).concat(Utilities.newBlob('\r\n--' + boundary + '--').getBytes());
  var res = UrlFetchApp.fetch('https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&fields=id', {
    method: 'post', contentType: 'multipart/related; boundary=' + boundary, payload: body, muteHttpExceptions: true,
    headers: { Authorization: 'Bearer ' + ScriptApp.getOAuthToken() }
  });
  if (res.getResponseCode() !== 200) { console.error('写真を置けませんでした: ' + res.getResponseCode()); throw fail_(500, '写真を保存できませんでした'); }
  return { 添付ファイルID: JSON.parse(res.getContentText()).id };
}

// ---------- 小さな道具 ----------
function sheet_(ss, name, head) {
  var sh = ss.getSheetByName(name);
  if (!sh) sh = ss.insertSheet(name);
  if (sh.getLastRow() === 0) {
    sh.getRange(1, 1, 1, head.length).setValues([head]).setFontWeight('bold').setBackground('#eef2f8');
    sh.setFrozenRows(1);
  } else {
    // 列が足りなければ右に足す（あとで項目が増えたとき）
    var have = sh.getRange(1, 1, 1, sh.getLastColumn()).getValues()[0].map(String);
    var add = head.filter(function (h) { return have.indexOf(h) < 0; });
    if (add.length) sh.getRange(1, have.length + 1, 1, add.length).setValues([add]).setFontWeight('bold').setBackground('#eef2f8');
  }
  return sh;
}
function colOf_(sh, h) { return sh.getRange(1, 1, 1, sh.getLastColumn()).getValues()[0].map(String).indexOf(h) + 1; }
function mark_(b) { return b ? '○' : ''; }
function list_(v) { return Array.isArray(v) ? v.join('、') : v; }
// 文字で始まりが = + - @ だと式として読まれるので、前に ' を付けて文字のまま残す
function safe_(v) {
  if (v == null) return '';
  if (typeof v === 'number' || typeof v === 'boolean') return v;
  var s = String(v).slice(0, 5000);
  return /^[=+\-@]/.test(s) ? "'" + s : s;
}
function dayStr_(x) { return x instanceof Date ? Utilities.formatDate(x, TZ, 'yyyy-MM-dd') : String(x || ''); }
function timeStr_(x) { return x instanceof Date ? Utilities.formatDate(x, TZ, 'yyyy-MM-dd HH:mm:ss') : String(x || ''); }
function now_() { return Utilities.formatDate(new Date(), TZ, 'yyyy-MM-dd HH:mm:ss'); }
function fail_(code, message, reason) { var e = new Error(message); e.isFail = true; e.code = code; e.reason = reason; return e; }
function ok_(data) { return out_({ ok: true, data: data }); }
function out_(o) { return ContentService.createTextOutput(JSON.stringify(o)).setMimeType(ContentService.MimeType.JSON); }
