/** 一歩管理ナビ 看護記録の保存
 *
 *  画面の「看護記録」（views/visit.js）から送られた記録を、このスクリプトが入っているスプレッドシートに1訪問1行で残す。
 *  ・スプレッドシートに付けて使う（拡張機能 → Apps Script）。触れるのはこのスプレッドシートだけ（appsscript.json の権限）
 *  ・写真は、このスクリプトが作った Google ドライブのフォルダ「看護記録の写真」に置く（ほかのファイルには触れない）
 *  ・LINE でログインした人のうち、「職員」シートで「使える」に ○ が付いた人だけが使える
 *    まだ載っていない人が開くと、その人の LINE の番号を「職員」シートの下に足す（名前と ○ を入れれば使えるようになる）
 *  ・管理シート（利用者の一覧）には触らない。利用者の一覧は gas/clients が読み書きする
 *
 *  シート（無ければ setup が作る）:
 *    職員      氏名 | LINE ID | 使える | 最初に開いた日時 | LINEの名前
 *              氏名は本人がアプリで入れる（申請）。管理者は本人か確かめて「使える」に ○ を付けるだけ
 *    看護記録  1訪問1行。列は下の COLS。最後の「カイポケ反映」は RPA が入れたら印を付ける欄
 *    介護記録  よかれの介護記録（カイポケの経過記録と同じ: 年月日・記録者・内容）。1回の登録で1行
 *    訪問予定  カイポケの予定を写したもの（予定ID・訪問日・開始・終了・利用者名・担当）。Claude が月はじめと反映のときに写す
 *    申し送りなど  申し送り・施設記録・往診・訪問歯科・鍼灸・訪問美容。1件1行。列は下の NOTE_COLS
 *
 *  スクリプト プロパティ（どれも無くてよい）:
 *    LINE_CHANNEL_ID  LINE ログインチャネルのID。無ければ LIFF ID のハイフンの前の数字（下の DEFAULT_CHANNEL）
 *    PHOTO_FOLDER_ID  写真のフォルダ。setup が作って入れる
 *    CF_ACCOUNT_ID    Cloudflare のアカウントID（看護記録の SOAP 下書きに使う。無ければ下書きは作れない）
 *    CF_AI_TOKEN      Cloudflare の APIトークン（Workers AI だけ使える）。GitHub には書かない
 *    ONBOARD_SHEET_ID 入職の情報を入れるスプレッドシート（看護記録とは別。管理者だけが開ける）。setupOnboard が作って入れる
 *
 *  画面とのやりとり: POST 本文(JSON, text/plain) { action, idToken, data } → { ok: true, data } / { ok: false, code, message, details?, reason? }
 *    visitMe          → { 氏名, 職員: [同行者に出す名前] }（まだ ○ が無い人は 403 reason: notStaff。data.申請した名前 があれば返す）
 *    visitJoin        { 氏名 } → { 状態: '申請済み'|'登録済み', 氏名 }（○ が無い人だけ。自分の名前を職員シートに入れる）
 *    uploadVisitPhoto { ファイル: 'data:image/jpeg;base64,…', 利用者ID } → { 添付ファイルID }
 *    addVisitRecord   README「看護記録の形」 → { 記録ID }
 *    addRecord        { 利用者ID, 利用者名, 種別: '介護記録', 記録日, メモ, 送信ID } → { 記録ID }（記録者は職員シートの名前）
 *    addNoteRecord    README「申し送りなどの形」（申し送り・施設記録・往診・訪問歯科・鍼灸・訪問美容） → { 記録ID }
 *    clientRecords    { 利用者ID, 開始日?, 終了日?, 単日?, 文字? } → { 一覧 }（過去の記録。看護・介護・申し送りなど全部）
 *    searchRecords    { 種別?, 開始日?, 終了日?, 単日? } → { 一覧 }（記録検索。種別 ['申し送り'] で全員の申し送り一覧）
 *    visitMonth       { 利用者ID, 年月: 'YYYY-MM' } → { 一覧: [訪問日・時間・職員・バイタル・観察記録] }（報告書の下書き）
 *    onboardGet       → { 入力, 提出物: [{ 書類, 状態: まだ|提出済み|不要 }], 足りない, 管理者, 入れ始めた, 職員, 提出待ちの人数（管理者だけ） }（入職の情報。本人の分。○ が無い人も使える）
 *    onboardSave      { 氏名, ふりがな, … 口座名義 } → onboardGet と同じ（本人が入れる・直す。提出の欄は変えない）
 *    onboardList      → { 一覧: [{ LINEID, 氏名, 職種, 入社日, まだ: [書類], 足りない: [項目] }] }（管理者だけ）
 *    onboardDetail    { LINEID } → その人の入力と提出物（管理者だけ）
 *    onboardMark      { LINEID, 書類, 状態: 提出済み|不要|まだ } → onboardDetail と同じ（紙を受け取ったら。管理者だけ）
 *    visitToday       { 日付: 'YYYY-MM-DD' } → { 日付, 施設: [予定], 居宅: [予定], 担当なし: [予定] }（「訪問予定」シートのその日の予定。居宅は担当が自分の分だけ。担当なしは管理者だけ）
 *                     予定 = { 予定ID, 開始, 終了, 利用者名, カイポケ利用者ID, 担当, 記録済み: 記録した職員名 }
 *    visitLast        { 利用者ID } → { 訪問日, ケア: { 清拭: [], …, 医療の実施: [] }, 病気: [], 精神科: true/false }（前回のケア・病気・精神科を引き継ぐ。無ければ {}）
 *    soapDraft        { 利用者ID, 利用者名, 話した内容, 観察 } → { S, O, A, P }（看護記録の SOAP の下書き。Cloudflare Workers AI の無料枠）
 *                     名前は「利用者A」「職員」に置きかえてから送る。前回の記録はこのシートから読む。中身はログに出さない
 */
var DEFAULT_CHANNEL = '2012837301'; // config.js の LIFF_ID のハイフンの前（画面から見えてよい値）
var P = PropertiesService.getScriptProperties();
var TZ = 'Asia/Tokyo';
var STAFF_SHEET = '職員', REC_SHEET = '看護記録', CARE_SHEET = '介護記録';
var CARE_HEAD = ['記録ID', '登録日時', '記録者', '利用者ID', '利用者名', '記録日', '内容', '送信ID', 'LINE ID', 'カイポケ反映'];
var NOTE_SHEET = '申し送りなど';
var NOTE_KINDS = ['申し送り', '施設記録', '往診', '訪問歯科', '鍼灸', '訪問美容'];
var NOTE_COLS = ['記録ID', '登録日時', '職員名', '利用者ID', '利用者名', '種別', '記録日', '時刻', '相手', '内容', '大事', '写真', '送信ID', 'LINE ID'];
var STAFF_HEAD = ['氏名', 'LINE ID', '使える', '最初に開いた日時', 'LINEの名前', '管理者'];
var PLAN_SHEET = '訪問予定';
var PLAN_HEAD = ['予定ID', '訪問日', '開始', '終了', 'カイポケの利用者名', 'カイポケ利用者ID', '明細ID', '担当'];
var FAC_STAFF = 'モア一津屋'; // カイポケの予定で、職員がこの名前なら施設の訪問（みんなで分担）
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
  // 時刻は時刻の値にすると古い日付の時差で数十分ずれることがあるので、文字のまま残す
  ['開始', function (d) { return d.開始 ? "'" + d.開始 : ''; }],
  ['終了', function (d) { return d.終了 ? "'" + d.終了 : ''; }],
  ['緊急訪問', function (d) { return mark_(d.緊急訪問); }],
  ['サービス内容', function (d) { return d.サービス内容; }],
  ['精神科', function (d) { return mark_(d.精神科); }],
  ['同行者', function (d) { return list_(d.同行者); }],
  ['予定ID', function (d) { return d.予定ID ? String(d.予定ID) : ''; }]
].concat(
  ['体温', '血圧高', '血圧低', '血圧測定不可', '脈拍', '脈拍測定不可', '不整脈', 'SpO2', 'SpO2測定不可', '呼吸', '呼吸測定不可',
    '血糖値', '血糖値測定不可', '副雑音', '体重'].map(function (k) { return [k, function (d) { var v = (d.バイタル || {})[k]; return typeof v === 'boolean' ? mark_(v) : v; }]; }),
  ['意識状態', '浮腫', '睡眠', '排便回数', '最終排便日区分', '最終排便日', '便性状', '腸蠕動音', '排尿回数', '尿量', '水分量', 'むせ込み', '疼痛スコア']
    .map(function (k) { return [k, function (d) { return list_((d.観察 || {})[k]); }]; }),
  CARE.map(function (k) { return [k, function (d) { return list_((d.ケア || {})[k]); }]; }),
  [['環境整備その他', function (d) { return (d.ケア || {}).環境整備その他; }],
    ['医療の実施メモ', function (d) { return (d.ケア || {}).医療の実施メモ; }],
    ['観察記録', function (d) { return d.観察記録; }],
    ['病気ごとの観察', function (d) { return d.病気ごとの観察文; }],
    ['病気', function (d) { return list_(d.病気); }]],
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
    // 名前を入れて申請する（まだ ○ が無い人も使える）
    if (req.action === 'visitJoin') return ok_(join_(verify_(req.idToken), (req.data || {}).氏名));
    // 入職の情報: まだ職員シートに ○ が無い（入ったばかりの）人も使う。一覧・受け取りは管理者だけ
    if (/^onboard/.test(req.action || '')) {
      var ov = verify_(req.idToken), od = req.data || {};
      switch (req.action) {
        case 'onboardGet': return ok_(onboardGet_(ov));
        case 'onboardSave': return ok_(onboardSave_(ov, od));
        case 'onboardList': return ok_({ 一覧: onboardList_(ov) });
        case 'onboardDetail': return ok_(onboardDetail_(ov, od));
        case 'onboardMark': return ok_(onboardMark_(ov, od));
      }
    }
    var me = auth_(req.idToken), data = req.data || {};
    switch (req.action) {
      case 'visitMe': return ok_({ 氏名: me.氏名, 職員: staff_().filter(function (s) { return s.使える; }).map(function (s) { return s.氏名; }) });
      case 'uploadVisitPhoto': return ok_(uploadPhoto_(data));
      case 'addVisitRecord': return ok_(addRecord_(data, me));
      case 'addRecord': return ok_(addCare_(data, me));
      case 'addNoteRecord': return ok_(addNote_(data, me));
      case 'clientRecords': return ok_({ 一覧: records_(data, String(data.利用者ID || '')) });
      case 'searchRecords': return ok_({ 一覧: records_(data, null) });
      case 'visitMonth': return ok_({ 一覧: month_(data) });
      case 'soapDraft': return ok_(soapDraft_(data));
      case 'visitLast': return ok_(visitLast_(String(data.利用者ID || '')));
      case 'visitToday': return ok_(visitToday_(data, me));
      default: throw fail_(400, 'この操作は、まだこのアプリではできません');
    }
  } catch (err) {
    if (err && err.isFail) return out_({ ok: false, code: err.code, message: err.message, details: err.details || [], reason: err.reason || '', data: err.data || null });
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
  sheet_(ss, CARE_SHEET, CARE_HEAD);
  sheet_(ss, NOTE_SHEET, NOTE_COLS).setFrozenColumns(6);
  folder_();
  console.log('準備ができました。次は「デプロイ → 新しいデプロイ → ウェブアプリ」です');
}

// ---------- 本人確認 ----------
// LINE の IDトークンを LINE に確かめる。返すのは LINE の番号（sub）と LINE の名前
function verify_(idToken) {
  if (!idToken) throw fail_(401, 'LINE のログインが確認できませんでした。LINE から開き直してください', 'token');
  var j = lineVerify_(idToken, P.getProperty('LINE_CHANNEL_ID') || DEFAULT_CHANNEL);
  if (!j) throw fail_(401, 'LINE の本人確認の期限が切れました', 'token');
  var sub = j.sub;
  if (!sub) throw fail_(401, 'LINE の本人確認ができませんでした', 'token');
  return { sub: sub, lineName: String(j.name || '').slice(0, 50) };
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
// 職員シートで ○ の人だけ通す。名簿に無い人は LINE の番号と LINE の名前を下に足して 403（画面が名前の申請を出す）
function auth_(idToken) {
  var v = verify_(idToken);
  var me = staff_().filter(function (s) { return s.LINEID === v.sub; })[0];
  if (!me) { askJoin_(v); me = { 氏名: '', 使える: false }; }
  if (!me.使える || !me.氏名) {
    var x = fail_(403, me.氏名 ? '「' + me.氏名 + '」で申請しています。管理者が確かめて ○ を付けると、記録を書けるようになります。'
      : '記録を書くには、お名前を入れて申請してください。管理者が確かめて ○ を付けると使えるようになります。', 'notStaff');
    x.data = { 申請した名前: me.氏名 || '', LINEの名前: v.lineName };
    throw x;
  }
  me.sub = v.sub;
  return me;
}
function staff_() {
  var sh = sheet_(SpreadsheetApp.getActive(), STAFF_SHEET, STAFF_HEAD), v = sh.getDataRange().getValues();
  var out = [];
  for (var r = 1; r < v.length; r++) {
    var id = String(v[r][1] || '').trim();
    if (!id) continue;
    out.push({ 氏名: String(v[r][0] || '').trim(), LINEID: id, 使える: /^[○〇◯oO]$/.test(String(v[r][2] || '').trim()), 管理者: /^[○〇◯oO]$/.test(String(v[r][5] || '').trim()), 行: r + 1 });
  }
  return out;
}
// 名簿に無い人が開いたら、LINE の番号と LINE の名前を下に足す（○ は管理者が入れる）
function askJoin_(v) {
  var lock = LockService.getScriptLock(); lock.waitLock(20000);
  try {
    if (staff_().some(function (s) { return s.LINEID === v.sub; })) return;
    var sh = sheet_(SpreadsheetApp.getActive(), STAFF_SHEET, STAFF_HEAD);
    sh.appendRow(STAFF_HEAD.map(function (h) { return { 'LINE ID': v.sub, '最初に開いた日時': now_(), 'LINEの名前': safe_(v.lineName) }[h] || ''; }));
  } finally { lock.releaseLock(); }
}
// 本人が名前を入れて申請する。○ が付いている人は変えない（名前の書き換えで別人にならないように）
function join_(v, name) {
  name = String(name || '').replace(/\s+/g, ' ').trim();
  if (!name || name.length > 30) { var x = fail_(400, 'お名前を入れてください'); x.details = ['お名前は30文字までで入れてください']; throw x; }
  var lock = LockService.getScriptLock(); lock.waitLock(20000);
  try {
    var sh = sheet_(SpreadsheetApp.getActive(), STAFF_SHEET, STAFF_HEAD);
    var me = staff_().filter(function (s) { return s.LINEID === v.sub; })[0];
    if (me && me.使える && me.氏名) return { 状態: '登録済み', 氏名: me.氏名 };
    var head = sh.getRange(1, 1, 1, sh.getLastColumn()).getValues()[0].map(String);
    if (!me) {
      sh.appendRow(head.map(function (h) { return { '氏名': safe_(name), 'LINE ID': v.sub, '最初に開いた日時': now_(), 'LINEの名前': safe_(v.lineName) }[h] || ''; }));
    } else {
      sh.getRange(me.行, head.indexOf('氏名') + 1).setValue(safe_(name));
      var ln = head.indexOf('LINEの名前');
      if (ln >= 0 && v.lineName) sh.getRange(me.行, ln + 1).setValue(safe_(v.lineName));
    }
    return { 状態: '申請済み', 氏名: name };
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

// ---------- 介護記録（よかれ。カイポケの経過記録と同じ形） ----------
function addCare_(d, me) {
  if (d.種別 !== '介護記録') throw fail_(400, 'この記録は、まだこのアプリでは書けません');
  var errs = [];
  if (!/^\d{4}-\d{2}-\d{2}$/.test(d.記録日 || '')) errs.push('記録日を入れてください');
  else if (d.記録日 > Utilities.formatDate(new Date(), TZ, 'yyyy-MM-dd')) errs.push('記録日は今日までの日付にしてください');
  if (!String(d.利用者ID || '').trim()) errs.push('利用者を選び直してください');
  if (!String(d.メモ || '').trim()) errs.push('記録の内容を入れてください');
  if (errs.length) { var x = fail_(400, '入力を確認してください'); x.details = errs; throw x; }
  var sh = sheet_(SpreadsheetApp.getActive(), CARE_SHEET, CARE_HEAD);
  var lock = LockService.getScriptLock(); lock.waitLock(20000);
  try {
    var sid = String(d.送信ID || '');
    if (sid) {
      var hit = sh.getRange(1, colOf_(sh, '送信ID'), sh.getLastRow(), 1).createTextFinder(sid).matchEntireCell(true).findNext();
      if (hit) return { 記録ID: String(sh.getRange(hit.getRow(), 1).getValue()) };
    }
    var id = 'CARE-' + Utilities.formatDate(new Date(), TZ, 'yyyyMMdd-HHmmss') + '-' + Math.floor(Math.random() * 900 + 100);
    var val = { 記録ID: id, 登録日時: now_(), 記録者: me.氏名, 利用者ID: String(d.利用者ID), 利用者名: d.利用者名 || '', 記録日: d.記録日,
      内容: String(d.メモ).trim(), 送信ID: sid, 'LINE ID': me.sub, カイポケ反映: '' };
    var head = sh.getRange(1, 1, 1, sh.getLastColumn()).getValues()[0].map(String);
    sh.appendRow(head.map(function (h) { return h in val ? safe_(val[h]) : ''; }));
    return { 記録ID: id };
  } finally { lock.releaseLock(); }
}

// ---------- 申し送りなど（申し送り・施設記録・往診・訪問歯科・鍼灸・訪問美容） ----------
// 1件1行で「申し送りなど」シートに足す。看護記録と同じく ○ の職員だけ。書いた人は職員シートの名前（画面からは送らない）
function addNote_(d, me) {
  var errs = [], today = Utilities.formatDate(new Date(), TZ, 'yyyy-MM-dd');
  if (NOTE_KINDS.indexOf(d.種別) < 0) errs.push('記録の種類を選んでください');
  if (!String(d.利用者ID || '').trim()) errs.push('利用者を選び直してください');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(d.記録日 || '')) errs.push('日付を入れてください');
  else if (d.記録日 > today) errs.push('日付は今日までにしてください');
  if (d.時刻 && !/^\d{2}:\d{2}$/.test(d.時刻)) errs.push('時刻を入れ直してください');
  var body = String(d.内容 || '').trim();
  if (!body) errs.push('内容を書いてください');
  if (body.length > 2000) errs.push('内容は2000文字までにしてください');
  if (String(d.相手 || '').length > 50) errs.push('名前は50文字までにしてください');
  var photos = (d.写真 || []).map(String);
  if (photos.length > 4 || photos.some(function (id) { return !/^[\w-]{10,}$/.test(id); })) errs.push('写真を選び直してください');
  if (errs.length) { var x = fail_(400, '入力を確認してください'); x.details = errs; throw x; }

  var sh = sheet_(SpreadsheetApp.getActive(), NOTE_SHEET, NOTE_COLS);
  var lock = LockService.getScriptLock(); lock.waitLock(20000);
  try {
    var sid = String(d.送信ID || '');
    if (sid) {
      var hit = sh.getRange(1, colOf_(sh, '送信ID'), sh.getLastRow(), 1).createTextFinder(sid).matchEntireCell(true).findNext();
      if (hit) return { 記録ID: String(sh.getRange(hit.getRow(), 1).getValue()) };
    }
    var id = 'NOTE-' + Utilities.formatDate(new Date(), TZ, 'yyyyMMdd-HHmmss') + '-' + Math.floor(Math.random() * 900 + 100);
    var val = {
      '記録ID': id, '登録日時': now_(), '職員名': me.氏名, '利用者ID': String(d.利用者ID), '利用者名': d.利用者名 || '', '種別': d.種別,
      '記録日': d.記録日, '時刻': d.時刻 ? "'" + d.時刻 : '', '相手': d.相手 || '', '内容': body, '大事': d.種別 === '申し送り' ? mark_(d.大事) : '',
      '写真': photos.map(function (p) { return 'https://drive.google.com/file/d/' + p + '/view'; }).join('\n'), '送信ID': sid, 'LINE ID': me.sub
    };
    var head = sh.getRange(1, 1, 1, sh.getLastColumn()).getValues()[0].map(String);
    sh.appendRow(head.map(function (h) { return h === '時刻' ? val[h] : (val.hasOwnProperty(h) ? safe_(val[h]) : ''); }));
    return { 記録ID: id };
  } finally { lock.releaseLock(); }
}
function noteRecords_(q, clientId) {
  var sh = SpreadsheetApp.getActive().getSheetByName(NOTE_SHEET);
  if (!sh || sh.getLastRow() < 2) return [];
  var kinds = q.種別 && q.種別.length ? q.種別 : null;
  var rg = sh.getDataRange(), v = rg.getValues(), shown = rg.getDisplayValues(), head = v[0].map(String);
  function at(r, h) { var i = head.indexOf(h); return i < 0 ? '' : v[r][i]; }
  var from = q.単日 || q.開始日 || '', to = q.単日 || q.終了日 || '', word = String(q.文字 || '').trim(), out = [];
  for (var r = 1; r < v.length; r++) {
    var kind = String(at(r, '種別')), day = dayStr_(at(r, '記録日'));
    if (kinds && kinds.indexOf(kind) < 0) continue;
    if (clientId !== null && String(at(r, '利用者ID')) !== clientId) continue;
    if (from && day < from) continue;
    if (to && day > to) continue;
    var ti = head.indexOf('時刻'), time = ti < 0 ? '' : String(shown[r][ti] || '').slice(0, 5);
    var who = String(at(r, '職員名') || ''), other = String(at(r, '相手') || ''), body = String(at(r, '内容') || '');
    var memo = [time, other].filter(Boolean).join('　') + (time || other ? '\n' : '') + body;
    if (word && (memo + ' ' + who).indexOf(word) < 0) continue;
    out.push({ 記録ID: String(at(r, '記録ID')), 利用者ID: String(at(r, '利用者ID')), 利用者氏名: String(at(r, '利用者名')), 施設名: '',
      種別: kind, 記録日: day, 時刻: time, 記録担当者: who, 記録者職員ID: '', メモ: memo, 大事: String(at(r, '大事')) === '○',
      更新日時: timeStr_(at(r, '登録日時')) });
  }
  return out;
}

// ---------- 過去の記録・記録検索 ----------
function records_(q, clientId) {
  var kinds = q.種別 && q.種別.length ? q.種別 : null;
  var out = (!kinds || kinds.indexOf('看護記録') >= 0 ? visitRecords_(q, clientId) : [])
    .concat(!kinds || kinds.indexOf('介護記録') >= 0 ? careRecords_(q, clientId) : [])
    .concat(!kinds || NOTE_KINDS.some(function (k) { return kinds.indexOf(k) >= 0; }) ? noteRecords_(q, clientId) : []);
  return out.sort(function (a, b) { return (b.記録日 + b.更新日時).localeCompare(a.記録日 + a.更新日時); }).slice(0, 300);
}
function careRecords_(q, clientId) {
  var sh = SpreadsheetApp.getActive().getSheetByName(CARE_SHEET);
  if (!sh || sh.getLastRow() < 2) return [];
  var v = sh.getDataRange().getValues(), head = v[0].map(String);
  function at(row, h) { var i = head.indexOf(h); return i < 0 ? '' : row[i]; }
  var from = q.単日 || q.開始日 || '', to = q.単日 || q.終了日 || '', word = String(q.文字 || '').trim(), out = [];
  for (var r = 1; r < v.length; r++) {
    var row = v[r], day = dayStr_(at(row, '記録日'));
    if (clientId !== null && String(at(row, '利用者ID')) !== clientId) continue;
    if (from && day < from) continue;
    if (to && day > to) continue;
    var memo = String(at(row, '内容') || ''), who = String(at(row, '記録者') || '');
    if (word && (memo + ' ' + who).indexOf(word) < 0) continue;
    out.push({ 記録ID: String(at(row, '記録ID')), 利用者ID: String(at(row, '利用者ID')), 利用者氏名: String(at(row, '利用者名')), 施設名: '',
      種別: '介護記録', 記録日: day, 記録担当者: who, 記録者職員ID: '', メモ: memo, 更新日時: timeStr_(at(row, '登録日時')) });
  }
  return out;
}
function visitRecords_(q, clientId) {
  var sh = SpreadsheetApp.getActive().getSheetByName(REC_SHEET);
  if (!sh || sh.getLastRow() < 2) return [];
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
  return out;
}

// ---------- 報告書の下書き（ひと月分のバイタルと観察記録） ----------
var MONTH_COLS = ['訪問日', '開始', '終了', '職員名', '体温', '血圧高', '血圧低', '血圧測定不可', '脈拍', '脈拍測定不可', 'SpO2', 'SpO2測定不可',
  '呼吸', '呼吸測定不可', '血糖値', '血糖値測定不可', '体重', '観察記録'];
function month_(q) {
  var id = String(q.利用者ID || ''), ym = String(q.年月 || '');
  if (!id || !/^\d{4}-\d{2}$/.test(ym)) throw fail_(400, '利用者と月を選んでください');
  var sh = SpreadsheetApp.getActive().getSheetByName(REC_SHEET);
  if (!sh || sh.getLastRow() < 2) return [];
  var rg = sh.getDataRange(), v = rg.getValues(), shown = rg.getDisplayValues(), head = v[0].map(String), out = [];
  for (var r = 1; r < v.length; r++) {
    var row = v[r];
    if (String(row[head.indexOf('利用者ID')]) !== id) continue;
    var day = dayStr_(row[head.indexOf('訪問日')]);
    if (day.slice(0, 7) !== ym) continue;
    var o = {};
    MONTH_COLS.forEach(function (k) {
      var i = head.indexOf(k), x = i < 0 ? '' : row[i];
      if (k === '訪問日') x = day;
      else if (k === '開始' || k === '終了') x = i < 0 ? '' : String(shown[r][i] || '').slice(0, 5);
      else if (/測定不可$/.test(k)) x = String(x) === '○';
      else if (typeof x !== 'number') x = String(x == null ? '' : x);
      o[k] = x;
    });
    out.push(o);
  }
  return out.sort(function (a, b) { return (a.訪問日 + a.開始).localeCompare(b.訪問日 + b.開始); });
}

// ---------- 看護記録の SOAP 下書き（Cloudflare Workers AI。無料の範囲: 1日 10,000 ニューロン、1回およそ 10） ----------
var AI_MODEL = '@cf/google/gemma-4-26b-a4b-it';
var AI_SYSTEM = [
  'あなたは訪問看護ステーションの経験豊富な看護師です。',
  '看護師が訪問後に話した内容と、記録の欄に入力済みの観察から、訪問看護記録の文（SOAP形式）の下書きを日本語で作ります。',
  '決まり:',
  '- バイタルや観察の欄の数値は、もう記録に残っている。O にくり返して書かない。',
  '- S: 利用者さん本人や家族の言葉。本人の言葉は「」で書く。なければ「特に訴えなし。」',
  '- O: 欄に入らない観察のうち、看護師が話した内容に出てくることだけを短く書く。話していない様子（表情・顔色など）を足さない。なければ空文字にする。',
  '- A: 看護師としての判断。前回と比べた変化や、いつもと違う値があれば、その数字を根拠として使い、なぜそう判断したかがわかる文にする。変化がなければ短く「状態は安定している。」など。',
  '- P: 次回までの計画。変化や悪化のおそれがあるときは、何を観察するか、どうなったら主治医に報告するかを具体的に書く。変化がなければ「現在の看護計画を継続する。」',
  '- 医師の指示が必要なこと（水分制限・食事制限・薬の量や時間の変更・新しい処置など）は、勝手に計画に書かない。必要と思えば「主治医に相談する」と書く。',
  '- 話した内容・観察にないことを作らない。病名や薬の名前を勝手に足さない。「利用者A」はそのまま使い、人の名前を作らない。',
  '- 看護記録の書き方（〜あり。〜なし。〜している。）で書く。',
  '- 返事は JSON だけ: {"S":"…","O":"…","A":"…","P":"…"}'
].join('\n');
var PREV_COLS = [['体温', '℃'], ['血圧高', ''], ['血圧低', ''], ['脈拍', ''], ['SpO2', '%'], ['呼吸', ''], ['血糖値', ''], ['体重', 'kg'],
  ['浮腫', ''], ['睡眠', ''], ['排便回数', '回'], ['尿量', 'ml'], ['むせ込み', ''], ['疼痛スコア', '']];

function soapDraft_(d) {
  var acc = P.getProperty('CF_ACCOUNT_ID'), tok = P.getProperty('CF_AI_TOKEN');
  if (!acc || !tok) throw fail_(503, 'AIの下書きの設定がまだです。管理者に伝えてください');
  var talk = String(d.話した内容 || '').slice(0, 2000), obs = String(d.観察 || '').slice(0, 2000);
  if (!talk.trim() && !obs.trim()) throw fail_(400, '話した内容か観察を入れてから押してください');
  var names = maskNames_(String(d.利用者名 || ''));
  var mask = function (t) { names.forEach(function (n) { t = t.split(n[0]).join(n[1]); }); return t; };
  var user = [
    '【前回の記録】\n' + (prevVisit_(String(d.利用者ID || '')) || 'なし'),
    '【今回 欄に入力済みの観察（文にくり返さない）】\n' + (obs || 'なし'),
    '【看護師が話した内容】\n' + (talk || 'なし')
  ].join('\n\n');
  var res;
  try {
    res = UrlFetchApp.fetch('https://api.cloudflare.com/client/v4/accounts/' + acc + '/ai/run/' + AI_MODEL, {
      method: 'post', contentType: 'application/json', muteHttpExceptions: true,
      headers: { Authorization: 'Bearer ' + tok },
      payload: JSON.stringify({ messages: [{ role: 'system', content: AI_SYSTEM }, { role: 'user', content: mask(user) }],
        max_tokens: 1500, temperature: 0.2, chat_template_kwargs: { enable_thinking: false } })
    });
  } catch (e) { throw fail_(503, 'AIにつながりませんでした。少し待ってからもう一度押すか、自分で書いてください'); }
  if (res.getResponseCode() !== 200) {
    console.error('soapDraft: AI ' + res.getResponseCode()); // 中身は出さない
    throw fail_(503, res.getResponseCode() === 429 ? '今日のAIの無料の分を使い切りました。自分で書いてください（朝9時に戻ります）'
      : 'AIの下書きを作れませんでした。少し待ってからもう一度押すか、自分で書いてください');
  }
  var text = '';
  try {
    var r = JSON.parse(res.getContentText()).result || {};
    text = typeof r.response === 'string' ? r.response : r.choices && r.choices[0] && r.choices[0].message ? r.choices[0].message.content || '' : '';
  } catch (e) {}
  var a = text.indexOf('{'), b = text.lastIndexOf('}'), o = null;
  if (a >= 0 && b > a) { try { o = JSON.parse(text.slice(a, b + 1)); } catch (e) {} }
  if (!o || !o.A) throw fail_(503, 'AIの返事をうまく読めませんでした。もう一度押すか、自分で書いてください');
  var fix = function (t) { return String(t || '').replace(/利用者Aさん|利用者A/g, '本人').trim(); };
  return { S: fix(o.S), O: fix(o.O), A: fix(o.A), P: fix(o.P) };
}

// AIに送る前に外す名前: [元の名前, 置きかえ]。長い名前から順に置きかえる
function maskNames_(client) {
  var out = [];
  client = client.trim();
  if (client) {
    out.push([client, '利用者A']);
    var sur = client.split(/[\s　]+/)[0];
    if (sur && sur !== client && sur.length >= 2) out.push([sur, '利用者A']);
    var joined = client.replace(/[\s　]+/g, '');
    if (joined !== client) out.push([joined, '利用者A']);
  }
  staff_().forEach(function (s) {
    var n = String(s.氏名 || '').trim();
    if (!n) return;
    out.push([n, '職員']);
    var j = n.replace(/[\s　]+/g, ''); if (j !== n) out.push([j, '職員']);
    var sur = n.split(/[\s　]+/)[0]; if (sur && sur !== n && sur.length >= 2) out.push([sur, '職員']);
  });
  return out.sort(function (x, y) { return y[0].length - x[0].length; });
}

// ---------- 今日の訪問（「訪問予定」シート。カイポケの予定を写したもの） ----------
function nm_(s) { return String(s || '').replace(/[\s　]+/g, ''); }
function visitToday_(d, me) {
  var day = String(d.日付 || '');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) day = Utilities.formatDate(new Date(), TZ, 'yyyy-MM-dd');
  var out = { 日付: day, 施設: [], 居宅: [], 担当なし: [] };
  var ss = SpreadsheetApp.getActive(), sh = ss.getSheetByName(PLAN_SHEET);
  if (!sh || sh.getLastRow() < 2) return out;
  // 記録済み: 看護記録シートの 予定ID → 記録した職員名
  var done = {}, rec = ss.getSheetByName(REC_SHEET);
  if (rec && rec.getLastRow() > 1) {
    var rv = rec.getDataRange().getValues(), rh = rv[0].map(String), pi = rh.indexOf('予定ID'), si = rh.indexOf('職員名');
    if (pi >= 0) for (var r = 1; r < rv.length; r++) { var id = String(rv[r][pi] || ''); if (id) done[id] = String(rv[r][si] || ''); }
  }
  var v = sh.getDataRange().getDisplayValues(), h = v[0].map(String), at = function (row, k) { return String(row[h.indexOf(k)] || '').trim(); };
  var staffNames = staff_().map(function (s) { return nm_(s.氏名); }), mine = nm_(me.氏名);
  for (var i = 1; i < v.length; i++) {
    if (at(v[i], '訪問日') !== day) continue;
    var tanto = at(v[i], '担当'), p = { 予定ID: at(v[i], '予定ID'), 開始: at(v[i], '開始'), 終了: at(v[i], '終了'),
      利用者名: at(v[i], 'カイポケの利用者名'), カイポケ利用者ID: at(v[i], 'カイポケ利用者ID'), 担当: tanto };
    p.記録済み = done[p.予定ID] || '';
    if (nm_(tanto) === nm_(FAC_STAFF)) out.施設.push(p);
    else if (tanto && nm_(tanto) === mine) out.居宅.push(p);
    else if ((!tanto || staffNames.indexOf(nm_(tanto)) < 0) && me.管理者) out.担当なし.push(p);
  }
  var byTime = function (a, b) { return a.開始 < b.開始 ? -1 : a.開始 > b.開始 ? 1 : 0; };
  out.施設.sort(byTime); out.居宅.sort(byTime); out.担当なし.sort(byTime);
  return out;
}

// その利用者の いちばん新しい看護記録の行（無ければ null）
function lastRow_(id) {
  if (!id) return null;
  var sh = SpreadsheetApp.getActive().getSheetByName(REC_SHEET);
  if (!sh || sh.getLastRow() < 2) return null;
  var rg = sh.getDataRange(), v = rg.getValues(), shown = rg.getDisplayValues(), head = v[0].map(String);
  var ci = head.indexOf('利用者ID'), di = head.indexOf('訪問日'), si = head.indexOf('開始'), best = -1, bestKey = '';
  for (var r = 1; r < v.length; r++) {
    if (String(v[r][ci]) !== id) continue;
    var key = dayStr_(v[r][di]) + ' ' + String(shown[r][si] || '');
    if (key > bestKey) { bestKey = key; best = r; }
  }
  return best < 0 ? null : { head: head, row: v[best], day: dayStr_(v[best][di]) };
}
// 前回のケア（画面がうすい色で出し、今日もしたものだけタップで確定する）
function visitLast_(id) {
  var L = lastRow_(id);
  if (!L) return {};
  var care = {};
  CARE.forEach(function (k) {
    var i = L.head.indexOf(k);
    care[k] = i < 0 ? [] : String(L.row[i] || '').split('、').map(function (x) { return x.trim(); }).filter(Boolean);
  });
  var at = function (h) { var i = L.head.indexOf(h); return i < 0 ? '' : String(L.row[i] == null ? '' : L.row[i]); };
  // 病気と精神科も返す（居宅の方は既往歴が無いので、前回の選び方を次の記録で使う。どのスマホからでも同じになる）
  var dz = at('病気').split('、').map(function (x) { return x.trim(); }).filter(Boolean);
  return { 訪問日: L.day, ケア: care, 病気: dz, 精神科: /^[○〇◯]$/.test(at('精神科').trim()) };
}

// その利用者の いちばん新しい看護記録（数字と SOAP の文）
function prevVisit_(id) {
  var L = lastRow_(id);
  if (!L) return '';
  var at = function (h) { var i = L.head.indexOf(h); return i < 0 ? '' : String(L.row[i] == null ? '' : L.row[i]); };
  var nums = PREV_COLS.map(function (c) { var x = at(c[0]); return x === '' ? '' : c[0].replace('血圧高', '血圧上').replace('血圧低', '血圧下') + ' ' + x + c[1]; }).filter(Boolean).join('、');
  return [L.day + '　' + nums, at('病気ごとの観察').slice(0, 600), at('観察記録').slice(0, 800)].filter(Boolean).join('\n');
}

// ---------- 入職の情報（新しく入る人が自分で入れる。保存先は看護記録とは別の、管理者だけが開けるスプレッドシート） ----------
// マイナンバー・扶養控除申告書などは紙でもらう。ここには「提出済みか」だけを残す（番号そのものは入れない）
var OB_SHEET = '入職の情報';
var OB_DOCS = ['履歴書', '免許・資格証のコピー', 'マイナンバーのコピー', '扶養控除申告書', '前の職場の源泉徴収票', '健康診断の結果', '精神科訪問看護の研修修了証のコピー'];
var OB_PSY_DOC = '精神科訪問看護の研修修了証のコピー';
// [項目, 最大の文字数, 必ず入れるか]
var OB_KEYS = [
  ['氏名', 30, 1], ['ふりがな', 40, 1], ['生年月日', 10, 1], ['郵便番号', 8, 0], ['住所', 120, 1], ['電話', 20, 1], ['メール', 100, 0],
  ['緊急連絡先の氏名', 30, 1], ['緊急連絡先の続柄', 20, 1], ['緊急連絡先の電話', 20, 1],
  ['職種', 20, 1], ['働き方', 10, 1], ['入社日', 10, 1], ['雇用保険番号', 20, 0], ['扶養', 5, 1],
  ['通勤手段', 40, 1], ['通勤経路', 200, 0], ['片道の距離', 10, 0], ['交通費', 100, 0],
  ['資格', 100, 0], ['免許の番号', 100, 0], ['免許の取得日', 100, 0], ['精神科の研修修了証', 5, 0],
  ['銀行名', 40, 1], ['支店名', 40, 1], ['口座の種類', 5, 1], ['口座番号', 10, 1], ['口座名義', 60, 1]
];
var OB_HEAD = ['LINE ID', 'LINEの名前', '最初の登録', '最後の更新'].concat(OB_KEYS.map(function (k) { return k[0]; }), OB_DOCS.map(function (d) { return '提出：' + d; }));

// エディタで1回だけ「実行」する: 入職の情報を入れるスプレッドシートを作る（作った人だけが開ける。橋本さんには自分で共有する）
function setupOnboard() {
  var id = P.getProperty('ONBOARD_SHEET_ID');
  if (id) { console.log('もう作ってあります: ' + SpreadsheetApp.openById(id).getName()); return; }
  var ss = SpreadsheetApp.create('一歩管理ナビ｜入職の情報');
  var sh = ss.getSheets()[0].setName(OB_SHEET);
  sh.getRange(1, 1, 1, OB_HEAD.length).setValues([OB_HEAD]).setFontWeight('bold').setBackground('#eef2f8');
  sh.getRange(1, 1, sh.getMaxRows(), OB_HEAD.length).setNumberFormat('@'); // 口座番号・郵便番号の 0 が消えないように
  sh.setFrozenRows(1); sh.setFrozenColumns(5);
  P.setProperty('ONBOARD_SHEET_ID', ss.getId());
  console.log('入職の情報のスプレッドシートを作りました: ' + ss.getName() + '（あなただけが開けます）');
}
function obSheet_() {
  var id = P.getProperty('ONBOARD_SHEET_ID');
  if (!id) throw fail_(503, '入職の情報の保存先がまだ用意されていません。管理者に伝えてください');
  return sheet_(SpreadsheetApp.openById(id), OB_SHEET, OB_HEAD);
}
function obAdmin_(v) {
  var me = staff_().filter(function (s) { return s.LINEID === v.sub; })[0];
  return !!(me && me.使える && me.管理者);
}
function obNeedAdmin_(v) { if (!obAdmin_(v)) throw fail_(403, '入職の情報の一覧は、管理者だけが見られます'); }
// シートの行を { 見出し: 値 } に
function obRows_(sh) {
  var v = sh.getDataRange().getDisplayValues(), h = v[0].map(String), out = [];
  for (var r = 1; r < v.length; r++) {
    if (!v[r][0]) continue;
    var o = { _row: r + 1 };
    h.forEach(function (k, i) { o[k] = v[r][i]; });
    out.push(o);
  }
  return out;
}
function obDocs_(o) {
  return OB_DOCS.filter(function (d) { return d !== OB_PSY_DOC || o.精神科の研修修了証 === 'ある'; }).map(function (d) {
    var x = String(o['提出：' + d] || '').trim();
    return { 書類: d, 状態: !x ? 'まだ' : x === '不要' ? '不要' : '提出済み', 日付: x.replace(/^(受け取り済み|提出済み)\s*/, '') };
  });
}
function obMissing_(o) { return OB_KEYS.filter(function (k) { return k[2] && !String(o[k[0]] || '').trim(); }).map(function (k) { return k[0]; }); }
function obView_(o, admin) {
  var input = {};
  OB_KEYS.forEach(function (k) { input[k[0]] = o ? String(o[k[0]] || '') : ''; });
  return { 入力: input, 提出物: o ? obDocs_(o) : obDocs_({}), 足りない: obMissing_(input), 最後の更新: o ? o.最後の更新 : '', 管理者: !!admin };
}
function onboardGet_(v) {
  var rows = obRows_(obSheet_()), o = rows.filter(function (x) { return x['LINE ID'] === v.sub; })[0];
  var me = staff_().filter(function (x) { return x.LINEID === v.sub; })[0], admin = !!(me && me.使える && me.管理者);
  var r = obView_(o, admin);
  r.入れ始めた = !!o; // ホームの「今やること」: 入れ始めた人は残りを、まだの人は職員（○）でなければ「入れてください」を出す
  r.職員 = !!(me && me.使える);
  if (admin) r.提出待ちの人数 = rows.filter(function (x) { return obDocs_(x).some(function (d) { return d.状態 === 'まだ'; }); }).length;
  return r;
}
function onboardSave_(v, d) {
  var errs = [], val = {};
  OB_KEYS.forEach(function (k) {
    var x = String(d[k[0]] == null ? '' : d[k[0]]).replace(/[\r\n]+/g, ' ').trim();
    if (x.length > k[1]) errs.push(k[0] + 'は' + k[1] + '文字までにしてください');
    val[k[0]] = x;
  });
  ['生年月日', '入社日'].forEach(function (k) { if (val[k] && !/^\d{4}-\d{2}-\d{2}$/.test(val[k])) errs.push(k + 'を選び直してください'); });
  if (val.郵便番号 && !/^\d{3}-?\d{4}$/.test(val.郵便番号)) errs.push('郵便番号は7けたの数字で入れてください');
  if (val.口座番号 && !/^\d{7}$/.test(val.口座番号)) errs.push('口座番号は7けたの数字で入れてください');
  if (val.メール && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(val.メール)) errs.push('メールの形を確かめてください');
  if (!val.氏名) errs.push('氏名を入れてください');
  if (errs.length) { var x = fail_(400, '入力を確認してください'); x.details = errs; throw x; }
  var lock = LockService.getScriptLock(); lock.waitLock(20000);
  try {
    var sh = obSheet_(), head = sh.getRange(1, 1, 1, sh.getLastColumn()).getValues()[0].map(String);
    var o = obRows_(sh).filter(function (x) { return x['LINE ID'] === v.sub; })[0];
    var row = o ? o._row : sh.getLastRow() + 1;
    var cells = head.map(function (h, i) {
      if (h === 'LINE ID') return v.sub;
      if (h === 'LINEの名前') return safe_(v.lineName);
      if (h === '最初の登録') return o ? o.最初の登録 : now_();
      if (h === '最後の更新') return now_();
      if (val.hasOwnProperty(h)) return safe_(val[h]);
      return o ? String(o[h] || '') : ''; // 提出の欄は本人からは変えない
    });
    sh.getRange(row, 1, 1, head.length).setNumberFormat('@').setValues([cells]);
  } finally { lock.releaseLock(); }
  return onboardGet_(v);
}
function onboardList_(v) {
  obNeedAdmin_(v);
  return obRows_(obSheet_()).map(function (o) {
    var docs = obDocs_(o);
    return { LINEID: o['LINE ID'], 氏名: o.氏名 || o.LINEの名前, 職種: o.職種, 入社日: o.入社日, 最後の更新: o.最後の更新,
      まだ: docs.filter(function (x) { return x.状態 === 'まだ'; }).map(function (x) { return x.書類; }), 足りない: obMissing_(o) };
  }).sort(function (a, b) { return String(b.最後の更新).localeCompare(String(a.最後の更新)); });
}
function onboardDetail_(v, d) {
  obNeedAdmin_(v);
  var o = obRows_(obSheet_()).filter(function (x) { return x['LINE ID'] === String(d.LINEID || ''); })[0];
  if (!o) throw fail_(404, 'この人の入職の情報が見つかりません');
  var r = obView_(o, true); r.LINEID = o['LINE ID']; r.LINEの名前 = o.LINEの名前; r.最初の登録 = o.最初の登録;
  return r;
}
function onboardMark_(v, d) {
  obNeedAdmin_(v);
  var doc = String(d.書類 || ''), st = String(d.状態 || '');
  if (OB_DOCS.indexOf(doc) < 0 || ['提出済み', '不要', 'まだ'].indexOf(st) < 0) throw fail_(400, '書類を選び直してください');
  var lock = LockService.getScriptLock(); lock.waitLock(20000);
  try {
    var sh = obSheet_(), o = obRows_(sh).filter(function (x) { return x['LINE ID'] === String(d.LINEID || ''); })[0];
    if (!o) throw fail_(404, 'この人の入職の情報が見つかりません');
    var c = colOf_(sh, '提出：' + doc);
    sh.getRange(o._row, c).setNumberFormat('@').setValue(st === '提出済み' ? '提出済み ' + Utilities.formatDate(new Date(), TZ, 'yyyy-MM-dd') : st === '不要' ? '不要' : '');
  } finally { lock.releaseLock(); }
  return onboardDetail_(v, d);
}

// ---------- 写真（Google ドライブ。このスクリプトが作ったフォルダとファイルだけ） ----------
function folder_() {
  var id = P.getProperty('PHOTO_FOLDER_ID');
  if (id) return id;
  try {
    // Drive の拡張サービス（appsscript.json の dependencies）。権限は「このスクリプトが作ったファイルだけ」（drive.file）
    id = Drive.Files.create({ name: '看護記録の写真', mimeType: 'application/vnd.google-apps.folder' }, null, { fields: 'id' }).id;
  } catch (e) {
    console.error('写真のフォルダを作れませんでした: ' + e.message);
    throw fail_(500, '写真のフォルダを作れませんでした');
  }
  P.setProperty('PHOTO_FOLDER_ID', id);
  return id;
}
function uploadPhoto_(d) {
  var m = /^data:image\/jpeg;base64,([A-Za-z0-9+\/=]+)$/.exec(String(d.ファイル || ''));
  if (!m) throw fail_(400, 'JPEG の写真を送ってください');
  var bytes = Utilities.base64Decode(m[1]);
  if (bytes.length > 2 * 1024 * 1024) throw fail_(400, '写真が大きすぎます');
  var name = String(d.利用者ID || 'x').replace(/[^\w-]/g, '') + '_' + Utilities.formatDate(new Date(), TZ, 'yyyyMMdd-HHmmss') + '.jpg';
  try {
    var f = Drive.Files.create({ name: name, parents: [folder_()], mimeType: 'image/jpeg' }, Utilities.newBlob(bytes, 'image/jpeg', name), { fields: 'id' });
    return { 添付ファイルID: f.id };
  } catch (e) {
    console.error('写真を置けませんでした: ' + e.message);
    throw fail_(500, '写真を保存できませんでした');
  }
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
