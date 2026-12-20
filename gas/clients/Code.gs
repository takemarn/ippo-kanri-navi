/** 一歩管理ナビ 利用者（管理シートを読む・承認つきで書く）
 *
 *  管理シートの「利用者」シートを読んで利用者一覧・情報閲覧に返し、職員の申請を承認したときだけ書き込む。
 *  ・LINE でログインした人のうち、許可された職員だけが使える。許可されていない人は「許可待ち」に並ぶ
 *    （許可待ち・職員の名簿はこのスクリプトのスクリプト プロパティ PENDING・STAFF に入れる。管理シートには書かない）
 *  ・見られる範囲: 全部＝書ける列すべて／一部＝名前・ふりがな・部屋番号・居住中かどうかだけ
 *  ・申請できる人: 「全部」見られる職員。承認できる人: STAFF_LINE_IDS の人（管理者）と、名簿で「承認できる」にした職員
 *    自分の申請は自分で承認できない（管理者だけは自分の申請も承認できる）
 *  ・書くのは承認したときだけ。直した列のセルだけを書き換える。新規はいちばん下に1行足し、A列は次の番号
 *  ・書ける列: 利用者名・カナ・部屋番号・介護度・入居日・退去日・逝去日と、WRITE_FROM（無ければ「性別」）の列から右の列すべて。
 *    料金・敷金・請求・備考などお金と契約の列は、読まないし書かない
 *  ・行は消さない（登録をやめる申請は受けない。退去日・逝去日で扱う）
 *  ・承認するとき、申請したときの値と今のシートの値が違えば書かずに止める。セルが結合されている欄も書かない
 *  ・申請は管理シートの「申請」シート、書いた結果は「変更履歴」シートに残す（無ければ最初の申請のときに作る）
 *
 *  スクリプト プロパティ（値はこのリポジトリに書かない）:
 *    SHEET_ID         管理シートのID（URL の /d/ と /edit の間）
 *    SHEET_NAME       利用者の一覧があるシート名（無ければ「利用者」）
 *    LINE_CHANNEL_ID  LIFF を作った LINE ログインチャネルのチャネルID
 *    STAFF_LINE_IDS   管理者の LINE ユーザーID（U から始まる）。改行かカンマで区切る。全部見られて、許可・承認もできる
 *    STAFF / PENDING  アプリの「職員の許可」画面が書く（手で直さなくてよい）
 *    FACILITY         施設名（無ければ「モア一津屋」）
 *    WRITE_FROM       書ける列の始まりの見出し（無ければ「性別」）
 *    REQ_SHEET / LOG_SHEET  申請・変更履歴のシート名（無ければ「申請」「変更履歴」）
 *    DISCORD_WEBHOOK_URL ほか  Discord への通知（いちばん下の「Discord への通知」。空なら送らない）
 *
 *  画面とのやりとり: POST 本文(JSON, text/plain) { action, idToken, data }
 *    → { ok: true, data } / { ok: false, code, message, reason?, details? }
 */
var P = PropertiesService.getScriptProperties();

// 一覧に返す列（シートの見出し → 画面の項目名）
var PICK = { '利用者名': '氏名', 'カナ': 'ふりがな', '部屋番号': '部屋番号', '介護度': '介護度', '入居日': '入居日', '逝去日': '逝去日', '退去日': '退去日', '入院日': '入院日', '退院日': '退院日' };
// 書ける基本の列: [カテゴリ, 画面の項目名, シートの見出し]
var BASE = [['利用者データ', '氏名', '利用者名'], ['利用者データ', 'ふりがな', 'カナ'], ['利用者データ', '部屋番号', '部屋番号'],
  ['利用者データ', '入居日', '入居日'], ['利用者データ', '退居日', '退去日'], ['利用者データ', 'ご逝去', '逝去日'], ['介護保険', '介護度', '介護度']];
// WRITE_FROM から右の列のカテゴリ: 見出しがこの形で始まったら、そこから次の切れ目までがそのカテゴリ
var GROUPS = [[/^既往歴/, '医療保険'], [/^医療保険/, '医療保険'], [/^生活保護/, '生活保護'], [/^介護保険/, '介護保険'],
  [/^緊急連絡先/, '緊急連絡先'], [/^指示書/, '主治医・指示書'], [/^ケアマネ事業所/, '関わる事業所']];
var CAT_ORDER = ['利用者データ', '介護保険', '医療保険', '生活保護', '緊急連絡先', '主治医・指示書', '関わる事業所'];
var READ_ACTIONS = ['searchClients', 'clientInfo', 'clientFields', 'clientPhoto', 'clientRecords', 'searchRecords', 'whoami'];
// 申請・承認（利用者の登録・修正）
var REQ_ACTIONS = ['requestClientChange', 'revertRequest', 'myRequests', 'cancelRequest', 'pendingApprovals', 'decide', 'deleteRequest'];
// 職員の許可（許可できる人だけ）
var STAFF_ACTIONS = ['staffList', 'staffApprove', 'staffReject', 'staffUpdate', 'staffRemove'];
var PENDING_MAX = 30, MAX_FIELDS = 80, MAX_LEN = 500;
var REQ_HEAD = ['申請ID', '申請日時', '状態', '種類', '利用者ID', '利用者名', '申請した人', '申請した人のLINE', '内容', '理由', '承認した人', '処理日時', 'コメント', 'データ'];
var LOG_HEAD = ['日時', '申請ID', '利用者ID', '利用者名', '項目', '変更前', '変更後', '申請した人', '承認した人'];

function doPost(e) {
  try {
    var req = JSON.parse((e && e.postData && e.postData.contents) || '{}');
    var me = auth_(req.idToken);
    var data = req.data || {};
    if (STAFF_ACTIONS.indexOf(req.action) >= 0) {
      if (!me.承認) throw fail_(403, '職員の許可は、許可できる人だけが使えます', 'notApprover');
      return ok_(staffAction_(me, req.action, data));
    }
    if (REQ_ACTIONS.indexOf(req.action) >= 0) return ok_(requestAction_(me, req.action, data));
    if (READ_ACTIONS.indexOf(req.action) < 0) {
      throw fail_(400, '記録や写真は、まだこのアプリからはできません。');
    }
    switch (req.action) {
      case 'whoami': return ok_({ 名前: me.名前, 見られる: me.見られる, 承認: me.承認, 管理者: me.管理者, 申請: me.見られる === '全部' });
      case 'searchClients': return ok_(searchClients_(data));
      case 'clientInfo': return ok_(clientInfo_(data, me));
      case 'clientFields': return ok_(clientFields_(me));
      case 'clientPhoto': return ok_({ 利用者ID: String(data.利用者ID || ''), 写真: null });
      case 'clientRecords': return ok_({ 一覧: [] });
      case 'searchRecords': return ok_({ 一覧: [] });
    }
  } catch (err) {
    // 中身（利用者の情報）はエラーにも記録にも出さない。決まった言葉だけ返す
    if (err && err.isFail) return out_({ ok: false, code: err.code, message: err.message, reason: err.reason || '', details: err.details || [] });
    // エラーの種類と文だけ記録（シートの中身は入らない）
    console.error('予期しないエラー: ' + (err && err.name) + ' ' + (err && err.message));
    return out_({ ok: false, code: 500, message: 'サーバーでエラーが起きました。少し待ってからやり直してください' });
  }
}

// エディタの「実行」で確かめる用。読めた人数と書ける列の数だけを記録する（名前などは出さない）
function checkRead() {
  var all = readClients_(true);
  console.log('読めた人数: ' + all.list.length + '（居住中 ' + all.list.filter(function (c) { return c.ステータス === '居住中'; }).length + '）、書ける列 ' + all.fields.length);
}

// エディタの「実行」で確かめる用。スクリプト プロパティに書けるか（書いてすぐ消す）
function checkWrite() {
  P.setProperty('WRITE_CHECK', now_()); P.deleteProperty('WRITE_CHECK');
  console.log('書き込みOK。許可待ち ' + Object.keys(read_('PENDING')).length + '人、名簿 ' + Object.keys(read_('STAFF')).length + '人');
}

function doGet() {
  return out_({ ok: true, data: '一歩管理ナビ 利用者（読む・承認つきで書く）' });
}

// ---------- 本人確認 ----------
// LINE の IDトークンを LINE に確かめてもらい、許可された職員だけ通す。まだの人は「許可待ち」に並べて 403
function auth_(idToken) {
  if (!idToken) throw fail_(401, 'LINE のログインが確認できませんでした。LINE から開き直してください', 'token');
  var t = lineVerify_(idToken, P.getProperty('LINE_CHANNEL_ID') || '');
  if (!t) throw fail_(401, 'LINE の本人確認の期限が切れました', 'token');
  var sub = String(t.sub || ''), name = String(t.name || '').slice(0, 40), pic = /^https:\/\/[a-z0-9.\-]+\.line-scdn\.net\//.test(t.picture || '') ? String(t.picture) : '';
  if (!/^U[0-9a-f]{32}$/.test(sub)) throw fail_(401, 'LINE の本人確認ができませんでした', 'token');
  var me = who_(sub);
  if (!me) {
    addPending_(sub, name, pic);
    throw fail_(403, '利用者の情報を見るには許可が必要です。いま「許可待ち」に並びました。管理者が許可すると見られるようになります。', 'pending');
  }
  // 名簿の名前は LINE の名前に合わせておく（変わったときだけ書く）
  if (name && me.名前 !== name) withLock_(function () {
    var st = read_('STAFF'), x = st[sub] || { 見られる: '全部', 承認: true };
    x.名前 = name; st[sub] = x; write_('STAFF', st);
  });
  me.名前 = name || me.名前; me.ID = sub;
  return me;
}
// LINE に確かめた結果を、トークンの期限まで（最大1時間）覚えておく。同じトークンで2回目からは LINE に聞かないので速い
// 覚えるのはトークンそのものではなく、その指紋（SHA-256）と、LINE の番号・名前・アイコンだけ
function lineVerify_(idToken, channelId) {
  var cache = CacheService.getScriptCache();
  var key = 'idt:' + Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, String(idToken)).map(function (b) { return ('0' + (b & 255).toString(16)).slice(-2); }).join('');
  var hit = cache.get(key);
  if (hit) { try { var c = JSON.parse(hit); if (c.exp * 1000 > Date.now() + 30000) return c; } catch (e) {} }
  var res = UrlFetchApp.fetch('https://api.line.me/oauth2/v2.1/verify', {
    method: 'post', muteHttpExceptions: true,
    payload: { id_token: idToken, client_id: channelId }
  });
  if (res.getResponseCode() !== 200) return null;
  var t = JSON.parse(res.getContentText());
  var v = { sub: String(t.sub || ''), name: String(t.name || ''), picture: String(t.picture || ''), exp: Number(t.exp) || 0 };
  var ttl = Math.min(3600, Math.floor(v.exp - Date.now() / 1000) - 60);
  if (v.sub && ttl > 30) cache.put(key, JSON.stringify(v), ttl);
  return v;
}
function owners_() { return String(P.getProperty('STAFF_LINE_IDS') || '').split(/[\s,、]+/).filter(String); }
// 名簿の人なら { 名前, 見られる: 全部|一部, 承認, 管理者 }、いなければ null
function who_(sub) {
  var x = read_('STAFF')[sub];
  if (owners_().indexOf(sub) >= 0) return { 名前: (x && x.名前) || '', 見られる: '全部', 承認: true, 管理者: true };
  if (!x) return null;
  return { 名前: x.名前 || '', 見られる: x.見られる === '一部' ? '一部' : '全部', 承認: !!x.承認, 管理者: false };
}
function addPending_(sub, name, pic) {
  var p = read_('PENDING'), x = p[sub];
  if (x && x.名前 === name && x.写真 === pic) return; // もう並んでいる（書かない）
  var isNew = false;
  withLock_(function () {
    var p = read_('PENDING');
    isNew = !p[sub];
    p[sub] = { 名前: name, 写真: pic, 日時: (p[sub] && p[sub].日時) || now_() };
    // 多すぎるときは古い順に落とす
    var ids = Object.keys(p).sort(function (a, b) { return String(p[a].日時).localeCompare(String(p[b].日時)); });
    while (ids.length > PENDING_MAX) delete p[ids.shift()];
    write_('PENDING', p);
  });
  // はじめて並んだときだけ、許可できる人に Discord で知らせる
  if (isNew) notifyDiscord_('申請', ['🙋 **利用者を見る許可を待っている人がいます**', 'LINE の名前: ' + discordText_(name),
    '「職員の許可」で許可・見送りをしてください → ' + discordLink_('staff')]);
}

// ---------- 職員の許可（許可できる人だけ） ----------
function staffAction_(me, action, d) {
  if (action === 'staffList') return staffList_(me);
  var id = String(d.ID || '');
  if (!/^U[0-9a-f]{32}$/.test(id)) throw fail_(400, '職員が選ばれていません');
  var range = d.見られる === '一部' ? '一部' : '全部', appr = d.承認 === true;
  if (action !== 'staffApprove' && action !== 'staffReject') {
    if (owners_().indexOf(id) >= 0) throw fail_(400, '管理者は、ここからは変えられません');
    if (id === me.ID) throw fail_(400, '自分のことは、ほかの許可できる人に変えてもらってください');
  }
  withLock_(function () {
    var st = read_('STAFF'), pd = read_('PENDING');
    if (action === 'staffApprove') {
      if (!pd[id]) throw fail_(404, 'この人は、もう許可待ちにいません。画面を読み直してください');
      st[id] = { 名前: pd[id].名前, 写真: pd[id].写真, 見られる: range, 承認: appr, 許可した人: me.名前, 許可日: now_() };
      delete pd[id];
    } else if (action === 'staffReject') {
      delete pd[id];
    } else if (action === 'staffUpdate') {
      if (!st[id]) throw fail_(404, 'この職員は名簿にいません。画面を読み直してください');
      st[id].見られる = range; st[id].承認 = appr;
    } else if (action === 'staffRemove') {
      delete st[id];
    }
    write_('STAFF', st); write_('PENDING', pd);
  });
  return staffList_(me);
}
function staffList_(me) {
  var st = read_('STAFF'), pd = read_('PENDING'), own = owners_();
  var ids = Object.keys(st);
  own.forEach(function (o) { if (ids.indexOf(o) < 0) ids.push(o); });
  return {
    許可待ち: Object.keys(pd).map(function (k) { return { ID: k, 名前: pd[k].名前 || '', 写真: pd[k].写真 || '', 日時: pd[k].日時 || '' }; })
      .sort(function (a, b) { return String(b.日時).localeCompare(String(a.日時)); }),
    職員: ids.map(function (k) {
      var x = st[k] || {}, o = own.indexOf(k) >= 0;
      return { ID: k, 名前: x.名前 || '', 写真: x.写真 || '', 見られる: o ? '全部' : (x.見られる === '一部' ? '一部' : '全部'), 承認: o || !!x.承認, 管理者: o, 自分: k === me.ID };
    }).sort(function (a, b) { return (b.管理者 - a.管理者) || String(a.名前).localeCompare(String(b.名前), 'ja'); })
  };
}
function read_(k) { try { var v = JSON.parse(P.getProperty(k) || '{}'); return v && typeof v === 'object' ? v : {}; } catch (e) { return {}; } }
function write_(k, v) { P.setProperty(k, JSON.stringify(v)); }
function withLock_(fn) {
  var lock = LockService.getScriptLock();
  if (!lock.tryLock(15000)) throw fail_(503, '混み合っています。少し待ってからやり直してください');
  try { return fn(); } finally { lock.releaseLock(); }
}
function now_(sec) { return Utilities.formatDate(new Date(), 'Asia/Tokyo', sec ? 'yyyy-MM-dd HH:mm:ss' : 'yyyy-MM-dd HH:mm'); }

// ---------- 管理シートを読む ----------
function sheetId_() {
  var id = P.getProperty('SHEET_ID');
  if (!id) throw fail_(500, '管理シートの設定がまだです（SHEET_ID）');
  return id;
}
function tabName_() { return P.getProperty('SHEET_NAME') || '利用者'; }
function q_(tab) { return "'" + String(tab).replace(/'/g, "''") + "'"; }
// 0 → A、26 → AA
function colA_(i) { var s = ''; i++; while (i > 0) { var m = (i - 1) % 26; s = String.fromCharCode(65 + m) + s; i = Math.floor((i - 1) / 26); } return s; }
function getValues_(tab) {
  try { return Sheets.Spreadsheets.Values.get(sheetId_(), q_(tab)).values || []; }
  catch (e) { console.error('シートを読めませんでした: ' + e.message); return null; }
}

// 利用者シートを読む: 一覧（list）と、書ける列（fields: { cat, 項目, header, c }）
// 利用者シートの中身を、少しの間（3分）覚えておく。一覧・検索・情報閲覧のたびにシートを丸ごと読まないので速い。
// 書くとき（申請の受付・承認・元に戻す）は fresh で必ずシートから読み直す。承認でシートに書いたら覚えた分は捨てる。
// シートを手で直したときは、最大3分だけ前の中身が出ることがある
var CLIENT_CACHE_SEC = 180;
function clientCacheKey_() { return 'cv:' + sheetId_().slice(-12) + ':' + tabName_(); }
function forgetClients_() { try { CacheService.getScriptCache().remove(clientCacheKey_()); } catch (e) {} }
function clientValues_(fresh) {
  var cache = CacheService.getScriptCache(), key = clientCacheKey_();
  if (!fresh) try {
    var head = cache.get(key); // 「切れ数:印」
    if (head) {
      var n = Number(head.split(':')[0]), stamp = head.split(':')[1], keys = [];
      for (var i = 0; i < n; i++) keys.push(key + ':' + stamp + ':' + i);
      var got = cache.getAll(keys), parts = [];
      for (var j = 0; j < n && got[keys[j]] != null; j++) parts.push(got[keys[j]]);
      if (parts.length === n) return JSON.parse(parts.join(''));
    }
  } catch (e) {}
  var v = getValues_(tabName_());
  if (v) try {
    // 1つの入れ物は 100KB まで。日本語は1文字3バイトなので 3万文字ずつに切る
    var str = JSON.stringify(v), size = 30000, m = Math.ceil(str.length / size), st = String(Date.now()), put = {};
    if (m <= 60) {
      for (var k = 0; k < m; k++) put[key + ':' + st + ':' + k] = str.slice(k * size, (k + 1) * size);
      cache.putAll(put, CLIENT_CACHE_SEC + 30);
      cache.put(key, m + ':' + st, CLIENT_CACHE_SEC);
    }
  } catch (e) {}
  return v;
}
function readClients_(fresh) {
  var v = clientValues_(fresh);
  if (!v) throw fail_(500, '管理シートに利用者のシートが見つかりません');
  // 見出しの行: 上から5行の中で「利用者名」がある行
  var hr = -1;
  for (var i = 0; i < Math.min(5, v.length) && hr < 0; i++) if (v[i].map(String).indexOf('利用者名') >= 0) hr = i;
  if (hr < 0) throw fail_(500, '管理シートの見出し（利用者名）が見つかりません');
  var head = v[hr].map(function (x) { return String(x == null ? '' : x).trim(); });
  var col = {};
  Object.keys(PICK).forEach(function (k) { col[PICK[k]] = head.indexOf(k); });
  // 書ける列
  var fields = [];
  BASE.forEach(function (b) { var c = head.indexOf(b[2]); if (c >= 0) fields.push({ cat: b[0], 項目: b[1], header: b[2], c: c }); });
  var from = head.indexOf(P.getProperty('WRITE_FROM') || '性別'), cat = '利用者データ';
  if (from >= 0) for (var c = from; c < head.length; c++) {
    var h = head[c]; if (!h) continue;
    GROUPS.forEach(function (g) { if (g[0].test(h)) cat = g[1]; });
    if (fields.some(function (f) { return f.header === h; })) continue; // 同じ見出しが2つあるときは左の列だけ
    fields.push({ cat: cat, 項目: h, header: h, c: c });
  }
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
      介護度: String(get('介護度')).trim(), 入居日: day_(get('入居日')), 退居日: day_(get('退去日')), 逝去日: day_(get('逝去日')),
      入院日: day_(get('入院日')), 退院日: day_(get('退院日')), 行: r + 1, row: row };
    // 状態: 退去日か逝去日が今日以前→退居／入居日と退去日が空、または入居日が先→入居予定／それ以外→居住中
    var end = [c.退居日, c.逝去日].filter(function (d) { return /^\d{4}-\d{2}-\d{2}$/.test(d); }).sort()[0];
    var dated = /^\d{4}-\d{2}-\d{2}$/.test(c.入居日);
    c.ステータス = end && end <= td ? '退居'
      : ((!c.入居日 && !c.退居日) || (dated && c.入居日 > td)) ? '入居予定' : '居住中';
    list.push(c);
  }
  return { fac: fac, list: list, head: head, hr: hr, values: v, fields: fields };
}
function findClient_(all, id) { return all.list.filter(function (x) { return x.利用者ID === String(id || ''); })[0]; }
function fieldKey_(f) { return f.cat + '/' + f.項目; }
function isDate_(f) { return /日$/.test(f.項目) && !/曜日$/.test(f.項目); }
function raw_(row, c) { var x = row && row[c]; return x == null ? '' : String(x); }
// 画面に出す値: 日付の欄は yyyy-MM-dd にそろえる
function shown_(f, row) { var x = raw_(row, f.c); return isDate_(f) ? day_(x) : x.trim(); }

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
  // 入居日・退居日・入院中・入院日は部屋の図面ビュー（views/rooms.js）が「入居予定 12/25」「退去予定 12/28」「入院中」を出すのに使う
  // 入院中: 管理シートに「入院日」の列があり、入院日が今日以前で、退院日が空か今日より後なら true（列が無ければいつも false）
  var td = Utilities.formatDate(new Date(), 'Asia/Tokyo', 'yyyy-MM-dd'), dd = /^\d{4}-\d{2}-\d{2}$/;
  var hosp = dd.test(c.入院日 || '') && c.入院日 <= td && !(dd.test(c.退院日 || '') && c.退院日 <= td);
  return { 利用者ID: c.利用者ID, 氏名: c.氏名, ふりがな: c.ふりがな, 施設名: c.施設名, 部屋番号: c.部屋番号, ステータス: c.ステータス, タグ: [], 写真: false,
    入居日: c.入居日 || '', 退居日: c.退居日 || '', 入院中: hosp, 入院日: hosp ? c.入院日 : '' };
}

function searchClients_(q) {
  var all = readClients_(), name = kata_(q.氏名);
  return { 施設: [all.fac], 一覧: all.list.filter(function (c) {
    if (q.施設 && q.施設.length && q.施設.indexOf(c.施設名) < 0) return false;
    if (q.ステータス && q.ステータス.length && q.ステータス.indexOf(c.ステータス) < 0) return false;
    return !name || kata_(c.氏名).indexOf(name) >= 0 || kata_(c.ふりがな).indexOf(name) >= 0;
  }).map(card_) };
}

function clientInfo_(q, me) {
  var all = readClients_(), c = findClient_(all, q.利用者ID);
  if (!c) throw fail_(404, '利用者が見つかりません。一覧から選び直してください');
  function f(k, v) { return { 項目: k, 値: v || '' }; }
  // 一部だけの人: 名前・部屋・居住中かどうかだけ
  if (me && me.見られる === '一部') return { 利用者: card_(c), カテゴリ: [
    { 名前: '利用者データ', 項目: [f('ステータス', c.ステータス), f('施設名', c.施設名), f('部屋番号', c.部屋番号), f('氏名', c.氏名), f('ふりがな', c.ふりがな)] }
  ] };
  var cats = groups_(all.fields).map(function (g) {
    var items = g.fields.map(function (x) { return f(x.項目, shown_(x, c.row)); });
    if (g.名前 === '利用者データ') items = [f('利用者ID', c.利用者ID), f('ステータス', c.ステータス), f('施設名', c.施設名)].concat(items);
    return { 名前: g.名前, 項目: items };
  });
  return { 利用者: card_(c), カテゴリ: cats };
}
// 新規登録の入力欄（申請できる人だけ）
function clientFields_(me) {
  if (me.見られる !== '全部') throw fail_(403, '利用者の登録・修正の申請は、全部見られる職員だけができます', 'noRequest');
  return groups_(readClients_().fields).map(function (g) {
    var names = g.fields.map(function (x) { return x.項目; });
    if (g.名前 === '利用者データ') names = ['施設名'].concat(names);
    return [g.名前, names];
  });
}
function groups_(fields) {
  var by = {};
  fields.forEach(function (x) { (by[x.cat] = by[x.cat] || []).push(x); });
  var cats = CAT_ORDER.filter(function (k) { return by[k]; }).concat(Object.keys(by).filter(function (k) { return CAT_ORDER.indexOf(k) < 0; }));
  return cats.map(function (k) { return { 名前: k, fields: by[k] }; });
}

// ---------- 申請と承認（利用者の登録・修正） ----------
function requestAction_(me, action, d) {
  switch (action) {
    case 'requestClientChange': return requestChange_(me, d);
    case 'revertRequest': return revertRequest_(me, d);
    case 'myRequests': return readReqs_().filter(function (r) { return r.LINE === me.ID; }).reverse().slice(0, 100).map(function (r) { return item_(r, me); });
    case 'pendingApprovals':
      if (!me.承認) return [];
      return readReqs_().filter(function (r) { return r.状態 === '承認待ち'; }).map(function (r) { return item_(r, me); });
    case 'cancelRequest': return withLock_(function () {
      var r = reqById_(d.申請ID);
      if (r.LINE !== me.ID) throw fail_(403, '自分の申請だけ取り消せます');
      if (r.状態 !== '承認待ち') throw fail_(400, 'この申請はもう承認待ちではありません');
      setReq_(r, { 状態: '取消', 処理日時: now_() });
      return { 申請ID: r.申請ID, 状態: '取消' };
    });
    case 'decide': return decide_(me, d);
    case 'deleteRequest': throw fail_(400, '利用者の申請は削除できません。差戻しにしてください');
  }
}

function requireRequester_(me) {
  if (me.見られる !== '全部') throw fail_(403, '利用者の登録・修正の申請は、全部見られる職員だけができます', 'noRequest');
}

// 申請を受ける。シートの利用者タブはまだ書かない
function requestChange_(me, d) {
  requireRequester_(me);
  var cache = CacheService.getScriptCache(), sk = d.送信ID ? 'sent:' + me.ID + ':' + String(d.送信ID).slice(0, 80) : '';
  if (sk && cache.get(sk)) return JSON.parse(cache.get(sk)); // 同じ送信IDの2回目は前の返事
  var kind = d.種類;
  if (kind === '削除') throw fail_(400, '登録をやめるときは、退去日か逝去日を入れる申請をしてください（行は消しません）');
  if (kind !== '新規' && kind !== '置換') throw fail_(400, '申請の種類が正しくありません');
  var all = readClients_(true), merges = merges_(), c = null;
  if (kind === '置換') {
    c = findClient_(all, d.利用者ID);
    if (!c) throw fail_(404, '利用者が見つかりません。一覧から選び直してください');
  }
  var got = cleanFields_(all, d.項目 || {}, kind), errs = got.errs, items = got.items;
  if (kind === '新規') {
    if (!items['利用者データ/氏名']) errs.push('名前を入れてください');
    if (!items['利用者データ/ふりがな']) errs.push('ふりがなを入れてください');
  } else {
    if ('利用者データ/氏名' in items && !items['利用者データ/氏名']) errs.push('名前は空にできません');
    if ('利用者データ/ふりがな' in items && !items['利用者データ/ふりがな']) errs.push('ふりがなは空にできません');
  }
  if (errs.length) throw fail_(400, '入力を確認してください', '', errs);
  var before = {};
  if (kind === '置換') {
    Object.keys(items).forEach(function (k) {
      var f = got.byKey[k];
      // いまと同じ値（日付は書き方の違いも同じとみなす）は直していないので外す
      if (items[k] === shown_(f, c.row)) { delete items[k]; return; }
      if (isMerged_(merges, c.行 - 1, f.c)) errs.push(f.項目 + ': シートでセルが結合されているので、アプリからは直せません。シートで直接直してください');
      before[k] = raw_(c.row, f.c);
    });
    if (errs.length) throw fail_(400, '入力を確認してください', '', errs);
    if (!Object.keys(items).length) throw fail_(400, 'どこも変わっていません。直したい欄を書き換えてから申請してください');
  }
  var reason = String(d.理由 || '').trim().slice(0, MAX_LEN);
  var res = withLock_(function () {
    ensureTabs_();
    var id = 'CLI-' + Utilities.formatDate(new Date(), 'Asia/Tokyo', 'yyyyMMdd-HHmmss') + '-' + ('00' + Math.floor(Math.random() * 1000)).slice(-3);
    var name = kind === '新規' ? items['利用者データ/氏名'] : c.氏名;
    var body = { 種類: kind, 利用者ID: c ? c.利用者ID : '', 利用者氏名: name, 項目: items, 変更前: before, 理由: reason, 送信ID: String(d.送信ID || '').slice(0, 80) };
    var json = JSON.stringify(body);
    if (json.length > 45000) throw fail_(400, '一度に直す量が多すぎます。何回かに分けて申請してください');
    appendRow_(P.getProperty('REQ_SHEET') || '申請', [id, now_(true), '承認待ち', kind, body.利用者ID, name, me.名前, me.ID,
      readable_(body, got.byKey).slice(0, 40000), reason, '', '', '', json]);
    return { 申請ID: id, 状態: '承認待ち' };
  });
  if (sk) cache.put(sk, JSON.stringify(res), 21600);
  notifyRequested_(kind === '新規' ? '利用者の登録' : '利用者の情報の修正', me.名前);
  return res;
}

// 画面から来た項目を、書ける列だけにしぼって整える
function cleanFields_(all, f, kind) {
  var byKey = {}, items = {}, errs = [];
  all.fields.forEach(function (x) { byKey[fieldKey_(x)] = x; });
  var keys = Object.keys(f);
  if (keys.length > MAX_FIELDS) errs.push('一度に直せるのは' + MAX_FIELDS + '項目までです');
  keys.slice(0, MAX_FIELDS).forEach(function (k) {
    var v = String(f[k] == null ? '' : f[k]).trim();
    if (k === '利用者データ/施設名') { if (v && v !== all.fac) errs.push('施設名を選び直してください'); return; }
    if (k === '利用者データ/ステータス' || k === '利用者データ/利用者ID') return; // 状態は日付から決まる。IDは直さない
    var x = byKey[k];
    if (!x) { errs.push('この項目はアプリからは直せません: ' + k.split('/').slice(1).join('/')); return; }
    if (v.length > MAX_LEN) { errs.push(x.項目 + 'は' + MAX_LEN + '文字までです'); return; }
    if (isDate_(x) && v) { v = day_(v); if (!realDay_(v)) { errs.push(x.項目 + 'は日付で入れてください（例: 2026-04-01）'); return; } }
    if (x.項目 === 'ふりがな') v = v.replace(/[ぁ-ゖ]/g, function (ch) { return String.fromCharCode(ch.charCodeAt(0) + 0x60); });
    if (kind === '新規' && !v) return;
    items[k] = v;
  });
  return { byKey: byKey, items: items, errs: errs };
}
function realDay_(v) {
  var m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(v || ''); if (!m) return false;
  var d = new Date(+m[1], +m[2] - 1, +m[3]); return d.getMonth() === +m[2] - 1 && d.getDate() === +m[3];
}
// 申請シートの「内容」列（人が読む用）
function readable_(b, byKey) {
  return Object.keys(b.項目).map(function (k) {
    var name = byKey[k] ? byKey[k].header : k;
    return b.種類 === '置換' ? name + ': ' + (b.変更前[k] || '（空）') + ' → ' + (b.項目[k] || '（空にする）') : name + ': ' + b.項目[k];
  }).join('\n');
}

// 承認した申請を元に戻す申請を出す（変更前の値に戻す。そのあとほかの人が直した項目があれば止める）
function revertRequest_(me, d) {
  requireRequester_(me);
  var r = reqById_(d.申請ID);
  if (r.状態 !== '承認済み' || r.body.種類 !== '置換') throw fail_(400, '元に戻せるのは、承認済みの「内容を直す」申請だけです');
  var all = readClients_(true), c = findClient_(all, r.body.利用者ID), byKey = {};
  all.fields.forEach(function (x) { byKey[fieldKey_(x)] = x; });
  if (!c) throw fail_(404, '利用者が見つかりません');
  var back = {}, errs = [];
  Object.keys(r.body.項目).forEach(function (k) {
    var f = byKey[k]; if (!f) return;
    if (shown_(f, c.row) !== r.body.項目[k]) errs.push(f.項目 + ': あとでまた直されているので、元に戻せません');
    else back[k] = isDate_(f) ? day_(r.body.変更前[k] || '') : (r.body.変更前[k] || '');
  });
  if (errs.length) throw fail_(400, '元に戻せない項目があります', '', errs);
  return requestChange_(me, { 種類: '置換', 利用者ID: c.利用者ID, 項目: back, 理由: '元に戻す（' + r.申請ID + '）', 送信ID: d.送信ID || '' });
}

function decide_(me, d) {
  if (!me.承認) throw fail_(403, '承認できるのは、承認できる人だけです', 'notApprover');
  var result = d.結果, cmt = String(d.コメント || '').trim().slice(0, 1000);
  if (result !== '承認' && result !== '差戻し') throw fail_(400, '承認か差戻しを選んでください');
  if (result === '差戻し' && !cmt) throw fail_(400, '差戻しの理由を書いてください');
  var r0 = null;
  var res = withLock_(function () {
    var r = r0 = reqById_(d.申請ID);
    if (r.状態 !== '承認待ち') throw fail_(400, 'この申請はもう承認待ちではありません');
    if (r.LINE === me.ID && !me.管理者) throw fail_(403, '自分の申請は、ほかの承認できる人に承認してもらってください');
    if (result === '差戻し') {
      setReq_(r, { 状態: '差戻し', 承認した人: me.名前, 処理日時: now_(), コメント: cmt });
      return { 申請ID: r.申請ID, 状態: '差戻し', 現在段階: '' };
    }
    var done = apply_(r, me);
    setReq_(r, { 状態: '承認済み', 承認した人: me.名前, 処理日時: now_(), コメント: cmt, 利用者ID: done.newId || r.利用者ID });
    // 履歴が書けなくても、シートと申請はもう書けている（二重に書かないよう、ここでは止めない）
    try { appendRows_(P.getProperty('LOG_SHEET') || '変更履歴', done.logs); }
    catch (e) { console.error('変更履歴を書けませんでした: ' + e.message); }
    return { 申請ID: r.申請ID, 状態: '承認済み', 現在段階: '' };
  });
  notifyDecided_(r0.種類 === '新規' ? '利用者の登録' : '利用者の情報の修正', result, r0.申請した人, me.名前, false);
  return res;
}

// 承認した申請を利用者シートに書く。直す欄のセルだけ。申請のあとにシートが直されていたら書かずに止める
function apply_(r, me) {
  var b = r.body, all = readClients_(true), merges = merges_(), byKey = {}, tab = tabName_();
  all.fields.forEach(function (x) { byKey[fieldKey_(x)] = x; });
  var writes = [], logs = [], stop = [], rowNo, newId = '';
  if (b.種類 === '置換') {
    var c = findClient_(all, b.利用者ID);
    if (!c || c.氏名 !== r.利用者名) throw fail_(409, 'この利用者の行が見つからないか、名前が変わっています。書かずに止めました。差戻しして、出し直してもらってください', 'conflict');
    rowNo = c.行;
    Object.keys(b.項目).forEach(function (k) {
      var f = byKey[k];
      if (!f) { stop.push(k.split('/').slice(1).join('/') + '（列が見つかりません）'); return; }
      if (raw_(c.row, f.c) !== String(b.変更前[k] == null ? '' : b.変更前[k])) { stop.push(f.項目 + '（申請のあとにシートが直されています）'); return; }
      if (isMerged_(merges, rowNo - 1, f.c)) { stop.push(f.項目 + '（セルが結合されています）'); return; }
      writes.push({ f: f, v: b.項目[k] });
      logs.push([f.header, raw_(c.row, f.c), b.項目[k]]);
    });
  } else {
    // 新規: いちばん下の次の行。A列は今ある番号のいちばん大きい数＋1
    rowNo = all.values.length + 1;
    var max = 0;
    for (var i = all.hr + 1; i < all.values.length; i++) { var n = Number(raw_(all.values[i], 0)); if (n === Math.floor(n) && n > max) max = n; }
    if (all.head[0] === '') { newId = String(max + 1); writes.push({ f: { c: 0, 項目: '' }, v: max + 1 }); }
    else newId = 'r' + rowNo;
    Object.keys(b.項目).forEach(function (k) {
      var f = byKey[k];
      if (!f) { stop.push(k.split('/').slice(1).join('/') + '（列が見つかりません）'); return; }
      writes.push({ f: f, v: b.項目[k] });
      logs.push([f.header, '', b.項目[k]]);
    });
  }
  if (stop.length) throw fail_(409, 'シートが申請のあとに変わっていたので、書かずに止めました。差戻しして、出し直してもらってください', 'conflict', stop);
  var raw = [], entered = [];
  writes.forEach(function (w) {
    var range = q_(tab) + '!' + colA_(w.f.c) + rowNo;
    // 日付は日付として入れる（yyyy/M/d）。それ以外は打った文字のまま（= で始まっても式にしない）
    if (w.f.項目 && isDate_(w.f) && w.v) entered.push({ range: range, values: [[w.v.replace(/^(\d{4})-0?(\d{1,2})-0?(\d{1,2})$/, '$1/$2/$3')]] });
    else raw.push({ range: range, values: [[w.v]] });
  });
  var id = sheetId_();
  if (raw.length) Sheets.Spreadsheets.Values.batchUpdate({ valueInputOption: 'RAW', data: raw }, id);
  if (entered.length) Sheets.Spreadsheets.Values.batchUpdate({ valueInputOption: 'USER_ENTERED', data: entered }, id);
  forgetClients_(); // 書いたので、覚えていた中身は捨てる（次に開いたときに新しい中身が出る）
  var at = now_(true), who = b.種類 === '新規' ? newId : b.利用者ID, nm = b.種類 === '新規' ? b.利用者氏名 : r.利用者名;
  return { newId: newId, logs: logs.map(function (l) { return [at, r.申請ID, who, nm, l[0], l[1], l[2], r.申請した人, me.名前]; }) };
}

// セルが結合されているか（r, c は 0 から）
function merges_() {
  var tab = tabName_(), res = Sheets.Spreadsheets.get(sheetId_(), { fields: 'sheets(properties(title),merges)' });
  var s = (res.sheets || []).filter(function (x) { return x.properties && x.properties.title === tab; })[0];
  return (s && s.merges) || [];
}
function isMerged_(merges, r, c) {
  return merges.some(function (m) {
    return r >= (m.startRowIndex || 0) && r < m.endRowIndex && c >= (m.startColumnIndex || 0) && c < m.endColumnIndex;
  });
}

// 申請シート・変更履歴シートが無ければ作って見出しを入れる
function ensureTabs_() {
  var cache = CacheService.getScriptCache();
  if (cache.get('tabs-ok')) return;
  var id = sheetId_(), res = Sheets.Spreadsheets.get(id, { fields: 'sheets(properties(title))' });
  var have = (res.sheets || []).map(function (x) { return x.properties.title; });
  [[P.getProperty('REQ_SHEET') || '申請', REQ_HEAD], [P.getProperty('LOG_SHEET') || '変更履歴', LOG_HEAD]].forEach(function (t) {
    if (have.indexOf(t[0]) < 0) {
      Sheets.Spreadsheets.batchUpdate({ requests: [{ addSheet: { properties: { title: t[0], gridProperties: { frozenRowCount: 1 } } } }] }, id);
      Sheets.Spreadsheets.Values.update({ values: [t[1]] }, id, q_(t[0]) + '!A1', { valueInputOption: 'RAW' });
    }
  });
  cache.put('tabs-ok', '1', 21600);
}
function appendRow_(tab, row) { appendRows_(tab, [row]); }
function appendRows_(tab, rows) {
  if (!rows.length) return;
  ensureTabs_();
  var go = function () { Sheets.Spreadsheets.Values.append({ values: rows }, sheetId_(), q_(tab) + '!A1', { valueInputOption: 'RAW', insertDataOption: 'INSERT_ROWS' }); };
  try { go(); }
  catch (e) { CacheService.getScriptCache().remove('tabs-ok'); ensureTabs_(); go(); } // シートが消されていたら作り直す
}

// 申請シートを読む（いちばん上が見出し）
function readReqs_() {
  var v = getValues_(P.getProperty('REQ_SHEET') || '申請');
  if (!v || !v.length) return [];
  var h = v[0].map(String), at = {};
  REQ_HEAD.forEach(function (k) { at[k] = h.indexOf(k); });
  var out = [];
  for (var i = 1; i < v.length; i++) {
    var row = v[i], g = function (k) { return at[k] >= 0 ? raw_(row, at[k]) : ''; };
    if (!g('申請ID')) continue;
    var body = {}; try { body = JSON.parse(g('データ') || '{}'); } catch (e) { body = {}; }
    out.push({ 行: i + 1, 申請ID: g('申請ID'), 申請日時: g('申請日時'), 状態: g('状態'), 種類: g('種類'), 利用者ID: g('利用者ID'), 利用者名: g('利用者名'),
      申請した人: g('申請した人'), LINE: g('申請した人のLINE'), 承認した人: g('承認した人'), 処理日時: g('処理日時'), コメント: g('コメント'), body: body, at: at });
  }
  return out;
}
function reqById_(id) {
  var r = readReqs_().filter(function (x) { return x.申請ID === String(id || ''); })[0];
  if (!r) throw fail_(404, '申請が見つかりません。画面を読み直してください');
  return r;
}
// 申請の行の一部を書き換える（状態・承認した人・処理日時・コメント・利用者ID）
function setReq_(r, ch) {
  var tab = P.getProperty('REQ_SHEET') || '申請', data = [];
  Object.keys(ch).forEach(function (k) {
    if (r.at[k] >= 0) data.push({ range: q_(tab) + '!' + colA_(r.at[k]) + r.行, values: [[String(ch[k])]] });
  });
  if (data.length) Sheets.Spreadsheets.Values.batchUpdate({ valueInputOption: 'RAW', data: data }, sheetId_());
}
// 画面（承認待ち一覧・自分の申請）に渡す形
function item_(r, me) {
  var b = r.body || {}, wait = r.状態 === '承認待ち';
  return { 申請ID: r.申請ID, 申請種類: r.種類 === '新規' ? '利用者登録' : '利用者修正', 申請者: r.申請した人, 自分の申請: r.LINE === me.ID,
    申請日時: r.申請日時, 状態: r.状態, 現在段階: wait ? 1 : '', 承認者: r.承認した人 || '', コメント: r.コメント || '',
    担当: wait && !!me.承認 && (r.LINE !== me.ID || !!me.管理者),
    元に戻せる: r.状態 === '承認済み' && b.種類 === '置換' && me.見られる === '全部',
    明細: [{ 種類: b.種類 || r.種類, 利用者ID: r.利用者ID, 利用者氏名: r.利用者名, 施設名: P.getProperty('FACILITY') || 'モア一津屋',
      項目: b.項目 || {}, 変更前: b.変更前 || {}, 理由: b.理由 || '' }] };
}

// ---------- 小さな道具 ----------
function fail_(code, message, reason, details) { var e = new Error(message); e.isFail = true; e.code = code; e.reason = reason; e.details = details; return e; }
function ok_(data) { return out_({ ok: true, data: data }); }
function out_(o) { return ContentService.createTextOutput(JSON.stringify(o)).setMimeType(ContentService.MimeType.JSON); }

// ===== discord.js =====
/**
 * Discord への通知（2026-12-20 追加）。LINE には送らない方針なので、運営の Discord のチャンネルに送る。
 * 申請や承認のボタンが押されたその場で送る（数秒で届く）。無料（Discord の「ウェブフック」を使う）。
 *
 * 送る通知は3種類。スクリプト プロパティ DISCORD_NOTIFY で、送るものだけを書く（空なら3つとも送る）
 *   申請 … 申請が来た（経費・勤怠・タスク・利用者の登録/修正、利用者を見る許可の待ち）
 *   承認 … 承認された・差し戻された
 *   シフト … シフトが確定した
 *   例: 「申請,承認」ならシフト確定は送らない。「なし」なら何も送らない
 *
 * スクリプト プロパティ（値は公開のリポジトリに書かない）:
 *   DISCORD_WEBHOOK_URL        送り先のチャンネルのウェブフックURL。空なら通知は何もしない（今までどおり動く）
 *   DISCORD_WEBHOOK_URL_SHIFT  任意。シフト確定だけ別のチャンネル（全員が見る所など）に送るときのURL
 *   DISCORD_NOTIFY             任意。上の「申請,承認,シフト」から送るものだけ
 *   APP_URL                    任意。通知に付けるアプリのリンク（空なら一歩管理ナビの LIFF のURL）
 *
 * 決まり:
 * - 利用者の名前・病気・申請の理由やコメントなど、個人の情報は通知に入れない（Discord は外のサービスなので）。
 *   入れるのは「申請の種類」「職員の名前」「何月のシフトか」と、アプリを開くリンクだけ。中身はアプリで見る
 * - 通知が送れなくても、申請や承認は止めない（ログに残すだけ）
 * - 名前に @everyone などが入っていても、Discord でみんなに知らせる呼び出しにならないようにする
 */
var DISCORD_APP_URL_ = 'https://liff.line.me/2012837301-x3JBZNQj';
var DISCORD_KINDS_ = ['申請', '承認', 'シフト'];

/** その種類の通知を送る設定か（DISCORD_NOTIFY が空なら全部送る） */
function discordWants_(kind) {
  var v = String(PropertiesService.getScriptProperties().getProperty('DISCORD_NOTIFY') || '').trim();
  if (!v) return true;
  return v.split(/[\s,、，]+/).indexOf(kind) >= 0;
}

/** 送り先のURL。シフトは専用のURLがあればそちら。正しい形でなければ空 */
function discordUrl_(kind) {
  var props = PropertiesService.getScriptProperties();
  var url = (kind === 'シフト' && props.getProperty('DISCORD_WEBHOOK_URL_SHIFT')) || props.getProperty('DISCORD_WEBHOOK_URL') || '';
  url = String(url).trim();
  return /^https:\/\/(?:canary\.|ptb\.)?(?:discord|discordapp)\.com\/api\/webhooks\/\d+\/[\w-]+$/.test(url) ? url : '';
}

/** アプリの画面へのリンク（hash は 'approvals' など） */
function discordLink_(hash) {
  var base = String(PropertiesService.getScriptProperties().getProperty('APP_URL') || DISCORD_APP_URL_).trim();
  return base.replace(/#.*$/, '') + (hash ? '#' + hash : '');
}

/** 名前などを Discord の飾り文字にならないようにして、長さもそろえる */
function discordText_(s, max) {
  return String(s == null ? '' : s).replace(/[\r\n]+/g, ' ').replace(/([\\*_~`|>\[\]()<@])/g, '\\$1').slice(0, max || 40);
}

/**
 * 通知を1つ送る。kind は '申請' '承認' 'シフト'。lines は本文の行（配列）。
 * 送れなくても例外は投げない（申請や承認を止めないため）。送ったら true。force は設定の確認用（DISCORD_NOTIFY を見ない）
 */
function notifyDiscord_(kind, lines, force) {
  try {
    if (DISCORD_KINDS_.indexOf(kind) < 0 || (!force && !discordWants_(kind))) return false;
    var url = discordUrl_(kind);
    if (!url) return false;
    var res = UrlFetchApp.fetch(url, {
      method: 'post',
      contentType: 'application/json',
      payload: JSON.stringify({
        username: '一歩管理ナビ',
        content: lines.filter(function (x) { return x !== '' && x != null; }).join('\n').slice(0, 1900),
        allowed_mentions: { parse: [] }
      }),
      muteHttpExceptions: true
    });
    var code = res.getResponseCode();
    if (code >= 300) { console.error('Discord への通知が送れませんでした: ' + code); return false; }
    return true;
  } catch (e) {
    console.error('Discord への通知が送れませんでした: ' + (e && e.message));
    return false;
  }
}

/** 申請が来た */
function notifyRequested_(type, staffName) {
  return notifyDiscord_('申請', [
    '📝 **新しい申請が来ました**（' + discordText_(type) + '）',
    '申請した人: ' + discordText_(staffName),
    '承認待ち一覧で確認してください → ' + discordLink_('approvals')
  ]);
}

/** 承認された・差し戻された。stillWaiting は「次の段階の承認待ち」のとき true */
function notifyDecided_(type, result, applicantName, approverName, stillWaiting) {
  var head = result === '差戻し' ? '↩️ **申請が差し戻されました**' : (stillWaiting ? '☑️ **申請が承認され、次の承認待ちになりました**' : '✅ **申請が承認されました**');
  return notifyDiscord_('承認', [
    head + '（' + discordText_(type) + '）',
    '申請した人: ' + discordText_(applicantName) + '　/　' + (result === '差戻し' ? '差し戻した人' : '承認した人') + ': ' + discordText_(approverName),
    result === '差戻し' ? '理由はアプリの「申請状況」で見てください → ' + discordLink_('requests')
      : (stillWaiting ? '承認待ち一覧 → ' + discordLink_('approvals') : '申請状況 → ' + discordLink_('requests'))
  ]);
}

/** シフトが確定した（ym は 2027-01 の形） */
function notifyShiftFixed_(ym, fixerName) {
  var m = /^(\d{4})-(\d{2})$/.exec(String(ym)) || [];
  var label = m[1] ? m[1] + '年' + Number(m[2]) + '月' : discordText_(ym, 10);
  return notifyDiscord_('シフト', [
    '📅 **' + label + 'のシフトが確定しました**',
    fixerName ? '確定した人: ' + discordText_(fixerName) : '',
    '自分のシフトは「シフト確認」で見てください → ' + discordLink_('shift-view')
  ]);
}

/** 設定の確認用。エディタでこの関数を選んで実行すると、テストの通知を1つ送る（送れたかはログに出る） */
function testDiscord() {
  var url = discordUrl_('申請');
  if (!url) { console.log('DISCORD_WEBHOOK_URL が未設定か、形が正しくありません（https://discord.com/api/webhooks/… の形）'); return; }
  var ok = notifyDiscord_('申請', ['🔔 一歩管理ナビからのテスト通知です。これが見えていれば設定はできています。'], true);
  if (discordUrl_('シフト') !== url) ok = notifyDiscord_('シフト', ['🔔 一歩管理ナビからのテスト通知です（シフト確定の送り先）。'], true) && ok;
  console.log(ok ? 'テストの通知を送りました。Discord を見てください（送る種類: ' + DISCORD_KINDS_.filter(discordWants_).join('・') + '）' : '送れませんでした。ウェブフックのURLを確かめてください');
}
