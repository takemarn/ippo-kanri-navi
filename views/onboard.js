/* 入職の情報（#onboard と #onboard-admin）
   #onboard … メニュー「相談AI」（#portal）の「入職の情報」から。新しく入る人が LINE から開いて、自分で入れる（職員シートの ○ はまだ無くてよい）。
              上に「まだ出していないもの」（紙でもらう書類）を出す。管理者が「提出済み」にすると、ここから消える。
   #onboard-admin … 管理者だけ。入った人の一覧、1人ずつの中身、紙を「提出済み／いらない」にする。
   マイナンバー・扶養控除申告書などは紙でもらう（番号はアプリに入れない）。ここに残すのは「提出済みか」だけ。
   保存先は看護記録とは別の、管理者だけが開けるスプレッドシート（gas/visit-records の setupOnboard が作る）
   GAS: onboardGet / onboardSave / onboardList / onboardDetail / onboardMark（gas/visit-records） */
(function () {
  'use strict';
  var I = window.IPPO, app = I.app, api = I.api, esc = I.esc, toast = I.toast;
  var K = I.clientsKit;
  if (!K) return;

  var JOBS = ['看護師', '准看護師', '保健師', '理学療法士・作業療法士', '介護職', '事務', 'その他'];
  var NURSE = ['看護師', '准看護師', '保健師'];
  var LICENSES = ['看護師', '准看護師', '保健師', '介護福祉士', '実務者研修', '初任者研修', 'その他'];
  var COMMUTE = ['徒歩', '自転車', 'バイク', '車', '電車・バス'];

  function field(label, inner, need, note) {
    return '<div class="vs-f ob-f"><span class="vs-l">' + esc(label) + (need ? '<b class="ob-need">必須</b>' : '') + '</span>' + inner +
      (note ? '<small class="ob-note">' + esc(note) + '</small>' : '') + '</div>';
  }
  function input(k, v, type, ph, mode) {
    return '<input id="ob-' + k + '" class="cl-input" type="' + (type || 'text') + '"' + (mode ? ' inputmode="' + mode + '"' : '') +
      ' autocomplete="off" value="' + esc(v || '') + '"' + (ph ? ' placeholder="' + esc(ph) + '"' : '') + '>';
  }
  function card(jp, en, inner, desc) {
    return '<section class="cl-card vs-card">' + K.lab(jp, en, false, 'h2') + (desc ? '<p class="cl-desc">' + esc(desc) + '</p>' : '') + '<div class="vs-grid">' + inner + '</div></section>';
  }
  function split(v) { return String(v || '').split(/[、,]/).map(function (x) { return x.trim(); }).filter(Boolean); }
  function md(d) { var m = /^(\d{4})-(\d{2})-(\d{2})/.exec(d || ''); return m ? +m[2] + '月' + (+m[3]) + '日' : (d || ''); }

  // 紙でもらう書類の箱（本人の画面）
  function docsBox(docs) {
    var left = docs.filter(function (x) { return x.状態 === 'まだ'; });
    if (!left.length) return '<section class="cl-card ob-docs done"><p><span aria-hidden="true">✓</span> 紙で出すものは、すべて提出済みです。</p></section>';
    return '<section class="cl-card ob-docs">' + K.lab('まだ出していないもの', 'PAPERS', false, 'h2') +
      '<p class="cl-desc">紙（コピー）で、管理者に手渡ししてください。提出済みになると、ここから消えます。</p><ul>' +
      left.map(function (x) {
        return '<li>' + esc(x.書類) + (x.書類 === '前の職場の源泉徴収票' ? '<small>今年、前の職場でお給料をもらった人</small>' : '') + '</li>';
      }).join('') + '</ul></section>';
  }

  // ---------- 本人: #onboard ----------
  function view() {
    app.innerHTML = K.shell('入職の情報', 'はじめに1回だけ入れてください。あとから直すこともできます。', '#portal', '<div id="ob-body">' + K.skel('読み込み中...', 3, 'field') + '</div>');
    var g = I.gen;
    api('onboardGet', {}).then(function (r) { if (g === I.gen) form(r); }).catch(function (e) {
      if (g !== I.gen) return;
      document.getElementById('ob-body').innerHTML = K.failHtml(e) + '<button type="button" class="cl-go" onclick="location.reload()">もう一度読み込む</button>';
    });
  }

  function form(r) {
    var v = r.入力 || {}, job = v.職種 || '';
    var body = document.getElementById('ob-body');
    body.innerHTML =
      (r.管理者 ? '<a class="cl-go ob-admin" href="#onboard-admin">入った人の一覧を見る（管理者）</a>' : '') +
      docsBox(r.提出物 || []) +
      '<form id="ob-form" class="cl-form" novalidate>' +
      card('あなたのこと', 'ABOUT YOU',
        field('氏名', input('氏名', v.氏名, 'text', '例: 山田 花子'), 1) +
        field('ふりがな', input('ふりがな', v.ふりがな, 'text', '例: やまだ はなこ'), 1) +
        field('生年月日', input('生年月日', v.生年月日, 'date'), 1) +
        field('郵便番号', input('郵便番号', v.郵便番号, 'text', '例: 580-0000', 'numeric')) +
        '<div class="vs-wide">' + field('住所', input('住所', v.住所, 'text', '建物名・部屋番号まで'), 1) + '</div>' +
        field('電話', input('電話', v.電話, 'tel', '', 'tel'), 1) +
        field('メール', input('メール', v.メール, 'email', '', 'email'))) +
      card('緊急連絡先', 'EMERGENCY',
        field('氏名', input('緊急連絡先の氏名', v.緊急連絡先の氏名), 1) +
        field('続柄', input('緊急連絡先の続柄', v.緊急連絡先の続柄, 'text', '例: 夫、母'), 1) +
        field('電話', input('緊急連絡先の電話', v.緊急連絡先の電話, 'tel', '', 'tel'), 1)) +
      card('働き方', 'WORK',
        '<div class="vs-wide">' + field('職種', K.chips('職種', JOBS, job ? [job] : [], false, '職種'), 1) + '</div>' +
        field('常勤・非常勤', K.chips('働き方', ['常勤', '非常勤'], v.働き方 ? [v.働き方] : [], false, '常勤・非常勤'), 1) +
        field('入社日', input('入社日', v.入社日, 'date'), 1) +
        field('雇用保険番号', input('雇用保険番号', v.雇用保険番号, 'text', '分かれば', 'numeric'), 0, '雇用保険被保険者証に書いてある番号') +
        field('扶養している家族', K.chips('扶養', ['あり', 'なし'], v.扶養 ? [v.扶養] : [], false, '扶養'), 1)) +
      card('通勤', 'COMMUTE',
        '<div class="vs-wide">' + field('通勤のしかた', K.chips('通勤手段', COMMUTE, split(v.通勤手段), true, '通勤のしかた'), 1, 'いくつでも選べます') + '</div>' +
        '<div class="vs-wide">' + field('経路', input('通勤経路', v.通勤経路, 'text', '例: 自宅〜河内松原駅（近鉄）〜事業所')) + '</div>' +
        field('片道の距離', input('片道の距離', v.片道の距離, 'text', '例: 5km')) +
        field('交通費', input('交通費', v.交通費, 'text', '例: 定期 1か月 8,000円')) ) +
      card('資格', 'LICENSE',
        '<div class="vs-wide">' + field('持っている資格', K.chips('資格', LICENSES, split(v.資格), true, '資格'), 0, 'いくつでも選べます') + '</div>' +
        field('免許・登録の番号', input('免許の番号', v.免許の番号, 'text', '例: 看護師 第123456号')) +
        field('取得した日', input('免許の取得日', v.免許の取得日, 'text', '例: 2015年4月')) +
        '<div class="vs-wide" id="ob-psy"' + (NURSE.indexOf(job) >= 0 ? '' : ' hidden') + '>' +
          field('精神科訪問看護の研修修了証', K.chips('精神科の研修修了証', ['ある', 'ない'], v.精神科の研修修了証 ? [v.精神科の研修修了証] : [], false, '精神科訪問看護の研修修了証'), 0, '「ある」を選んだ人は、修了証のコピーも出してください') + '</div>',
        '免許証・資格証は、紙のコピーで出してください。') +
      card('お給料の振込先', 'BANK',
        field('銀行名', input('銀行名', v.銀行名, 'text', '例: みずほ銀行'), 1) +
        field('支店名', input('支店名', v.支店名, 'text', '例: 松原支店'), 1) +
        field('口座の種類', K.chips('口座の種類', ['普通', '当座'], v.口座の種類 ? [v.口座の種類] : [], false, '口座の種類'), 1) +
        field('口座番号', input('口座番号', v.口座番号, 'text', '7けた', 'numeric'), 1) +
        '<div class="vs-wide">' + field('口座の名義（カタカナ）', input('口座名義', v.口座名義, 'text', '例: ヤマダ ハナコ'), 1) + '</div>',
        'ここに入れた内容は、管理者だけが見られます。') +
      '<div id="ob-err" aria-live="polite"></div>' +
      '<p class="cl-desc" id="ob-left">' + leftText(r) + '</p>' +
      '<button type="submit" class="cl-go" id="ob-save">保存する</button></form>';
    var f = document.getElementById('ob-form');
    K.trackClicks(function (e) {
      if (!e.target.closest('.cl-chip') || !f.contains(e.target)) return;
      K.onChipTap(e);
      if (e.target.closest('[data-chips="職種"]')) document.getElementById('ob-psy').hidden = NURSE.indexOf(K.readChips(f, '職種')[0]) < 0;
    });
    f.addEventListener('submit', function (ev) { ev.preventDefault(); save(f); });
  }
  function leftText(r) {
    var m = r.足りない || [];
    return m.length ? 'まだ入っていない必須の項目: ' + m.join('、') : (r.最後の更新 ? '必須の項目はすべて入っています。（' + md(r.最後の更新) + ' 保存）' : '');
  }
  function collect(f) {
    var val = function (k) { var el = document.getElementById('ob-' + k); return el ? el.value.trim() : ''; };
    var one = function (k) { return K.readChips(f, k)[0] || ''; };
    var job = one('職種');
    return {
      氏名: val('氏名'), ふりがな: val('ふりがな'), 生年月日: val('生年月日'), 郵便番号: val('郵便番号'), 住所: val('住所'), 電話: val('電話'), メール: val('メール'),
      緊急連絡先の氏名: val('緊急連絡先の氏名'), 緊急連絡先の続柄: val('緊急連絡先の続柄'), 緊急連絡先の電話: val('緊急連絡先の電話'),
      職種: job, 働き方: one('働き方'), 入社日: val('入社日'), 雇用保険番号: val('雇用保険番号'), 扶養: one('扶養'),
      通勤手段: K.readChips(f, '通勤手段').join('、'), 通勤経路: val('通勤経路'), 片道の距離: val('片道の距離'), 交通費: val('交通費'),
      資格: K.readChips(f, '資格').join('、'), 免許の番号: val('免許の番号'), 免許の取得日: val('免許の取得日'),
      精神科の研修修了証: NURSE.indexOf(job) >= 0 ? one('精神科の研修修了証') : '',
      銀行名: val('銀行名'), 支店名: val('支店名'), 口座の種類: one('口座の種類'),
      口座番号: val('口座番号').replace(/[０-９]/g, function (c) { return String.fromCharCode(c.charCodeAt(0) - 0xFEE0); }).replace(/\D/g, ''),
      口座名義: val('口座名義')
    };
  }
  function save(f) {
    var btn = document.getElementById('ob-save'), err = document.getElementById('ob-err'), g = I.gen;
    btn.disabled = true; btn.textContent = '保存中…'; I.busy(true); err.innerHTML = '';
    api('onboardSave', collect(f)).then(function (r) {
      I.busy(false);
      if (g !== I.gen) return;
      toast('保存しました');
      form(r);
      window.scrollTo(0, 0);
    }).catch(function (e) {
      I.busy(false);
      btn.disabled = false; btn.textContent = '保存する';
      err.innerHTML = e && e.details && e.details.length ? I.errorsBox(e.details) : K.failHtml(e);
    });
  }

  // ---------- 管理者: #onboard-admin ----------
  function viewAdmin() {
    app.innerHTML = K.shell('入職の情報の一覧', '紙を受け取ったら「提出済み」を押してください。本人の画面から消えます。', '#onboard', '<div id="oba-body">' + K.skel('読み込み中...', 3) + '</div>');
    var g = I.gen;
    api('onboardList', {}).then(function (r) {
      if (g !== I.gen) return;
      var list = r.一覧 || [], el = document.getElementById('oba-body');
      el.innerHTML = list.length ? list.map(function (p) {
        return '<details class="cl-card cl-fold oba-p" data-id="' + esc(p.LINEID) + '"><summary><span class="oba-name"><b>' + esc(p.氏名 || '（名前なし）') + '</b>' +
          '<small>' + esc([p.職種, p.入社日 ? '入社 ' + md(p.入社日) : ''].filter(Boolean).join('・')) + '</small></span>' +
          (p.まだ.length ? '<span class="oba-tag wait">紙 まだ' + p.まだ.length + '</span>' : '<span class="oba-tag ok">紙 そろった</span>') +
          (p.足りない.length ? '<span class="oba-tag miss">未入力 ' + p.足りない.length + '</span>' : '') +
          '</summary><div class="oba-detail">' + K.skel('読み込み中...', 1, 'field') + '</div></details>';
      }).join('') : K.emptyHtml('まだ誰も入れていません', '新しく入る人に、入職の情報の画面のリンクを送ってください。');
      el.querySelectorAll('.oba-p').forEach(function (d) {
        d.addEventListener('toggle', function () { if (d.open && !d.dataset.loaded) loadDetail(d); });
      });
    }).catch(function (e) { if (g === I.gen) document.getElementById('oba-body').innerHTML = K.failHtml(e); });
  }
  function loadDetail(d) {
    d.dataset.loaded = '1';
    api('onboardDetail', { LINEID: d.dataset.id }).then(function (r) { showDetail(d, r); }).catch(function (e) {
      d.dataset.loaded = ''; d.querySelector('.oba-detail').innerHTML = K.failHtml(e);
    });
  }
  function showDetail(d, r) {
    var v = r.入力 || {};
    var rows = Object.keys(v).filter(function (k) { return k !== '精神科の研修修了証' || NURSE.indexOf(v.職種) >= 0; }).map(function (k) {
      return '<div class="cl-field"><small>' + esc(k) + '</small><p>' + (v[k] ? esc(v[k]) : '<span class="oba-empty">（未入力）</span>') + '</p></div>';
    }).join('');
    d.querySelector('.oba-detail').innerHTML =
      K.lab('紙でもらうもの', 'PAPERS', false, 'h3') + '<ul class="oba-docs">' + (r.提出物 || []).map(function (x) {
        var st = x.状態 === '提出済み' ? '提出済み（' + md(x.日付) + '）' : x.状態;
        return '<li class="' + (x.状態 === 'まだ' ? 'wait' : 'ok') + '"><span>' + esc(x.書類) + '<small>' + esc(st) + '</small></span>' +
          (x.状態 === 'まだ' ? '<button type="button" class="cl-chip" data-mark="提出済み" data-doc="' + esc(x.書類) + '">提出済み</button>' +
            '<button type="button" class="cl-chip" data-mark="不要" data-doc="' + esc(x.書類) + '">いらない</button>'
            : '<button type="button" class="cl-chip" data-mark="まだ" data-doc="' + esc(x.書類) + '">戻す</button>') + '</li>';
      }).join('') + '</ul>' +
      K.lab('入力した内容', 'DETAILS', false, 'h3') + (r.足りない && r.足りない.length ? '<p class="cl-warn">未入力: ' + esc(r.足りない.join('、')) + '</p>' : '') +
      '<div class="cl-fields oba-fields">' + rows + '</div>' +
      '<p class="cl-desc">LINE の名前: ' + esc(r.LINEの名前 || '') + '　最初の登録: ' + esc(r.最初の登録 || '') + '　最後の更新: ' + esc(r.最後の更新 || '') + '</p>';
    d.querySelectorAll('[data-mark]').forEach(function (b) {
      b.addEventListener('click', function () {
        b.disabled = true;
        api('onboardMark', { LINEID: d.dataset.id, 書類: b.dataset.doc, 状態: b.dataset.mark }).then(function (r2) {
          showDetail(d, r2);
          var left = (r2.提出物 || []).filter(function (x) { return x.状態 === 'まだ'; }).length, tag = d.querySelector('.oba-tag.wait, .oba-tag.ok');
          if (tag) { tag.className = 'oba-tag ' + (left ? 'wait' : 'ok'); tag.textContent = left ? '紙 まだ' + left : '紙 そろった'; }
          toast(b.dataset.mark === 'まだ' ? '「まだ」に戻しました' : b.dataset.mark === '不要' ? '「いらない」にしました' : '提出済みにしました');
        }).catch(function (e) { b.disabled = false; toast((e && e.message) || 'できませんでした'); });
      });
    });
  }

  // ---------- 見本 ----------
  if (I.demo) {
    var DOCS = ['履歴書', '免許・資格証のコピー', 'マイナンバーのコピー', '扶養控除申告書', '前の職場の源泉徴収票', '健康診断の結果', '精神科訪問看護の研修修了証のコピー'];
    var NEED = ['氏名', 'ふりがな', '生年月日', '住所', '電話', '緊急連絡先の氏名', '緊急連絡先の続柄', '緊急連絡先の電話', '職種', '働き方', '入社日', '扶養', '通勤手段', '銀行名', '支店名', '口座の種類', '口座番号', '口座名義'];
    var demo = { me: {}, marks: {} };
    var other = { LINEID: 'U2', 入力: { 氏名: '見本 次郎', 職種: '介護職', 入社日: '2027-01-05' }, marks: { 履歴書: '提出済み 2026-12-10' } };
    var docsOf = function (inp, marks) {
      return DOCS.filter(function (d) { return d !== '精神科訪問看護の研修修了証のコピー' || inp.精神科の研修修了証 === 'ある'; }).map(function (d) {
        var x = marks[d] || ''; return { 書類: d, 状態: !x ? 'まだ' : x === '不要' ? '不要' : '提出済み', 日付: x.replace(/^(受け取り済み|提出済み)\s*/, '') };
      });
    };
    var miss = function (inp) { return NEED.filter(function (k) { return !inp[k]; }); };
    var mine = function () { return { 入力: demo.me, 提出物: docsOf(demo.me, demo.marks), 足りない: miss(demo.me), 最後の更新: demo.at || '', 管理者: true, 入れ始めた: !!demo.at, 職員: true, 提出待ちの人数: 1 + (demo.at && docsOf(demo.me, demo.marks).some(function (x) { return x.状態 === 'まだ'; }) ? 1 : 0) }; };
    I.demo.onboardGet = function () { return mine(); };
    I.demo.onboardSave = function (q) { demo.me = q; demo.at = I.today() + ' 10:00:00'; return mine(); };
    I.demo.onboardList = function () {
      var a = [{ LINEID: 'U1', 氏名: demo.me.氏名 || '（あなた）', 職種: demo.me.職種, 入社日: demo.me.入社日, まだ: docsOf(demo.me, demo.marks).filter(function (x) { return x.状態 === 'まだ'; }).map(function (x) { return x.書類; }), 足りない: miss(demo.me) },
        { LINEID: 'U2', 氏名: other.入力.氏名, 職種: other.入力.職種, 入社日: other.入力.入社日, まだ: docsOf(other.入力, other.marks).filter(function (x) { return x.状態 === 'まだ'; }).map(function (x) { return x.書類; }), 足りない: miss(other.入力) }];
      return { 一覧: a };
    };
    I.demo.onboardDetail = function (q) {
      var o = q.LINEID === 'U2' ? other : { 入力: demo.me, marks: demo.marks };
      var inp = {}; NEED.concat(['郵便番号', 'メール', '雇用保険番号', '通勤経路', '片道の距離', '交通費', '資格', '免許の番号', '免許の取得日', '精神科の研修修了証']).forEach(function (k) { inp[k] = o.入力[k] || ''; });
      return { LINEID: q.LINEID, 入力: inp, 提出物: docsOf(o.入力, o.marks), 足りない: miss(o.入力), LINEの名前: 'みほん', 最初の登録: '2026-12-10 09:00:00', 最後の更新: '2026-12-10 09:00:00' };
    };
    I.demo.onboardMark = function (q) {
      var o = q.LINEID === 'U2' ? other : { marks: demo.marks };
      if (q.状態 === 'まだ') delete o.marks[q.書類]; else o.marks[q.書類] = q.状態 === '不要' ? '不要' : '提出済み ' + I.today();
      return I.demo.onboardDetail(q);
    };
  }

  I.views.onboard = view;
  I.views['onboard-admin'] = viewAdmin;
})();
