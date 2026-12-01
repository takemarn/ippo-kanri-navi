/** 一歩管理ナビ 利用者の読み出し（見るだけ）
 *
 *  管理シートの「利用者」シートを読んで、利用者一覧の画面に必要な項目だけを返す。
 *  ・書き込みは一切しない（appsscript.json で権限を「スプレッドシートを見るだけ」にしてあるので、書こうとしても失敗する）
 *  ・LINE でログインした人のうち、許可された職員だけに返す。許可されていない人は「許可待ち」に並ぶ
 *    （許可待ち・職員の名簿はこのスクリプトのスクリプト プロパティ PENDING・STAFF に入れる。管理シートには書かない）
 *  ・許可する人: STAFF_LINE_IDS の人（管理者。外せない）と、名簿で「承認できる」にした職員
 *  ・見られる範囲: 全部＝下の PICK の列すべて／一部＝名前・ふりがな・部屋番号・居住中かどうかだけ
 *  ・料金・請求・敷金・備考などのお金や契約の列は読んでも返さない（返すのは下の PICK の列だけ）
 *
 *  スクリプト プロパティ（値はこのリポジトリに書かない）:
 *    SHEET_ID         管理シートのID（URL の /d/ と /edit の間）
 *    SHEET_NAME       利用者の一覧があるシート名（無ければ「利用者」）
 *    LINE_CHANNEL_ID  LIFF を作った LINE ログインチャネルのチャネルID
 *    STAFF_LINE_IDS   管理者の LINE ユーザーID（U から始まる）。改行かカンマで区切る。全部見られて、許可もできる
 *    STAFF / PENDING  アプリの「職員の許可」画面が書く（手で直さなくてよい）
 *    FACILITY         施設名（無ければ「モア一津屋」）
 *
 *  画面とのやりとり: POST 本文(JSON, text/plain) { action, idToken, data }
 *    → { ok: true, data } / { ok: false, code, message, reason? }
 */
var P = PropertiesService.getScriptProperties();

// 返してよい列（シートの見出し → 画面の項目名）。これ以外の列は読んでも返さない
var PICK = { '利用者名': '氏名', 'カナ': 'ふりがな', '部屋番号': '部屋番号', '介護度': '介護度', '入居日': '入居日', '逝去日': '逝去日', '退去日': '退去日' };
var READ_ACTIONS = ['searchClients', 'clientInfo', 'clientPhoto', 'clientRecords', 'searchRecords', 'whoami'];
// 職員の許可（許可できる人だけ）
var STAFF_ACTIONS = ['staffList', 'staffApprove', 'staffReject', 'staffUpdate', 'staffRemove'];
var PENDING_MAX = 30;

function doPost(e) {
  try {
    var req = JSON.parse((e && e.postData && e.postData.contents) || '{}');
    var me = auth_(req.idToken);
    var data = req.data || {};
    if (STAFF_ACTIONS.indexOf(req.action) >= 0) {
      if (!me.承認) throw fail_(403, '職員の許可は、許可できる人だけが使えます', 'notApprover');
      return ok_(staffAction_(me, req.action, data));
    }
    if (READ_ACTIONS.indexOf(req.action) < 0) {
      throw fail_(400, '今は利用者の情報を見るだけです。記録や登録・写真は、まだこのアプリからはできません。');
    }
    switch (req.action) {
      case 'whoami': return ok_({ 名前: me.名前, 見られる: me.見られる, 承認: me.承認, 管理者: me.管理者 });
      case 'searchClients': return ok_(searchClients_(data));
      case 'clientInfo': return ok_(clientInfo_(data, me));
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

// エディタの「実行」で確かめる用。スクリプト プロパティに書けるか（書いてすぐ消す）
function checkWrite() {
  P.setProperty('WRITE_CHECK', now_()); P.deleteProperty('WRITE_CHECK');
  console.log('書き込みOK。許可待ち ' + Object.keys(read_('PENDING')).length + '人、名簿 ' + Object.keys(read_('STAFF')).length + '人');
}

function doGet() {
  return out_({ ok: true, data: '一歩管理ナビ 利用者の読み出し（見るだけ）' });
}

// ---------- 本人確認 ----------
// LINE の IDトークンを LINE に確かめてもらい、許可された職員だけ通す。まだの人は「許可待ち」に並べて 403
function auth_(idToken) {
  if (!idToken) throw fail_(401, 'LINE のログインが確認できませんでした。LINE から開き直してください', 'token');
  var res = UrlFetchApp.fetch('https://api.line.me/oauth2/v2.1/verify', {
    method: 'post', muteHttpExceptions: true,
    payload: { id_token: idToken, client_id: P.getProperty('LINE_CHANNEL_ID') || '' }
  });
  if (res.getResponseCode() !== 200) throw fail_(401, 'LINE の本人確認の期限が切れました', 'token');
  var t = JSON.parse(res.getContentText());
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
  withLock_(function () {
    var p = read_('PENDING');
    p[sub] = { 名前: name, 写真: pic, 日時: (p[sub] && p[sub].日時) || now_() };
    // 多すぎるときは古い順に落とす
    var ids = Object.keys(p).sort(function (a, b) { return String(p[a].日時).localeCompare(String(p[b].日時)); });
    while (ids.length > PENDING_MAX) delete p[ids.shift()];
    write_('PENDING', p);
  });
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
function now_() { return Utilities.formatDate(new Date(), 'Asia/Tokyo', 'yyyy-MM-dd HH:mm'); }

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
    // 状態: 退去日か逝去日が今日以前→退居／入居日と退去日が空、または入居日が先→入居予定／それ以外→居住中
    var end = [c.退居日, c.逝去日].filter(function (d) { return /^\d{4}-\d{2}-\d{2}$/.test(d); }).sort()[0];
    var dated = /^\d{4}-\d{2}-\d{2}$/.test(c.入居日);
    c.ステータス = end && end <= td ? '退居'
      : ((!c.入居日 && !c.退居日) || (dated && c.入居日 > td)) ? '入居予定' : '居住中';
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

function clientInfo_(q, me) {
  var c = readClients_().list.filter(function (x) { return x.利用者ID === String(q.利用者ID || ''); })[0];
  if (!c) throw fail_(404, '利用者が見つかりません。一覧から選び直してください');
  function f(k, v) { return { 項目: k, 値: v || '' }; }
  // 一部だけの人: 名前・部屋・居住中かどうかだけ
  if (me && me.見られる === '一部') return { 利用者: card_(c), カテゴリ: [
    { 名前: '利用者データ', 項目: [f('ステータス', c.ステータス), f('施設名', c.施設名), f('部屋番号', c.部屋番号), f('氏名', c.氏名), f('ふりがな', c.ふりがな)] }
  ] };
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
