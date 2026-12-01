/** 一歩管理ナビ × 利用者DB API
 *  POST 本文(JSON, Content-Type: text/plain):
 *   { action: 'schema'|'list'|'get'|'create'|'update', idToken, id?, data?, expectedUpdatedAt? }
 */
const P = PropertiesService.getScriptProperties();
const SHEET_NAME = () => P.getProperty('SHEET_NAME') || '利用者DB';
const KEY_COLUMN = () => P.getProperty('KEY_COLUMN') || '利用者ID';
const STAFF_SHEET = '職員';
const LOG_SHEET = '変更履歴';
const COL_BY = '更新者';
const COL_AT = '更新日時';

function setup() {
  const ss = SpreadsheetApp.getActive();
  const sh = ss.getSheetByName(SHEET_NAME());
  if (!sh) throw new Error('シートが見つかりません: ' + SHEET_NAME());
  const h = headers_(sh);
  [KEY_COLUMN(), COL_BY, COL_AT].forEach(name => {
    if (h.indexOf(name) < 0) { sh.getRange(1, sh.getLastColumn() + 1).setValue(name); h.push(name); }
  });
  if (!ss.getSheetByName(LOG_SHEET)) {
    ss.insertSheet(LOG_SHEET).appendRow(['日時', '職員', 'LINEユーザーID', '操作', '利用者キー', '項目', '変更前', '変更後']);
  }
  if (!ss.getSheetByName(STAFF_SHEET)) {
    ss.insertSheet(STAFF_SHEET).appendRow(['LINEユーザーID', '氏名', '有効']);
  }
}

function doPost(e) {
  try {
    const req = JSON.parse(e.postData.contents || '{}');
    const staff = auth_(req.idToken);
    const sh = SpreadsheetApp.getActive().getSheetByName(SHEET_NAME());
    switch (req.action) {
      case 'schema': return out_({ ok: true, headers: headers_(sh), key: KEY_COLUMN(), readOnly: [KEY_COLUMN(), COL_BY, COL_AT], staff: staff.name });
      case 'list':   return out_({ ok: true, rows: rows_(sh) });
      case 'get':    return out_({ ok: true, row: find_(sh, req.id).obj });
      case 'create': return withLock_(() => out_(create_(sh, req.data || {}, staff)));
      case 'update': return withLock_(() => out_(update_(sh, req.id, req.data || {}, staff, req.expectedUpdatedAt)));
      default:       return out_({ ok: false, error: '不明な操作です' });
    }
  } catch (err) {
    return out_({ ok: false, error: String(err.message || err) });
  }
}

// LINEのIDトークンを確認し、「職員」シートで有効な人だけ通す
function auth_(idToken) {
  if (!idToken) throw new Error('ログインが必要です');
  const res = UrlFetchApp.fetch('https://api.line.me/oauth2/v2.1/verify', {
    method: 'post', muteHttpExceptions: true,
    payload: { id_token: idToken, client_id: P.getProperty('LINE_CHANNEL_ID') }
  });
  if (res.getResponseCode() !== 200) throw new Error('LINEのログインを確認できませんでした');
  const sub = JSON.parse(res.getContentText()).sub;
  const sh = SpreadsheetApp.getActive().getSheetByName(STAFF_SHEET);
  const v = sh ? sh.getDataRange().getValues() : [];
  for (let i = 1; i < v.length; i++) {
    if (String(v[i][0]) === sub && (v[i][2] === true || String(v[i][2]).toUpperCase() === 'TRUE')) {
      return { userId: sub, name: String(v[i][1]) };
    }
  }
  throw new Error('この機能を使う権限がありません');
}

function headers_(sh) {
  const last = sh.getLastColumn();
  return last ? sh.getRange(1, 1, 1, last).getValues()[0].map(String).filter(Boolean) : [];
}

function rows_(sh) {
  const v = sh.getDataRange().getValues();
  const h = v[0].map(String);
  return v.slice(1).filter(r => r.some(c => c !== '')).map(r => toObj_(h, r));
}

function toObj_(h, r) {
  const o = {};
  h.forEach((name, i) => { if (name) o[name] = r[i] instanceof Date ? Utilities.formatDate(r[i], 'Asia/Tokyo', 'yyyy-MM-dd HH:mm:ss') : r[i]; });
  return o;
}

function find_(sh, id) {
  const v = sh.getDataRange().getValues();
  const h = v[0].map(String);
  const k = h.indexOf(KEY_COLUMN());
  if (k < 0) throw new Error('キーの列がありません: ' + KEY_COLUMN());
  for (let i = 1; i < v.length; i++) {
    if (String(v[i][k]) === String(id)) return { rowNo: i + 1, h: h, row: v[i], obj: toObj_(h, v[i]) };
  }
  throw new Error('見つかりません: ' + id);
}

// 先頭が = + - @ の値は数式にならないよう ' をつける
function safe_(val) {
  const s = val == null ? '' : String(val);
  return /^[=+\-@]/.test(s) ? "'" + s : s;
}

function create_(sh, data, staff) {
  const h = headers_(sh);
  const key = KEY_COLUMN();
  let id = String(data[key] || '').trim();
  if (!id) id = 'U' + Utilities.formatDate(new Date(), 'Asia/Tokyo', 'yyyyMMddHHmmss');
  if (rows_(sh).some(r => String(r[key]) === id)) throw new Error('同じキーがもうあります: ' + id);
  const now = new Date();
  const row = h.map(name => {
    if (name === key) return id;
    if (name === COL_BY) return staff.name;
    if (name === COL_AT) return now;
    return safe_(data[name]);
  });
  sh.appendRow(row);
  log_(staff, '新規', id, '', '', '');
  return { ok: true, id: id };
}

function update_(sh, id, data, staff, expectedUpdatedAt) {
  const f = find_(sh, id);
  const at = f.h.indexOf(COL_AT);
  if (expectedUpdatedAt && at >= 0 && f.obj[COL_AT] && String(f.obj[COL_AT]) !== String(expectedUpdatedAt)) {
    return { ok: false, conflict: true, error: 'ほかの人が先に直しました。開き直してください', row: f.obj };
  }
  const skip = [KEY_COLUMN(), COL_BY, COL_AT];
  let changed = 0;
  f.h.forEach((name, i) => {
    if (!name || skip.indexOf(name) >= 0 || !(name in data)) return;
    const before = f.row[i] instanceof Date ? f.obj[name] : String(f.row[i]);
    const after = safe_(data[name]);
    if (String(before) === after) return;
    sh.getRange(f.rowNo, i + 1).setValue(after);
    log_(staff, '変更', id, name, before, after);
    changed++;
  });
  if (changed) {
    const by = f.h.indexOf(COL_BY);
    if (by >= 0) sh.getRange(f.rowNo, by + 1).setValue(staff.name);
    if (at >= 0) sh.getRange(f.rowNo, at + 1).setValue(new Date());
  }
  return { ok: true, changed: changed };
}

function log_(staff, op, id, field, before, after) {
  const sh = SpreadsheetApp.getActive().getSheetByName(LOG_SHEET);
  if (sh) sh.appendRow([new Date(), staff.name, staff.userId, op, id, field, before, after]);
}

function withLock_(fn) {
  const lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try { return fn(); } finally { lock.releaseLock(); }
}

function out_(o) {
  return ContentService.createTextOutput(JSON.stringify(o)).setMimeType(ContentService.MimeType.JSON);
}
