/* バイタルのグラフ（#user-vitals）。看護記録のバイタルを、項目ごとの小さなグラフで見る
   入口: 利用者操作（#user）の「バイタルのグラフ」と、看護記録（#user-visit）のバイタルの欄。看護でも介護でも、記録を書ける職員なら見られる
   ・期間は 1か月／3か月／6か月（月ごとに visitMonth を読んで並べる。GAS は報告書の下書きと同じもの）
   ・体温・血圧（上と下）・脈拍・SpO2。呼吸・血糖値・体重は記録がある期間だけ出す
   ・うすい帯は「いつもの範囲」（看護記録の確認・報告書の下書きと同じ目安）。外れた点は赤い輪で囲む
   ・点をタップ（またはなぞる）と、その日の値と記録した職員が出る。下に数字の一覧もある
   介護のバイタル（介護サプリ）は、まだ入らない（介護記録をどうするか決まってから足す）
   GAS: visitMonth { 利用者ID, 年月 } → { 一覧 }（gas/visit-records） */
(function () {
  'use strict';
  var I = window.IPPO, app = I.app, api = I.api, esc = I.esc;
  var K = I.clientsKit;
  if (!K) return;

  // いつもの範囲（views/report.js・views/visit.js と同じ目安）
  var USUAL = { 体温: [35, 37.5], 血圧高: [90, 160], 血圧低: [50, 100], 脈拍: [50, 110], SpO2: [93, 100], 呼吸: [12, 24] };
  // [見出し, 単位, 線: [[列, 名前, 色]], 小数, いつも出すか]
  var CHARTS = [
    ['体温', '℃', [['体温', '体温', '#257de0']], 1, true],
    ['血圧', 'mmHg', [['血圧高', '上', '#257de0'], ['血圧低', '下', '#f47230']], 0, true],
    ['脈拍', '回/分', [['脈拍', '脈拍', '#257de0']], 0, true],
    ['SpO2', '%', [['SpO2', 'SpO2', '#257de0']], 0, true],
    ['呼吸', '回/分', [['呼吸', '呼吸', '#257de0']], 0, false],
    ['血糖値', 'mg/dL', [['血糖値', '血糖値', '#257de0']], 0, false],
    ['体重', 'kg', [['体重', '体重', '#257de0']], 1, false]
  ];
  var RED = '#dc3c3d';
  var months = 3; // 見ている期間（画面を移っても同じ）

  function ymOf(d) { return d.getFullYear() + '-' + ('0' + (d.getMonth() + 1)).slice(-2); }
  function num(v) { return v === '' || v == null || isNaN(Number(v)) ? null : Number(v); }
  function md(d) { var m = /^\d{4}-(\d{2})-(\d{2})$/.exec(d || ''); return m ? +m[1] + '/' + (+m[2]) : d; }
  function t(d) { var m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(d); return m ? new Date(+m[1], +m[2] - 1, +m[3]).getTime() : NaN; }
  function fmt(v, dec) { return v == null ? '' : dec ? v.toFixed(dec) : String(Math.round(v)); }
  function out(k, v) { var u = USUAL[k]; return !!u && v != null && (v < u[0] || v > u[1]); }

  function view() {
    if (!K.needClient()) return;
    var cur = K.cur();
    // 居宅の方（KP-番号。利用者操作の画面が無い）は、看護記録の画面から開くので看護記録に戻る
    var back = /^KP-/.test(String(cur.id || '')) ? '#user-visit' : '#user';
    app.innerHTML = K.shell('バイタルのグラフ', '看護記録のバイタルの変わり方を見ます。点をタップすると、その日の値が出ます。', back,
      K.clientCard(cur.card) +
      '<div class="vg-period" role="group" aria-label="期間">' + [1, 3, 6].map(function (n) {
        return '<button type="button" class="cl-chip' + (n === months ? ' on' : '') + '" data-m="' + n + '" aria-pressed="' + (n === months) + '">' + n + 'か月</button>';
      }).join('') + '</div>' +
      '<div id="vg-body">' + K.skel(3) + '</div>');
    K.fillPhotos && K.fillPhotos();
    app.querySelectorAll('.vg-period .cl-chip').forEach(function (b) {
      b.addEventListener('click', function () { months = +b.dataset.m; view(); });
    });
    load(cur);
  }

  function load(cur) {
    var g = I.gen, today = new Date(I.today() + 'T00:00:00'), list = [];
    for (var i = months - 1; i >= 0; i--) list.push(ymOf(new Date(today.getFullYear(), today.getMonth() - i, 1)));
    var from = new Date(today.getFullYear(), today.getMonth() - months + 1, 1);
    Promise.all(list.map(function (ym) { return api('visitMonth', { 利用者ID: cur.id, 年月: ym }); })).then(function (rs) {
      if (g !== I.gen) return;
      var rows = [];
      rs.forEach(function (r) { (r.一覧 || []).forEach(function (x) { rows.push(x); }); });
      draw(rows, from.getTime(), today.getTime() + 86400000);
    }).catch(function (e) {
      if (g !== I.gen) return;
      var b = document.getElementById('vg-body'); if (b) b.innerHTML = K.failHtml(e);
    });
  }

  function draw(rows, x0, x1) {
    var body = document.getElementById('vg-body');
    if (!body) return;
    rows = rows.filter(function (r) { return !isNaN(t(r.訪問日)); });
    var shown = CHARTS.filter(function (c) {
      var has = rows.some(function (r) { return c[2].some(function (s) { return num(r[s[0]]) != null; }); });
      return c[4] || has;
    });
    if (!rows.length) { body.innerHTML = K.emptyHtml('この期間の看護記録はまだありません。'); return; }
    body.innerHTML = shown.map(function (c, ci) {
      return '<section class="cl-card vg-card"><div class="vg-h"><h2>' + esc(c[0]) + '<small>' + esc(c[1]) + '</small></h2>' +
        (c[2].length > 1 ? '<span class="vg-legend">' + c[2].map(function (s) { return '<i style="background:' + s[2] + '"></i>' + esc(s[1]); }).join('') + '</span>' : '') +
        '</div><div class="vg-plot" data-c="' + ci + '"></div><p class="vg-tip" aria-live="polite"></p></section>';
    }).join('') +
      '<details class="cl-card cl-fold vg-table"><summary>数字の一覧（' + rows.length + '回）</summary>' + table(rows, shown) + '</details>' +
      '<p class="cl-desc">うすい帯は「いつもの範囲」の目安です。赤い輪の点は範囲の外です。介護さんが測ったバイタル（介護サプリ）は、まだ入っていません。</p>';
    body.querySelectorAll('.vg-plot').forEach(function (el) { plot(el, shown[+el.dataset.c], rows, x0, x1); });
  }

  function table(rows, shown) {
    var cols = [];
    shown.forEach(function (c) { c[2].forEach(function (s) { cols.push([s[0], c[2].length > 1 ? c[0] + s[1] : s[1], c[3]]); }); });
    return '<div class="vg-tw"><table><thead><tr><th>日付</th>' + cols.map(function (c) { return '<th>' + esc(c[1]) + '</th>'; }).join('') + '<th>記録</th></tr></thead><tbody>' +
      rows.slice().reverse().map(function (r) {
        return '<tr><td>' + esc(md(r.訪問日)) + ' ' + esc(r.開始 || '') + '</td>' + cols.map(function (c) {
          var v = num(r[c[0]]);
          return '<td' + (out(c[0], v) ? ' class="vg-out"' : '') + '>' + (out(c[0], v) ? '<span aria-label="範囲外">!</span>' : '') + esc(fmt(v, c[2])) + '</td>';
        }).join('') + '<td>' + esc(r.職員名 || '') + '</td></tr>';
      }).join('') + '</tbody></table></div>';
  }

  // 1つのグラフ（SVG）。横は日付、縦は値。いつもの範囲を帯で、外れた点を赤い輪で
  function plot(el, c, rows, x0, x1) {
    var W = Math.max(260, el.clientWidth || 320), H = 150, L = 34, R = 10, T = 10, B = 22;
    var pts = c[2].map(function (s) {
      return rows.map(function (r) { return { x: t(r.訪問日) + (parseInt((r.開始 || '0').slice(0, 2), 10) || 0) * 3600000, v: num(r[s[0]]), r: r }; })
        .filter(function (p) { return p.v != null; }).sort(function (a, b) { return a.x - b.x; });
    });
    var vals = [].concat.apply([], pts.map(function (p) { return p.map(function (q) { return q.v; }); }));
    if (!vals.length) { el.innerHTML = '<p class="vg-none">この期間は記録がありません</p>'; return; }
    var lo = Math.min.apply(null, vals), hi = Math.max.apply(null, vals);
    c[2].forEach(function (s) { var u = USUAL[s[0]]; if (u) { lo = Math.min(lo, u[0]); hi = Math.max(hi, u[1]); } });
    if (c[0] === 'SpO2') hi = 100;
    var pad = (hi - lo) * 0.08 || 1; lo -= pad; hi += c[0] === 'SpO2' ? 0 : pad;
    var X = function (x) { return L + (x - x0) / (x1 - x0) * (W - L - R); };
    var Y = function (v) { return T + (hi - v) / (hi - lo) * (H - T - B); };
    var s = '<svg viewBox="0 0 ' + W + ' ' + H + '" width="100%" height="' + H + '" role="img" aria-label="' + esc(c[0]) + 'のグラフ">';
    // いつもの範囲の帯
    c[2].forEach(function (sr) {
      var u = USUAL[sr[0]]; if (!u) return;
      var y1 = Y(Math.min(u[1], hi)), y2 = Y(Math.max(u[0], lo));
      s += '<rect x="' + L + '" y="' + y1 + '" width="' + (W - L - R) + '" height="' + Math.max(0, y2 - y1) + '" fill="' + sr[2] + '" opacity=".07"/>';
    });
    // 目盛り（縦4本・横は月のはじめ）
    // 目盛りはきりのいい数で（0.5・1・2・5・10・20…きざみ）
    var raw = (hi - lo) / 4, mag = Math.pow(10, Math.floor(Math.log(raw) / Math.LN10)), step = [1, 2, 5, 10].map(function (k) { return k * mag; }).filter(function (k) { return k >= raw; })[0];
    var tdec = step < 1 ? 1 : 0;
    for (var v = Math.ceil(lo / step) * step; v <= hi + 1e-9; v += step) {
      var y = Y(v);
      s += '<line x1="' + L + '" x2="' + (W - R) + '" y1="' + y + '" y2="' + y + '" stroke="#e7e9ef"/>' +
        '<text x="' + (L - 4) + '" y="' + (y + 3) + '" text-anchor="end" class="vg-ax">' + fmt(v, tdec) + '</text>';
    }
    var d0 = new Date(x0);
    for (var m = 0; ; m++) {
      var dm = new Date(d0.getFullYear(), d0.getMonth() + m, 1).getTime(); if (dm >= x1) break;
      s += '<line x1="' + X(dm) + '" x2="' + X(dm) + '" y1="' + T + '" y2="' + (H - B) + '" stroke="#eef0f4"/>' +
        '<text x="' + (X(dm) + 3) + '" y="' + (H - 6) + '" class="vg-ax">' + (new Date(dm).getMonth() + 1) + '月</text>';
    }
    // 線と点
    pts.forEach(function (p, si) {
      var col = c[2][si][2], k = c[2][si][0];
      if (p.length > 1) s += '<polyline fill="none" stroke="' + col + '" stroke-width="2" stroke-linejoin="round" points="' + p.map(function (q) { return X(q.x).toFixed(1) + ',' + Y(q.v).toFixed(1); }).join(' ') + '"/>';
      p.forEach(function (q) {
        var o = out(k, q.v);
        s += '<circle cx="' + X(q.x).toFixed(1) + '" cy="' + Y(q.v).toFixed(1) + '" r="' + (o ? 4.5 : 3.5) + '" fill="' + col + '" stroke="' + (o ? RED : '#fff') + '" stroke-width="' + (o ? 2.5 : 1.5) + '"/>';
      });
    });
    s += '<line class="vg-cross" x1="0" x2="0" y1="' + T + '" y2="' + (H - B) + '" stroke="#9aa3b5" stroke-dasharray="3 3" visibility="hidden"/>';
    s += '<rect class="vg-hit" x="' + L + '" y="0" width="' + (W - L - R) + '" height="' + H + '" fill="transparent"/></svg>';
    el.innerHTML = s;
    // タップ・なぞる: いちばん近い日の値を出す
    var all = [].concat.apply([], pts).sort(function (a, b) { return a.x - b.x; });
    var tip = el.parentNode.querySelector('.vg-tip'), cross = el.querySelector('.vg-cross'), svg = el.querySelector('svg');
    function pick(ev) {
      var bx = svg.getBoundingClientRect(), px = ((ev.touches ? ev.touches[0].clientX : ev.clientX) - bx.left) / bx.width * W;
      var best = null;
      all.forEach(function (q) { if (!best || Math.abs(X(q.x) - px) < Math.abs(X(best.x) - px)) best = q; });
      if (!best) return;
      cross.setAttribute('x1', X(best.x)); cross.setAttribute('x2', X(best.x)); cross.setAttribute('visibility', 'visible');
      var r = best.r;
      tip.innerHTML = '<b>' + esc(md(r.訪問日)) + ' ' + esc(r.開始 || '') + '</b>　' + c[2].map(function (sr) {
        var v = num(r[sr[0]]); if (v == null) return '';
        return (c[2].length > 1 ? esc(sr[1]) + ' ' : '') + esc(fmt(v, c[3])) + (out(sr[0], v) ? '<span class="vg-o">（いつもの範囲の外）</span>' : '');
      }).filter(Boolean).join(' / ') + ' ' + esc(c[1]) + (r.職員名 ? '　<span class="vg-who">' + esc(r.職員名) + '</span>' : '');
    }
    svg.addEventListener('click', pick);
    svg.addEventListener('mousemove', pick);
    svg.addEventListener('touchmove', function (e) { pick(e); }, { passive: true });
  }

  I.views['user-vitals'] = view;
})();
