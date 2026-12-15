/* 今日の訪問（#visit-today）
   カイポケの予定（gas/visit-records の「訪問予定」シート）から、その日の訪問を出す。
   ・モア一津屋（施設）の予定は全部出す。行った看護師がタップして記録する（誰が行くかはその場で決める）
   ・居宅の予定は、カイポケの予定の担当が自分の分だけ出す。担当が無い・職員にいない名前の分は管理者にだけ出す
   ・タップすると、その利用者の看護記録（#user-visit）を「この予定の訪問」として開く。時間は予定の時間が入るので、実際の時間に直す
   ・予定にない訪問（緊急など）は、利用者を探してから看護記録を開く
   使うもの: visitToday（gas/visit-records）・searchClients（利用者の一覧。名前で予定と結びつける） */
(function () {
  'use strict';
  var I = window.IPPO;
  if (!I) return;
  var app = I.app, api = I.api, esc = I.esc;
  var K = I.clientsKit;
  var PLAN_KEY = 'ippo.visit.plan';

  function ymd(d) { return d.getFullYear() + '-' + ('0' + (d.getMonth() + 1)).slice(-2) + '-' + ('0' + d.getDate()).slice(-2); }
  function jp(s) {
    var m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s || ''); if (!m) return s || '';
    var d = new Date(+m[1], +m[2] - 1, +m[3]);
    return +m[2] + '月' + +m[3] + '日（' + '日月火水木金土'.charAt(d.getDay()) + '）';
  }
  function nm(s) { return String(s || '').replace(/[\s　]+/g, '').replace(/齋/g, '斎').replace(/髙/g, '高').replace(/﨑/g, '崎'); }
  var day = ymd(new Date());

  function view() {
    if (!K) { location.replace('#users'); return; }
    if (!I.visitEnsure) { location.replace('#users'); return; }
    I.visitEnsure('今日の訪問', draw, view);
  }

  function draw() {
    var g = I.gen;
    app.innerHTML = K.shell('今日の訪問', '看護記録', '#users',
      '<div class="vt-day"><button type="button" class="cl-mini" data-step="-1">‹ 前の日</button><b id="vt-date">' + esc(jp(day)) + '</b>' +
        '<button type="button" class="cl-mini" data-step="1">次の日 ›</button></div>' +
      '<p class="cl-desc">自分が行った訪問を押すと、看護記録が開きます。時間は予定の時間が入るので、<b>実際の時間に直して</b>ください。</p>' +
      '<div id="vt-list">' + K.skel('今日の訪問を読み込み中...', 5) + '</div>' +
      '<a class="cl-clear vt-other" href="#users"><span aria-hidden="true" class="cl-plus">＋</span>予定にない訪問（緊急など）は、利用者を探して記録する</a>');
    K.trackClicks(function (e) {
      var st = e.target.closest('[data-step]');
      if (st) { var d = new Date(day + 'T00:00:00'); d.setDate(d.getDate() + Number(st.dataset.step)); day = ymd(d); draw(); return; }
      var b = e.target.closest('[data-plan]');
      if (b) openPlan(JSON.parse(b.dataset.plan));
    });
    api('visitToday', { 日付: day }).then(function (r) {
      if (g !== I.gen) return;
      var el = document.getElementById('vt-list'); if (!el) return;
      var sec = function (title, en, list, note) {
        if (!list || !list.length) return '';
        return K.lab(title, en, true, 'h2') + (note ? '<p class="cl-desc">' + esc(note) + '</p>' : '') +
          '<div class="vt-list">' + list.map(row).join('') + '</div>';
      };
      var html = sec('モア一津屋', 'FACILITY', r.施設, 'みんなで分担する訪問です。') +
        sec('居宅（あなたの訪問）', 'HOME', r.居宅) +
        sec('居宅（担当なし）', 'NO STAFF', r.担当なし, 'カイポケの予定に担当が入っていない居宅の訪問です（管理者にだけ出ています）。');
      el.innerHTML = html || K.emptyHtml('この日の予定はまだ入っていません。（予定はカイポケから写しています）');
    }).catch(function (e) {
      if (g !== I.gen) return;
      var el = document.getElementById('vt-list'); if (el) el.innerHTML = K.failHtml(e);
    });
  }

  function row(p) {
    var done = !!p.記録済み;
    return '<button type="button" class="vt-row' + (done ? ' done' : '') + '"' + (done ? ' disabled' : '') + ' data-plan="' + esc(JSON.stringify(p)) + '">' +
      '<span class="vt-time">' + esc(p.開始) + '<small>〜' + esc(p.終了) + '</small></span>' +
      '<span class="vt-name">' + esc(p.利用者名) + '</span>' +
      '<span class="vt-st">' + (done ? '記録済み（' + esc(p.記録済み) + '）' : 'まだ') + '</span></button>';
  }

  // 予定の利用者名（カイポケ）を、利用者の一覧（管理シート）の名前と結びつけて看護記録を開く
  function openPlan(p) {
    I.busy && I.busy(true);
    api('searchClients', { 施設: [], 氏名: '', ステータス: [] }).then(function (r) {
      I.busy && I.busy(false);
      var hit = (r.一覧 || []).filter(function (c) { return nm(c.氏名) === nm(p.利用者名); });
      // 居宅の方は管理シートに載っていない: カイポケの利用者番号で記録する（管理シートには書かない）
      if (!hit.length && p.カイポケ利用者ID && nm(p.担当) !== nm('モア一津屋')) {
        var kid = 'KP-' + p.カイポケ利用者ID;
        hit = [{ 利用者ID: kid, 氏名: p.利用者名, 施設名: '居宅', 部屋番号: '', ステータス: '', 居宅: true }];
      }
      if (hit.length !== 1) {
        I.toast(hit.length ? '同じ名前の方が2人以上います。利用者を探して記録してください' : '「' + p.利用者名 + '」さんが利用者の一覧に見つかりません。利用者を探して記録してください');
        return;
      }
      var cur = K.cur();
      cur.id = hit[0].利用者ID; cur.card = hit[0]; K.save();
      try { sessionStorage.setItem(PLAN_KEY, JSON.stringify({ 利用者ID: cur.id, 予定ID: p.予定ID, 訪問日: day, 開始: p.開始, 終了: p.終了 })); } catch (_) {}
      try { sessionStorage.removeItem('ippo.visit.draft.' + cur.id); } catch (_) {}
      location.hash = '#user-visit';
    }).catch(function (e) {
      I.busy && I.busy(false);
      I.toast((e && e.message) || '利用者の一覧を読めませんでした');
    });
  }

  // 見本: 今日の予定（施設4件・居宅1件）
  if (I.demo) {
    I.demo.visitToday = function (q) {
      return { 日付: q.日付, 施設: [
        { 予定ID: 'P1', 開始: '07:45', 終了: '08:15', 利用者名: '見本一子', 担当: 'モア一津屋', 記録済み: '見本 花子' },
        { 予定ID: 'P2', 開始: '15:15', 終了: '15:45', 利用者名: '見本一子', 担当: 'モア一津屋', 記録済み: '' },
        { 予定ID: 'P3', 開始: '15:50', 終了: '16:20', 利用者名: '見本二郎', 担当: 'モア一津屋', 記録済み: '' }],
        居宅: [{ 予定ID: 'P9', 開始: '18:00', 終了: '18:30', 利用者名: '見本三子', カイポケ利用者ID: '9999', 担当: '見本 太郎', 記録済み: '' }], 担当なし: [] };
    };
  }

  I.views['visit-today'] = view;
})();
