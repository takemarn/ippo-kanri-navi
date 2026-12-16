/* 職員の許可（利用者一覧が本物のときだけ使う。GAS: gas/clients の whoami / staffList / staffApprove / staffReject / staffUpdate / staffRemove）
   #staff … LINE から開いた職員が「許可待ち」に並ぶので、許可できる人が名前とアイコンを確かめて許可する。
            許可するときに「全部見られる／一部だけ」と「この人も許可できる」を選ぶ。許可した職員の範囲の変更・外すもここ。
   ほかの画面へ: I.liveHome（入口の画面に、許可待ちのお知らせ）、I.liveStaffLink（利用者一覧の画面に、この画面への入口）
   名簿は GAS のスクリプト プロパティに入る。管理シートには書かない */
(function () {
  'use strict';
  var I = window.IPPO, app = I.app, api = I.api, esc = I.esc, toast = I.toast;
  if (!I.CLIENTS_LIVE) return;

  var RANGE_NOTE = { 全部: '利用者一覧に出る項目すべて（介護度・入居日なども）', 一部: '名前・ふりがな・部屋番号・居住中かどうかだけ' };

  // 自分が許可された職員か（開いたときに1回だけ聞く。許可されていない人はこのとき「許可待ち」に並ぶ）
  var meP = null;
  function liveMe() {
    if (!meP) meP = api('whoami').then(function (r) { return r; }, function (e) {
      if (e && e.reason === 'pending') return { pending: true, message: e.message };
      meP = null; throw e;
    });
    return meP;
  }
  I.liveMe = liveMe; // 利用者の画面が「申請できる人か」を見るのに使う（views/clients.js）
  function keep(fn) { var g = I.gen; return function () { if (g === I.gen) return fn.apply(this, arguments); }; }
  function md(s) { var m = /^(\d{4})-(\d{2})-(\d{2})[ T](\d{2}):(\d{2})/.exec(s || ''); return m ? Number(m[2]) + '月' + Number(m[3]) + '日 ' + m[4] + ':' + m[5] : ''; }
  function face(p) {
    var ini = esc(String(p.名前 || '？').slice(0, 1));
    return '<span class="sf-face" aria-hidden="true">' + (p.写真 ? '<img src="' + esc(p.写真) + '" alt="" referrerpolicy="no-referrer" onerror="this.remove()">' : '') + '<b>' + ini + '</b></span>';
  }

  // ---------- 入口の画面: お知らせ ----------
  I.liveHome = function (box) {
    if (!box) return;
    liveMe().then(keep(function (me) {
      if (me.pending) {
        box.innerHTML = '<section class="sf-note wait" role="status"><b>利用者一覧を見る許可を待っています</b><span>管理者が許可すると、利用者一覧に本物の情報が出ます。許可されたら、もう一度開き直してください。</span></section>';
        return;
      }
      if (!me.承認) return;
      api('staffList').then(keep(function (r) {
        var n = (r.許可待ち || []).length;
        if (!n) return;
        box.innerHTML = '<a class="sf-note ask" href="#staff"><b>職員の許可待ち ' + n + '人</b><span>LINE から開いた職員です。名前とアイコンを確かめて許可してください。</span></a>';
      })).catch(function () {});
    })).catch(function () {});
  };

  // ---------- 利用者一覧の画面: 入口 ----------
  I.liveStaffLink = function (shell) {
    if (!shell) return;
    liveMe().then(keep(function (me) {
      if (!me.承認 || !document.body.contains(shell)) return;
      shell.insertAdjacentHTML('beforeend', '<hr class="cl-hr"><div class="cl-card">' +
        '<span class="cl-label">職員の許可</span><p class="cl-desc">LINE から開いた職員が許可待ちに並びます。許可した人だけが利用者一覧を見られます。</p>' +
        '<a class="cl-clear" href="#staff">職員の許可を開く<span id="sf-n"></span></a></div>');
      api('staffList').then(keep(function (r) {
        var n = (r.許可待ち || []).length, el = document.getElementById('sf-n');
        if (el && n) el.innerHTML = '<span class="badge">' + n + '</span>';
      })).catch(function () {});
    })).catch(function () {});
  };

  // ---------- 職員の許可（#staff） ----------
  var data = null, pick = {}; // pick[ID] = { 見られる, 承認 }（許可待ちの人ごとの選択）
  function viewStaff() {
    app.innerHTML = '<section class="cl-shell"><div class="cl-head"><div class="cl-h"><h1>職員の許可</h1></div>' +
      '<a class="cl-backpill" href="#users">戻る</a></div>' +
      '<p class="cl-sub">LINE から開いた職員がここに並びます。LINE の名前は本人が変えられるので、<b>名前とアイコンを確かめてから</b>許可してください。</p>' +
      '<div id="sf-body"><div class="loading" role="status">読み込み中...</div></div></section>' + I.backHtml('#users', '利用者一覧に戻る');
    load();
    function onTap(e) {
      var b = e.target.closest('[data-act]');
      if (!b) return;
      var id = b.dataset.id, act = b.dataset.act, p = pick[id] || (pick[id] = { 見られる: '全部', 承認: false });
      if (act === 'range') { p.見られる = b.dataset.v; draw(); return; }
      if (act === 'appr') { p.承認 = !p.承認; draw(); return; }
      if (act === 'fac') { // 見られる施設（1つは残す）
        var fs = p.施設 || facsAll().slice(0, 1), at = fs.indexOf(b.dataset.v);
        if (at >= 0) { if (fs.length > 1) fs.splice(at, 1); } else fs.push(b.dataset.v);
        p.施設 = fs; draw(); return;
      }
      if (act === 'edit') { var s = staffOf(id); pick[id] = { 見られる: s.見られる, 承認: s.承認, 施設: (s.施設 || []).slice(), edit: true }; draw(); return; }
      if (act === 'cancel') { delete pick[id]; draw(); return; }
      if (act === 'remove' && !p.sure) { p.sure = true; draw(); return; }
      var name = (staffOf(id) || pendOf(id) || {}).名前 || '';
      var call = { approve: 'staffApprove', reject: 'staffReject', save: 'staffUpdate', remove: 'staffRemove' }[act];
      if (!call) return;
      b.disabled = true; I.busy(true);
      api(call, { ID: id, 見られる: p.見られる, 承認: !!p.承認, 施設: p.施設 || facsAll().slice(0, 1) }).then(keep(function (r) {
        I.busy(false); delete pick[id]; data = r; draw();
        toast({ approve: name + 'さんを許可しました', reject: name + 'さんを見送りました', save: name + 'さんの範囲を変えました', remove: name + 'さんを外しました' }[act]);
      })).catch(keep(function (e) {
        I.busy(false); b.disabled = false;
        var el = document.getElementById('sf-err'); if (el) el.innerHTML = '<div class="errors" role="alert">' + esc(e.message) + '</div>';
      }));
    }
    app.addEventListener('click', onTap);
    I.cleanup.push(function () { app.removeEventListener('click', onTap); });
  }
  function staffOf(id) { return ((data && data.職員) || []).filter(function (x) { return x.ID === id; })[0]; }
  function pendOf(id) { return ((data && data.許可待ち) || []).filter(function (x) { return x.ID === id; })[0]; }
  function load() {
    var el = document.getElementById('sf-body');
    liveMe().then(function (me) {
      if (!me.承認) throw new Error('職員の許可は、許可できる人だけが使えます');
      return api('staffList');
    }).then(keep(function (r) { data = r; draw(); })).catch(keep(function (e) {
      if (el) el.innerHTML = '<div class="cl-fail" role="alert"><p class="cl-fail-h">読み込めませんでした</p><p>' + esc(e.message) + '</p>' +
        '<button type="button" class="cl-clear" id="sf-retry">もう一度読み込む</button></div>';
      var b = document.getElementById('sf-retry'); if (b) b.addEventListener('click', function () { el.innerHTML = '<div class="loading" role="status">読み込み中...</div>'; load(); });
    }));
  }
  function facsAll() { return (data && data.施設) || []; }
  function choose(id, p) {
    var fa = facsAll(), fs = p.施設 || fa.slice(0, 1);
    // 施設が2つ以上のときだけ、見られる施設を選ぶ
    var facHtml = fa.length > 1 ? '<span class="sf-q">見られる施設</span><div class="cl-chips" role="group" aria-label="見られる施設">' + fa.map(function (v) {
      var on = fs.indexOf(v) >= 0;
      return '<button type="button" class="cl-chip' + (on ? ' on' : '') + '" aria-pressed="' + on + '" data-act="fac" data-id="' + id + '" data-v="' + esc(v) + '">' + esc(v) + '</button>';
    }).join('') + '</div>' : '';
    return '<div class="sf-pick">' + facHtml + '<span class="sf-q">見られる範囲</span><div class="cl-chips" role="group" aria-label="見られる範囲">' +
      ['全部', '一部'].map(function (v) {
        return '<button type="button" class="cl-chip' + (p.見られる === v ? ' on' : '') + '" aria-pressed="' + (p.見られる === v) + '" data-act="range" data-id="' + id + '" data-v="' + v + '">' + (v === '全部' ? '全部見られる' : '一部だけ') + '</button>';
      }).join('') + '</div><small class="sf-small">' + esc(RANGE_NOTE[p.見られる]) + '</small>' +
      '<button type="button" class="sf-check' + (p.承認 ? ' on' : '') + '" role="checkbox" aria-checked="' + !!p.承認 + '" data-act="appr" data-id="' + id + '"><i aria-hidden="true"></i>この人もほかの職員を許可できるようにする</button></div>';
  }
  function draw() {
    var el = document.getElementById('sf-body'); if (!el || !data) return;
    var pend = data.許可待ち || [], staff = data.職員 || [];
    var html = '<div id="sf-err" aria-live="polite"></div>';
    html += '<h2 class="sf-h">許可待ち <small>' + pend.length + '人</small></h2>';
    html += pend.length ? pend.map(function (x) {
      var p = pick[x.ID] || (pick[x.ID] = { 見られる: '全部', 承認: false });
      return '<div class="cl-card sf-row">' +
        '<div class="sf-who">' + face(x) + '<div><b>' + esc(x.名前 || '（名前なし）') + '</b><small>' + esc(md(x.日時)) + ' に開きました</small></div></div>' +
        choose(x.ID, p) +
        '<div class="sf-btns"><button type="button" class="cl-clear" data-act="reject" data-id="' + x.ID + '">見送る</button>' +
        '<button type="button" class="cl-go" data-act="approve" data-id="' + x.ID + '">許可する</button></div></div>';
    }).join('') : '<p class="sf-none">いまは誰も並んでいません。職員に LINE から「利用者一覧」を開いてもらうと、ここに出ます。</p>';
    html += '<h2 class="sf-h">許可した職員 <small>' + staff.length + '人</small></h2>';
    html += staff.map(function (x) {
      var p = pick[x.ID], tags = (facsAll().length > 1 ? (x.施設 || []).map(function (f) { return '<span class="sf-tag">' + esc(f) + '</span>'; }).join('') : '') +
        '<span class="sf-tag">' + (x.見られる === '一部' ? '一部だけ' : '全部見られる') + '</span>' +
        (x.承認 ? '<span class="sf-tag appr">許可できる</span>' : '') + (x.管理者 ? '<span class="sf-tag own">管理者</span>' : '');
      var ctrl = '';
      if (x.管理者) ctrl = '';
      else if (x.自分) ctrl = '<small class="sf-small">自分の範囲は、ほかの許可できる人が変えられます</small>';
      else if (p && p.edit) ctrl = choose(x.ID, p) + '<div class="sf-btns"><button type="button" class="cl-clear" data-act="cancel" data-id="' + x.ID + '">やめる</button>' +
        '<button type="button" class="cl-go" data-act="save" data-id="' + x.ID + '">この内容にする</button></div>' +
        '<button type="button" class="sf-remove' + (p.sure ? ' sure' : '') + '" data-act="remove" data-id="' + x.ID + '">' + (p.sure ? 'もう一度押すと外します（利用者一覧が見られなくなります）' : 'この人を外す') + '</button>';
      else ctrl = '<button type="button" class="sf-link" data-act="edit" data-id="' + x.ID + '">範囲を変える・外す</button>';
      return '<div class="cl-card sf-row"><div class="sf-who">' + face(x) + '<div><b>' + esc(x.名前 || '（名前なし）') + (x.自分 ? '（自分）' : '') + '</b><span class="sf-tags">' + tags + '</span></div></div>' + ctrl + '</div>';
    }).join('');
    el.innerHTML = html;
  }

  I.views.staff = viewStaff;
})();
