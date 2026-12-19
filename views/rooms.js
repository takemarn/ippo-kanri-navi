/* 部屋の図面ビュー（#rooms）。利用者一覧（#users）の「利用者を探す」のすぐ下の「施設の部屋ビュー」ボタンから入る。見出しは「モア一津屋 部屋のビュー一覧」
   目的: 非常勤の職員が出勤したとき、どの部屋にだれがいて、だれが入院中・退去予定・入居予定か、空室はどこかをパッと見られる
   並び: 今日の日付と人数のまとめ → 階へ飛ぶボタン → 色の見方 → 1階・2階・3階…を1ページに縦に続けて（階の名前はスクロール中も上に残る）
         → 図面にない部屋・部屋番号がない方（いれば）。部屋の中の名前を押すと、その方の利用者操作（#user）へ
   部屋の並び: views/rooms-layout.js（window.IPPO_ROOM_LAYOUT）。いまは管理シートの部屋番号から作った並び（位置は図面ではない）。図面ができたら、そのファイルだけ書きかえる
     並びが見本のままで利用者が本物（CLIENTS_API_URL あり）のときは、部屋番号から階と並びを自動で作る（autoLayout）
   利用者: 利用者一覧と同じ searchClients の全員の一覧（views/clients.js の loadAll。1分以内に読んだ分があれば先に出し、裏で読み直す）
     使う項目: 利用者ID・氏名・施設名・部屋番号・ステータス（居住中・入居予定・入院中・退居）と、あれば 入居日・退居日・入院中・入院日
     退居（もう出た方）は出さない。退居日が今日より後なら「退去予定」、入居予定は「入居予定」（入居日があれば日付も）
   GAS に新しい action は要らない（gas/clients の card_ に 入居日・退居日・入院中・入院日 を足した。無くても動く） */
(function () {
  'use strict';
  var I = window.IPPO, app = I.app, esc = I.esc;
  var K = I.clientsKit;
  if (!K) return;
  // 画面とボタンの名前は施設名入り（「モア一津屋 部屋のビュー一覧」）。施設名は見られる施設（K.facilities()）から取るので、施設が変わっても直さなくてよい。
  // 施設が2つ以上なら「部屋のビュー一覧」だけにする
  function title() { var f = K.facilities(); return (f.length === 1 ? f[0] + ' ' : '') + '部屋のビュー一覧'; }

  var WD = '日月火水木金土';
  function isDay(d) { return /^\d{4}-\d{2}-\d{2}$/.test(String(d || '')); }
  function toDate(d) { var m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(d); return new Date(+m[1], +m[2] - 1, +m[3]); }
  // 「12/28(月)」
  function md(d) { if (!isDay(d)) return ''; var x = toDate(d); return (x.getMonth() + 1) + '/' + x.getDate() + '(' + WD.charAt(x.getDay()) + ')'; }
  // 今日から何日後か（今日=0）
  function daysFrom(d) { return Math.round((toDate(d) - toDate(I.today())) / 86400000); }
  function soon(n) { return n === 0 ? '今日' : n === 1 ? '明日' : 'あと' + n + '日'; }

  // 部屋番号をくらべるための形: 全角を半角に、数字があれば数字だけ（「201号室」「２０１」「201」を同じ部屋にする）
  function roomKey(s) {
    var t = String(s || '').replace(/[０-９Ａ-Ｚａ-ｚ]/g, function (ch) { return String.fromCharCode(ch.charCodeAt(0) - 0xFEE0); }).trim();
    var m = t.match(/\d+/g);
    return m ? m.join('-') : t;
  }

  // 1人分の今の様子: 部屋のマスに出す札（cls は色）と、部屋全体の色を決める重み
  function personState(c) {
    var td = I.today(), tags = [], w = 1, cls = 'live';
    if (c.ステータス === '入居予定') {
      cls = 'plan'; w = 2;
      var inN = isDay(c.入居日) ? daysFrom(c.入居日) : null;
      tags.push({ cls: 'plan', t: '入居予定' + (inN !== null ? ' ' + md(c.入居日) : ''), s: inN !== null && inN >= 0 && inN <= 7 ? soon(inN) : '' });
      return { cls: cls, w: w, tags: tags, plan: true };
    }
    if (c.ステータス === '入院中' || c.入院中 === true || c.入院中 === '○') {
      cls = 'hosp'; w = 3;
      tags.push({ cls: 'hosp', t: '入院中' + (isDay(c.入院日) ? ' ' + md(c.入院日) + '〜' : ''), s: '' });
    }
    if (isDay(c.退居日) && c.退居日 > td) {
      var n = daysFrom(c.退居日);
      cls = 'leave'; w = 4;
      tags.push({ cls: 'leave', t: '退去予定 ' + md(c.退居日), s: n <= 14 ? soon(n) : '' });
    }
    return { cls: cls, w: w, tags: tags, plan: false };
  }

  function layoutFor(fac) { return (window.IPPO_ROOM_LAYOUT || {})[fac] || null; }
  // 使う図面: 書いてある並び。ただし並びが見本のまま・利用者が本物（gas/clients）のときは、本物の部屋番号と合わないので
  // 部屋番号から並びを作る（autoLayout）。図面が無い施設も同じ
  function pickLayout(fac, people) {
    var lay = layoutFor(fac);
    if (lay && !(lay.見本 && I.CLIENTS_LIVE)) return lay;
    return autoLayout(people);
  }
  // 部屋番号から並びを作る: 3けた以上の数字なら下2けたを除いた数を階にする（201→2階、1203→12階）。
  // 同じ階で番号のすき間（例: 201・203 があって 202 が無い）は空室として入れる（間が40部屋より広いときは入れない）。1行4部屋
  function autoLayout(people) {
    var floors = {}, other = [];
    people.forEach(function (c) {
      var k = c.部屋番号 ? roomKey(c.部屋番号) : '';
      if (/^\d{3,}$/.test(k)) { var f = String(+k.slice(0, -2)); (floors[f] = floors[f] || {})[+k] = 1; }
    });
    var keys = Object.keys(floors).sort(function (a, b) { return a - b; });
    if (!keys.length) return null;
    return { auto: true, 階: keys.map(function (f) {
      var nums = Object.keys(floors[f]).map(Number).sort(function (a, b) { return a - b; });
      var lo = nums[0], hi = nums[nums.length - 1], all = [];
      if (hi - lo <= 40) for (var n = lo; n <= hi; n++) all.push(n); else all = nums;
      var rows = [];
      for (var i = 0; i < all.length; i += 4) rows.push(all.slice(i, i + 4).map(String));
      return { 名前: f + '階', 並び: rows };
    }) };
  }

  // ---------- 画面 ----------
  function view() {
    var cur = K.cur();
    var t = title();
    K.EN[t] = 'ROOMS';
    app.innerHTML = K.shell(t, '入居者がいない部屋は「空室」として出します。', '#users',
      '<div id="rm-body">' + K.skel('部屋と入居者を読み込み中...', 3) + '</div>');
    var h1 = app.querySelector('.cl-head h1'); if (h1) h1.classList.add('rm-title'); // 施設名と「部屋のビュー一覧」の間で折り返す
    K.trackClicks(function (e) {
      var p = e.target.closest('[data-rm-client]');
      if (p) {
        var id = p.dataset.rmClient;
        cur.id = id; cur.card = (cur.all || []).filter(function (c) { return String(c.利用者ID) === id; })[0] || null;
        if (cur.card) { K.save(); location.hash = '#user'; }
        return;
      }
      var j = e.target.closest('[data-rm-jump]');
      if (j) {
        var el = document.getElementById(j.dataset.rmJump);
        if (el) el.scrollIntoView({ behavior: 'smooth', block: 'start' });
        return;
      }
      if (e.target.closest('#rm-reload')) run(true);
    });

    function draw(all) {
      var box = document.getElementById('rm-body'); if (!box) return;
      box.innerHTML = body(all);
    }
    function run(manual) {
      var box = document.getElementById('rm-body'); if (!box) return;
      var had = Array.isArray(cur.all);
      var old = had ? JSON.stringify(cur.all) : '';
      if (had) draw(cur.all); else box.innerHTML = K.skel('部屋と入居者を読み込み中...', 3);
      if (manual) { var b = document.getElementById('rm-reload'); if (b) { b.disabled = true; b.textContent = '読み込み中...'; } }
      // 出勤したときに最新が見られるよう、開くたびに読み直す（前の分があれば先に出しておく）
      K.loadAll(true).then(K.keep(function (all) {
        if (JSON.stringify(all) !== old || manual) draw(all);
        if (manual) I.toast('最新にしました');
      })).catch(K.keep(function (e) {
        if (had && e && e.code !== 401 && e.code !== 403) { draw(cur.all); I.toast('最新の一覧を読めませんでした。前に読んだ一覧を出しています'); }
        else K.showFail(document.getElementById('rm-body'), e, function () { run(); });
      }));
    }
    run();
  }

  function body(all) {
    var list = (all || []).filter(function (c) { return c.ステータス !== '退居' && c.ステータス !== '登録なし'; });
    var facs = [];
    list.forEach(function (c) { if (c.施設名 && facs.indexOf(c.施設名) < 0) facs.push(c.施設名); });
    K.facilities().forEach(function (f) { if (facs.indexOf(f) < 0 && layoutFor(f)) facs.push(f); });
    if (!facs.length) return K.emptyHtml('入居している方がいません', '利用者が登録されると、ここに部屋ごとに出ます。');
    var multi = facs.length > 1;
    return facs.map(function (f, i) { return facHtml(f, list.filter(function (c) { return c.施設名 === f; }), multi, i); }).join('');
  }

  function facHtml(fac, people, multi, fi) {
    var lay = pickLayout(fac, people);
    // 部屋番号ごとに人をまとめる
    var byRoom = {}, placed = {};
    people.forEach(function (c) {
      var k = c.部屋番号 ? roomKey(c.部屋番号) : '';
      if (!k) return;
      (byRoom[k] = byRoom[k] || []).push(c);
    });
    // 数のまとめ
    var cnt = { live: 0, hosp: 0, leave: 0, plan: 0, empty: 0 };
    people.forEach(function (c) {
      var s = personState(c);
      if (s.plan) cnt.plan++; else cnt.live++;
      s.tags.forEach(function (t) { if (t.cls === 'hosp') cnt.hosp++; if (t.cls === 'leave') cnt.leave++; });
    });

    var floors = lay ? lay.階 || [] : [];
    var floorHtml = floors.map(function (fl, i) {
      var cols = 1;
      (fl.並び || []).forEach(function (row) { if (!(row.length === 1 && /^=/.test(row[0]))) cols = Math.max(cols, row.length); });
      var floorPeople = 0, floorEmpty = 0;
      var cells = (fl.並び || []).map(function (row) {
        if (row.length === 1 && /^=/.test(row[0])) return '<div class="rm-hall" style="grid-column:1 / -1">' + esc(row[0].slice(1)) + '</div>';
        var html = row.map(function (cell) {
          var s = String(cell == null ? '' : cell);
          if (!s) return '<div class="rm-gap" aria-hidden="true"></div>';
          if (s.charAt(0) === '#') return '<div class="rm-place">' + esc(s.slice(1)) + '</div>';
          var k = roomKey(s), who = byRoom[k] || [];
          placed[k] = 1;
          var now = who.filter(function (c) { return !personState(c).plan; });
          floorPeople += now.length;
          if (!now.length) { floorEmpty++; cnt.empty++; }
          return roomHtml(s, who);
        }).join('');
        // 短い行は右をすき間で埋める
        for (var n = row.length; n < cols; n++) html += '<div class="rm-gap" aria-hidden="true"></div>';
        return html;
      }).join('');
      var id = 'rm-f' + fi + '-' + i;
      return '<section class="rm-floor" id="' + id + '" aria-label="' + esc(fl.名前) + '">' +
        '<h2 class="rm-fh"><b>' + esc(fl.名前) + '</b><span>' + floorPeople + '名' + (floorEmpty ? '・空室' + floorEmpty : '') + '</span></h2>' +
        '<div class="rm-grid" style="grid-template-columns:repeat(' + cols + ', minmax(0, 1fr))">' + cells + '</div></section>';
    }).join('');

    // 図面にない部屋・部屋番号がない方
    var rest = people.filter(function (c) { var k = c.部屋番号 ? roomKey(c.部屋番号) : ''; return !k || !placed[k]; });
    var restHtml = rest.length ? '<section class="rm-floor rm-rest" id="rm-f' + fi + '-rest" aria-label="図面にない部屋">' +
      '<h2 class="rm-fh"><b>' + (floors.length ? '図面にない部屋' : '部屋ごとの一覧') + '</b><span>' + rest.length + '名</span></h2>' +
      (floors.length ? '<p class="rm-note">部屋番号がない方や、図面に書いていない部屋の方です。</p>' : '') +
      '<div class="rm-restlist">' + rest.slice().sort(function (a, b) { return roomKey(a.部屋番号).localeCompare(roomKey(b.部屋番号), 'ja', { numeric: true }); })
        .map(function (c) { return roomHtml(c.部屋番号 || '部屋番号なし', [c], true); }).join('') + '</div></section>' : '';

    var jumps = floors.map(function (fl, i) { return '<button type="button" class="rm-jump" data-rm-jump="rm-f' + fi + '-' + i + '">' + esc(fl.名前) + '</button>'; }).join('') +
      (rest.length && floors.length ? '<button type="button" class="rm-jump" data-rm-jump="rm-f' + fi + '-rest">図面にない部屋</button>' : '');

    var t = I.today();
    return '<div class="rm-fac">' +
      (multi ? '<h2 class="rm-facname">' + esc(fac) + '</h2>' : '') +
      (fi === 0 ? '<div class="rm-top"><p class="rm-date"><b>' + md(t).replace('/', '月').replace('(', '日(') + '</b>の時点<span>' + esc(fac) + '</span></p>' +
        '<button type="button" class="rm-reload" id="rm-reload">最新にする</button></div>' : '') +
      '<div class="rm-sum">' +
        sumBox('live', '入居中', cnt.live) + sumBox('hosp', '入院中', cnt.hosp) + sumBox('leave', '退去予定', cnt.leave) +
        sumBox('plan', '入居予定', cnt.plan) + (floors.length ? sumBox('empty', '空室', cnt.empty) : '') +
      '</div>' +
      (jumps ? '<div class="rm-jumps" role="group" aria-label="階へ移動">' + jumps + '</div>' : '') +
      (fi === 0 ? legend() : '') +
      (lay && lay.見本 ? '<p class="rm-sample">部屋の並びはいまは見本です（実際の図面ができたら差し替えます）。</p>' : '') +
      (lay && lay.auto ? '<p class="rm-sample">図面はまだ登録されていないので、部屋番号から階と並びを作っています（番号のすき間は空室として出しています）。</p>' : '') +
      (!lay ? '<p class="rm-sample">この施設の図面はまだ登録されていません。部屋番号の順に並べています。</p>' : '') +
      floorHtml + restHtml + '</div>';
  }
  function sumBox(cls, label, n) { return '<div class="rm-sb ' + cls + '"><b>' + n + '</b><span>' + esc(label) + '</span></div>'; }
  function legend() {
    return '<p class="rm-legend" aria-label="色の見方"><span class="live">入居中</span><span class="hosp">入院中</span><span class="leave">退去予定</span><span class="plan">入居予定</span><span class="empty">空室</span></p>';
  }

  // 1部屋のマス。住んでいる方を上に、入居予定の方を下に（退去する方と入れかわりで入る方がいるときは両方出る）
  function roomHtml(label, who, wide) {
    var ss = who.map(function (c) { return { c: c, s: personState(c) }; });
    ss.sort(function (a, b) { return (a.s.plan ? 1 : 0) - (b.s.plan ? 1 : 0); });
    var now = ss.filter(function (x) { return !x.s.plan; });
    var cls = now.length ? now.reduce(function (m, x) { return x.s.w > m.w ? x.s : m; }, now[0].s).cls : (ss.length ? 'plan empty' : 'empty');
    var people = ss.map(function (x) {
      var c = x.c;
      return '<button type="button" class="rm-p' + (x.s.plan ? ' is-plan' : '') + '" data-rm-client="' + esc(c.利用者ID) + '" aria-label="' + esc(c.氏名) + '様の操作へ">' +
        '<b class="rm-name">' + esc(c.氏名) + '<small>様</small></b>' +
        x.s.tags.map(function (t) { return '<span class="rm-tag ' + t.cls + '">' + esc(t.t) + (t.s ? '<em>' + esc(t.s) + '</em>' : '') + '</span>'; }).join('') +
        '</button>';
    }).join('');
    return '<div class="rm-room ' + cls + (wide ? ' wide' : '') + '"><span class="rm-no">' + esc(label) + '</span>' +
      (now.length ? '' : '<span class="rm-empty">空室</span>') + people + '</div>';
  }

  I.views.rooms = view;
})();
