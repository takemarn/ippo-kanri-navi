/* 報告書の下書き（#user-report）。その月の看護記録から、訪問看護報告書の「病状の経過」の下書きを作る
   入口: 利用者操作（#user）の「報告書の下書き」。利用者の選び方・見た目は views/clients.js と同じ（I.clientsKit）
   作るもの:
     ・バイタルの範囲の1行（カイポケの報告書と同じ書き方）
       「体温　36.0～36.8℃、血圧　(高)96～143mmHg/(低)58～123mmHg、脈拍　61～95回、SpO2　94～99％で経過しています。」
       体温は小数1桁。呼吸は記録がある月だけ入れる。測定不可・空の欄は範囲に入れない
     ・いつもと違う値（看護記録の確認と同じ目安）を、日付と職員つきで知らせる（範囲には入れたまま。入力ミスなら看護記録を直す）
     ・訪問回数と訪問日、日付ごとの観察記録（まとめるときの材料）
   下書きは画面で直せて、コピーしてカイポケに貼る（カイポケへの自動入力は、あとで RPA）
   GAS: visitMonth { 利用者ID, 年月 } → { 一覧 }（gas/visit-records） */
(function () {
  'use strict';
  var I = window.IPPO, app = I.app, api = I.api, esc = I.esc, toast = I.toast;
  var K = I.clientsKit;
  if (!K) return;

  // いつもの範囲（views/visit.js の確認カードと同じ目安）
  var USUAL = { 体温: [35, 37.5], 血圧高: [90, 160], 血圧低: [50, 100], 脈拍: [50, 110], SpO2: [93, 100], 呼吸: [12, 24] };
  var ym = null; // 見ている月（'YYYY-MM'）。利用者が変わっても同じ月のまま

  function thisMonth() { return I.today().slice(0, 7); }
  function shift(m, n) { var y = +m.slice(0, 4), mo = +m.slice(5, 7) - 1 + n; var d = new Date(y, mo, 1); return d.getFullYear() + '-' + ('0' + (d.getMonth() + 1)).slice(-2); }
  function monthText(m) { return +m.slice(0, 4) + '年' + (+m.slice(5, 7)) + '月'; }
  function md(d) { var m = /^\d{4}-(\d{2})-(\d{2})$/.exec(d || ''); return m ? +m[1] + '/' + (+m[2]) : d; }
  function num(v) { return v === '' || v == null || isNaN(Number(v)) ? null : Number(v); }

  // 見本モード: その月の架空の訪問（週2回くらい）
  if (I.DEMO && I.demo) {
    I.demo.visitMonth = function (q) {
      var y = +q.年月.slice(0, 4), m = +q.年月.slice(5, 7), last = new Date(y, m, 0).getDate(), out = [], seed = +String(q.利用者ID).replace(/\D/g, '') || 7;
      var notes = ['著変なく経過している。食事は全量摂取。', '日中は穏やかに過ごされている。', '下肢に軽度の浮腫あり。足を上げて休むよう声かけした。',
        '夜間よく眠れていると話される。', '排便あり。腹部の張りなし。', '表情明るく、会話も多い。', '少し咳がある。痰はなし。', '入浴後、皮膚の乾燥に保湿剤を塗布した。'];
      for (var d = 2, i = 0; d <= last && (q.年月 < thisMonth() || d <= +I.today().slice(8)); d += 3 + (i % 2), i++) {
        var r = (seed * 7 + i * 13) % 10;
        out.push({ 訪問日: q.年月 + '-' + ('0' + d).slice(-2), 開始: '10:00', 終了: '10:30', 職員名: i % 3 ? '見本 太郎' : '見本 花子',
          体温: 36 + (r % 8) / 10, 血圧高: 118 + r * 3, 血圧低: 66 + r, 血圧測定不可: false, 脈拍: 64 + r * 2, 脈拍測定不可: false,
          SpO2: 95 + (r % 4), SpO2測定不可: false, 呼吸: '', 呼吸測定不可: false, 血糖値: '', 血糖値測定不可: false, 体重: '',
          観察記録: notes[(seed + i) % notes.length] });
      }
      return { 一覧: out };
    };
  }

  // バイタルの範囲の1行と、いつもと違う値
  function vitals(list) {
    function range(key, skip) {
      var xs = list.filter(function (r) { return !(skip && r[skip]); }).map(function (r) { return num(r[key]); }).filter(function (x) { return x !== null; });
      if (!xs.length) return null;
      return [Math.min.apply(null, xs), Math.max.apply(null, xs)];
    }
    function span(a, f) { f = f || function (x) { return String(x); }; return a[0] === a[1] ? f(a[0]) : f(a[0]) + '～' + f(a[1]); }
    var t = range('体温'), hi = range('血圧高', '血圧測定不可'), lo = range('血圧低', '血圧測定不可'), p = range('脈拍', '脈拍測定不可'),
      rr = range('呼吸', '呼吸測定不可'), s = range('SpO2', 'SpO2測定不可'), parts = [];
    if (t) parts.push('体温　' + span(t, function (x) { return x.toFixed(1); }) + '℃');
    if (hi && lo) parts.push('血圧　(高)' + span(hi) + 'mmHg/(低)' + span(lo) + 'mmHg');
    if (p) parts.push('脈拍　' + span(p) + '回');
    if (rr) parts.push('呼吸　' + span(rr) + '回');
    if (s) parts.push('SpO2　' + span(s) + '％');
    var odd = [];
    list.forEach(function (r) {
      Object.keys(USUAL).forEach(function (k) {
        var n = num(r[k]), u = USUAL[k];
        if (n !== null && !r[(k === '血圧高' || k === '血圧低' ? '血圧' : k) + '測定不可'] && (n < u[0] || n > u[1])) {
          odd.push(md(r.訪問日) + '　' + ({ 血圧高: '血圧(高)', 血圧低: '血圧(低)' }[k] || k) + ' ' + n + '（' + (r.職員名 || '') + '）');
        }
      });
    });
    return { line: parts.length ? parts.join('、') + 'で経過しています。' : '', odd: odd };
  }

  function viewReport() {
    if (!K.needClient()) return;
    if (K.RO && !K.VISIT) { location.replace('#user'); return; }
    var cur = K.cur();
    ym = ym || thisMonth();
    app.innerHTML = K.shell('報告書の下書き', 'その月の看護記録から、報告書の「病状の経過」の下書きを作ります。直してからコピーして、カイポケに貼ってください。', '#user',
      K.clientCard(cur.card) +
      '<div class="rp-month" role="group" aria-label="月を選ぶ"><button type="button" class="cl-mini" data-m="-1">‹ 前の月</button><b id="rp-ym">' + esc(monthText(ym)) + '</b>' +
        '<button type="button" class="cl-mini" data-m="1"' + (ym >= thisMonth() ? ' disabled' : '') + '>次の月 ›</button></div>' +
      '<div id="rp-body"><div class="cl-loading" role="status"><p class="cl-loading-t"><span class="cl-spin" aria-hidden="true"></span>看護記録を集めています...</p></div></div>');
    K.fillPhotos();
    K.trackClicks(function (e) {
      var b = e.target.closest('[data-m]');
      if (b && !b.disabled) { ym = shift(ym, +b.dataset.m); viewReport(); }
      if (e.target.closest('#rp-copy')) copy();
    });
    var g = I.gen;
    api('visitMonth', { 利用者ID: cur.id, 年月: ym }).then(function (r) {
      if (g !== I.gen) return;
      draw(r && r.一覧 || []);
    }).catch(function (e) {
      if (g !== I.gen) return;
      document.getElementById('rp-body').innerHTML = K.failHtml(e) + '<button type="button" class="cl-go" id="rp-retry">もう一度読み込む</button>';
      document.getElementById('rp-retry').addEventListener('click', viewReport);
    });
  }

  function draw(list) {
    var box = document.getElementById('rp-body');
    if (!list.length) {
      box.innerHTML = '<div class="cl-card"><p class="cl-desc" style="margin:0">' + esc(monthText(ym)) + 'の看護記録はまだありません。看護記録を登録すると、ここに下書きが出ます。</p></div>';
      return;
    }
    var v = vitals(list);
    var notes = list.filter(function (r) { return String(r.観察記録 || '').trim(); }).map(function (r) { return md(r.訪問日) + '　' + String(r.観察記録).trim().replace(/\s*\n\s*/g, ' '); });
    var draft = v.line + (notes.length ? '\n\n' + notes.join('\n') : '');
    var days = list.map(function (r) { return md(r.訪問日); }).filter(function (d, i, a) { return a.indexOf(d) === i; });
    box.innerHTML =
      '<section class="cl-card vs-card">' + K.lab('この月の訪問', 'VISITS', false, 'h2') +
        '<p class="rp-count"><b>' + list.length + '</b>回</p><p class="rp-days">' + days.map(esc).join('、') + '</p></section>' +
      (v.odd.length ? '<div class="cl-warn vs-note"><b>いつもと違う値があります。</b>範囲にはそのまま入れています。入力ミスなら、その日の看護記録を直してください。<br>' + v.odd.map(esc).join('<br>') + '</div>' : '') +
      '<section class="cl-card vs-card">' + K.lab('病状の経過（下書き）', 'DRAFT', false, 'h2') +
        '<p class="cl-desc">1行目はバイタルの範囲です。2行目からは日付ごとの観察記録なので、いつもの報告書の書き方にまとめ直してください。</p>' +
        '<textarea id="rp-text" class="cl-input rp-text" rows="12">' + esc(draft) + '</textarea>' +
        '<p class="cl-memo-f"><span></span><span id="rp-len">' + draft.length + '文字</span></p>' +
        '<button type="button" class="cl-go" id="rp-copy">下書きをコピー</button>' +
      '</section>';
    var ta = document.getElementById('rp-text');
    ta.addEventListener('input', function () { document.getElementById('rp-len').textContent = ta.value.length + '文字'; });
  }

  function copy() {
    var ta = document.getElementById('rp-text'); if (!ta) return;
    var done = function () { toast('コピーしました。カイポケの「病状の経過」に貼ってください'); };
    if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(ta.value).then(done, fallback);
    else fallback();
    function fallback() {
      ta.focus(); ta.select(); ta.setSelectionRange(0, ta.value.length);
      try { if (document.execCommand('copy')) return done(); } catch (_) {}
      toast('文字を長押しして「すべて選択」→「コピー」してください');
    }
  }

  I.views['user-report'] = viewReport;
})();
