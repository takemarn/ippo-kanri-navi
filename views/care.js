/* 申し送り・施設記録・往診・訪問歯科・鍼灸・訪問美容 を書く画面（#user-note）と、施設の全員の申し送り一覧（#handover）
   入口: 利用者操作（#user）の記録を書くタイル・記録一覧（#user-records）の種類のタブの「書く」（cur.note に種類が入る）／
     利用者管理（#users）と検索結果（#users-result）の施設のカード（cur.hfac に施設名）
   保存先: 看護記録と同じ gas/visit-records の「申し送りなど」シート（addNoteRecord）。写真は看護記録と同じ uploadVisitPhoto
   使える人: 看護記録と同じ「職員」シートで ○ の人。名前の確かめと申請は views/visit.js の I.visitEnsure を使う
   申し送り一覧は searchRecords に 種別 ['申し送り'] で読む（新しい順）。施設の名前は cur.hfac */
(function () {
  'use strict';
  var I = window.IPPO, app = I.app, api = I.api, esc = I.esc, toast = I.toast;
  var K = I.clientsKit;
  if (!K) return;

  // 種類ごとの「相手」欄の言い方（無い種類は欄を出さない）と、内容の例
  var OTHER = { 往診: '医師・医療機関', 訪問歯科: '歯科（歯科医師・衛生士）', 鍼灸: '施術した人', 訪問美容: '業者・担当の人' };
  var HINT = {
    申し送り: '次の人に伝えたいこと（様子の変化・家族からの連絡・気をつけることなど）',
    施設記録: '居室・設備・持ち物のことなど',
    往診: '診察の内容・処方の変更・次の往診日など',
    訪問歯科: '口の中の様子・したこと・次回の予定など',
    鍼灸: '施術した場所・本人の様子・次回の予定など',
    訪問美容: 'カット・カラーなどしたこと・次回の予定など'
  };
  var MAX_LEN = 2000, MAX_PHOTOS = 4, MAX_SIDE = 1600, MAX_FILE = 2 * 1024 * 1024;

  function $(id) { return document.getElementById('n-' + id); }
  function nowHM() { var d = new Date(); return ('0' + d.getHours()).slice(-2) + ':' + ('0' + d.getMinutes()).slice(-2); }
  function ymd(d) { return d.getFullYear() + '-' + ('0' + (d.getMonth() + 1)).slice(-2) + '-' + ('0' + d.getDate()).slice(-2); }
  function daysAgo(n) { var d = new Date(); d.setDate(d.getDate() - n); return ymd(d); }

  // 写真を縮める（看護記録と同じ: 長い辺1600px・2MBまでの JPEG）
  function bytes(u) { var b = u.slice(u.indexOf(',') + 1); return Math.floor(b.length * 3 / 4); }
  function shrink(f) {
    return new Promise(function (ok, ng) {
      var url = URL.createObjectURL(f), img = new Image();
      img.onload = function () {
        URL.revokeObjectURL(url);
        var k = Math.min(1, MAX_SIDE / Math.max(img.naturalWidth, img.naturalHeight)), c = document.createElement('canvas');
        c.width = Math.max(1, Math.round(img.naturalWidth * k)); c.height = Math.max(1, Math.round(img.naturalHeight * k));
        var x = c.getContext('2d'); x.fillStyle = '#fff'; x.fillRect(0, 0, c.width, c.height); x.drawImage(img, 0, 0, c.width, c.height);
        var q = 0.85, out = c.toDataURL('image/jpeg', q);
        while (bytes(out) > MAX_FILE && q > 0.4) { q -= 0.15; out = c.toDataURL('image/jpeg', q); }
        if (bytes(out) > MAX_FILE) ng(new Error('写真が大きすぎます')); else ok(out);
      };
      img.onerror = function () { URL.revokeObjectURL(url); ng(new Error('この写真は読めませんでした')); };
      img.src = url;
    });
  }

  // ---------- 見本モード: GAS の addCareRecord と同じ決まりで確かめる ----------
  var demoSent = {};
  if (I.DEMO && I.demo) {
    I.demo.addNoteRecord = function (q, me) {
      if (q.送信ID && demoSent[q.送信ID]) return demoSent[q.送信ID];
      var e = [];
      if (K.NOTE_KINDS.indexOf(q.種別) < 0) e.push('記録の種類が正しくありません');
      if (!/^\d{4}-\d{2}-\d{2}$/.test(q.記録日 || '')) e.push('記録日を入れてください');
      else if (q.記録日 > I.today()) e.push('記録日は今日までの日付にしてください');
      if (q.時刻 && !/^\d{2}:\d{2}$/.test(q.時刻)) e.push('時刻の形が正しくありません');
      if (!String(q.内容 || '').trim()) e.push('内容を書いてください');
      if (String(q.内容 || '').length > MAX_LEN) e.push('内容は' + MAX_LEN + '文字までにしてください');
      if (e.length) { var x = new Error('入力を確かめてください'); x.code = 400; x.details = e; throw x; }
      var memo = [q.時刻, q.相手].filter(Boolean).join('　');
      var rec = I.demo.addRecord({ 利用者ID: q.利用者ID, 種別: q.種別, 記録日: q.記録日, 記録担当者: me.氏名, メモ: (memo ? memo + '\n' : '') + q.内容.trim(), 大事: q.種別 === '申し送り' && !!q.大事 }, me);
      var r = { 記録ID: rec.記録ID };
      if (q.送信ID) demoSent[q.送信ID] = r;
      return r;
    };
  }

  // ---------- 書く画面（#user-note） ----------
  function viewNote() {
    if (!K.needClient()) return;
    if (K.RO && !K.VISIT) { location.replace('#user'); return; }
    var kind = K.NOTE_KINDS.indexOf(K.cur().note) >= 0 ? K.cur().note : '申し送り';
    // 本人の名前（職員シート）を確かめる。まだ ○ が無い人には、看護記録と同じ名前の申請を出す（views/visit.js）
    if (I.visitEnsure) return I.visitEnsure(kind, function (w) { draw(kind, w || {}); }, viewNote);
    draw(kind, {});
  }

  function draw(kind, who) {
    var cur = K.cur(), c = cur.card || {};
    var myName = who.氏名 || (I.state.me && I.state.me.氏名) || '';
    var dkey = 'ippo.note.draft.' + kind + '.' + cur.id;
    var d = null;
    try { d = JSON.parse(sessionStorage.getItem(dkey) || 'null'); } catch (_) {}
    var restored = !!d;
    d = d || {};
    var photos = [];
    var isHo = kind === '申し送り', other = OTHER[kind];

    app.innerHTML = K.shell(kind, (isHo ? '利用者さんのことで、次の人に伝えたいことを書きます。' : '') + (restored ? '' : '書きかけは自動で残ります。'), '#user',
      K.clientCard(c) +
      (restored ? '<p class="cl-warn vs-restored">書きかけを戻しました。<button type="button" class="cl-mini" id="n-clear">消して書き直す</button></p>' : '') +
      '<form id="n-form" class="cl-form vs-form" novalidate>' +
      '<section class="cl-card vs-card">' + K.lab(kind, K.EN[kind] || '', false, 'h2') +
        '<div class="vs-grid">' +
          '<div class="vs-f"><span class="vs-l">日付</span><input type="date" id="n-記録日" class="cl-input" value="' + esc(d.記録日 || I.today()) + '" max="' + I.today() + '"></div>' +
          '<div class="vs-f"><span class="vs-l">時刻（なくてよい）</span><span class="vs-time"><input type="time" id="n-時刻" class="cl-input" value="' + esc(d.時刻 != null ? d.時刻 : nowHM()) + '"><button type="button" class="cl-mini" id="n-now">今</button></span></div>' +
        '</div>' +
        (other ? '<div class="vs-f vs-row"><span class="vs-l">' + esc(other) + '（なくてよい）</span><input id="n-相手" class="cl-input" maxlength="50" autocomplete="off" value="' + esc(d.相手 || '') + '"></div>' : '') +
        '<div class="vs-f vs-row"><span class="vs-l">書いた人</span><p class="vs-me">' + esc(myName) + '</p></div>' +
        (isHo ? '<div class="vs-f vs-row"><span class="vs-l">大事なこと</span>' + K.chips('imp', ['大事'], d.大事 ? ['大事'] : [], false, '大事') +
          '<p class="cl-desc">付けると、申し送り一覧で目立ちます。</p></div>' : '') +
        '<div class="vs-f vs-row"><span class="vs-l">内容</span><textarea id="n-内容" class="cl-input" rows="7" maxlength="' + MAX_LEN + '" placeholder="' + esc(HINT[kind] || '') + '">' + esc(d.内容 || '') + '</textarea>' +
        '<p class="cl-memo-f"><span id="n-saved"></span><span id="n-len">' + (d.内容 || '').length + '文字</span></p></div>' +
      '</section>' +
      '<section class="cl-card vs-card">' + K.lab('写真', 'PHOTO', false, 'h2') + '<div class="vs-photos" id="n-photos"></div>' +
        '<label class="cl-mini vs-addph"><input type="file" id="n-file" accept="image/*" capture="environment" hidden>写真を撮る・選ぶ</label>' +
        '<p class="cl-desc">' + MAX_PHOTOS + '枚まで（なくてよい）。送ったあと、この端末には残りません。</p></section>' +
      '<div id="n-err"></div>' +
      '<button type="submit" class="cl-go">登録する</button>' +
      '</form><div id="n-after"></div>');
    K.fillPhotos();

    var form = $('form');
    K.trackClicks(function (e) {
      if (e.target.closest('.cl-chip') && form.contains(e.target)) { K.onChipTap(e); saveSoon(); }
      var rm = e.target.closest('[data-rmph]');
      if (rm) { photos.splice(Number(rm.dataset.rmph), 1); drawPhotos(); }
    });
    if ($('clear')) $('clear').addEventListener('click', function () {
      try { sessionStorage.removeItem(dkey); } catch (_) {}
      I.route ? I.route() : location.reload();
    });
    $('now').addEventListener('click', function () { $('時刻').value = nowHM(); saveSoon(); });
    $('内容').addEventListener('input', function () { $('len').textContent = this.value.length + '文字'; });
    form.addEventListener('input', saveSoon);
    form.addEventListener('change', saveSoon);

    $('file').addEventListener('change', function () {
      var f = this.files && this.files[0]; this.value = '';
      if (!f) return;
      if (photos.length >= MAX_PHOTOS) { toast('写真は' + MAX_PHOTOS + '枚までです'); return; }
      shrink(f).then(function (url) { photos.push({ url: url }); drawPhotos(); }, function (x) { toast(x.message); });
    });
    function drawPhotos() {
      $('photos').innerHTML = photos.map(function (p, i) {
        return '<span class="vs-ph"><img alt="写真' + (i + 1) + '" src="' + p.url + '"><button type="button" data-rmph="' + i + '" aria-label="写真' + (i + 1) + 'を外す">×</button></span>';
      }).join('');
    }

    function collect() {
      var val = function (id) { var el = $(id); return el ? el.value.trim() : ''; };
      return { 利用者ID: cur.id, 利用者名: c.氏名 || '', 種別: kind, 記録日: val('記録日'), 時刻: val('時刻'), 相手: val('相手'),
        内容: val('内容'), 大事: isHo && !!K.readChips(form, 'imp').length };
    }
    var saveT = 0;
    function saveSoon() {
      clearTimeout(saveT);
      saveT = setTimeout(function () {
        try { sessionStorage.setItem(dkey, JSON.stringify(collect())); } catch (_) {}
        var s = $('saved'); if (s) s.textContent = '書きかけを保存しました';
      }, 600);
    }
    I.cleanup.push(function () { clearTimeout(saveT); });

    form.addEventListener('submit', function (e) {
      e.preventDefault();
      var x = collect(), errs = [];
      if (!x.記録日) errs.push('日付を入れてください');
      else if (x.記録日 > I.today()) errs.push('日付は今日までにしてください');
      if (!x.内容) errs.push('内容を書いてください');
      if (errs.length) { $('err').innerHTML = I.errorsBox(errs); $('err').scrollIntoView({ block: 'center' }); return; }
      $('err').innerHTML = '';
      confirmCard(x);
    });

    function dl(k, v, html) { return v ? '<dt>' + esc(k) + '</dt><dd>' + (html ? v : esc(v)) + '</dd>' : ''; } // html: dayText で作った文はそのまま
    function confirmCard(x) {
      form.hidden = true;
      try { history.pushState({ ippoStep: 'confirm' }, ''); } catch (_) {}
      $('after').innerHTML =
        '<section class="cl-card vs-confirm" aria-labelledby="n-cf-h"><h2 id="n-cf-h" class="vs-cf-h">この内容で登録しますか？</h2><dl class="vs-dl">' +
          dl('利用者', c.氏名 || '') + dl('種類', kind + (x.大事 ? '（大事）' : '')) + dl('日時', K.dayText(x.記録日) + (x.時刻 ? '　' + esc(x.時刻) : ''), true) +
          dl(other || '', x.相手) + dl('書いた人', myName) + dl('内容', x.内容) + dl('写真', photos.length ? photos.length + '枚' : '') +
        '</dl><div class="errors" id="n-senderr" role="alert" hidden></div></section>' +
        '<button type="button" class="cl-go" id="n-go">この内容で登録</button>' +
        '<button type="button" class="cl-mini vs-fix" id="n-fix">戻って直す</button>';
      window.scrollTo(0, 0);
      $('fix').addEventListener('click', function () { if (history.state && history.state.ippoStep === 'confirm') history.back(); else backToForm(); });
      $('go').addEventListener('click', function () { send(x); });
    }
    function backToForm() { $('after').innerHTML = ''; form.hidden = false; }
    function onPop() { if (form.hidden && $('go')) backToForm(); }
    window.addEventListener('popstate', onPop);
    I.cleanup.push(function () { window.removeEventListener('popstate', onPop); });

    function send(x) {
      var go = $('go'), fix = $('fix'), box = $('senderr');
      go.disabled = true; fix.disabled = true; box.hidden = true; go.textContent = '登録中…';
      I.busy(true);
      var g = I.gen, chain = Promise.resolve();
      photos.forEach(function (p) {
        chain = chain.then(function () {
          if (p.id) return;
          return api('uploadVisitPhoto', { ファイル: p.url, 利用者ID: cur.id }).then(function (r) {
            if (!r || !r.添付ファイルID) throw new Error('写真を送れませんでした');
            p.id = r.添付ファイルID;
          });
        });
      });
      chain.then(function () {
        var data = Object.assign({}, x, { 写真: photos.map(function (p) { return p.id; }) });
        data.送信ID = K.sendIdFor(data);
        return api('addNoteRecord', data);
      }).then(function () {
        I.busy(false); K.forgetSend();
        clearTimeout(saveT); try { sessionStorage.removeItem(dkey); } catch (_) {}
        toast(kind + 'を登録しました');
        if (g !== I.gen) return;
        try { if (history.state && history.state.ippoStep === 'confirm') history.replaceState({ ippoStep: 'done' }, ''); } catch (_) {}
        $('after').innerHTML =
          '<section class="cl-card vs-done"><svg class="vs-done-ic" viewBox="0 0 48 48" aria-hidden="true"><circle cx="24" cy="24" r="21"/><path d="M14 24.5l7 7 13-14"/></svg>' +
          '<h2>' + esc(kind) + 'を登録しました</h2><p>' + esc(c.氏名 || '') + '　' + K.dayText(x.記録日) + (x.時刻 ? '　' + esc(x.時刻) : '') + '</p></section>' +
          '<a class="cl-go" href="#user-records">この方の記録を見る</a>' +
          '<a class="cl-mini vs-fix" href="#user">利用者操作に戻る</a>';
        window.scrollTo(0, 0);
      }).catch(function (er) {
        I.busy(false);
        if (g !== I.gen) { toast((er && er.message) || '登録できませんでした'); return; }
        go.disabled = false; fix.disabled = false; go.textContent = 'もう一度登録する';
        var list = er && er.details && er.details.length ? er.details : [];
        box.innerHTML = '<strong>' + esc((er && er.message) || '登録できませんでした') + '</strong>' +
          (list.length ? '<ul>' + list.map(function (t) { return '<li>' + esc(t) + '</li>'; }).join('') + '</ul>' : '<p>通信の状態を確かめて、もう一度登録してください。書いた内容は残っています。</p>');
        box.hidden = false;
      });
    }
  }

  // ---------- 施設の全員の申し送り一覧（#handover） ----------
  // 絞り: 期間（はじめは7日前から今日）・大事だけ・文字。押すとその方の記録一覧へ
  var hq = null, hqFor = '';
  function viewHandover() {
    if (K.RO && !K.VISIT) { location.replace('#users'); return; }
    var cur = K.cur(), fac = cur.hfac || K.facilities()[0] || '';
    if (!hq || hqFor !== fac) { hq = { 開始日: daysAgo(7), 終了日: '', 単日: '', 文字: '', 大事: false }; hqFor = fac; }
    var back = cur.list && cur.list.length ? '#users-result' : '#users';
    app.innerHTML = K.shell('申し送り一覧', fac + 'の全員の申し送りを、新しい順に出しています。', back,
      '<details class="cl-card cl-fold"' + (hq.終了日 || hq.単日 || hq.文字 ? ' open' : '') + '><summary>' + K.lab('しぼりこみ', 'FILTER', false, 'span') + '</summary>' +
        K.dateRange(hq) +
        '<label class="cl-lab">言葉で探す<input id="h-word" class="cl-input" type="search" autocomplete="off" placeholder="例: 発熱、家族、書いた人の名前" value="' + esc(hq.文字) + '"></label>' +
        '<button type="button" class="cl-go" id="h-run">この条件で出す</button></details>' +
      K.chips('h-imp', ['大事だけ'], hq.大事 ? ['大事だけ'] : [], false, '大事だけ') +
      '<p class="cl-note">申し送りを書くときは、利用者を選んで「この方の記録を書く」の「申し送り」から書けます。</p>' +
      '<div id="h-err"></div><div id="h-n"></div><div id="h-list"></div>');
    function run() {
      var el = document.getElementById('h-list'); if (!el) return;
      el.innerHTML = K.skel('申し送りを読み込み中...', 3);
      api('searchRecords', { 種別: ['申し送り'], 施設: fac ? [fac] : [], 開始日: hq.開始日, 終了日: hq.終了日, 単日: hq.単日, 文字: hq.文字 }).then(K.keep(function (r) {
        var list = (r.一覧 || []).filter(function (x) { return (!x.施設名 || !fac || x.施設名 === fac) && (!hq.大事 || x.大事); });
        // 利用者一覧で読んだ方は、名前を押せるようにする（一覧に無い方は名前だけ）
        document.getElementById('h-n').innerHTML = '<span class="cl-count">' + list.length + '件</span>';
        el.innerHTML = list.length ? K.recList(list, true) : K.emptyHtml('申し送りはありません', hq.大事 ? '「大事だけ」を外すと、ほかの申し送りも出ます。' : '期間を広げると、前の申し送りも出ます。');
        el.querySelectorAll('[data-rec]').forEach(function (card) {
          var rec = list.filter(function (x) { return x.記録ID === card.dataset.rec; })[0];
          var c = rec && (cur.list || []).filter(function (x) { return x.利用者ID === rec.利用者ID; })[0];
          if (c) { card.classList.add('cl-rec-link'); card.dataset.goclient = c.利用者ID; card.setAttribute('role', 'link'); card.tabIndex = 0; }
        });
      })).catch(function (e) { K.showFail(el, e, run); });
    }
    K.trackClicks(function (e) {
      if (e.target.closest('[data-chips="h-imp"]')) { K.onChipTap(e); hq.大事 = !!K.readChips(app, 'h-imp').length; run(); return; }
      if (e.target.closest('#h-run')) {
        var q = Object.assign(K.readRange(), { 文字: document.getElementById('h-word').value.trim(), 大事: hq.大事 });
        var bad = K.rangeError(q);
        document.getElementById('h-err').innerHTML = bad ? I.errorsBox([bad]) : '';
        if (bad) return;
        if (!q.開始日 && !q.終了日 && !q.単日) q.開始日 = daysAgo(7);
        hq = q; run(); return;
      }
      var g = e.target.closest('[data-goclient]');
      if (g) {
        cur.id = g.dataset.goclient; cur.card = (cur.list || []).filter(function (x) { return x.利用者ID === cur.id; })[0]; K.save();
        location.hash = '#user-records';
      }
    });
    run();
  }

  I.views['user-note'] = viewNote;
  I.views.handover = viewHandover;
})();
