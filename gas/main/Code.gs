// 一歩管理ナビ GAS（経費・勤怠・承認・シフト・タスク・相談AI など。もとは14ファイルをまとめたもの）。
// 作成: 2026-11-28T19:08:19.743Z。前の置き場（非公開リポジトリ kiroku-app の gas/src）は削除したので、今はこのファイルを直接直す。
// 2026-12-20: Discord への通知を追加（いちばん下の discord.js。gas/discord/discord.gs と同じ中身）

// ===== config.js =====
/**
 * 設定値。秘密の値や環境ごとの値はスクリプトプロパティに置き、ここには名前だけ書く。
 */
var PROP = {
  SPREADSHEET_ID: 'SPREADSHEET_ID',       // データ用スプレッドシートのID
  LINE_LOGIN_CHANNEL_ID: 'LINE_LOGIN_CHANNEL_ID', // LIFF を持つ LINE ログインチャネルのID
  BACKUP_FOLDER_ID: 'BACKUP_FOLDER_ID',   // 毎晩のバックアップを置くドライブのフォルダID
  ALLOWED_ORIGIN: 'ALLOWED_ORIGIN',       // 未使用（GAS のウェブアプリは CORS の見出しを返せないため）。設定しなくてよい
  ATTACH_FOLDER_ID: 'ATTACH_FOLDER_ID',   // 勤怠の添付（遅延証明書など）。初回の添付のときに自動で作る
  PHOTO_FOLDER_ID: 'PHOTO_FOLDER_ID'      // 利用者の顔写真を置くドライブのフォルダID（共有しない）
  // Discord への通知は DISCORD_WEBHOOK_URL など（いちばん下の discord.js。空なら送らない）
};

var SHEET = {
  STAFF: '職員',
  OPTIONS: '選択肢',
  ROUTES: '承認ルート',
  REQUESTS: '申請',
  EXPENSE_ITEMS: '経費明細',
  ATTENDANCE_ITEMS: '勤怠明細',
  APPROVALS: '承認履歴',
  AUDIT: '操作ログ',
  SHIFT_WISHES: 'シフト希望',
  SHIFTS: 'シフト',
  SHIFT_MONTHS: 'シフト確定',
  CLIENTS: '利用者',
  CLIENT_INFO: '利用者情報',
  RECORDS: '記録',
  REQUEST_BODY: '申請内容',
  // 相談AI（第4段階）。中身（規程・マニュアルなど）は運営がシートに直接書く。駐車記録だけ GAS が書く
  PORTAL: 'ポータル',
  RULES: '規程',
  RULE_BODY: '規程本文',
  ORG: '組織',
  MANUAL: 'マニュアル',
  PARKING: '駐車場',
  PARKING_LOG: '駐車記録'
};

var VERSION_COLS = ['版', '最新', '更新日時', '更新者'];

var HEADERS = {};
// 職員の「可能勤務」「所属施設」は第2段階（シフト）、「登録コード」は LINE の初回登録（link.js）で右端に足した列。setupSheets が既存のシートにも足す
HEADERS[SHEET.STAFF] = ['職員ID', '氏名', 'ふりがな', 'LINEユーザーID', '職種', '雇用形態', '資格', '役割', '在籍'].concat(VERSION_COLS, ['可能勤務', '所属施設', '登録コード', '登録コード発行日']);
HEADERS[SHEET.OPTIONS] = ['種類', '値', '並び順', '有効'];
HEADERS[SHEET.ROUTES] = ['申請種類', '段階', '承認者職員ID'];
HEADERS[SHEET.REQUESTS] = ['申請ID', '申請種類', '申請者職員ID', '申請日時', '状態', '現在段階'].concat(VERSION_COLS);
// 施設名は 2026-11-28 に右端へ足した列（参考アプリでは施設を選ぶ必須項目）
HEADERS[SHEET.EXPENSE_ITEMS] = ['申請ID', '行番号', '対象日', '小口先出', '経費区分', '物品', '個数', '金額', '備考', '施設名'];
HEADERS[SHEET.ATTENDANCE_ITEMS] = ['申請ID', '項目', '対象日', '開始', '終了', '打刻時刻', '備考', '添付ファイルID', '施設名'];
HEADERS[SHEET.APPROVALS] = ['承認ID', '申請ID', '段階', '承認者職員ID', '結果', 'コメント', '日時'];
HEADERS[SHEET.AUDIT] = ['日時', '職員ID', '操作', '対象シート', '対象ID', '変更前', '変更後'];
// シフト（第2段階）。希望とシフトは「職員ID_対象日」を ID にして版を重ねる
HEADERS[SHEET.SHIFT_WISHES] = ['希望ID', '職員ID', '対象日', '希望', 'メモ'].concat(VERSION_COLS);
HEADERS[SHEET.SHIFTS] = ['シフトID', '職員ID', '対象日', '施設名', '勤務'].concat(VERSION_COLS);
// 年月 はシートが日付に変えてしまうので、ID は文字の 月ID（M2026-12）で持つ
HEADERS[SHEET.SHIFT_MONTHS] = ['月ID', '年月', '状態', '確定日時', '確定者'].concat(VERSION_COLS);

// 相談AI（第4段階）。くわしくは docs/sheets.md「相談AI」
/** 運営が直接書く中身のシート（setupSheets で保護しない） */
var CONTENT_SHEETS = [SHEET.PORTAL, SHEET.RULES, SHEET.RULE_BODY, SHEET.ORG, SHEET.MANUAL, SHEET.PARKING];
HEADERS[SHEET.PORTAL] = ['種類', '題', '本文', '補足', '札', '担当', '並び順', '有効'];
HEADERS[SHEET.RULES] = ['規程ID', '題', '対象', '施行日', '色', '並び順', '公開'];
HEADERS[SHEET.RULE_BODY] = ['規程ID', '順番', '見出し', '本文'];
HEADERS[SHEET.ORG] = ['職種', '上長', '相談先', '説明', '並び順', '有効'];
HEADERS[SHEET.MANUAL] = ['ID', '題', '分類', '場面', '説明', 'キーワード', '要点', '本文', '読む分', '改定日', '急変順', '対象', '並び順', '公開'];
HEADERS[SHEET.PARKING] = ['駐車場ID', '名前', '説明', '地図URL', '写真URL', '目安', '区画', '台数', '並び順', '有効'];
HEADERS[SHEET.PARKING_LOG] = ['記録ID', '駐車場ID', '区画', '氏名', '停めた職員ID', '車', '停めた', '予定', '状態', '出庫日時'].concat(VERSION_COLS);

var ROLE = { STAFF: '職員', APPROVER: '承認者', ADMIN: '管理者' };
var STATUS = { PENDING: '承認待ち', APPROVED: '承認済み', RETURNED: '差戻し', CANCELLED: '取消' };
var REQUEST_TYPE = { EXPENSE: '経費', ATTENDANCE: '勤怠', CLIENT_NEW: '利用者登録', CLIENT_EDIT: '利用者修正', TASK: 'タスク' };

// 利用者・記録（第3段階）。利用者の細かい情報は「利用者情報」に1項目1行で持つ（項目が増えても列を足さずに済む）
HEADERS[SHEET.CLIENTS] = ['利用者ID', '施設名', '部屋番号', '氏名', 'ふりがな', 'ステータス', 'タグ', '写真ファイルID'].concat(VERSION_COLS);
HEADERS[SHEET.CLIENT_INFO] = ['情報ID', '利用者ID', 'カテゴリ', '項目', '値'].concat(VERSION_COLS);
HEADERS[SHEET.RECORDS] = ['記録ID', '利用者ID', '施設名', '種別', '記録日', '記録担当者', '記録者職員ID', 'メモ', '状態'].concat(VERSION_COLS);
// 経費・勤怠以外の申請（利用者登録・利用者修正・タスク）の中身は JSON で1行に持つ
HEADERS[SHEET.REQUEST_BODY] = ['申請ID', '内容'];

var CLIENT_STATUS = ['居住中', '入院中', '退居', '登録なし'];
var RECORD_INPUT_KINDS = ['看護記録', '介護記録', '施設記録', '往診'];
var RECORD_KINDS = ['ヒヤリハット', '往診', '介護記録', '看護記録', '施設記録', '事故報告'];

/**
 * 情報閲覧のカテゴリと項目（参考アプリの13カテゴリ）。画面はこの並びのまま表示する。
 * 利用者データのうち 利用者ID・施設名・部屋番号・氏名・ふりがな・ステータス は「利用者」シート、それ以外は「利用者情報」シート
 */
var CLIENT_CATEGORIES = [
  ['利用者データ', ['利用者ID', 'ステータス', '入居日', '退居日', '施設名', '部屋番号', '氏名', 'ふりがな', '性別', '生年月日', '年齢', 'ご逝去', '郵便番号', '住所', '住所よみがな']],
  ['医療保険情報', ['既往歴', '別表7,8', '医療保険 負担割合', '保険者', '保険者番号', '医療保険番号', '医療保険 本人／家族', '所得区分（適応区分）', '医療保険有効 終了年月日']],
  ['生活保護', ['生活保護', '対応市町村']],
  ['介護保険情報', ['認定日', '介護保険有効 開始年月日', '介護保険有効 終了年月日', '介護保険保険者名', '介護保険保険者番号', '介護保険被保険者番号', '介護度', '介護保険 負担割合', '手帳', '認知症']],
  ['緊急連絡先', ['緊急連絡先 氏名', '緊急連絡先 ふりがな', '緊急連絡先 続柄', '緊急連絡先 電話番号']],
  ['医療機関情報', ['指示書有効 開始期間', '指示書有効 終了期間', '指示区分', '医療機関名', '主治医名', '科', '担当Dr.', '住所', '連絡先', '施設側担当者']],
  ['ケアマネマスタ', ['事業所名', '担当者', '住所', '連絡先']],
  ['訪問診療マスタ', ['主治医名', '医療機関名', '科', '担当Dr.', '住所', '連絡先', '施設側担当者']],
  ['訪問薬局マスタ', ['主治医名', '医療機関名', '科', '担当Dr.', '住所', '連絡先', '施設側担当者']],
  ['福祉用具マスタ', ['事業所名', '担当者', '住所', '連絡先']],
  ['訪問歯科マスタ', ['主治医名', '医療機関名', '科', '担当Dr.', '住所', '連絡先', '施設側担当者']],
  ['訪問鍼灸マスタ', ['医療機関名', '担当Dr.', '住所', '連絡先', '施設側担当者']],
  ['訪問介護ステーションマスタ', ['事業所名', '事業所番号', '住所', '連絡先']]
];
var CLIENT_MAIN_FIELDS = ['利用者ID', '施設名', '部屋番号', '氏名', 'ふりがな', 'ステータス'];

/** シフト希望の3種類（参考アプリと同じ）と、月の状態 */
var SHIFT_WISH = ['出勤可', '出勤不可', '休み希望'];
var SHIFT_MONTH = { DRAFT: '作成中', FIXED: '確定' };

/** 駐車記録の状態 */
var PARKING_STATUS = { IN: '駐車中', OUT: '出庫' };

var ATTENDANCE_KINDS = ['欠勤', '残業・前残業', '遅刻', '早退', '有給', '休日出勤', '冬期休暇', '夏季休暇', '特別休暇', '打刻修正出勤', '打刻修正退勤'];

/** 初回の選択肢（参考アプリの見直し結果より。運営が後から編集できる） */
var SEED_OPTIONS = [
  ['経費区分', ['看護', '介護', '施設', '利用者立替', 'その他', '救急搬送', '本部', '交通']],
  ['小口先出', ['小口', '先出']],
  ['物品', ['フリー入力', '滅菌ガーゼ', '絆創膏', 'アルコール綿', 'サージカルテープ', 'フィルムドレッシング', 'ワセリン', 'オリーブ油', '吸引チューブ']],
  ['勤怠項目', ATTENDANCE_KINDS],
  ['職種', ['看護師', '准看護師', '介護職', '事務', '管理者']],
  ['勤務区分', ['日勤', '早出', '遅出', '夜勤', '明け', '公休']],
  ['施設', ['モア一津屋']],
  // 施設→本部事務のタスク（参考アプリの選択肢）
  ['タスク種類', ['初診', '退院', '新入居 施設', '新入居 自宅', '新入居 病院', '特指示月1回目', '特指示月2回目', '点滴', '訪問スケジュール入力', 'その他']],
  // 看護マニュアルの検索窓の下に並べる言葉（第4段階）
  ['マニュアルキーワード', ['発熱', '転倒', '夜間', '入浴', '点滴', 'SpO2', '服薬', '記録']],
  // マニュアルの「看護職向け」のページを見られる職種（職員シートの職種と完全に同じ言葉。承認者・管理者はいつでも見られる）
  ['マニュアル閲覧職種', ['看護師', '准看護師']]
];

function prop_(name) {
  var v = PropertiesService.getScriptProperties().getProperty(name);
  if (!v) throw new Error('スクリプトプロパティ ' + name + ' が未設定です');
  return v;
}


// ===== api.js =====
/**
 * 画面との窓口。画面は Content-Type: text/plain で JSON を POST する（CORS の事前確認を避けるため）。
 * 送る形: { action: '...', idToken: 'LIFF の IDトークン', data: {...} }
 * 返す形: { ok: true, data: ... } または { ok: false, code: 400|401|403|500, message: '...', details: [...] }
 */
var ACTIONS = {
  me: function (staff) { return Object.assign(publicStaff_(staff), { 当月残業合計: monthlyOvertime_(staff), 見られる施設: clientFacilities_(staff) }); },
  options: function () { return Object.assign(options_(), { 利用者項目: CLIENT_CATEGORIES }); },
  submitExpense: function (staff, data) { return submitExpense_(staff, data); },
  submitAttendance: function (staff, data) { return submitAttendance_(staff, data); },
  myRequests: function (staff) { return myRequests_(staff); },
  cancelRequest: function (staff, data) { return cancelRequest_(staff, data.申請ID); },
  pendingApprovals: function (staff) { return pendingApprovals_(staff); },
  decide: function (staff, data) { return decide_(staff, data.申請ID, data.結果, data.コメント); },
  // シフト（第2段階）
  shiftForm: function (staff, data) { return shiftForm_(staff, data); },
  submitShiftWishes: function (staff, data) { return submitShiftWishes_(staff, data); },
  dayOffs: function (staff, data) { return dayOffs_(staff, data); },
  myShifts: function (staff, data) { return myShifts_(staff, data); },
  shiftBoard: function (staff, data) { return shiftBoard_(staff, data); },
  saveShifts: function (staff, data) { return saveShifts_(staff, data); },
  fixShifts: function (staff, data) { return fixShifts_(staff, data); },
  unfixShifts: function (staff, data) { return unfixShifts_(staff, data); },
  // 管理者の削除・勤怠の添付（2026-11-28）
  deleteRequest: function (staff, data) { return deleteRequest_(staff, data); },
  uploadAttachment: function (staff, data) { return uploadAttachment_(staff, data); },
  // 利用者管理・記録（第3段階）
  searchClients: function (staff, data) { return searchClients_(staff, data); },
  clientInfo: function (staff, data) { return clientInfo_(staff, data); },
  clientPhoto: function (staff, data) { return clientPhoto_(staff, data); },
  uploadClientPhoto: function (staff, data) { return uploadClientPhoto_(staff, data); },
  // 送信ID があれば、同じ送信を2回受けても1件だけ作る（「もう一度送信する」のため）
  addRecord: function (staff, data) { return onceBySubmitId_(staff, data, function () { return addRecord_(staff, data); }, '記録'); },
  clientRecords: function (staff, data) { return clientRecords_(staff, data); },
  searchRecords: function (staff, data) { return searchRecords_(staff, data); },
  deleteRecord: function (staff, data) { return deleteRecord_(staff, data); },
  requestClientChange: function (staff, data) { return onceBySubmitId_(staff, data, function () { return requestClientChange_(staff, data); }, '利用者申請'); },
  submitTask: function (staff, data) { return onceBySubmitId_(staff, data, function () { return submitTask_(staff, data); }, 'タスク'); },
  viewAttachment: function (staff, data) { return viewAttachment_(staff, data); },
  // 相談AI（第4段階）
  portal: function (staff) { return portal_(staff); },
  openRule: function (staff, data) { return openRule_(staff, data); },
  orgChart: function (staff) { return orgChart_(staff); },
  manual: function (staff) { return manual_(staff); },
  parking: function (staff) { return parking_(staff); },
  parkIn: function (staff, data) { return parkIn_(staff, data); },
  parkOut: function (staff, data) { return parkOut_(staff, data); },
  askAi: function (staff, data) { return askAi_(staff, data); }
};

// 読むだけの操作はロックを取らない（書くのは操作ログの1行だけ）。朝に一斉に開かれても保存が順番待ちにならないように
var READ_ONLY_ACTIONS_ = ['me', 'options', 'searchClients', 'clientInfo', 'clientPhoto', 'clientRecords', 'searchRecords',
  'myRequests', 'pendingApprovals', 'viewAttachment', 'shiftForm', 'myShifts', 'dayOffs', 'shiftBoard',
  'portal', 'orgChart', 'manual', 'parking', 'openRule', 'askAi'];

function doPost(e) {
  var lock = LockService.getScriptLock();
  try {
    var raw = (e && e.postData && e.postData.contents) || '{}';
    if (raw.length > 3.5 * 1024 * 1024) throw badRequest_('送る内容が大きすぎます');
    var req;
    try { req = JSON.parse(raw); } catch (_) { throw badRequest_('送る内容の形が正しくありません'); }
    // はじめての登録だけは、職員として登録される前に呼べる（link.js）。LINE への問い合わせはロックの外で済ませる
    if (req.action === 'linkLine') {
      var line = verifyLineIdToken_(req.idToken);
      lock.waitLock(20000);
      return json_({ ok: true, data: linkLine_(line, (req.data || {}).登録コード) });
    }
    // constructor や toString など、ACTIONS 自身に無い名前は受け付けない
    var fn = Object.prototype.hasOwnProperty.call(ACTIONS, req.action) ? ACTIONS[req.action] : null;
    if (!fn) throw badRequest_('不明な操作です: ' + req.action);
    var staff = currentStaff_(req.idToken);
    // 読むだけの操作は待たせない（写真を何枚も同時に読むときに、ほかの人の保存を止めないため）。操作ログの追記は appendRow なので重なっても壊れない
    if (READ_ONLY_ACTIONS_.indexOf(req.action) < 0) lock.waitLock(20000);
    return json_({ ok: true, data: fn(staff, req.data || {}) });
  } catch (err) {
    var code = err.code || 500;
    if (code === 500) console.error(err && err.stack);
    return json_({ ok: false, code: code, message: code === 500 ? 'エラーが起きました。少し待ってからやり直してください' : err.message, details: err.details || [], reason: err.reason || '' });
  } finally {
    // 書いた内容を確実に保存してから次の人に順番を回す（駐車場の二重予約などを防ぐ）
    try { SpreadsheetApp.flush(); } catch (_) {}
    try { lock.releaseLock(); } catch (_) {}
  }
}

function doGet() {
  return json_({ ok: true, data: 'IPPO管理ナビ API' });
}

function json_(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(ContentService.MimeType.JSON);
}

function publicStaff_(s) {
  return { 職員ID: s.職員ID, 氏名: s.氏名, 職種: s.職種, 役割: s.役割, 所属施設: s.所属施設 || '', 雇用形態: s.雇用形態 || '', 可能勤務: s.可能勤務 || '', 資格: s.資格 || '' };
}


// ===== approvals.js =====
/** 承認待ち一覧と、承認・差戻し */

function pendingApprovals_(staff) {
  requireRole_(staff, [ROLE.APPROVER, ROLE.ADMIN]);
  var routes = readAll_(SHEET.ROUTES);
  var names = staffNames_();
  // 承認者・管理者は全員分を見られる。押せるのは自分が担当の段階だけ（管理者は全部）
  var shown = [];
  var list = readLatest_(SHEET.REQUESTS)
    .filter(function (r) { return r.状態 === STATUS.PENDING; })
    .map(function (r) {
      // 利用者の情報が入った申請は、その施設を見られる人（または承認ルートで決められた人）にだけ中身を出し、承認もその人だけ
      var visible = canSeeRequest_(staff, r, routes);
      var can = visible && r.申請者職員ID !== staff.職員ID &&
        (staff.役割 === ROLE.ADMIN || isApproverFor(routes, staff.職員ID, r.申請種類, r.現在段階));
      var row = Object.assign(strip_(r), {
        申請者: names[r.申請者職員ID] || '',
        承認者: stageApprovers_(routes, r, names),
        担当: can,
        明細: visible ? details_(r) : [{ 非表示: true }]
      });
      if (visible && r.申請種類 !== REQUEST_TYPE.EXPENSE && r.申請種類 !== REQUEST_TYPE.ATTENDANCE) shown.push(r.申請ID);
      return row;
    });
  // 利用者の情報が入った申請の中身を見せたら、操作ログに残す
  if (shown.length) audit_(staff.職員ID, '閲覧', SHEET.REQUEST_BODY, '承認待ち一覧', null, { 申請ID: shown });
  return list;
}

function staffNames_() {
  var names = {};
  readLatest_(SHEET.STAFF).forEach(function (s) { names[s.職員ID] = s.氏名; });
  return names;
}

/** いまの段階の承認者の氏名（複数なら「、」でつなぐ） */
function stageApprovers_(routes, r, names) {
  if (!hasRoute(routes, r.申請種類)) return '承認者のだれか';
  return routes
    .filter(function (x) { return x.申請種類 === r.申請種類 && Number(x.段階) === Number(r.現在段階); })
    .map(function (x) { return names[x.承認者職員ID] || x.承認者職員ID; })
    .join('、');
}

function details_(r) {
  // 経費・勤怠以外（利用者登録・利用者修正・タスク）は 申請内容 シートの JSON を1件の明細として返す（見てよいかは呼ぶ側で canSeeRequest_）
  if (r.申請種類 !== REQUEST_TYPE.EXPENSE && r.申請種類 !== REQUEST_TYPE.ATTENDANCE) return [readBody_(r.申請ID)];
  var name = r.申請種類 === REQUEST_TYPE.EXPENSE ? SHEET.EXPENSE_ITEMS : SHEET.ATTENDANCE_ITEMS;
  // 明細のシートは1回の実行で1回だけ読み、申請IDごとにまとめて使い回す（申請が増えても一覧が遅くならないように）
  if (!DETAILS_CACHE_[name]) {
    var by = {};
    readAll_(name).forEach(function (d) { (by[d.申請ID] = by[d.申請ID] || []).push(strip_(d)); });
    DETAILS_CACHE_[name] = by;
  }
  return DETAILS_CACHE_[name][r.申請ID] || [];
}
var DETAILS_CACHE_ = {};

/** 承認または差戻し。結果は '承認' か '差戻し' */
function decide_(staff, requestId, result, comment) {
  requireRole_(staff, [ROLE.APPROVER, ROLE.ADMIN]);
  if (result !== '承認' && result !== '差戻し') throw badRequest_('結果は「承認」か「差戻し」です');
  comment = String(comment || '').trim();
  if (result === '差戻し' && !comment) throw badRequest_('差戻しの理由を書いてください');
  if (comment.length > 1000) throw badRequest_('コメントは1000文字までにしてください');
  var r = readLatest_(SHEET.REQUESTS).filter(function (x) { return x.申請ID === requestId; })[0];
  if (!r) throw badRequest_('申請が見つかりません');
  if (r.状態 !== STATUS.PENDING) throw badRequest_('この申請はもう承認待ちではありません');
  var routes = readAll_(SHEET.ROUTES);
  if (staff.役割 !== ROLE.ADMIN && !isApproverFor(routes, staff.職員ID, r.申請種類, r.現在段階)) {
    throw forbidden_('この申請の承認者ではありません');
  }
  if (r.申請者職員ID === staff.職員ID) throw forbidden_('自分の申請は承認できません');
  if (!canSeeRequest_(staff, r, routes)) {
    throw forbidden_('ほかの施設の利用者の申請は承認できません');
  }

  // 利用者の登録・修正は、書き込む前に「いまも反映できるか」を確かめる（失敗したのに承認済みになるのを防ぐ）
  if (result === '承認' && (r.申請種類 === REQUEST_TYPE.CLIENT_NEW || r.申請種類 === REQUEST_TYPE.CLIENT_EDIT)) {
    checkClientRequest_(staff, requestId, r.申請種類, routes, r);
  }
  append_(SHEET.APPROVALS, {
    承認ID: makeId('APV'), 申請ID: requestId, 段階: r.現在段階, 承認者職員ID: staff.職員ID,
    結果: result, コメント: comment || '', 日時: now_()
  });
  var next = result === '承認' ? nextStage(routes, r.申請種類, Number(r.現在段階)) : null;
  var updated = Object.assign(strip_(r), {
    状態: result === '差戻し' ? STATUS.RETURNED : (next === null ? STATUS.APPROVED : STATUS.PENDING),
    現在段階: result === '承認' && next !== null ? next : ''
  });
  var ch = appendVersion_(SHEET.REQUESTS, '申請ID', updated, staff.職員ID);
  // 利用者の新規登録・修正は、最後まで承認されたときに利用者マスタへ反映する
  if (updated.状態 === STATUS.APPROVED && (r.申請種類 === REQUEST_TYPE.CLIENT_NEW || r.申請種類 === REQUEST_TYPE.CLIENT_EDIT)) {
    applyClientRequest_(staff, requestId, r.申請種類);
  }
  audit_(staff.職員ID, result, SHEET.REQUESTS, requestId, ch.before, ch.after);
  notifyDecided_(r.申請種類, result, staffNames_()[r.申請者職員ID] || '', staff.氏名, updated.状態 === STATUS.PENDING);
  return { 申請ID: requestId, 状態: updated.状態, 現在段階: updated.現在段階 };
}


// ===== audit.js =====
/** 操作ログ。追記だけ。 */
function audit_(staffId, action, sheetName, targetId, before, after) {
  append_(SHEET.AUDIT, {
    日時: now_(),
    職員ID: staffId || '',
    操作: action,
    対象シート: sheetName || '',
    対象ID: targetId || '',
    変更前: before ? auditText_(before) : '',
    変更後: after ? auditText_(after) : ''
  });
}

// セルは5万文字まで。超えると書き込みが失敗して申請だけ残るので、長すぎる中身は切って書く
function auditText_(v) {
  var t = JSON.stringify(v);
  return t.length > 45000 ? t.slice(0, 45000) + '…(長いので省略)' : t;
}


// ===== auth.js =====
/**
 * 本人確認。画面（LIFF）から受け取った LINE の IDトークンを LINE に問い合わせて検証し、
 * 職員シートの LINEユーザーID と照合する。
 */
function verifyLineIdToken_(idToken) {
  if (!idToken) throw authError_('LINE の本人情報がありません');
  // 形が JWT でないものは LINE に問い合わせない（1日の問い合わせ回数を無駄に使わせない）
  if (typeof idToken !== 'string' || idToken.length > 4096 || !/^[\w-]+\.[\w-]+\.[\w-]+$/.test(idToken)) throw authError_('LINE の本人情報が正しくありません');
  var res = UrlFetchApp.fetch('https://api.line.me/oauth2/v2.1/verify', {
    method: 'post',
    payload: { id_token: idToken, client_id: prop_(PROP.LINE_LOGIN_CHANNEL_ID) },
    muteHttpExceptions: true
  });
  if (res.getResponseCode() !== 200) {
    var e = authError_('LINE の本人確認に失敗しました。LINE から開き直してください');
    e.reason = 'token'; // 期限切れなど。画面は1回だけ取り直してやり直す
    throw e;
  }
  var body = JSON.parse(res.getContentText());
  return { lineUserId: body.sub, name: body.name };
}

/** 本人確認して、在籍中の職員を返す。見つからなければエラー */
function currentStaff_(idToken) {
  var line = verifyLineIdToken_(idToken);
  var latest = readLatest_(SHEET.STAFF);
  var mine = latest.filter(function (s) {
    return s.LINEユーザーID === line.lineUserId && s.在籍 === true;
  });
  var staff = mine[0];
  // 同じ職員IDの「最新」が2行ある、または同じ LINE が2人に入っていると、役割の変更や退職が効かないことがあるので止める
  if (staff && (mine.length > 1 || latest.filter(function (s) { return s.職員ID === staff.職員ID; }).length > 1)) {
    var c0 = CacheService.getScriptCache();
    if (!c0.get('dupfail_' + line.lineUserId)) {
      c0.put('dupfail_' + line.lineUserId, '1', 3600);
      audit_(staff.職員ID, 'ログイン失敗', SHEET.STAFF, staff.職員ID, null, { 理由: mine.length > 1 ? '同じLINEが2人' : '最新の行が2つ' });
    }
    throw forbidden_('職員名簿に同じ人の行が2つあります。運営に「職員名簿を整える」を頼んでください');
  }
  if (!staff) {
    // 未登録の人が開くたびに増えないよう、同じ LINE は1時間に1回だけ記録する
    var cache = CacheService.getScriptCache();
    if (!cache.get('loginfail_' + line.lineUserId)) {
      cache.put('loginfail_' + line.lineUserId, '1', 3600);
      audit_('', 'ログイン失敗', SHEET.STAFF, line.lineUserId, null, null);
    }
    var e = authError_('職員として登録されていません。運営に「LINEの登録」を依頼してください');
    e.reason = 'unregistered'; // 画面はこれを見て「はじめての登録」（登録コードの入力）を出す
    throw e;
  }
  return staff;
}

function requireRole_(staff, roles) {
  if (roles.indexOf(staff.役割) < 0) {
    audit_(staff.職員ID, '権限なし', '', '', null, null);
    throw forbidden_('この操作の権限がありません');
  }
}

function authError_(msg) { var e = new Error(msg); e.code = 401; return e; }
function forbidden_(msg) { var e = new Error(msg); e.code = 403; return e; }
function badRequest_(msg, details) { var e = new Error(msg); e.code = 400; e.details = details; return e; }


// ===== backup.js =====
/** 毎晩2時ごろ、データ用スプレッドシートを丸ごとドライブにコピーする。90日より古いコピーはゴミ箱へ。 */
var BACKUP_KEEP_DAYS = 90;

function nightlyBackup() {
  var folder = DriveApp.getFolderById(prop_(PROP.BACKUP_FOLDER_ID));
  var src = DriveApp.getFileById(prop_(PROP.SPREADSHEET_ID));
  var name = 'IPPO管理ナビ_バックアップ_' + Utilities.formatDate(new Date(), 'Asia/Tokyo', 'yyyyMMdd');
  src.makeCopy(name, folder);
  var limit = Date.now() - BACKUP_KEEP_DAYS * 24 * 60 * 60 * 1000;
  var files = folder.getFiles();
  while (files.hasNext()) {
    var f = files.next();
    if (f.getName().indexOf('IPPO管理ナビ_バックアップ_') === 0 && f.getDateCreated().getTime() < limit) f.setTrashed(true);
  }
}


// ===== clients.js =====
/**
 * 利用者管理と記録（第3段階）。
 * 利用者の情報は要配慮個人情報なので次を守る:
 * - 見られるのは自分の所属施設の利用者だけ（管理者は全施設）。所属施設が空の職員は、選択肢「施設」の1つ目
 * - 情報閲覧・記録の閲覧は、だれがいつ見たかを操作ログに残す
 * - 利用者マスタの新規登録・修正は直接書かず「申請」にし、承認されたときに反映する（参考アプリと同じ申請制）
 * - 記録は消さず、「削除」の版を足す。消せるのは書いた本人と管理者だけ
 */

function clientFacilities_(staff) {
  var all = facilities_();
  if (staff.役割 === ROLE.ADMIN) return all;
  var mine = splitList_(staff.所属施設);
  return mine.length ? mine : [all[0]];
}

function canSeeClient_(staff, c) {
  return !!c && clientFacilities_(staff).indexOf(c.施設名) >= 0;
}

function clientsLatest_() {
  return readLatest_(SHEET.CLIENTS);
}

function findClient_(staff, id) {
  if (typeof id !== 'string' && typeof id !== 'number') throw badRequest_('利用者が見つかりません');
  id = String(id);
  var c = clientsLatest_().filter(function (x) { return String(x.利用者ID) === String(id); })[0];
  if (!c) throw badRequest_('利用者が見つかりません');
  if (!canSeeClient_(staff, c)) { audit_(staff.職員ID, '権限なし', SHEET.CLIENTS, id, null, null); throw forbidden_('この利用者の情報は見られません'); }
  return c;
}

/** 一覧・カードに出す形（写真の中身は送らず、あるかどうかだけ） */
function clientCard_(c) {
  return {
    利用者ID: String(c.利用者ID), 氏名: c.氏名, ふりがな: c.ふりがな || '', 施設名: c.施設名, 部屋番号: String(c.部屋番号 || ''),
    ステータス: c.ステータス || '', タグ: splitList_(c.タグ), 写真: !!c.写真ファイルID
  };
}

/** 利用者検索。cond: {施設: [], 氏名, ステータス: []} */
function searchClients_(staff, cond) {
  var allowed = clientFacilities_(staff);
  var list = clientsLatest_()
    .filter(function (c) { return allowed.indexOf(c.施設名) >= 0 && clientMatches(c, cond); })
    .map(clientCard_)
    .sort(function (a, b) { return String(a.ふりがな).localeCompare(String(b.ふりがな), 'ja'); });
  audit_(staff.職員ID, '閲覧', SHEET.CLIENTS, '検索', null, null);
  return { 施設: allowed, 一覧: list };
}

function clientInfoMap_(id) {
  var info = {};
  readLatest_(SHEET.CLIENT_INFO).forEach(function (r) {
    if (String(r.利用者ID) !== String(id)) return;
    (info[r.カテゴリ] = info[r.カテゴリ] || {})[r.項目] = r.値;
  });
  return info;
}

/** 情報閲覧: カテゴリごとの全項目（空は '' のまま返し、画面が「—」を出す） */
function clientInfo_(staff, data) {
  var c = findClient_(staff, data.利用者ID);
  var info = clientInfoMap_(c.利用者ID);
  var today = Utilities.formatDate(new Date(), 'Asia/Tokyo', 'yyyy-MM-dd');
  audit_(staff.職員ID, '閲覧', SHEET.CLIENT_INFO, String(c.利用者ID), null, null);
  return {
    利用者: clientCard_(c),
    カテゴリ: CLIENT_CATEGORIES.map(function (cat) {
      var vals = info[cat[0]] || {};
      return {
        名前: cat[0],
        項目: cat[1].map(function (k) {
          var v = cat[0] === '利用者データ' && CLIENT_MAIN_FIELDS.indexOf(k) >= 0 ? c[k] : vals[k];
          if (k === '年齢') v = ageOn((info['利用者データ'] || {})['生年月日'], today);
          return { 項目: k, 値: v === undefined || v === null ? '' : String(v) };
        })
      };
    })
  };
}

/** 顔写真を data URL で返す（無ければ null）。ドライブのファイルは共有しないので、GAS が読んで渡す */
function clientPhoto_(staff, data) {
  var c = findClient_(staff, data.利用者ID);
  if (!c.写真ファイルID) return { 利用者ID: String(c.利用者ID), 写真: null };
  var file = DriveApp.getFileById(c.写真ファイルID);
  // 写真フォルダの中の画像だけを返す（シートに手で別のファイルIDが入っても、ほかのファイルを読まない）
  if (!file.getParents().hasNext() || file.getParents().next().getId() !== prop_(PROP.PHOTO_FOLDER_ID) || !/^image\//.test(file.getMimeType())) {
    return { 利用者ID: String(c.利用者ID), 写真: null };
  }
  var blob = file.getBlob();
  audit_(staff.職員ID, '閲覧', '写真', String(c.利用者ID), null, null);
  return { 利用者ID: String(c.利用者ID), 写真: 'data:' + blob.getContentType() + ';base64,' + Utilities.base64Encode(blob.getBytes()) };
}

/** 写真登録。data: {利用者ID, 写真: 'data:image/jpeg;base64,...'}（画面で 600px ほどに縮めてから送る） */
function uploadClientPhoto_(staff, data) {
  var c = findClient_(staff, data.利用者ID);
  var m = String(data.写真 || '').match(/^data:(image\/(?:jpeg|png|webp));base64,(.+)$/);
  if (!m) throw badRequest_('写真を選んでください（jpg / png / webp）');
  if (m[2].length > 2.8 * 1024 * 1024) throw badRequest_('写真が大きすぎます（2MBまで）');
  var bytes = Utilities.base64Decode(m[2]);
  if (bytes.length > 2 * 1024 * 1024) throw badRequest_('写真が大きすぎます（2MBまで）');
  // 中身の先頭で画像か確かめる（JPEG: FF D8 / PNG: 89 50 / WebP: RIFF）
  var h = [0, 1, 2, 3].map(function (i) { return (bytes[i] + 256) % 256; });
  var okHead = { 'image/jpeg': [0xFF, 0xD8], 'image/png': [0x89, 0x50, 0x4E, 0x47], 'image/webp': [0x52, 0x49, 0x46, 0x46] }[m[1]];
  if (!okHead.every(function (b, i) { return h[i] === b; })) throw badRequest_('写真の中身が画像ではありません');
  // 1人1日30枚まで
  var pc = CacheService.getScriptCache(), pkey = 'photo_' + staff.職員ID + '_' + Utilities.formatDate(new Date(), 'Asia/Tokyo', 'yyyyMMdd');
  var pn = Number(pc.get(pkey) || 0);
  if (pn >= 30) throw badRequest_('今日はこれ以上写真を登録できません。運営に相談してください');
  pc.put(pkey, String(pn + 1), 21600);
  var file = DriveApp.getFolderById(prop_(PROP.PHOTO_FOLDER_ID))
    .createFile(Utilities.newBlob(bytes, m[1], 'client_' + c.利用者ID + '_' + Date.now()));
  var ch = appendVersion_(SHEET.CLIENTS, '利用者ID', Object.assign(strip_(c), { 写真ファイルID: file.getId() }), staff.職員ID);
  audit_(staff.職員ID, '修正', SHEET.CLIENTS, String(c.利用者ID), { 写真ファイルID: ch.before && ch.before.写真ファイルID }, { 写真ファイルID: file.getId() });
  // 前の写真はゴミ箱へ（顔写真を余分に残さない。Drive のゴミ箱から30日は戻せる）
  if (c.写真ファイルID) { try { DriveApp.getFileById(c.写真ファイルID).setTrashed(true); } catch (_) {} }
  return { 利用者ID: String(c.利用者ID), 写真: true };
}

// ---------- 記録 ----------

function recordView_(r, names) {
  return {
    記録ID: r.記録ID, 利用者ID: String(r.利用者ID), 利用者氏名: names ? (names[r.利用者ID] || '') : undefined, 種別: r.種別,
    記録日: r.記録日, 記録担当者: r.記録担当者, メモ: r.メモ, 記録者職員ID: r.記録者職員ID, 更新日時: r.更新日時
  };
}

function liveRecords_() {
  return readLatest_(SHEET.RECORDS).filter(function (r) { return r.状態 !== '削除'; });
}

/** 記録入力（看護記録・介護記録・施設記録・往診） */
function addRecord_(staff, data) {
  var errors = validateRecord(data, RECORD_INPUT_KINDS);
  if (errors.length) throw badRequest_('入力を確認してください', errors);
  var c = findClient_(staff, data.利用者ID);
  var row = {
    記録ID: makeId('REC'), 利用者ID: String(c.利用者ID), 施設名: c.施設名, 種別: data.種別, 記録日: data.記録日,
    記録担当者: String(data.記録担当者).trim(), 記録者職員ID: staff.職員ID, メモ: String(data.メモ).trim(), 状態: '有効'
  };
  appendVersion_(SHEET.RECORDS, '記録ID', row, staff.職員ID);
  // 操作ログにはメモの本文を書かない（要配慮個人情報を消せないログに複製しない。本文は「記録」シートが正）
  audit_(staff.職員ID, '追加', SHEET.RECORDS, row.記録ID, null, { 利用者ID: row.利用者ID, 種別: row.種別, 記録日: row.記録日, メモ文字数: row.メモ.length });
  return { 記録ID: row.記録ID };
}

/** 過去の記録閲覧（1人分）。新しい順 */
function clientRecords_(staff, data) {
  var c = findClient_(staff, data.利用者ID);
  var list = liveRecords_()
    .filter(function (r) { return String(r.利用者ID) === String(c.利用者ID) && recordMatches(r, data); })
    .sort(byRecordDesc_)
    .map(function (r) { return recordView_(r); });
  audit_(staff.職員ID, '閲覧', SHEET.RECORDS, String(c.利用者ID), null, null);
  return { 利用者: clientCard_(c), 一覧: list };
}

/** 記録検索（利用者をまたいで）。cond: {施設: [], 種別: [], 開始日, 終了日, 単日} */
function searchRecords_(staff, data) {
  var allowed = clientFacilities_(staff);
  var want = data.施設 && data.施設.length ? data.施設 : allowed;
  var names = {};
  clientsLatest_().forEach(function (c) { names[c.利用者ID] = c.氏名; });
  var list = liveRecords_()
    .filter(function (r) { return allowed.indexOf(r.施設名) >= 0 && want.indexOf(r.施設名) >= 0 && recordMatches(r, data); })
    .sort(byRecordDesc_)
    .slice(0, 300)
    .map(function (r) { return recordView_(r, names); });
  audit_(staff.職員ID, '閲覧', SHEET.RECORDS, '記録検索', null, { 施設: want, 種別: data.種別 || [], 開始日: data.開始日 || '', 終了日: data.終了日 || '', 単日: data.単日 || '', 件数: list.length });
  return { 一覧: list };
}

function byRecordDesc_(a, b) {
  return String(b.記録日 + b.更新日時).localeCompare(String(a.記録日 + a.更新日時));
}

/** 記録の削除（書いた本人か管理者）。行は消さず「削除」の版を足す */
function deleteRecord_(staff, data) {
  var r = readLatest_(SHEET.RECORDS).filter(function (x) { return x.記録ID === data.記録ID; })[0];
  if (!r || r.状態 === '削除') throw badRequest_('記録が見つかりません');
  findClient_(staff, r.利用者ID);
  if (r.記録者職員ID !== staff.職員ID && staff.役割 !== ROLE.ADMIN) throw forbidden_('自分が書いた記録だけ削除できます');
  var ch = appendVersion_(SHEET.RECORDS, '記録ID', Object.assign(strip_(r), { 状態: '削除' }), staff.職員ID);
  audit_(staff.職員ID, '取消', SHEET.RECORDS, r.記録ID, { 状態: r.状態 }, { 状態: '削除', 利用者ID: String(r.利用者ID) });
  return { 記録ID: r.記録ID, 状態: '削除' };
}

// ---------- 利用者マスタの申請（新規登録・修正）とタスク依頼 ----------

function writeBody_(id, body) {
  if (JSON.stringify(body).length > 40000) throw badRequest_('入力が長すぎます。項目を分けて申請してください');
  append_(SHEET.REQUEST_BODY, { 申請ID: id, 内容: JSON.stringify(body) });
  BODY_CACHE_ = null;
}

// 申請内容シートは1回の呼び出しで1度だけ読む（自分の申請・承認待ち一覧で申請ごとに読むと遅くなるため）
var BODY_CACHE_ = null;
function readBody_(id) {
  if (!BODY_CACHE_) {
    BODY_CACHE_ = {};
    readAll_(SHEET.REQUEST_BODY).forEach(function (x) { BODY_CACHE_[x.申請ID] = x.内容; });
  }
  try { return BODY_CACHE_[id] ? JSON.parse(BODY_CACHE_[id]) : {}; } catch (_) { return {}; }
}

/**
 * 申請（1件）の中身を見て承認してよいか。経費・勤怠はいつでもよい。
 * 利用者申請・タスクは、その施設を見られる人か、承認ルートでこの申請種類・段階の承認者に決められた人（本部事務など）
 */
function canSeeRequest_(staff, r, routes) {
  if (r.申請種類 === REQUEST_TYPE.EXPENSE || r.申請種類 === REQUEST_TYPE.ATTENDANCE) return true;
  if (canSeeBody_(staff, readBody_(r.申請ID))) return true;
  return hasRoute(routes, r.申請種類) && isApproverFor(routes, staff.職員ID, r.申請種類, r.現在段階);
}

var CLIENTS_CACHE_ = null; // 1回の呼び出しの中だけ使う
/**
 * 利用者申請・タスクの中身を、この職員が見てよいか（その施設の担当か管理者）。
 * すでにいる利用者の申請は、いまの施設で決める。新規登録は申請に書いた施設名で決める
 */
function canSeeBody_(staff, body) {
  if (staff.役割 === ROLE.ADMIN) return true;
  var fac = body.施設名 || (body.項目 || {})['利用者データ/施設名'];
  // 利用者の修正は、申請したときではなく「いま」の施設で決める（ほかの施設へ移った人の申請を前の施設で承認させない）
  if (body.利用者ID && (body.種類 || !fac)) {
    CLIENTS_CACHE_ = CLIENTS_CACHE_ || clientsLatest_();
    var c = CLIENTS_CACHE_.filter(function (x) { return String(x.利用者ID) === String(body.利用者ID); })[0];
    if (c) fac = c.施設名;
  }
  return !!fac && clientFacilities_(staff).indexOf(fac) >= 0;
}

/** 入力された 項目: 値 のうち、カテゴリ表にある項目だけ残す（年齢は計算なので受け取らない） */
function cleanFields_(fields) {
  var out = {};
  CLIENT_CATEGORIES.forEach(function (cat) {
    cat[1].forEach(function (k) {
      var key = cat[0] + '/' + k;
      if (k === '年齢' || k === '利用者ID') return;
      if (fields && fields[key] !== undefined) out[key] = String(fields[key]).trim();
    });
  });
  return out;
}

/** 置換で直す項目の、いまの値（承認する人が「旧 → 新」で見られるように。画面から送られた値は使わず、シートから取る） */
function oldValues_(c, fields) {
  var info = clientInfoMap_(c.利用者ID), out = {};
  Object.keys(fields).forEach(function (key) {
    var p = key.split('/'), cat = p[0], k = p.slice(1).join('/');
    var v = cat === '利用者データ' && CLIENT_MAIN_FIELDS.indexOf(k) >= 0 ? c[k] : (info[cat] || {})[k];
    out[key] = v === undefined || v === null ? '' : String(v);
  });
  return out;
}

/** 項目ごとの長さの上限（シートの1マスは5万文字まで。ふつうの入力より十分大きくしてある） */
function fieldErrors_(fields) {
  var e = [];
  Object.keys(fields).forEach(function (key) {
    var max = /住所|既往歴/.test(key) ? 2000 : 1000;
    if (fields[key].length > max) e.push(key.split('/').slice(1).join('/') + 'は' + max + '文字までにしてください');
  });
  return e;
}

/**
 * 新規登録・修正の申請。data: {種類: '新規'|'置換'|'削除', 利用者ID?, 項目: {'カテゴリ/項目': 値}, 理由?}
 * 「削除」は利用者を消すのではなく、ステータスを「登録なし」にする申請
 */
function requestClientChange_(staff, data) {
  var kind = data.種類;
  if (['新規', '置換', '削除'].indexOf(kind) < 0) throw badRequest_('申請の種類が正しくありません');
  var fields = cleanFields_(data.項目);
  var before = null, errs = fieldErrors_(fields), mine = clientFacilities_(staff);
  var reason = String(data.理由 || '').trim();
  if (reason.length > 500) errs.push('理由は500文字までにしてください');
  var NAME = '利用者データ/氏名', KANA = '利用者データ/ふりがな', FAC = '利用者データ/施設名';
  if (kind !== '新規') {
    var c = findClient_(staff, data.利用者ID);
    before = { 利用者ID: String(c.利用者ID), 氏名: c.氏名, 施設名: c.施設名 };
    // 置換で 氏名・ふりがな を空にしたり、自分が見られない施設へ移したりはできない（だれからも見えなくなるのを防ぐ）
    if (NAME in fields && !fields[NAME]) errs.push('名前は空にできません');
    if (KANA in fields && !fields[KANA]) errs.push('ふりがなは空にできません');
    if (FAC in fields && mine.indexOf(fields[FAC]) < 0) errs.push('施設名を選んでください');
  } else {
    if (!fields[NAME]) errs.push('名前を入れてください');
    if (!fields[KANA]) errs.push('ふりがなを入れてください');
    if (mine.indexOf(fields[FAC]) < 0) errs.push('施設名を選んでください');
  }
  if (errs.length) throw badRequest_('入力を確認してください', errs);
  if (kind === '置換' && !Object.keys(fields).length) throw badRequest_('直す項目を1つ以上入れてください');
  if (fields['利用者データ/ステータス'] && CLIENT_STATUS.indexOf(fields['利用者データ/ステータス']) < 0) throw badRequest_('ステータスを選んでください');
  var type = kind === '新規' ? REQUEST_TYPE.CLIENT_NEW : REQUEST_TYPE.CLIENT_EDIT;
  var id = makeId('CLI');
  var body = { 種類: kind, 利用者ID: before ? before.利用者ID : '', 利用者氏名: before ? before.氏名 : fields[NAME],
    施設名: before ? before.施設名 : fields[FAC], 項目: fields, 変更前: kind === '置換' ? oldValues_(c, fields) : {}, 理由: reason };
  writeBody_(id, body);
  var head = createRequest_(staff, id, type);
  audit_(staff.職員ID, '追加', SHEET.REQUESTS, id, null, { 種類: kind, 利用者ID: body.利用者ID, 項目名: Object.keys(fields) });
  // いまは承認ルートが空でも「承認者のだれか」が1段階あるので、ここで反映されることはない（ルートの決まりが変わったとき用）
  if (head.状態 === STATUS.APPROVED) applyClientRequest_(staff, id, type);
  return { 申請ID: id, 状態: head.状態 };
}

/**
 * 利用者申請を承認してよいかを、書き込む前に確かめる。
 * - 中身が読めること
 * - 修正（置換・削除）は、利用者がいまもいて、承認する人がいまの施設を見られること（または承認ルートの担当）
 * - 置換は、申請したあとにほかの申請で同じ項目が変わっていないこと（古い申請で新しい内容を上書きしない）
 */
function checkClientRequest_(staff, requestId, type, routes, r) {
  var body = readBody_(requestId);
  if (!body || !body.種類) throw badRequest_('申請の中身を読めません。差し戻して出し直してください');
  if (type === REQUEST_TYPE.CLIENT_NEW) return;
  var c = clientsLatest_().filter(function (x) { return String(x.利用者ID) === String(body.利用者ID); })[0];
  if (!c) throw badRequest_('申請の利用者が見つかりません。差し戻してください');
  var byRoute = hasRoute(routes, r.申請種類) && isApproverFor(routes, staff.職員ID, r.申請種類, r.現在段階);
  if (staff.役割 !== ROLE.ADMIN && !canSeeClient_(staff, c) && !byRoute) throw forbidden_('この利用者はいまほかの施設にいるため承認できません');
  if (body.種類 === '置換' && body.変更前) {
    var now = oldValues_(c, body.項目 || {});
    var changed = Object.keys(body.変更前).filter(function (k) { return k in now && String(now[k]) !== String(body.変更前[k]); });
    if (changed.length) throw badRequest_('申請のあとに、ほかの申請で内容が変わりました。差し戻して出し直してください',
      changed.map(function (k) { return k.split('/').slice(1).join('/') + ': いまは「' + now[k] + '」'; }));
  }
}

/** 承認が最後まで終わった利用者申請を、利用者マスタに反映する（decide_ から呼ぶ） */
function applyClientRequest_(staff, requestId, type) {
  var body = readBody_(requestId);
  var f = body.項目 || {};
  var main = {}, info = [];
  Object.keys(f).forEach(function (key) {
    var p = key.split('/'), cat = p[0], k = p.slice(1).join('/');
    if (cat === '利用者データ' && CLIENT_MAIN_FIELDS.indexOf(k) >= 0) main[k] = f[key];
    else info.push({ カテゴリ: cat, 項目: k, 値: f[key] });
  });
  var c;
  if (type === REQUEST_TYPE.CLIENT_NEW) {
    var ids = clientsLatest_().map(function (x) { return Number(x.利用者ID) || 0; });
    c = { 利用者ID: String((ids.length ? Math.max.apply(null, ids) : 0) + 1), ステータス: main.ステータス || '居住中', タグ: '', 写真ファイルID: '' };
  } else {
    c = strip_(clientsLatest_().filter(function (x) { return String(x.利用者ID) === String(body.利用者ID); })[0] || {});
    if (!c.利用者ID) throw badRequest_('申請の利用者が見つかりません');
  }
  Object.keys(main).forEach(function (k) { if (k !== '利用者ID') c[k] = main[k]; });
  if (body.種類 === '削除') c.ステータス = '登録なし';
  // タグ（生活保護・別表7）は情報から作る
  var tags = splitList_(c.タグ).filter(function (t) { return t !== '生活保護' && t !== '別表7' && t !== '別表8'; });
  var cur = clientInfoMap_(c.利用者ID);
  info.forEach(function (x) { (cur[x.カテゴリ] = cur[x.カテゴリ] || {})[x.項目] = x.値; });
  if (/^(あり|有)$/.test(String((cur['生活保護'] || {})['生活保護'] || '').trim())) tags.push('生活保護');
  var b78 = String((cur['医療保険情報'] || {})['別表7,8'] || '');
  if (/7/.test(b78)) tags.push('別表7');
  if (/8/.test(b78)) tags.push('別表8');
  c.タグ = tags.join('、');
  appendVersion_(SHEET.CLIENTS, '利用者ID', c, staff.職員ID);
  appendVersions_(SHEET.CLIENT_INFO, '情報ID', info.map(function (x) {
    return { 情報ID: c.利用者ID + '|' + x.カテゴリ + '|' + x.項目, 利用者ID: c.利用者ID, カテゴリ: x.カテゴリ, 項目: x.項目, 値: x.値 };
  }), staff.職員ID);
  audit_(staff.職員ID, '修正', SHEET.CLIENTS, c.利用者ID, null, { 申請ID: requestId, 項目名: Object.keys(f) });
  return c.利用者ID;
}

/** 施設→本部事務のタスク依頼（承認待ち一覧に「タスク」として並ぶ） */
function submitTask_(staff, data) {
  data = Object.keys(data || {}).reduce(function (o, k) { o[k] = String(data[k] === undefined || data[k] === null ? '' : data[k]).trim(); return o; }, {});
  var errors = validateTask(data, options_()['タスク種類'] || []);
  if (errors.length) throw badRequest_('入力を確認してください', errors);
  var c = findClient_(staff, data.利用者ID);
  if (['居住中', '入院中'].indexOf(c.ステータス) < 0) throw badRequest_('入力を確認してください', ['居住中・入院中の利用者だけ依頼できます']);
  if (c.施設名 !== data.施設名) throw badRequest_('入力を確認してください', ['利用者がこの施設にいません。施設名と利用者名を選び直してください']);
  var id = makeId('TSK');
  var body = {
    担当者: staff.氏名, 施設名: data.施設名, 利用者ID: String(c.利用者ID), 利用者氏名: c.氏名, 保険種類: data.保険種類, 生活保護: data.生活保護,
    タスク: data.タスク, 日程開始: data.日程開始 || '', 日程終了: data.日程終了 || '', 日程: data.日程 || '',
    時間開始: data.時間開始 || '', 時間終了: data.時間終了 || '', 訪問看護指示書変更: data.訪問看護指示書変更 || '',
    期間開始: data.期間開始 || '', 期間終了: data.期間終了 || '', 状態: data.状態 || '', 備考: data.備考 || ''
  };
  writeBody_(id, body);
  var head = createRequest_(staff, id, REQUEST_TYPE.TASK);
  audit_(staff.職員ID, '追加', SHEET.REQUESTS, id, null, { 利用者ID: body.利用者ID, タスク: body.タスク });
  return { 申請ID: id, 状態: head.状態 };
}


// ===== link.js =====
/**
 * 職員の LINE 紐づけ（はじめて開いたときの登録）。
 * 1. 運営が「職員」シートに名簿を入れ、スプレッドシートのメニュー「IPPO管理ナビ → 職員名簿を整える」を押す
 *    （職員ID・版・最新・在籍・役割の空欄が埋まり、LINE 未登録の人に6けたの「登録コード」がつく）
 * 2. 職員にそれぞれの登録コードを渡す（紙・口頭など。LINE では送らない）
 * 3. 職員が LINE からアプリを開くと「はじめての登録」が出るので、登録コードを入れる → 紐づけ完了（コードは消える）
 * 機種変更などでやり直すときは、その人の最新の行の LINEユーザーID を消してから、もう一度「職員名簿を整える」を押す。
 */
var LINK_MAX_FAIL = 5;          // 間違いがこの回数続いたら、しばらく止める
var LINK_LOCK_SECONDS = 3600;   // 止める時間（秒）
var LINK_MAX_FAIL_ALL = 30;     // 全員あわせての間違いの上限（1時間）。止まったらメニュー「登録の停止を解除」
var LINK_CODE_DAYS = 7;         // 登録コードの有効期限（日）。切れたら「職員名簿を整える」で新しいコードがつく
// 6けた（90万通り）でも、期限と全体の上限で、LINE アカウントを増やした総当たりが当たる見込みを小さくする

/** 登録コードの発行日（'yyyy-MM-dd HH:mm:ss'）から期限内かどうか */
function linkCodeAlive_(issued) {
  var v = String(issued || '');
  if (/^\d{4}-\d{2}-\d{2}$/.test(v)) v += ' 00:00:00'; // 日付だけ（シートが 0時ちょうどを日付に変えた等）
  var t = new Date(v.replace(' ', 'T') + '+09:00').getTime();
  return !isNaN(t) && Date.now() - t < LINK_CODE_DAYS * 24 * 3600 * 1000;
}

/** 画面の「はじめての登録」から呼ばれる。職員として登録されていない LINE の人でも呼べる唯一の操作 */
function linkLine_(line, code) {
  var cache = CacheService.getScriptCache();
  var key = 'linkfail_' + line.lineUserId;
  var fails = Number(cache.get(key) || 0);
  // LINE アカウントを変えて試し続けられないよう、全体でも1時間の失敗回数に上限をつける
  var allFails = Number(cache.get('linkfail_all') || 0);
  if (fails >= LINK_MAX_FAIL) throw forbidden_('登録コードの間違いが続いたため、1時間ほど登録できません。コードを運営に確かめてください');
  if (allFails >= LINK_MAX_FAIL_ALL) throw forbidden_('いま登録を止めています。しばらくしてから開き直すか、運営に連絡してください');
  code = normLinkCode(code);
  if (!code) throw badRequest_('登録コードは6けたの数字です');

  var staff = readLatest_(SHEET.STAFF);
  var already = staff.filter(function (s) { return s.LINEユーザーID === line.lineUserId && s.在籍 === true; })[0];
  if (already) return publicStaff_(already);
  var s = staff.filter(function (x) { return x.在籍 === true && normLinkCode(x.登録コード) === code; })[0];
  // 期限切れのコードは「違う」と同じ扱い（当たったかどうかを外から見分けられないように）
  if (!s || s.LINEユーザーID || !linkCodeAlive_(s.登録コード発行日)) {
    cache.put(key, String(fails + 1), LINK_LOCK_SECONDS);
    // 本物のコードの期限切れは全体の回数に数えない（期限切れを何人かが入れただけで全員の登録が止まらないように）
    if (!s || s.LINEユーザーID) cache.put('linkfail_all', String(allFails + 1), LINK_LOCK_SECONDS);
    audit_('', '登録失敗', SHEET.STAFF, line.lineUserId, null, null);
    throw badRequest_('登録コードが違うか、期限（' + LINK_CODE_DAYS + '日）が切れています。運営からもらった6けたの数字を確かめてください');
  }
  var ch = appendVersion_(SHEET.STAFF, '職員ID', Object.assign(strip_(s), { LINEユーザーID: line.lineUserId, 登録コード: '', 登録コード発行日: '' }), s.職員ID);
  cache.remove(key);
  audit_(s.職員ID, 'LINE登録', SHEET.STAFF, s.職員ID, ch.before, ch.after);
  return publicStaff_(s);
}

/**
 * 職員名簿を整える。運営が手で足した行の空欄を埋め、LINE 未登録の人に登録コードをつける。
 * スプレッドシートのメニューから押す（Apps Script の画面から関数 prepareStaff を実行してもよい）。何度押してもよい。
 * 手で足した行（版が空）だけ 職員ID・版・最新・在籍・役割 を埋める。GAS が書いた行には触らない（登録コードだけつける）。
 */
function prepareStaff() {
  ownerOnly_();
  var lock = LockService.getScriptLock();
  lock.waitLock(30000); // アプリの登録（linkLine）と同時に書かないように
  try { return prepareStaffLocked_(); } finally { lock.releaseLock(); }
}

function prepareStaffLocked_() {
  var sh = sheet_(SHEET.STAFF);
  // 書式なしテキストの列で残った ' を落として読む（cellText）。日付も文字にそろう
  var values = sh.getDataRange().getValues().map(function (r) { return r.map(cellText); });
  var headers = values[0];
  var col = function (name) { var i = headers.indexOf(name); if (i < 0) throw new Error('職員シートに「' + name + '」の列がありません。初期設定（setupSheets）をもう一度実行してください'); return i; };
  var c = { id: col('職員ID'), name: col('氏名'), line: col('LINEユーザーID'), role: col('役割'), active: col('在籍'), ver: col('版'), latest: col('最新'), at: col('更新日時'), code: col('登録コード'), issued: col('登録コード発行日') };
  var blank = function (v) { return v === '' || v === null; };
  var used = {}, maxNo = 0;
  values.slice(1).forEach(function (r) {
    if (r[c.code]) used[String(r[c.code])] = true;
    var m = /^STF-(\d+)$/.exec(String(r[c.id]));
    if (m) maxNo = Math.max(maxNo, Number(m[1]));
  });
  var counts = { 整えた行: 0, 重複を直した職員: 0, 登録コード: 0 };
  var touched = [];
  // 変えたセルだけ書く（行ごと書き戻すと、GAS が文字で書いた値をシートが日付などに変え直すため）
  var put = function (i, k, v) { values[i][c[k]] = v; sh.getRange(i + 1, c[k] + 1).setValue(k === 'at' ? v : asText_(v)); };

  // 1. 手で足した行（版が空）を埋める。同じ職員IDの行がもうあれば、空欄をその人の最新の行から引き継いで版を続ける
  for (var i = 1; i < values.length; i++) {
    var r = values[i];
    if (!String(r[c.name]).trim() || !blank(r[c.ver])) continue;
    if (!r[c.id]) { maxNo += 1; put(i, 'id', 'STF-' + ('000' + maxNo).slice(-4)); }
    var ver = 1, prev = null;
    for (var j = 1; j < values.length; j++) {
      if (j === i || String(values[j][c.id]) !== String(r[c.id]) || blank(values[j][c.ver])) continue;
      if (Number(values[j][c.ver]) + 1 > ver) { ver = Number(values[j][c.ver]) + 1; }
      if (values[j][c.latest] === true) { prev = values[j]; put(j, 'latest', false); }
    }
    if (prev) {
      // LINE の紐づけや所属施設などを消さないよう、空欄は前の版から写す（登録コードは写さない）
      headers.forEach(function (h, k) {
        if (k === c.code || k === c.issued || k === c.ver || k === c.latest || k === c.at || VERSION_COLS.indexOf(h) >= 0) return;
        if (blank(r[k]) && !blank(prev[k])) { values[i][k] = prev[k]; sh.getRange(i + 1, k + 1).setValue(asText_(prev[k])); }
      });
    }
    put(i, 'ver', ver); put(i, 'latest', true); put(i, 'at', now_());
    if (blank(r[c.active])) put(i, 'active', true);
    if (!r[c.role]) put(i, 'role', ROLE.STAFF);
    counts.整えた行 += 1; touched.push(String(r[c.id]));
  }

  // 2. 同じ職員IDで「最新」が2行以上（行をコピーして直した場合など）→ 版がいちばん大きい行（同じなら下の行）だけ残す
  var latestRows = {};
  for (var a = 1; a < values.length; a++) {
    if (values[a][c.latest] !== true || !values[a][c.id]) continue;
    (latestRows[String(values[a][c.id])] = latestRows[String(values[a][c.id])] || []).push(a);
  }
  Object.keys(latestRows).forEach(function (id) {
    var rows = latestRows[id];
    if (rows.length < 2) return;
    rows.sort(function (x, y) { return (Number(values[x][c.ver]) - Number(values[y][c.ver])) || (x - y); });
    var keep = rows[rows.length - 1];
    var maxVer = Math.max.apply(null, rows.map(function (x) { return Number(values[x][c.ver]) || 0; }));
    rows.slice(0, -1).forEach(function (x) { put(x, 'latest', false); });
    if (Number(values[keep][c.ver]) <= maxVer && rows.some(function (x) { return x !== keep && Number(values[x][c.ver]) === Number(values[keep][c.ver]); })) put(keep, 'ver', maxVer + 1);
    counts.重複を直した職員 += 1; touched.push(id);
  });

  // 3. LINE 未登録で在籍中の人に登録コードをつける（期限が切れたコードは新しくする）
  for (var b = 1; b < values.length; b++) {
    var q = values[b];
    if (q[c.latest] === true && q[c.active] === true && !q[c.line] && (!q[c.code] || !linkCodeAlive_(q[c.issued])) && String(q[c.name]).trim()) {
      var code = newLinkCode(used); used[code] = true;
      put(b, 'code', code); put(b, 'issued', now_());
      counts.登録コード += 1; touched.push(String(q[c.id]));
    }
  }
  if (touched.length) audit_('', '名簿整備', SHEET.STAFF, '', null, { 件数: counts, 職員ID: touched });
  var msg = '職員名簿を整えました。空欄を埋めた行: ' + counts.整えた行 + '件、重複を直した職員: ' + counts.重複を直した職員 + '人、新しい登録コード: ' + counts.登録コード + '件';
  try { SpreadsheetApp.getActiveSpreadsheet().toast(msg, 'IPPO管理ナビ', 8); } catch (_) {}
  console.log(msg);
  return counts;
}

/** 登録の全体停止（間違いが多すぎたとき）を解除する。メニューから押す */
function resetLinkLock() {
  CacheService.getScriptCache().remove('linkfail_all');
  try { SpreadsheetApp.getActiveSpreadsheet().toast('登録の停止を解除しました', 'IPPO管理ナビ', 5); } catch (_) {}
}

/** スプレッドシートを開いたときにメニュー「IPPO管理ナビ」を出す（スプレッドシートから作った Apps Script のときだけ） */
function onOpen() {
  // バックアップのコピーを開いたときはメニューを出さない（本番の名簿を書き換えないように）
  try {
    var id = PropertiesService.getScriptProperties().getProperty(PROP.SPREADSHEET_ID);
    var ss = SpreadsheetApp.getActiveSpreadsheet();
    if ((id && ss.getId() !== id) || /^IPPO管理ナビ_バックアップ_/.test(ss.getName())) return;
  } catch (_) {}
  SpreadsheetApp.getUi().createMenu('IPPO管理ナビ')
    .addItem('職員名簿を整える（職員ID・登録コード）', 'prepareStaff')
    .addItem('LINE登録の停止を解除', 'resetLinkLock')
    .addSeparator()
    .addItem('初期設定・シートの追加（何度でも可）', 'setupAll')
    .addToUi();
}

// 文字は先頭に ' を付けて書く（「0101」が数、「1-2」が日付に変わらないように）。数・TRUE/FALSE はそのまま
function asText_(v) { return typeof v === 'string' && v !== '' ? "'" + v : v; }


// ===== portal.js =====
/**
 * 相談AI（社内ポータル、第4段階）。
 * - 規程・組織図・福利厚生: 中身は運営が「ポータル」「規程」「規程本文」「組織」シートに直接書く
 *   規程の本文は「閲覧前のご確認」（氏名と確認チェック）を通ったときだけ返し、操作ログに「閲覧」を残す
 * - 看護マニュアル: 「マニュアル」シート。看護職と運営（承認者・管理者）だけが見られる
 * - 駐車場ナビ: 「駐車場」シート（場所と区画）と「駐車記録」シート（停めた・出庫。版を重ねる）
 * - AI相談: いまは規程とマニュアルを検索して近いところを返すだけ（無料）。文章で答える AI をつなぐときは aiAnswer_ を作る
 */

function enabled_(o, col) { return o[col] === true || String(o[col]).toUpperCase() === 'TRUE'; }
function byOrder_(a, b) { return Number(a.並び順 || 0) - Number(b.並び順 || 0); }
function splitLines_(v) { return String(v || '').split(/\r?\n/).map(function (x) { return x.trim(); }).filter(String); }

/** 看護職向けのページも見られる人か（職種が「マニュアル閲覧職種」、または承認者・管理者） */
function canReadManual_(staff) {
  var jobs = options_()['マニュアル閲覧職種'] || ['看護師', '准看護師'];
  return jobs.indexOf(String(staff.職種 || '')) >= 0 || staff.役割 === ROLE.APPROVER || staff.役割 === ROLE.ADMIN;
}

/** 公開している規程（一覧用。本文は含めない） */
function publicRules_() {
  return readAll_(SHEET.RULES).filter(function (r) { return enabled_(r, '公開') && r.規程ID; }).sort(byOrder_).map(function (r) {
    return { 規程ID: String(r.規程ID), 題: r.題, 対象: r.対象 || '', 施行日: r.施行日 || '', 色: r.色 || '' };
  });
}

/** 社内ポータルの入口: 理念・福利厚生・規程の一覧 */
function portal_(staff) {
  var rows = readAll_(SHEET.PORTAL).filter(function (o) { return enabled_(o, '有効'); }).sort(byOrder_);
  var idea = rows.filter(function (o) { return o.種類 === '理念'; })[0];
  return {
    理念: idea ? { 題: idea.題 || '', 本文: idea.本文 || '', 問い: idea.補足 || '' } : null,
    福利厚生: rows.filter(function (o) { return o.種類 === '福利厚生'; }).map(function (o) {
      return { 題: o.題, 本文: o.本文 || '', 札: splitList_(o.札), 担当: o.担当 || '' };
    }),
    規程: publicRules_()
  };
}

/** 規程の本文。氏名が本人と同じで、確認チェックがあるときだけ返す */
function openRule_(staff, data) {
  var rule = publicRules_().filter(function (r) { return r.規程ID === String(data.規程ID || ''); })[0];
  if (!rule) throw badRequest_('規程が見つかりません');
  var errors = [];
  if (!sameName(data.氏名, staff.氏名)) errors.push('お名前は、職員として登録されている名前（フルネーム）と同じに入れてください');
  if (data.確認 !== true) errors.push('「上記の取り扱いを確認しました」にチェックを入れてください');
  if (errors.length) throw badRequest_('入力を確認してください', errors);
  var at = now_();
  audit_(staff.職員ID, '閲覧', SHEET.RULES, rule.規程ID, null, null);
  var body = readAll_(SHEET.RULE_BODY).filter(function (b) { return String(b.規程ID) === rule.規程ID; })
    .sort(function (a, b) { return Number(a.順番 || 0) - Number(b.順番 || 0); })
    .map(function (b) { return { 見出し: b.見出し || '', 本文: b.本文 || '' }; });
  return Object.assign({}, rule, { 閲覧日時: at, 本文: body });
}

/** 組織図: 職種ごとの上長・相談先と、困ったときの窓口 */
function orgChart_(staff) {
  var rows = readAll_(SHEET.PORTAL).filter(function (o) { return enabled_(o, '有効'); }).sort(byOrder_);
  var head = rows.filter(function (o) { return o.種類 === '組織図'; })[0] || {};
  return {
    題: head.題 || '組織図',
    説明: head.本文 || '',
    職種: readAll_(SHEET.ORG).filter(function (o) { return o.職種 && enabled_(o, '有効'); }).sort(byOrder_).map(function (o) {
      return { 職種: o.職種, 上長: o.上長 || '', 相談先: o.相談先 || '', 説明: o.説明 || '' };
    }),
    困ったとき: helpDesks_(rows)
  };
}

function helpDesks_(rows) {
  return rows.filter(function (o) { return o.種類 === '困ったとき'; }).map(function (o) { return { 内容: o.題, 窓口: o.本文 || '', 連絡方法: o.補足 || '' }; });
}

/** マニュアルのページ。nurse が false なら 対象「看護職」のページを除く。分類の空白は無視する（「いま こんな時」も可） */
function manualGuides_(nurse) {
  return readAll_(SHEET.MANUAL).filter(function (m) {
    return enabled_(m, '公開') && m.ID && (nurse || String(m.対象 || '').trim() !== '看護職');
  }).sort(byOrder_).map(function (m) {
    return { ID: String(m.ID), 題: m.題, 分類: String(m.分類 || '').replace(/[\s　]/g, ''), 対象: m.対象 || '全職員', 場面: m.場面 || '', 説明: m.説明 || '', キーワード: m.キーワード || '',
      要点: splitLines_(m.要点), 本文: m.本文 || '', 読む分: m.読む分 || '', 改定日: m.改定日 || '', 急変順: Number(m.急変順) || 0 };
  });
}

/**
 * 看護マニュアル（全部まとめて返す。件数が少ないので画面で探す）。だれでも開けるが、
 * 対象「看護職」のページは看護職と運営だけに返す。急変のときの連絡先は ポータル の 種類「緊急連絡」（題=名前、本文=電話番号）
 */
function manual_(staff) {
  var nurse = canReadManual_(staff);
  var guides = manualGuides_(nurse);
  var calls = readAll_(SHEET.PORTAL).filter(function (o) { return enabled_(o, '有効') && o.種類 === '緊急連絡'; }).sort(byOrder_)
    // 09012345678 を数として打つとシートが先頭の 0 を消すので、数のときは 0 を戻す
    // （119 や内線のような短い番号は そのまま。#7119 の # も残す）
    .map(function (o) {
      var raw = String(o.本文 || ''), lost0 = typeof o.本文 === 'number' && raw.length >= 9 && raw.length <= 10;
      return { 名前: o.題, 電話: (lost0 ? '0' : '') + raw.replace(/[^0-9+#*]/g, '') };
    })
    .filter(function (c) { return c.電話; });
  var urgent = guides.filter(function (g) { return g.急変順 > 0; }).sort(function (a, b) { return a.急変順 - b.急変順; });
  return {
    急変: { 題: '様子がおかしい・急変', 見る順: urgent.map(function (g) { return g.ID; }) },
    キーワード: options_()['マニュアルキーワード'] || [],
    看護職: nurse,
    連絡先: calls,
    ガイド: guides.map(function (g) { var c = Object.assign({}, g); delete c.急変順; return c; })
  };
}

// ---------- 駐車場 ----------
function parkingLots_() {
  return readAll_(SHEET.PARKING).filter(function (p) { return enabled_(p, '有効') && p.駐車場ID; }).sort(byOrder_).map(function (p) {
    return { 駐車場ID: String(p.駐車場ID), 名前: p.名前, 説明: p.説明 || '', 地図: p.地図URL || '', 写真: p.写真URL || '', 目安: p.目安 || '',
      区画: splitList_(p.区画), 台数: Number(p.台数) || 0 };
  });
}

function parkedNow_() {
  return readLatest_(SHEET.PARKING_LOG).filter(function (r) { return r.状態 === PARKING_STATUS.IN; });
}

function parking_(staff) {
  var parked = parkedNow_();
  return {
    現在: now_(),
    駐車場: parkingLots_().map(function (l) {
      return Object.assign(l, { 駐車中: parked.filter(function (p) { return String(p.駐車場ID) === l.駐車場ID; }).map(function (p) {
        return { 記録ID: p.記録ID, 駐車場ID: String(p.駐車場ID), 区画: String(p.区画), 氏名: p.氏名, 停めた職員ID: p.停めた職員ID, 車: p.車 || '', 停めた: p.停めた, 予定: p.予定 };
      }) });
    })
  };
}

function parkIn_(staff, data) {
  var lot = parkingLots_().filter(function (l) { return l.駐車場ID === String(data.駐車場ID || ''); })[0];
  var used = parkedNow_().filter(function (p) { return lot && String(p.駐車場ID) === lot.駐車場ID; }).map(function (p) { return String(p.区画); });
  var errors = validateParkIn(data, lot, used);
  // 関係事業者の代わりに登録できるのは運営だけ
  if (data.代理 && [ROLE.APPROVER, ROLE.ADMIN].indexOf(staff.役割) < 0) errors.push('関係事業者の登録は運営だけができます');
  if (errors.length) throw badRequest_('入力を確認してください', errors);
  var start = new Date();
  var row = {
    // 区画・車は文字のまま書く（「1-1」が日付、「01」が数に変わらないよう、store.js の textRow_ が先頭に ' を付ける）
    記録ID: makeId('PK'), 駐車場ID: lot.駐車場ID, 区画: String(data.区画), 氏名: data.代理 ? '関係事業者の方' : staff.氏名, 停めた職員ID: staff.職員ID,
    車: String(data.車 || '').trim(), 停めた: now_(),
    予定: Utilities.formatDate(new Date(start.getTime() + Number(data.時間) * 3600000), 'Asia/Tokyo', 'yyyy-MM-dd HH:mm:ss'),
    状態: PARKING_STATUS.IN, 出庫日時: ''
  };
  var ch = appendVersion_(SHEET.PARKING_LOG, '記録ID', row, staff.職員ID);
  audit_(staff.職員ID, '追加', SHEET.PARKING_LOG, row.記録ID, null, ch.after);
  return parking_(staff);
}

/** 出庫。停めた本人か、運営（関係事業者の車や押し忘れのため）が押せる */
function parkOut_(staff, data) {
  var rec = parkedNow_().filter(function (p) { return p.記録ID === data.記録ID; })[0];
  if (!rec) return parking_(staff); // もう出庫済み（2人が同時に押した等）なら、いまの状態を返すだけ
  if (rec.停めた職員ID !== staff.職員ID && [ROLE.APPROVER, ROLE.ADMIN].indexOf(staff.役割) < 0) throw forbidden_('出庫は停めた本人か運営だけができます');
  var row = strip_(rec);
  row.状態 = PARKING_STATUS.OUT; row.出庫日時 = now_();
  // 出庫の版も、区画・車は文字のまま書く（textRow_ が ' を付ける）
  row.区画 = String(rec.区画); row.車 = String(rec.車 || '');
  var ch = appendVersion_(SHEET.PARKING_LOG, '記録ID', row, staff.職員ID);
  audit_(staff.職員ID, '修正', SHEET.PARKING_LOG, rec.記録ID, ch.before, ch.after);
  return parking_(staff);
}

// ---------- AI相談 ----------
function searchableDocs_(staff) {
  var titles = {};
  var docs = [];
  var target = {};
  publicRules_().forEach(function (r) { titles[r.規程ID] = r.題; target[r.規程ID] = r.対象 || ''; });
  readAll_(SHEET.RULE_BODY).forEach(function (b) {
    var id = String(b.規程ID);
    if (titles[id]) docs.push({ 種類: '規程', ID: id, 題: titles[id], 対象: target[id], 見出し: b.見出し || '', 本文: b.本文 || '' });
  });
  manualGuides_(canReadManual_(staff)).forEach(function (g) {
    docs.push({ 種類: 'マニュアル', ID: g.ID, 題: g.題, 見出し: g.分類, キーワード: g.キーワード, 本文: g.要点.join('\n') + '\n' + g.本文 });
  });
  // 困ったときの窓口（組織図のページ）も探す。「ハラスメント」などで窓口が出るように
  helpDesks_(readAll_(SHEET.PORTAL).filter(function (o) { return enabled_(o, '有効'); })).forEach(function (h, i) {
    docs.push({ 種類: '窓口', ID: 'H' + i, 題: h.内容, 見出し: '困ったときは、ここへ', 本文: h.窓口 + (h.連絡方法 ? '（' + h.連絡方法 + '）' : '') });
  });
  return docs;
}

function askAi_(staff, data) {
  var q = String(data.質問 || '').trim();
  if (!q) throw badRequest_('質問を入れてください', ['質問を入れてください']);
  if (q.length > 200) throw badRequest_('質問は200文字までにしてください', ['質問は200文字までにしてください']);
  var hits = searchDocs(q, searchableDocs_(staff), 3).map(function (h) {
    // 規程の本文は閲覧前の確認が必要なので、抜粋は返さない
    return { 種類: h.種類, ID: h.ID, 題: h.題, 見出し: h.見出し, 抜粋: h.種類 === '規程' ? '' : h.抜粋, 対象: h.対象 || '' };
  });
  // 質問の文は残さない（個人の情報が入ることがあるため）。件数だけ記録して、よく使われるかを見る
  audit_(staff.職員ID, '閲覧', 'AI相談', '', null, { 件数: hits.length });
  return {
    質問: q,
    方式: '検索',
    急ぎ: isUrgentQuestion(q), // true なら画面が「まず看護師・オンコール、命に関わるときは119番」を必ず出す
    回答: hits.length ? '関係がありそうなところが ' + hits.length + ' 件ありました。' : '関係がありそうなところが見つかりませんでした。言葉を変えて聞いてみてください。',
    根拠: hits
  };
}

/**
 * 書き方の見本を入れる（任意。Apps Script の画面から手で実行）。各シートが空のときだけ1〜2行ずつ足す。
 * 見本の行は「（見本）」と書いてあるので、自社の文章に書き換えるか、行ごと消して使う
 */
function fillPortalSamples() {
  function fill(name, rows) {
    var sh = sheet_(name);
    if (sh.getLastRow() > 1) return;
    sh.getRange(2, 1, rows.length, HEADERS[name].length).setValues(rows.map(function (r) { return objectToRow(HEADERS[name], r); }));
  }
  fill(SHEET.PORTAL, [
    { 種類: '理念', 題: '理念', 本文: '（見本）ここに会社の理念を書きます', 補足: '（見本）理念にそえる問いかけ', 並び順: 10, 有効: false },
    { 種類: '福利厚生', 題: '（見本）社内紹介制度', 本文: '（見本）制度の説明', 札: '介護職、看護職', 担当: '本部 事務担当', 並び順: 20, 有効: false },
    { 種類: '組織図', 題: 'IPPO の組織', 本文: '自分の職種を探してください。', 並び順: 30, 有効: false },
    { 種類: '困ったとき', 題: 'お給料・勤怠・経費のこと', 本文: '本部 事務担当', 補足: '（見本）内線 000 / LINE で本部に', 並び順: 40, 有効: false },
    { 種類: '緊急連絡', 題: 'オンコール当番', 本文: '（見本）電話番号', 並び順: 50, 有効: false }
  ]);
  fill(SHEET.RULES, [{ 規程ID: 'R01', 題: '就業規則', 対象: '正社員', 施行日: '2026-04-01', 色: '#c0283a', 並び順: 10, 公開: false }]);
  fill(SHEET.RULE_BODY, [{ 規程ID: 'R01', 順番: 1, 見出し: '第1章 総則', 本文: '（見本）第1条（目的）…\n第2条（適用）…' }]);
  fill(SHEET.ORG, [{ 職種: '介護職', 上長: '介護リーダー', 相談先: '介護リーダー → 施設長', 説明: '（見本）', 並び順: 10, 有効: false }]);
  fill(SHEET.MANUAL, [{ ID: 'M01', 題: 'オンコール体制', 分類: '緊急・オンコール', 要点: '（見本）要点1\n（見本）要点2', 本文: '（見本）くわしい説明', 読む分: 1, 改定日: '2026-10-01', 急変順: 1, 対象: '全職員', 並び順: 10, 公開: false }]);
  fill(SHEET.PARKING, [{ 駐車場ID: 'P1', 名前: '第1駐車場', 説明: '（見本）施設の裏', 地図URL: '', 区画: '1番、2番、3番', 目安: '番号つき・3台', 並び順: 10, 有効: false },
    { 駐車場ID: 'P2', 名前: '第2駐車場', 説明: '（見本）番号なしの駐車場は区画を空にして台数を入れる', 目安: '平地・最大3台目安', 区画: '', 台数: 3, 並び順: 20, 有効: false }]);
}


// ===== requests.js =====
/** 経費・勤怠の申請 */

function today_() { return Utilities.formatDate(new Date(), 'Asia/Tokyo', 'yyyy-MM-dd'); }

/**
 * 同じ送信の2回目を見分ける。画面は確認カードを出すときに 送信ID（ランダムな文字）を作って data に入れる。
 * 返事が届かずに「もう一度送信」を押されても、6時間以内なら前の返事をそのまま返して申請を2件にしない
 */
function onceBySubmitId_(staff, input, fn, kind) {
  var sid = String((input && input.送信ID) || '').slice(0, 64);
  if (!sid) return fn();
  var cache = CacheService.getScriptCache();
  var key = 'submit_' + JSON.stringify([kind || (input.項目 ? '勤怠' : '経費'), staff.職員ID, sid]);
  var hit = cache.get(key);
  if (hit) return JSON.parse(hit);
  var res = fn();
  // 書いたあとにキャッシュだけ失敗しても、画面にはエラーを返さない（再送で二重にならないよう、なるべく覚える）
  try { cache.put(key, JSON.stringify(res), 6 * 60 * 60); } catch (_) {}
  return res;
}

function submitExpense_(staff, input) {
  return onceBySubmitId_(staff, input, function () { return submitExpenseOnce_(staff, input); }, '経費');
}

/**
 * 画面から来た欄を「文字（または空）」にそろえる。配列・オブジェクト・長すぎる文字は errors に入れる。
 * 見出し（申請）を書く前に確かめ、明細の書き込みで失敗して「明細の無い申請」が残らないようにする
 */
function textField_(v, max, label, errors) {
  if (v === undefined || v === null) return '';
  if (typeof v !== 'string' && typeof v !== 'number') { errors.push(label + 'の形が正しくありません'); return ''; }
  var t = String(v).trim();
  if (t.length > max) errors.push(label + 'は' + max + '文字までです');
  return t;
}

function submitExpenseOnce_(staff, input) {
  input = input || {};
  var pre = [];
  input = Object.assign({}, input, { 備考: textField_(input.備考, 500, '備考', pre), 施設名: textField_(input.施設名, 100, '施設名', pre),
    対象日: textField_(input.対象日, 10, '対象日', pre), 小口先出: textField_(input.小口先出, 50, '小口先出', pre), 経費区分: textField_(input.経費区分, 50, '経費区分', pre) });
  if (!Array.isArray(input.物品)) pre.push('物品を1つ以上入れてください');
  else input.物品.forEach(function (it, i) {
    if (!it || typeof it !== 'object') { pre.push((i + 1) + '行目の形が正しくありません'); return; }
    textField_(it.物品, 100, (i + 1) + '行目の物品', pre); textField_(it.自由入力, 100, (i + 1) + '行目の物品名', pre);
  });
  if (pre.length) throw badRequest_('入力を確認してください', pre);
  // 施設名は省略できる（今までどおり）。施設が1つだけなら、その施設にする
  if (!input.施設名) input.施設名 = facilities_().length === 1 ? facilities_()[0] : undefined;
  var opts = options_();
  var errors = validateExpense(input, {
    小口先出: opts['小口先出'] || [], 経費区分: opts['経費区分'] || [], 物品: opts['物品'] || [], 施設: facilities_()
  }, today_());
  if (errors.length) throw badRequest_('入力を確認してください', errors);
  var id = makeId('EXP');
  var head = createRequest_(staff, id, REQUEST_TYPE.EXPENSE);
  input.物品.forEach(function (it, i) {
    append_(SHEET.EXPENSE_ITEMS, {
      申請ID: id, 行番号: i + 1, 対象日: input.対象日, 小口先出: input.小口先出, 経費区分: input.経費区分,
      物品: it.物品 === 'フリー入力' || (opts['物品'] || []).indexOf(it.物品) < 0 ? String(it.自由入力 || '').trim() : it.物品,
      個数: Number(it.個数), 金額: Number(it.金額), 備考: input.備考 || '', 施設名: input.施設名 || ''
    });
  });
  audit_(staff.職員ID, '追加', SHEET.REQUESTS, id, null, { 見出し: head, 対象日: input.対象日, 経費区分: input.経費区分, 施設名: input.施設名 || '', 行数: input.物品.length });
  return { 申請ID: id, 状態: head.状態 };
}

function submitAttendance_(staff, input) {
  return onceBySubmitId_(staff, input, function () { return submitAttendanceOnce_(staff, input); }, '勤怠');
}

function submitAttendanceOnce_(staff, input) {
  input = input || {};
  var pre = [];
  input = Object.assign({}, input, {
    項目: textField_(input.項目, 50, '項目', pre), 対象日: textField_(input.対象日, 10, '対象日', pre),
    開始: textField_(input.開始, 5, '開始', pre), 終了: textField_(input.終了, 5, '終了', pre), 打刻時刻: textField_(input.打刻時刻, 5, '打刻時刻', pre),
    備考: textField_(input.備考, 500, '備考', pre), 添付ファイルID: textField_(input.添付ファイルID, 200, '添付', pre), 施設名: textField_(input.施設名, 100, '施設名', pre)
  });
  ['開始', '終了', '打刻時刻'].forEach(function (k) { if (input[k] && !/^\d{2}:\d{2}$/.test(input[k])) pre.push(k + 'の時刻の形が正しくありません'); });
  if (pre.length) throw badRequest_('入力を確認してください', pre);
  // 施設名は省略できる（今までどおり）。施設が1つだけなら、その施設にする
  if (!input.施設名) input.施設名 = facilities_().length === 1 ? facilities_()[0] : undefined;
  var opts = options_();
  var errors = validateAttendance(Object.assign({}, input, { 施設一覧: facilities_() }), opts['勤怠項目'] || ATTENDANCE_KINDS, today_());
  // 添付は uploadAttachment で本人が保存したファイルだけ受け付ける
  if (input && input.添付ファイルID && !isOwnAttachment_(staff, input.添付ファイルID)) errors.push('添付ファイルが見つかりません。もう一度選んでください');
  if (errors.length) throw badRequest_('入力を確認してください', errors);
  var id = makeId('ATT');
  var head = createRequest_(staff, id, REQUEST_TYPE.ATTENDANCE);
  append_(SHEET.ATTENDANCE_ITEMS, {
    申請ID: id, 項目: input.項目, 対象日: input.対象日, 開始: input.開始 || '', 終了: input.終了 || '',
    打刻時刻: input.打刻時刻 || '', 備考: input.備考 || '', 添付ファイルID: input.添付ファイルID || '', 施設名: input.施設名 || ''
  });
  audit_(staff.職員ID, '追加', SHEET.REQUESTS, id, null, { 見出し: head, 項目: input.項目, 対象日: input.対象日, 施設名: input.施設名 || '' });
  return { 申請ID: id, 状態: head.状態 };
}

/** 申請の見出し行を作る（承認ルートが無い種類は、承認者・管理者の誰でも承認できる1段階） */
function createRequest_(staff, id, type) {
  var first = nextStage(readAll_(SHEET.ROUTES), type, 0);
  var head = {
    申請ID: id, 申請種類: type, 申請者職員ID: staff.職員ID, 申請日時: now_(),
    状態: first === null ? STATUS.APPROVED : STATUS.PENDING,
    現在段階: first === null ? '' : first
  };
  appendVersion_(SHEET.REQUESTS, '申請ID', head, staff.職員ID);
  if (head.状態 === STATUS.PENDING) notifyRequested_(type, staff.氏名);
  return head;
}

function myRequests_(staff) {
  var routes = readAll_(SHEET.ROUTES);
  var names = staffNames_();
  var lastComment = {};
  readAll_(SHEET.APPROVALS).forEach(function (a) { if (a.結果 === '差戻し') lastComment[a.申請ID] = a.コメント; });
  var list = readLatest_(SHEET.REQUESTS)
    .filter(function (r) { return r.申請者職員ID === staff.職員ID; })
    .map(function (r) {
      return Object.assign(strip_(r), {
        明細: details_(r),
        コメント: r.状態 === STATUS.RETURNED ? (lastComment[r.申請ID] || '') : '',
        承認者: r.状態 === STATUS.PENDING ? stageApprovers_(routes, r, names) : ''
      });
    })
    .reverse();
  var shown = list.filter(function (r) { return r.申請種類 !== REQUEST_TYPE.EXPENSE && r.申請種類 !== REQUEST_TYPE.ATTENDANCE; }).map(function (r) { return r.申請ID; });
  if (shown.length) audit_(staff.職員ID, '閲覧', SHEET.REQUEST_BODY, '自分の申請', null, { 申請ID: shown });
  return list;
}

/** 本人が承認待ちの申請を取り消す */
function cancelRequest_(staff, requestId) {
  var r = readLatest_(SHEET.REQUESTS).filter(function (x) { return x.申請ID === requestId; })[0];
  if (!r) throw badRequest_('申請が見つかりません');
  if (r.申請者職員ID !== staff.職員ID) throw forbidden_('自分の申請だけ取り消せます');
  if (r.状態 !== STATUS.PENDING) throw badRequest_('承認待ちの申請だけ取り消せます');
  var ch = appendVersion_(SHEET.REQUESTS, '申請ID', Object.assign(strip_(r), { 状態: STATUS.CANCELLED, 現在段階: '' }), staff.職員ID);
  audit_(staff.職員ID, '取消', SHEET.REQUESTS, requestId, ch.before, ch.after);
  return { 申請ID: requestId, 状態: STATUS.CANCELLED };
}

/** 今月の残業合計（承認待ち・承認済みの「残業・前残業」）を 'H:mm' で返す */
function monthlyOvertime_(staff) {
  var ym = Utilities.formatDate(new Date(), 'Asia/Tokyo', 'yyyy-MM');
  var live = {};
  readLatest_(SHEET.REQUESTS).forEach(function (r) {
    if (r.申請者職員ID === staff.職員ID && (r.状態 === STATUS.PENDING || r.状態 === STATUS.APPROVED)) live[r.申請ID] = true;
  });
  var total = 0;
  readAll_(SHEET.ATTENDANCE_ITEMS).forEach(function (d) {
    if (live[d.申請ID] && d.項目 === '残業・前残業' && String(d.対象日).slice(0, 7) === ym) total += minutesBetween(String(d.開始), String(d.終了));
  });
  return formatMinutes(total);
}

/**
 * 管理者が、まちがい・重複の申請を消す（参考アプリの承認待ち一覧の「削除」）。
 * 行は消さず、状態「取消」の版を足して、操作ログに「削除（管理者）」と理由を残す
 */
function deleteRequest_(staff, data) {
  requireRole_(staff, [ROLE.ADMIN]);
  var reason = String((data && data.理由) || '').trim();
  if (!reason) throw badRequest_('削除の理由を書いてください');
  if (reason.length > 500) throw badRequest_('理由は500文字までにしてください');
  var r = readLatest_(SHEET.REQUESTS).filter(function (x) { return x.申請ID === data.申請ID; })[0];
  if (!r) throw badRequest_('申請が見つかりません');
  if (r.状態 !== STATUS.PENDING) throw badRequest_('この申請はもう承認待ちではありません（承認待ちの申請だけ削除できます）');
  var ch = appendVersion_(SHEET.REQUESTS, '申請ID', Object.assign(strip_(r), { 状態: STATUS.CANCELLED, 現在段階: '' }), staff.職員ID);
  audit_(staff.職員ID, '削除（管理者）', SHEET.REQUESTS, r.申請ID, ch.before, Object.assign({}, ch.after, { 理由: reason }));
  return { 申請ID: r.申請ID, 状態: STATUS.CANCELLED };
}

/**
 * 勤怠の添付（遅延証明書など）を保存する。data: {ファイル: 'data:image/jpeg;base64,...', ファイル名?}
 * 画像（JPEG・PNG）と PDF、2MB まで。保存先はスプレッドシートと同じ場所の「勤怠添付」フォルダ（運営に閲覧共有される）。
 * ファイルの説明欄に職員IDを入れ、申請のときに本人のファイルか確かめる
 */
var ATTACH_TYPES_ = ['image/jpeg', 'image/png', 'application/pdf'];
var ATTACH_MAX_BYTES_ = 2 * 1024 * 1024;
function uploadAttachment_(staff, data) {
  var m = /^data:([\w\/+.-]+);base64,([A-Za-z0-9+\/=]+)$/.exec(String((data && data.ファイル) || ''));
  if (!m) throw badRequest_('ファイルを読み込めませんでした');
  if (ATTACH_TYPES_.indexOf(m[1]) < 0) throw badRequest_('添付できるのは写真（JPEG・PNG）と PDF です');
  var bytes = Utilities.base64Decode(m[2]);
  if (bytes.length > ATTACH_MAX_BYTES_) throw badRequest_('ファイルが大きすぎます（2MBまで）');
  // 中身の先頭で種類を確かめる（JPEG: FF D8 / PNG: 89 50 4E 47 / PDF: 25 50 44 46）
  var head = [0, 1, 2, 3].map(function (i) { return (bytes[i] + 256) % 256; });
  var okHead = { 'image/jpeg': [0xFF, 0xD8], 'image/png': [0x89, 0x50, 0x4E, 0x47], 'application/pdf': [0x25, 0x50, 0x44, 0x46] }[m[1]];
  if (!okHead.every(function (b, i) { return head[i] === b; })) throw badRequest_('ファイルの中身が写真や PDF ではありません');
  // 1人1日20件まで
  var cache = CacheService.getScriptCache();
  var ckey = 'attach_' + staff.職員ID + '_' + Utilities.formatDate(new Date(), 'Asia/Tokyo', 'yyyyMMdd');
  var n = Number(cache.get(ckey) || 0);
  if (n >= 20) throw badRequest_('今日はこれ以上添付できません。運営に相談してください');
  cache.put(ckey, String(n + 1), 21600); // キャッシュは6時間が上限。キーに日付が入るので1日の上限として効く
  var ext = { 'image/jpeg': 'jpg', 'image/png': 'png', 'application/pdf': 'pdf' }[m[1]];
  var name = staff.職員ID + '_' + Utilities.formatDate(new Date(), 'Asia/Tokyo', 'yyyyMMdd_HHmmss') + '.' + ext;
  var file = attachFolder_().createFile(Utilities.newBlob(bytes, m[1], name)).setDescription(staff.職員ID);
  audit_(staff.職員ID, '添付', '勤怠添付', file.getId(), null, { ファイル名: name, 大きさ: bytes.length });
  return { 添付ファイルID: file.getId() };
}

function attachFolder_() {
  var props = PropertiesService.getScriptProperties();
  var id = props.getProperty(PROP.ATTACH_FOLDER_ID);
  if (id) return DriveApp.getFolderById(id);
  var parents = DriveApp.getFileById(prop_(PROP.SPREADSHEET_ID)).getParents();
  var parent = parents.hasNext() ? parents.next() : DriveApp.getRootFolder();
  var found = parent.getFoldersByName('勤怠添付');
  var folder = found.hasNext() ? found.next() : parent.createFolder('勤怠添付');
  props.setProperty(PROP.ATTACH_FOLDER_ID, folder.getId());
  return folder;
}

function isOwnAttachment_(staff, fileId) {
  try {
    var f = DriveApp.getFileById(String(fileId));
    if (f.getDescription() !== staff.職員ID) return false;
    var folderId = PropertiesService.getScriptProperties().getProperty(PROP.ATTACH_FOLDER_ID);
    var ps = f.getParents();
    while (ps.hasNext()) if (ps.next().getId() === folderId) return true;
    return false;
  } catch (_) { return false; }
}

/**
 * 勤怠の添付（遅延証明書など）を見る。data: {申請ID}。見られるのは申請した本人と、承認者・管理者だけ。
 * 返事: {添付: 'data:...;base64,...' | null, 種類}
 */
function viewAttachment_(staff, data) {
  var id = String((data && data.申請ID) || '');
  var r = readLatest_(SHEET.REQUESTS).filter(function (x) { return x.申請ID === id; })[0];
  if (!r) throw badRequest_('申請が見つかりません');
  if (r.申請者職員ID !== staff.職員ID && [ROLE.APPROVER, ROLE.ADMIN].indexOf(staff.役割) < 0) { audit_(staff.職員ID, '権限なし', '勤怠添付', id, null, null); throw forbidden_('この添付は見られません'); }
  var d = readAll_(SHEET.ATTENDANCE_ITEMS).filter(function (x) { return x.申請ID === id && x.添付ファイルID; })[0];
  if (!d) return { 申請ID: id, 添付: null, 種類: '' };
  // 申請した本人が勤怠添付フォルダに保存したファイルだけ返す（シートに手で別のIDが入っても、ほかのファイルを読まない）
  if (!isOwnAttachment_({ 職員ID: r.申請者職員ID }, d.添付ファイルID)) return { 申請ID: id, 添付: null, 種類: '' };
  var blob = DriveApp.getFileById(String(d.添付ファイルID)).getBlob();
  audit_(staff.職員ID, '閲覧', '勤怠添付', id, null, null);
  return { 申請ID: id, 添付: 'data:' + blob.getContentType() + ';base64,' + Utilities.base64Encode(blob.getBytes()), 種類: blob.getContentType() };
}


// ===== setup.js =====
/**
 * 初期設定。Apps Script の画面から1回だけ手で実行する。
 * 1. スクリプトプロパティを設定（docs/handoff.md 参照）
 * 2. setupAll を実行（setupSheets と installTriggers をまとめて行う）
 */
function setupAll() {
  // 日付の計算はスクリプトのタイムゾーンで決まる。appsscript.json を貼り忘れると日付が1日ずれるので止める
  if (Session.getScriptTimeZone() !== 'Asia/Tokyo') {
    throw new Error('タイムゾーンが日本になっていません。手順書のとおり appsscript.json の中身を貼り付けて保存してから、もう一度実行してください');
  }
  ownerOnly_();
  fillDefaultProps_();
  setupSheets();
  installTriggers();
}

function setupSheets() {
  var book = book_();
  var me = Session.getEffectiveUser();
  // 日時は日本時間の文字で書くので、シートのタイムゾーンも日本にそろえる（ほかの国の設定だと駐車の予定などがずれる）
  if (book.getSpreadsheetTimeZone() !== 'Asia/Tokyo') book.setSpreadsheetTimeZone('Asia/Tokyo');
  Object.keys(HEADERS).forEach(function (name) {
    var sh = book.getSheetByName(name) || book.insertSheet(name);
    if (sh.getLastRow() === 0) {
      sh.getRange(1, 1, 1, HEADERS[name].length).setValues([HEADERS[name]]).setFontWeight('bold');
      sh.setFrozenRows(1);
    } else {
      // 後から足した列（例: 職員の 可能勤務・所属施設）を右端に足す。既存の列は動かさない
      var have = sh.getRange(1, 1, 1, sh.getLastColumn()).getValues()[0];
      var missing = HEADERS[name].filter(function (h) { return have.indexOf(h) < 0; });
      if (missing.length) sh.getRange(1, have.length + 1, 1, missing.length).setValues([missing]).setFontWeight('bold');
    }
    // 規程・マニュアルなどの中身のシートは、運営が直接書くので保護しない（だれに編集を許すかは持ち主が決める）
    // 前の版で保護していた場合は、このアプリが付けた保護だけ外す
    if (CONTENT_SHEETS.indexOf(name) >= 0) {
      sh.getProtections(SpreadsheetApp.ProtectionType.SHEET).forEach(function (pr) {
        if (pr.getDescription() === 'IPPO管理ナビ: GAS のみ編集可') pr.remove();
      });
      return;
    }
    var p = sh.protect().setDescription('IPPO管理ナビ: GAS のみ編集可');
    // 持ち主だけを編集者として確定する（編集者を一度も決めないと、保護がスプレッドシートの共有設定のままになるため）
    p.addEditor(me);
    p.removeEditors(p.getEditors().filter(function (u) { return u.getEmail() !== me.getEmail(); }));
    if (p.canDomainEdit()) p.setDomainEdit(false);
  });
  // 選択肢の初期値。まだ1行も無い「種類」だけ足す（運営が編集した種類には触らない。何度実行してもよい）
  var opts = sheet_(SHEET.OPTIONS);
  var haveKinds = {};
  readAll_(SHEET.OPTIONS).forEach(function (o) { haveKinds[o.種類] = true; });
  var rows = [];
  SEED_OPTIONS.forEach(function (g) {
    if (haveKinds[g[0]]) return;
    g[1].forEach(function (v, i) { rows.push([g[0], v, (i + 1) * 10, true]); });
  });
  if (rows.length) opts.getRange(opts.getLastRow() + 1, 1, rows.length, 4).setValues(rows);
  var blank = book.getSheetByName('シート1');
  if (blank && book.getSheets().length > 1) book.deleteSheet(blank);
}

function installTriggers() {
  ScriptApp.getProjectTriggers().forEach(function (t) {
    if (t.getHandlerFunction() === 'nightlyBackup') ScriptApp.deleteTrigger(t);
  });
  ScriptApp.newTrigger('nightlyBackup').timeBased().atHour(2).everyDays(1).inTimezone('Asia/Tokyo').create();
}

/**
 * スプレッドシートから作った Apps Script で setupAll を実行したとき、手で入れなくてよいスクリプトプロパティを自動で入れる。
 * SPREADSHEET_ID: このスプレッドシート。BACKUP_FOLDER_ID: スプレッドシートと同じフォルダに「バックアップ」フォルダを作る。
 * すでに入っている値は変えない。
 */
function fillDefaultProps_() {
  var props = PropertiesService.getScriptProperties();
  if (!props.getProperty(PROP.SPREADSHEET_ID)) {
    var active = SpreadsheetApp.getActiveSpreadsheet();
    if (!active) throw new Error('スクリプトプロパティ SPREADSHEET_ID が未設定です（スプレッドシートの「拡張機能 → Apps Script」から作った場合は自動で入ります）');
    props.setProperty(PROP.SPREADSHEET_ID, active.getId());
  }
  if (!props.getProperty(PROP.BACKUP_FOLDER_ID)) {
    var file = DriveApp.getFileById(props.getProperty(PROP.SPREADSHEET_ID));
    var parents = file.getParents();
    var parent = parents.hasNext() ? parents.next() : DriveApp.getRootFolder();
    var found = parent.getFoldersByName('バックアップ');
    var folder = found.hasNext() ? found.next() : parent.createFolder('バックアップ');
    props.setProperty(PROP.BACKUP_FOLDER_ID, folder.getId());
  }
  var lineId = props.getProperty(PROP.LINE_LOGIN_CHANNEL_ID);
  console.log('スプレッドシート: ' + props.getProperty(PROP.SPREADSHEET_ID) + ' / バックアップ: ' + props.getProperty(PROP.BACKUP_FOLDER_ID) +
    (lineId ? '' : ' / ※ LINE_LOGIN_CHANNEL_ID がまだです（手順書の LINE の設定を見てください）'));
}

/**
 * メニューや初期設定は、本番のスプレッドシートの持ち主だけが実行できる。
 * - 共有された運営が押すと、その人の名前で夜間バックアップが増えたり、保護に当たって途中で止まったりする
 * - バックアップのコピー（スクリプトも一緒にコピーされる）から押すと、本番の名簿を書き換えるおそれがある
 */
function ownerOnly_() {
  var active = SpreadsheetApp.getActiveSpreadsheet();
  var id = PropertiesService.getScriptProperties().getProperty(PROP.SPREADSHEET_ID);
  // スクリプトプロパティがコピーされない場合もあるので、ファイル名でも見分ける（backup.js の名前）
  if (active && ((id && active.getId() !== id) || /^IPPO管理ナビ_バックアップ_/.test(active.getName()))) {
    throw new Error('これはバックアップのコピーです。ここではメニューを使わず、本番のスプレッドシートで実行してください');
  }
  var fileId = id || (active && active.getId());
  if (!fileId) return;
  var owner = DriveApp.getFileById(fileId).getOwner();
  if (owner && owner.getEmail() !== Session.getEffectiveUser().getEmail()) {
    throw new Error('この操作はスプレッドシートの持ち主だけができます');
  }
}


// ===== shifts.js =====
/**
 * シフト（第2段階）。
 * - 職員: 翌月などの希望を出す（出勤可 / 出勤不可 / 休み希望 ＋ 日ごとのメモ）、その日の他の人の休みを見る、確定したシフトを見る
 * - 承認者・管理者: 全員の希望を見ながらシフトを作り（下書き）、月ごとに「確定」する
 * 職員に見えるシフトは「確定」した月だけ。確定後に直した分は、そのまま職員に見える。
 * LINE への確定通知は送らない方針（2026-11-28 決定）。職員は「シフト確認」で見る。確定したら Discord に知らせる（2026-12-20、discord.js）。
 */

function wishId_(staffId, date) { return staffId + '_' + date; }

/** 在籍中の職員（職員ID → 行） */
function activeStaff_() {
  var out = {};
  readLatest_(SHEET.STAFF).forEach(function (s) { if (s.在籍 === true) out[s.職員ID] = s; });
  return out;
}

function splitList_(v) {
  return String(v || '').split(/[、,，]/).map(function (x) { return x.trim(); }).filter(String);
}

var FACILITIES_CACHE_ = null; // 1回の実行の中だけ使い回す
function facilities_() {
  if (FACILITIES_CACHE_) return FACILITIES_CACHE_;
  var f = options_()['施設'];
  // 選択肢の「施設」が空なら、いまの施設（モア一津屋）だけとみなす（経費・勤怠・シフトで同じ決まり）
  return (FACILITIES_CACHE_ = f && f.length ? f : ['モア一津屋']);
}

/** その月の最新の希望（職員ID → 対象日 → 行）。空の希望（未設定に戻した）は除く */
function monthWishes_(ym) {
  var out = {};
  readLatest_(SHEET.SHIFT_WISHES).forEach(function (w) {
    if (String(w.対象日).slice(0, 7) !== ym || (!w.希望 && !w.メモ)) return;
    (out[w.職員ID] = out[w.職員ID] || {})[w.対象日] = { 希望: w.希望 || '', メモ: w.メモ || '' };
  });
  return out;
}

/** その月の最新のシフト（職員ID → 対象日 → {施設名, 勤務}）。勤務が空（消した）は除く */
function monthShifts_(ym) {
  var out = {};
  readLatest_(SHEET.SHIFTS).forEach(function (s) {
    if (String(s.対象日).slice(0, 7) !== ym || !s.勤務) return;
    (out[s.職員ID] = out[s.職員ID] || {})[s.対象日] = { 施設名: s.施設名 || '', 勤務: s.勤務 };
  });
  return out;
}

function monthState_(ym) {
  var m = readLatest_(SHEET.SHIFT_MONTHS).filter(function (x) { return x.月ID === 'M' + ym; })[0];
  return m ? { 状態: m.状態, 確定日時: m.確定日時 || '' } : { 状態: SHIFT_MONTH.DRAFT, 確定日時: '' };
}

function requireYm_(ym) {
  if (!isYm(ym)) throw badRequest_('年月は yyyy-MM で送ってください');
  return ym;
}

/** シフト提出の画面: 本人の情報と、その月にもう出した希望 */
function shiftForm_(staff, data) {
  var ym = requireYm_(data.年月);
  var mine = monthWishes_(ym)[staff.職員ID] || {};
  return {
    職員: { 氏名: staff.氏名, 職種: staff.職種 || '', 雇用形態: staff.雇用形態 || '', 可能勤務: staff.可能勤務 || '', 資格: staff.資格 || '' },
    年月: ym,
    状態: monthState_(ym),
    // 確定した月と過ぎた月は希望を出せない（画面は入力を止めて「確定済みのため変更は管理者へ」と出す）
    提出可: canWish_(ym),
    希望: Object.keys(mine).sort().map(function (d) { return { 対象日: d, 希望: mine[d].希望, メモ: mine[d].メモ }; })
  };
}

/** その月に希望を出せるか（今月以降で、まだ確定していない） */
function canWish_(ym) {
  var thisYm = Utilities.formatDate(new Date(), 'Asia/Tokyo', 'yyyy-MM');
  return ym >= thisYm && monthState_(ym).状態 !== SHIFT_MONTH.FIXED;
}

/** 希望を出す。送られた日だけを書き換える（送られなかった日はそのまま） */
function submitShiftWishes_(staff, data) {
  var errors = validateShiftWishes(data, SHIFT_WISH);
  if (errors.length) throw badRequest_('入力を確認してください', errors);
  if (!canWish_(data.年月)) throw badRequest_(data.年月 + ' はシフトが確定済みか、過ぎた月のため希望を出せません。変更は運営に伝えてください');
  var today = Utilities.formatDate(new Date(), 'Asia/Tokyo', 'yyyy-MM-dd');
  var past = data.日.filter(function (d) { return d.対象日 < today; });
  if (past.length) throw badRequest_('入力を確認してください', [past[0].対象日 + ' はもう過ぎた日です']);
  var rows = data.日.map(function (d) {
    return { 希望ID: wishId_(staff.職員ID, d.対象日), 職員ID: staff.職員ID, 対象日: d.対象日, 希望: d.希望 || '', メモ: String(d.メモ || '').trim() };
  });
  appendVersions_(SHEET.SHIFT_WISHES, '希望ID', rows, staff.職員ID);
  audit_(staff.職員ID, '追加', SHEET.SHIFT_WISHES, staff.職員ID + '_' + data.年月, null, { 日数: rows.length });
  return { 年月: data.年月, 件数: rows.length };
}

/**
 * その日の、自分以外の休み（参考アプリの「この日の自分以外の休み申請を見る」）。
 * 希望の 出勤不可・休み希望 と、確定シフトの 公休・明け を出す。施設ごとに絞り込めるよう 施設名 をつける
 */
function dayOffs_(staff, data) {
  var date = data.対象日;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date || '')) throw badRequest_('対象日を選んでください');
  var ym = date.slice(0, 7);
  var people = activeStaff_();
  var wishes = monthWishes_(ym);
  var fixed = monthState_(ym).状態 === SHIFT_MONTH.FIXED;
  var shifts = fixed ? monthShifts_(ym) : {};
  var defaultFacility = facilities_()[0];
  var list = [];
  Object.keys(people).forEach(function (id) {
    if (id === staff.職員ID) return;
    var w = (wishes[id] || {})[date];
    var s = (shifts[id] || {})[date];
    // 確定した月で勤務が入っている日は、勤務を優先する（公休・明けのときだけ休みに数える。日勤なら希望が休みでも載せない）
    // 勤務が無い日は希望の 出勤不可・休み希望。明けは別に印もつける（参考アプリの「明け」マーク）
    var wishOff = w && (w.希望 === '出勤不可' || w.希望 === '休み希望') ? w.希望 : '';
    var off = s ? (s.勤務 === '公休' || s.勤務 === '明け' ? s.勤務 : '') : wishOff;
    if (!off) return;
    list.push({
      氏名: people[id].氏名,
      施設名: (s && s.施設名) || splitList_(people[id].所属施設)[0] || defaultFacility,
      休み: off,
      明け: !!(s && s.勤務 === '明け')
    });
  });
  return { 対象日: date, 施設: facilities_(), 一覧: list };
}

/** シフト確認: 本人の1か月分（確定した月だけシフトを出す） */
function myShifts_(staff, data) {
  var ym = requireYm_(data.年月);
  var st = monthState_(ym);
  var shifts = st.状態 === SHIFT_MONTH.FIXED ? (monthShifts_(ym)[staff.職員ID] || {}) : {};
  var wishes = monthWishes_(ym)[staff.職員ID] || {};
  return {
    職員番号: staff.職員ID,
    所属: splitList_(staff.所属施設).length ? splitList_(staff.所属施設) : [facilities_()[0]],
    年月: ym,
    確定: st.状態 === SHIFT_MONTH.FIXED,
    日: monthDates(ym).map(function (d) { return Object.assign({ 対象日: d }, shiftDayLabel(shifts[d], wishes[d])); })
  };
}

/** シフト作成の画面: 全員の希望と、いまのシフト（下書きを含む） */
function shiftBoard_(staff, data) {
  requireRole_(staff, [ROLE.APPROVER, ROLE.ADMIN]);
  var ym = requireYm_(data.年月);
  var people = activeStaff_();
  var wishes = monthWishes_(ym);
  var shifts = monthShifts_(ym);
  var ids = Object.keys(people).sort();
  return {
    年月: ym,
    状態: monthState_(ym),
    勤務区分: options_()['勤務区分'] || [],
    施設: facilities_(),
    職員: ids.map(function (id) {
      var p = people[id];
      return { 職員ID: id, 氏名: p.氏名, 職種: p.職種 || '', 雇用形態: p.雇用形態 || '', 可能勤務: p.可能勤務 || '',
        所属施設: staffFacilities_(p), 希望: wishes[id] || {}, シフト: shifts[id] || {} };
    })
  };
}

/** シフトを保存する（下書き）。送られたマスだけ書き換える。確定済みの月なら、そのまま職員に見える */
function saveShifts_(staff, data) {
  requireRole_(staff, [ROLE.APPROVER, ROLE.ADMIN]);
  var people = activeStaff_();
  var errors = validateShiftAssignments(data, options_()['勤務区分'] || [], Object.keys(people));
  if (errors.length) throw badRequest_('入力を確認してください', errors);
  var all = facilities_();
  var bad = (data.割当 || []).filter(function (a) { return a.施設名 && all.indexOf(a.施設名) < 0; });
  if (bad.length) throw badRequest_('入力を確認してください', ['施設名「' + bad[0].施設名 + '」は選択肢にありません']);
  // 施設名を送らなければ、その職員の所属施設（複数なら1つ目）
  var rows = (data.割当 || []).map(function (a) {
    return { シフトID: wishId_(a.職員ID, a.対象日), 職員ID: a.職員ID, 対象日: a.対象日, 施設名: a.施設名 || staffFacilities_(people[a.職員ID])[0], 勤務: a.勤務 || '' };
  });
  appendVersions_(SHEET.SHIFTS, 'シフトID', rows, staff.職員ID);
  audit_(staff.職員ID, '修正', SHEET.SHIFTS, data.年月, null, { 件数: rows.length });
  return { 年月: data.年月, 件数: rows.length, 状態: monthState_(data.年月) };
}

/** 月のシフトを確定する（職員の「シフト確認」に出るようになる） */
function fixShifts_(staff, data) {
  requireRole_(staff, [ROLE.APPROVER, ROLE.ADMIN]);
  var ym = requireYm_(data.年月);
  // 1マスも入っていない月は確定しない（全員「勤務未設定」で公開されてしまうため）
  var people = activeStaff_();
  var shifts = monthShifts_(ym);
  if (!Object.keys(shifts).filter(function (id) { return people[id]; }).length) throw badRequest_(ym + ' はシフトが1つも入っていないので確定できません');
  var row = { 月ID: 'M' + ym, 年月: ym, 状態: SHIFT_MONTH.FIXED, 確定日時: now_(), 確定者: staff.職員ID };
  var ch = appendVersion_(SHEET.SHIFT_MONTHS, '月ID', row, staff.職員ID);
  audit_(staff.職員ID, '確定', SHEET.SHIFT_MONTHS, ym, ch.before, ch.after);
  notifyShiftFixed_(ym, staff.氏名);
  return { 年月: ym, 状態: { 状態: row.状態, 確定日時: row.確定日時 } };
}

/** 確定を取り消す（作成中に戻す）。職員の「シフト確認」からその月の勤務が消える */
function unfixShifts_(staff, data) {
  requireRole_(staff, [ROLE.APPROVER, ROLE.ADMIN]);
  var ym = requireYm_(data.年月);
  if (monthState_(ym).状態 !== SHIFT_MONTH.FIXED) throw badRequest_(ym + ' はまだ確定していません');
  var row = { 月ID: 'M' + ym, 年月: ym, 状態: SHIFT_MONTH.DRAFT, 確定日時: '', 確定者: '' };
  var ch = appendVersion_(SHEET.SHIFT_MONTHS, '月ID', row, staff.職員ID);
  audit_(staff.職員ID, '確定取消', SHEET.SHIFT_MONTHS, ym, ch.before, ch.after);
  return { 年月: ym, 状態: { 状態: row.状態, 確定日時: '' } };
}

/** 職員の所属施設の一覧。空なら選択肢「施設」の1つ目 */
function staffFacilities_(p) {
  var list = splitList_(p && p.所属施設);
  return list.length ? list : [facilities_()[0]];
}


// ===== store.js =====
/** スプレッドシートの読み書き。上書きはせず、追記だけで版を重ねる。 */

var BOOK_ = null; // 1回の実行の中では同じブックを使い回す（openById は遅い）
function book_() {
  return BOOK_ || (BOOK_ = SpreadsheetApp.openById(prop_(PROP.SPREADSHEET_ID)));
}

function sheet_(name) {
  var sh = book_().getSheetByName(name);
  if (!sh) throw new Error('シート「' + name + '」がありません。setupSheets を実行してください');
  return sh;
}

/** シートの全行をオブジェクトの配列で返す（行番号つき） */
function readAll_(name) {
  var sh = sheet_(name);
  var values = sh.getDataRange().getValues();
  var headers = values.shift();
  return values.map(function (row, i) {
    var o = rowToObject(headers, row.map(cellText));
    o._row = i + 2;
    return o;
  });
}

/** 版つきシートの「最新」の行だけ */
function readLatest_(name) {
  var rows = readAll_(name).filter(function (o) { return o.最新 === true; });
  // 書き込みの途中（新しい版を足してから前の版の「最新」を外すまで）に読むと、同じIDの「最新」が2つ見える。
  // 版がちがえば大きいほうだけ残す。版が同じ（手で行を写したなど）ときは両方残し、職員なら auth.js が 403 で知らせる
  var idCol = HEADERS[name][0], top = Object.create(null);
  rows.forEach(function (o) {
    var k = String(o[idCol]), v = Number(o.版);
    if (isNaN(v)) return; // 版が数でない行（手で入れた等）は比べずに残す
    if (!(k in top) || v > top[k]) top[k] = v;
  });
  return rows.filter(function (o) { var v = Number(o.版); return isNaN(v) || !(String(o[idCol]) in top) || v === top[String(o[idCol])]; });
}

function append_(name, obj) {
  sheet_(name).appendRow(textRow_(name, objectToRow(HEADERS[name], obj, true)));
}

/**
 * GAS が書く文字は、そのまま残す（先頭に ' を付けて書く）。
 * 付けないと、シートが 部屋番号 "0101" → 101、電話番号・保険番号の先頭の0を消す、メモ "12/24" → 日付、"=..." → 式 のように勝手に変えてしまう。
 * ' はシート上では見えず、読むときも付かない。数・TRUE/FALSE と、版・最新・更新日時などの共通列は今までどおり。
 * 以前は利用者・記録のシートだけだったが、シフトのメモ・年月や経費の備考も崩れるので、全シートに広げた（2026-11-28）
 */
function textRow_(name, row) {
  var headers = HEADERS[name];
  return row.map(function (v, i) {
    return typeof v === 'string' && v !== '' && VERSION_COLS.indexOf(headers[i]) < 0 ? "'" + v : v;
  });
}

/**
 * 版つきシートに新しい版を追加する。前の版の「最新」だけ FALSE にする（中身は変えない）。
 * idCol: ID の列名。actorId: 操作した職員ID
 */
function appendVersion_(name, idCol, obj, actorId) {
  var sh = sheet_(name);
  var headers = HEADERS[name];
  var latestCol = headers.indexOf('最新') + 1;
  var prev = readLatest_(name).filter(function (o) { return String(o[idCol]) === String(obj[idCol]); })[0];
  var row = Object.assign({}, obj, {
    版: prev ? Number(prev.版) + 1 : 1,
    最新: true,
    更新日時: now_(),
    更新者: actorId || ''
  });
  delete row._row;
  sh.appendRow(textRow_(name, objectToRow(headers, row, true)));
  // 新しい版を足してから前の版の「最新」を外す（ロックなしで読む操作が、その間に行を見失わないように）
  if (prev) sh.getRange(prev._row, latestCol).setValue(false);
  return { before: prev ? strip_(prev) : null, after: strip_(row) };
}

/**
 * appendVersion_ の複数行版。シフトのように1回で何十行も書くとき用（読み込みと書き込みを1回ずつにまとめる）。
 * objs: 同じ idCol を持つ行の配列。戻り値: 書いた行の数
 */
function appendVersions_(name, idCol, objs, actorId) {
  if (!objs.length) return 0;
  var sh = sheet_(name);
  var headers = HEADERS[name];
  var latestCol = headers.indexOf('最新') + 1;
  var prevById = {};
  readLatest_(name).forEach(function (o) { prevById[String(o[idCol])] = o; });
  var stamp = now_(), old = [];
  var rows = objs.map(function (obj) {
    var prev = prevById[String(obj[idCol])];
    if (prev) old.push(prev._row);
    return textRow_(name, objectToRow(headers, Object.assign({}, obj, { 版: prev ? Number(prev.版) + 1 : 1, 最新: true, 更新日時: stamp, 更新者: actorId || '' }), true));
  });
  sh.getRange(sh.getLastRow() + 1, 1, rows.length, headers.length).setValues(rows);
  old.forEach(function (r) { sh.getRange(r, latestCol).setValue(false); });
  return rows.length;
}

function strip_(o) {
  var c = Object.assign({}, o);
  delete c._row;
  return c;
}

function now_() {
  return Utilities.formatDate(new Date(), 'Asia/Tokyo', 'yyyy-MM-dd HH:mm:ss');
}

/** 選択肢シートを {種類: [値...]} にまとめる */
function options_() {
  var out = {};
  readAll_(SHEET.OPTIONS)
    .filter(function (o) { return o.有効 === true; })
    .sort(function (a, b) { return Number(a.並び順) - Number(b.並び順); })
    .forEach(function (o) { (out[o.種類] = out[o.種類] || []).push(String(o.値)); });
  return out;
}


// ===== util.js =====
/** GAS に依存しない小さな関数。node のテストからも読み込む。 */

var ID_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

function makeId(prefix, date, rand) {
  rand = rand || Math.random;
  var d = date || new Date();
  var ymd = d.getFullYear() + pad2(d.getMonth() + 1) + pad2(d.getDate());
  var s = '';
  for (var i = 0; i < 6; i++) s += ID_CHARS.charAt(Math.floor(rand() * ID_CHARS.length));
  return prefix + '-' + ymd + '-' + s;
}

function pad2(n) { return (n < 10 ? '0' : '') + n; }

/** 見出しと値の配列から、見出し名をキーにしたオブジェクトを作る */
function rowToObject(headers, row) {
  var o = {};
  for (var i = 0; i < headers.length; i++) o[headers[i]] = row[i];
  return o;
}

/**
 * plain=true のときは safeCell を通さない（store.js の textRow_ が全部の文字に ' を付けるので、二重に付けないため）
 */
function objectToRow(headers, obj, plain) {
  return headers.map(function (h) { return obj[h] === undefined ? '' : plain ? obj[h] : safeCell(obj[h]); });
}

/**
 * 入力された文字が「=」「+」「@」や「-文字」で始まると、シートが数式として動かしてしまう
 * （例: 車の目印に =IMPORTXML(...) と入れられると、外へデータを送れる）。先頭に ' を付けて、ただの文字として書く
 */
function safeCell(v) {
  // 「-5」「-1.5」のようなただの数だけはそのまま。「-1+IMPORTXML(...)」は数式になるので文字にする
  return typeof v === 'string' && /^[=+@\-]/.test(v) && !/^-\d+(\.\d+)?$/.test(v) ? "'" + v : v;
}

/**
 * シートのセルの値を文字にそろえる。スプレッドシートは '2026-12-16' や '18:00' を勝手に日付・時刻に変えるので、
 * 読むときに 'yyyy-MM-dd' / 'HH:mm' / 'yyyy-MM-dd HH:mm:ss' に戻す（スクリプトのタイムゾーンは Asia/Tokyo）。
 * 日付以外（文字・数・TRUE/FALSE）はそのまま返す
 */
function cellText(v) {
  // 書式なしテキストのセルでは、GAS が付けた先頭の ' が文字として残ることがあるので落とす
  if (typeof v === 'string') return v.charAt(0) === "'" ? v.slice(1) : v;
  if (!(v instanceof Date)) return v;
  var ymd = v.getFullYear() + '-' + pad2(v.getMonth() + 1) + '-' + pad2(v.getDate());
  var hm = pad2(v.getHours()) + ':' + pad2(v.getMinutes());
  if (v.getFullYear() < 1900) return hm; // 時刻だけのセルは 1899-12-30 の日付になっている
  if (!v.getHours() && !v.getMinutes() && !v.getSeconds()) return ymd;
  return ymd + ' ' + hm + ':' + pad2(v.getSeconds());
}

/** 'yyyy-MM' の月の日付 'yyyy-MM-dd' をすべて返す */
function monthDates(ym) {
  if (!isYm(ym)) return [];
  var y = Number(ym.slice(0, 4)), m = Number(ym.slice(5, 7));
  var n = new Date(y, m, 0).getDate();
  var out = [];
  for (var d = 1; d <= n; d++) out.push(ym + '-' + pad2(d));
  return out;
}

/**
 * シフト希望の入力チェック。input: { 年月, 日: [{対象日, 希望, メモ?}] }。
 * 希望が空の日は「未設定に戻す」の意味で受け付ける
 */
function validateShiftWishes(input, wishes) {
  var errors = [];
  if (!input || !isYm(input.年月)) return ['年月を選んでください'];
  if (input.日 !== undefined && !Array.isArray(input.日)) return ['日の形が正しくありません'];
  var days = input.日 || [];
  if (!days.length) errors.push('日付を1日以上選んでください');
  var seen = {};
  days.forEach(function (d) {
    var date = d && d.対象日;
    if (!isDate_(date) || date.slice(0, 7) !== input.年月) { errors.push('対象日が正しくありません: ' + date); return; }
    if (seen[date]) errors.push(date + ' が2回あります');
    seen[date] = true;
    if (d.希望 && wishes.indexOf(d.希望) < 0) errors.push(date + ' の予定を選んでください');
    if (d.メモ && String(d.メモ).length > 200) errors.push(date + ' のメモは200文字までにしてください');
  });
  return errors;
}

/** シフト作成の入力チェック。input: { 年月, 割当: [{職員ID, 対象日, 勤務}] }。勤務が空なら「消す」 */
function validateShiftAssignments(input, kinds, staffIds) {
  var errors = [];
  if (!input || !isYm(input.年月)) return ['年月を選んでください'];
  if (input.割当 !== undefined && !Array.isArray(input.割当)) return ['割当の形が正しくありません'];
  var seen = {};
  (input.割当 || []).forEach(function (a) {
    if (!a || staffIds.indexOf(a.職員ID) < 0) { errors.push('職員が見つかりません: ' + (a && a.職員ID)); return; }
    var key = a.職員ID + '_' + a.対象日;
    if (seen[key]) { errors.push(a.対象日 + ' の同じ職員が2回あります'); return; }
    seen[key] = true;
    if (!isDate_(a.対象日) || a.対象日.slice(0, 7) !== input.年月) { errors.push('対象日が正しくありません: ' + a.対象日); return; }
    if (a.勤務 && kinds.indexOf(a.勤務) < 0) errors.push(a.対象日 + ' の勤務「' + a.勤務 + '」は選択肢にありません');
  });
  return errors;
}

/**
 * シフト確認の1日分の表示を決める（参考アプリと同じ3通り）。
 * 確定したシフトがあればそれ、無ければ 出勤不可・休み希望 はその文字、それ以外は「勤務未設定」
 */
function shiftDayLabel(shift, wish) {
  if (shift && shift.勤務) return { 種類: '勤務', 勤務: shift.勤務, 施設名: shift.施設名 || '' };
  if (wish && (wish.希望 === '出勤不可' || wish.希望 === '休み希望')) return { 種類: '希望', 勤務: wish.希望 };
  return { 種類: '未設定', 勤務: '勤務未設定' };
}

/** 生年月日（yyyy-MM-dd か yyyy/MM/dd）と基準日から満年齢。分からなければ '' */
function ageOn(birth, today) {
  var m = String(birth || '').match(/^(\d{4})[-\/](\d{1,2})[-\/](\d{1,2})/);
  var t = String(today || '').match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (!m || !t) return '';
  var age = Number(t[1]) - Number(m[1]);
  if (Number(t[2]) * 100 + Number(t[3]) < Number(m[2]) * 100 + Number(m[3])) age--;
  return age >= 0 ? age : '';
}

/** ひらがな → カタカナ（ふりがな検索で、どちらで打っても当たるように） */
function toKatakana(s) {
  return String(s || '').replace(/[\u3041-\u3096]/g, function (c) { return String.fromCharCode(c.charCodeAt(0) + 0x60); });
}
function normName(s) { return toKatakana(String(s || '').replace(/[\s\u3000]/g, '')); }

/** 利用者検索の条件に合うか。cond: {施設: [], 氏名: '', ステータス: []}（空は「指定なし」） */
function clientMatches(c, cond) {
  cond = cond || {};
  if (cond.施設 && cond.施設.length && cond.施設.indexOf(c.施設名) < 0) return false;
  if (cond.ステータス && cond.ステータス.length && cond.ステータス.indexOf(c.ステータス) < 0) return false;
  var q = normName(cond.氏名);
  if (q && normName(c.氏名).indexOf(q) < 0 && normName(c.ふりがな).indexOf(q) < 0) return false;
  return true;
}

/**
 * 記録検索の条件に合うか。cond: {種別: [], 開始日, 終了日, 単日, 文字}
 * 単日があればその日だけ、無ければ 開始日〜終了日（片方だけでもよい）。文字は 種別・担当者・メモ の部分一致
 */
function recordMatches(r, cond) {
  cond = cond || {};
  var d = String(r.記録日 || '');
  if (cond.種別 && cond.種別.length && cond.種別.indexOf(r.種別) < 0) return false;
  if (cond.単日) { if (d !== cond.単日) return false; }
  else {
    if (cond.開始日 && d < cond.開始日) return false;
    if (cond.終了日 && d > cond.終了日) return false;
  }
  var q = String(cond.文字 || '').trim();
  if (q && (String(r.種別) + ' ' + String(r.記録担当者) + ' ' + String(r.メモ)).indexOf(q) < 0) return false;
  return true;
}

/** 記録の入力チェック */
function validateRecord(input, kinds) {
  var e = [];
  if (!input) return ['入力がありません'];
  if (!input.利用者ID) e.push('利用者を選んでください');
  if (kinds.indexOf(input.種別) < 0) e.push('記録の種類が正しくありません');
  if (!isDate_(input.記録日)) e.push('記録日を入れてください');
  if (!String(input.記録担当者 || '').trim()) e.push('記録担当者を入れてください');
  if (String(input.記録担当者 || '').length > 50) e.push('記録担当者は50文字までにしてください');
  if (!String(input.メモ || '').trim()) e.push('メモを入れてください');
  if (String(input.メモ || '').length > 4000) e.push('メモは4000文字までにしてください');
  return e;
}

/** 施設→本部事務のタスク依頼の入力チェック */
function validateTask(input, kinds) {
  var e = [];
  if (!input) return ['入力がありません'];
  if (!input.施設名) e.push('施設名を選んでください');
  if (!input.利用者ID) e.push('利用者名を選んでください');
  if (['介護保険', '医療保険'].indexOf(input.保険種類) < 0) e.push('保険種類を選んでください');
  if (['有', '無', '確認中'].indexOf(input.生活保護) < 0) e.push('生活保護を選んでください');
  if (kinds.indexOf(input.タスク) < 0) e.push('タスクを選んでください');
  var hasRange = isDate_(input.日程開始) && isDate_(input.日程終了);
  if (!hasRange && !isDate_(input.日程)) e.push('日程（期間か1日）を入れてください');
  if (hasRange && input.日程開始 > input.日程終了) e.push('日程（期間）の終わりは始まりより後にしてください');
  ['状態', '備考'].forEach(function (k) { if (String(input[k] || '').length > 1000) e.push(k + 'は1000文字までにしてください'); });
  if ((input.時間開始 && !isTime_(input.時間開始)) || (input.時間終了 && !isTime_(input.時間終了))) e.push('時間の形が正しくありません');
  // 特指示のときは 訪問看護指示書変更・期間・状態 も必須（参考アプリと同じ）
  if (String(input.タスク || '').indexOf('特指示') === 0) {
    if (['有', '無'].indexOf(input.訪問看護指示書変更) < 0) e.push('訪問看護指示書変更を選んでください');
    if (!isDate_(input.期間開始) || !isDate_(input.期間終了)) e.push('期間の始まりと終わりを入れてください');
    else if (input.期間開始 > input.期間終了) e.push('期間の終わりは始まりより後にしてください');
    if (!String(input.状態 || '').trim()) e.push('状態を入れてください');
  }
  return e;
}

/** 経費申請の入力チェック。問題があればエラー文の配列を返す */
function validateExpense(input, options, today) {
  var errors = [];
  if (!input) return ['入力がありません'];
  if (!isRealDate(input.対象日)) errors.push('対象日を入れてください');
  else if (today && input.対象日 > today) errors.push('対象日に先の日付は選べません');
  if (input.施設名 !== undefined && options.施設 && options.施設.indexOf(input.施設名) < 0) errors.push('施設名を選んでください');
  if (options.小口先出.indexOf(input.小口先出) < 0) errors.push('小口先出を選んでください');
  if (options.経費区分.indexOf(input.経費区分) < 0) errors.push('経費区分を選んでください');
  if (input.物品 !== undefined && !Array.isArray(input.物品)) return errors.concat(['物品の形が正しくありません']);
  var items = input.物品 || [];
  if (!items.length) errors.push('物品を1行以上入れてください');
  if (items.length > EXPENSE_MAX_ROWS) errors.push('物品は' + EXPENSE_MAX_ROWS + '行までにしてください');
  items.slice(0, EXPENSE_MAX_ROWS).forEach(function (it, i) {
    var n = i + 1;
    it = it || {};
    var free = String(it.自由入力 || '').trim();
    if (!it.物品 || (options.物品.indexOf(it.物品) < 0 && !free)) errors.push(n + '行目の物品を選んでください');
    else if (it.物品 === 'フリー入力' && !free) errors.push(n + '行目の物品名を入れてください');
    if (free.length > 100) errors.push(n + '行目の物品名は100文字までにしてください');
    var q = it.個数 === '' || it.個数 === null || it.個数 === undefined ? NaN : Number(it.個数);
    if (isNaN(q)) errors.push(n + '行目の個数を入れてください');
    else if (!(Number.isInteger(q) && q >= 1 && q <= 9999)) errors.push(n + '行目の個数は1〜9999の整数にしてください');
    var y = it.金額 === '' || it.金額 === null || it.金額 === undefined || String(it.金額).trim() === '' ? NaN : Number(it.金額);
    if (isNaN(y)) errors.push(n + '行目の金額を入れてください');
    else if (!(Number.isInteger(y) && y >= 0 && y <= EXPENSE_MAX_YEN)) errors.push(n + '行目の金額は0以上' + EXPENSE_MAX_YEN.toLocaleString('ja-JP') + '円以下の整数にしてください');
  });
  if (String(input.備考 || '').length > 500) errors.push('備考は500文字までにしてください');
  return errors;
}
var EXPENSE_MAX_ROWS = 50;
var EXPENSE_MAX_YEN = 1000000;

/** 終日で、時間の入力がいらない勤怠項目 */
var FULL_DAY_KINDS = ['欠勤', '有給', '冬期休暇', '夏季休暇', '特別休暇'];

/** 先の日付では出せない勤怠項目（起きたあとに出すもの） */
var PAST_ONLY_KINDS = ['残業・前残業', '遅刻', '早退', '打刻修正出勤', '打刻修正退勤'];
var OVERTIME_MAX_MIN = 12 * 60;

/** 勤怠申請の入力チェック。today（yyyy-MM-dd）を渡すと、先の日付で出せない項目を止める */
function validateAttendance(input, kinds, today) {
  var errors = [];
  if (!input) return ['入力がありません'];
  if (kinds.indexOf(input.項目) < 0) errors.push('項目を選んでください');
  if (input.施設名 !== undefined && input.施設一覧 && input.施設一覧.indexOf(input.施設名) < 0) errors.push('施設名を選んでください');
  if (!isRealDate(input.対象日)) errors.push('対象日を入れてください');
  else if (today && input.対象日 > today && PAST_ONLY_KINDS.indexOf(input.項目) >= 0) errors.push(input.項目 + 'は先の日付では出せません');
  if (FULL_DAY_KINDS.indexOf(input.項目) >= 0) {
    // 終日の項目は時間を任意にする。入れるなら開始・終了の両方
    if ((input.開始 && !isTime_(input.開始)) || (input.終了 && !isTime_(input.終了))) errors.push('時間の形が正しくありません');
    else if (!!input.開始 !== !!input.終了) errors.push('時間は開始と終了の両方を入れるか、両方空にしてください');
    else if (input.開始 && input.開始 >= input.終了) errors.push('終了は開始より後にしてください');
  } else if (/^打刻修正/.test(input.項目)) {
    if (!isTime_(input.打刻時刻)) errors.push('打刻時間を入れてください');
  } else {
    if (!isTime_(input.開始) || !isTime_(input.終了)) errors.push('時間（開始〜終了）を入れてください');
    else if (input.項目 === '残業・前残業') {
      // 残業は日をまたいでよい（22:00〜01:00）。同じ時刻と、12時間を超えるものは止める
      if (input.開始 === input.終了) errors.push('開始と終了が同じ時刻です');
      else if (minutesBetween(input.開始, input.終了) > OVERTIME_MAX_MIN) errors.push('残業は12時間までで入れてください');
    } else if (input.開始 >= input.終了) errors.push('終了は開始より後にしてください');
  }
  if (String(input.備考 || '').length > 500) errors.push('備考は500文字までにしてください');
  return errors;
}

/**
 * 承認ルートから次の段階を求める。
 * routes: [{申請種類, 段階, 承認者職員ID}]
 * 戻り値: 次の段階番号。最終段階を過ぎたら null
 */
function nextStage(routes, type, current) {
  // その種類のルートが1件も無いときは「承認者・管理者の誰でも承認できる1段階」とみなす
  if (!hasRoute(routes, type)) return current < 1 ? 1 : null;
  var stages = routes
    .filter(function (r) { return r.申請種類 === type; })
    .map(function (r) { return Number(r.段階); })
    .filter(function (s) { return s > current; })
    .sort(function (a, b) { return a - b; });
  return stages.length ? stages[0] : null;
}

function hasRoute(routes, type) {
  return routes.some(function (r) { return r.申請種類 === type; });
}

/** その職員が、申請種類・段階の承認者か */
function isApproverFor(routes, staffId, type, stage) {
  if (!hasRoute(routes, type)) return Number(stage) === 1; // ルート未設定: 承認者・管理者なら誰でも（役割の確認は呼び出し側）
  return routes.some(function (r) {
    return r.申請種類 === type && Number(r.段階) === Number(stage) && r.承認者職員ID === staffId;
  });
}

/** 'HH:mm' 2つから分数を出す（終了が開始より前なら日をまたいだとみなす） */
function minutesBetween(start, end) {
  if (!isTime_(start) || !isTime_(end)) return 0;
  var a = Number(start.slice(0, 2)) * 60 + Number(start.slice(3));
  var b = Number(end.slice(0, 2)) * 60 + Number(end.slice(3));
  return b >= a ? b - a : b + 1440 - a;
}

function formatMinutes(m) { return Math.floor(m / 60) + ':' + pad2(m % 60); }

/** 本当にある日付か（2026-02-31 は不可） */
function isRealDate(s) {
  if (!isDate_(s)) return false;
  var y = Number(s.slice(0, 4)), m = Number(s.slice(5, 7)), d = Number(s.slice(8, 10));
  var t = new Date(y, m - 1, d);
  return t.getFullYear() === y && t.getMonth() === m - 1 && t.getDate() === d;
}
/**
 * 相談AI の検索（第4段階）。質問から言葉（漢字・カタカナ・英数字の2文字以上のかたまり）を取り出し、
 * 4文字以上の言葉は2文字ずつにも分けて、題・見出し・キーワード・本文に含まれるかで点数をつける。
 * docs: [{題, 見出し?, キーワード?, 本文, ...}]。戻り値: 点数の高い順に limit 件、{点数, 抜粋, ...元の項目}
 * 画面の見本データ（ippo-navi の views/portal-demo.js）も同じ決まりで探す
 */
/** 比べる前にそろえる: 全角英数→半角（NFKC）、英字は小文字 */
function normText(s) {
  s = String(s || '');
  if (s.normalize) s = s.normalize('NFKC');
  return s.toLowerCase();
}

/** 検索で無視する、どの文にも出てくる言葉 */
var SEARCH_STOP = ['利用者', '利用者さん', '職員', '会社', '施設', '場合', '何', '時', '方'];

function searchKeywords(q) {
  // 漢字・カタカナ・英数字のかたまり。2文字以上か、漢字1文字（「熱」など）を言葉とみなす
  var words = (normText(q).match(/[一-龠々ァ-ヶーa-z0-9]+/g) || []).filter(function (w) {
    return (w.length >= 2 || /[一-龠]/.test(w)) && SEARCH_STOP.indexOf(w) < 0;
  });
  var out = [];
  words.forEach(function (w) {
    out.push(w);
    if (w.length >= 4) for (var i = 0; i + 2 <= w.length; i++) out.push(w.slice(i, i + 2));
  });
  return out.filter(function (w, i) { return out.indexOf(w) === i && SEARCH_STOP.indexOf(w) < 0; });
}

/** 急変・けがの言葉が入った質問か（AI相談で「まず看護師・119番」の案内を必ず出すため） */
function isUrgentQuestion(q) {
  return /転|倒れ|急変|意識|呼吸|息が|けいれん|痙攣|出血|吐血|吐い|嘔吐|spo2|119|救急|おかしい|様子が|熱|ぐったり|反応が|顔色|苦し|痛が/.test(normText(q));
}

function searchDocs(q, docs, limit) {
  var keys = searchKeywords(q);
  if (!keys.length) return [];
  return docs.map(function (d) {
    var score = 0, hit = '';
    var title = normText(d.題), head = normText(d.見出し), kw = normText(d.キーワード), body = normText(d.本文);
    keys.forEach(function (k) {
      var w = k.length >= 3 ? 2 : (k.length === 2 ? 1 : 0.5); // 1文字の言葉は軽く数える
      if (title.indexOf(k) >= 0) score += 3 * w;
      if (head.indexOf(k) >= 0) score += 2 * w;
      if (kw.indexOf(k) >= 0) score += 2 * w;
      if (body.indexOf(k) >= 0) { score += w; if (!hit) hit = k; }
    });
    return { d: d, score: score, hit: hit };
  }).filter(function (x) { return x.score >= 2; }) // 本文に1回出てくるだけのものは出さない
    .sort(function (a, b) { return b.score - a.score; })
    .slice(0, limit || 3)
    .map(function (x) { return Object.assign({ 点数: x.score, 抜粋: searchSnippet(String(x.d.本文 || ''), x.hit) }, x.d); });
}

/** 本文から、言葉が入っている1行を抜き出す（90文字まで） */
function searchSnippet(text, key) {
  var at = key ? normText(text).indexOf(key) : 0; // NFKC で長さが変わる文字は少ないので、位置はそのまま使う
  if (at < 0) at = 0;
  var start = text.lastIndexOf('\n', at) + 1, end = text.indexOf('\n', at);
  var s = text.slice(start, end < 0 ? undefined : end);
  return s.length > 90 ? s.slice(0, 90) + '…' : s;
}

/**
 * 駐車の入力チェック（第4段階）。lot: {区画: [...], 台数}、used: いま停まっている車の区画名の配列。
 * 番号の無い駐車場（区画が空）は 区画「空きスペース」で受け付け、台数を超えたら満車
 */
var PARKING_FREE_SLOT = '空きスペース';
function validateParkIn(input, lot, used) {
  var errors = [];
  if (!input) return ['入力がありません'];
  used = used || [];
  if (!lot) errors.push('停める場所を選んでください');
  else if ((lot.区画 || []).length) {
    if (lot.区画.indexOf(input.区画) < 0) errors.push('停める場所を選んでください');
    else if (used.indexOf(input.区画) >= 0) errors.push('その場所はいま使われています');
  } else if (input.区画 !== PARKING_FREE_SLOT) errors.push('停める場所を選んでください');
  else if (used.length >= Number(lot.台数 || 0)) errors.push('この駐車場はいま満車です');
  var h = Number(input.時間);
  if (!(h >= 0.5 && h <= 24)) errors.push('停める時間は0.5〜24時間で選んでください');
  if (String(input.車 || '').length > 40) errors.push('車の目印は40文字までにしてください');
  return errors;
}

/** 名前の比べ方: 空白（全角・半角）を無視して同じなら同じ人とみなす */
// 名前の確認は、空白・全角半角と、よくある旧字（髙と高 など）の違いは同じとみなす
var NAME_VARIANTS = { '髙': '高', '﨑': '崎', '嵜': '崎', '齋': '斉', '齊': '斉', '斎': '斉', '邊': '辺', '邉': '辺', '澤': '沢', '濱': '浜', '濵': '浜', '國': '国', '櫻': '桜', '廣': '広', '德': '徳', '惠': '恵', '藪': '薮', '冨': '富' };
function nameKey(s) {
  s = String(s || '');
  s = s.normalize ? s.normalize('NFKC') : s;
  return s.replace(/[\s　・･]/g, '').replace(/./g, function (c) { return NAME_VARIANTS[c] || c; });
}
function sameName(a, b) {
  var x = nameKey(a), y = nameKey(b);
  return !!x && x === y;
}

function isDate_(s) { return typeof s === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s); }
function isYm(s) { return typeof s === 'string' && /^\d{4}-(0[1-9]|1[0-2])$/.test(s); }
function isTime_(s) { return typeof s === 'string' && /^([01]\d|2[0-3]):[0-5]\d$/.test(s); }

if (typeof module !== 'undefined') {
  module.exports = { makeId: makeId, rowToObject: rowToObject, objectToRow: objectToRow, safeCell: safeCell,
    validateExpense: validateExpense, validateAttendance: validateAttendance,
    nextStage: nextStage, isApproverFor: isApproverFor, hasRoute: hasRoute, minutesBetween: minutesBetween, formatMinutes: formatMinutes,
    FULL_DAY_KINDS: FULL_DAY_KINDS, cellText: cellText, monthDates: monthDates, isYm: isYm,
    validateShiftWishes: validateShiftWishes, ageOn: ageOn, toKatakana: toKatakana, clientMatches: clientMatches,
    recordMatches: recordMatches, validateRecord: validateRecord, validateTask: validateTask, validateShiftAssignments: validateShiftAssignments, shiftDayLabel: shiftDayLabel,
    normText: normText, searchKeywords: searchKeywords, isUrgentQuestion: isUrgentQuestion, searchDocs: searchDocs, searchSnippet: searchSnippet, validateParkIn: validateParkIn, sameName: sameName };
}

/** 登録コード（6けたの数字）。シートが数にしてしまうので先頭は 0 にしない。合わなければ '' */
function normLinkCode(v) {
  var s = String(v === undefined || v === null ? '' : v).replace(/[０-９]/g, function (c) { return String.fromCharCode(c.charCodeAt(0) - 0xFEE0); }).replace(/[\s　-]/g, '');
  return /^[1-9]\d{5}$/.test(s) ? s : '';
}
function newLinkCode(used, rand) {
  rand = rand || Math.random;
  for (var i = 0; i < 1000; i++) {
    var s = String(100000 + Math.floor(rand() * 900000));
    if (!used || !used[s]) return s;
  }
  throw new Error('登録コードを作れませんでした');
}
if (typeof module !== 'undefined') { module.exports.normLinkCode = normLinkCode; module.exports.newLinkCode = newLinkCode; module.exports.isRealDate = isRealDate; }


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
