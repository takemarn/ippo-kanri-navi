/* 訪問看護記録の画面（#user-visit）。カイポケの「看護記録書Ⅱ」と同じ項目を、スマホで入れやすい形にしたもの
   入口: 利用者操作（#user）の「看護記録」（前の自由記述の看護記録と入れ替えた）。利用者の選び方・見た目は views/clients.js と同じ（I.clientsKit を使う）
   並び: 訪問（日付・時間・緊急・サービス・同行）→ バイタル → 観察 → ケア（たたむ）→ 観察記録 → 精神科（精神科のときだけ）→ 写真
     どの欄を出すかは「個別帳票の入力項目」の表で決めたとおり。訪問日・職員名・サービス内容は自動で入れ、直すこともできる。
     出さないと決めたもの: リハビリ・服薬セッティング（薬局がする）。音声入力ボタンは付けない（決めごと）
   医療の実施（22種類）: この利用者で前に使った処置だけを先に出し、残りは「ほかの処置も出す」で開く（この端末に覚える）
   送信の流れ: 登録する → 項目の下に赤字 → 確認カード（いつもと違う値は黄色で知らせる）→ 送信中 → 完了カード。
     写真は先に uploadVisitPhoto（1枚ずつ、長い辺1600pxの JPEG）→ 返る 添付ファイルID を 写真 に入れて addVisitRecord。
     送信ID は中身が同じなら同じID（clients.js の sendIdFor）。送れた写真のIDは覚えて、送り直しでは使い回す
   書きかけ: 利用者ごとにこの端末（タブを閉じるまで）に残す。登録したら消す
   GAS: visitMe（本人の名前・同行者の一覧）/ uploadVisitPhoto / addVisitRecord。本番は gas/visit-records（config.js の VISIT_API_URL）。
     形は README の「看護記録の形」。カイポケへはあとで RPA が入れる */
(function () {
  'use strict';
  var I = window.IPPO, app = I.app, state = I.state, api = I.api, esc = I.esc, toast = I.toast;
  var K = I.clientsKit;
  if (!K) return;

  // ---------- 選択肢（カイポケの看護記録書Ⅱと同じ） ----------
  var JCS = ['0', '1', '2', '3', '10', '20', '30', '100', '200', '300'];
  var SLEEP = ['熟睡', '普通', '浅い', '不眠', '眠剤', '昼夜逆転'];
  var STOOL = ['コロコロ便', '硬い便', 'やや硬い便', '普通便', 'やや軟らかい便', '泥状便', '水様便'];
  var BOWEL = ['良好', '緩慢', '微弱', '亢進'];
  var LAST = ['本日', '昨日', '2日前', '3日前', '4日前', '不明', '日付指定'];
  var PAIN = ['0', '1', '2', '3', '4', '5', '6', '7', '8', '9', '10'];
  var CARE = [
    ['清拭', ['全身', '部分']],
    ['入浴', ['全身浴', '部分浴（手）', '部分浴（足）', '部分浴（陰部）', 'シャワー浴', '洗髪']],
    ['整容', ['髭の手入れ', '整髪', '爪切り', '耳垢除去']],
    ['洗面等', ['洗顔', '口腔ケア', '義歯洗浄']],
    ['更衣介助・整衣', ['全更衣', '衣服選択・整衣', '部分更衣']],
    ['排泄介助', ['トイレ介助', 'Pトイレ介助', 'おむつ交換']],
    ['食事介助', ['全介助', '一部介助', '水分補給', '見守り']],
    ['服薬介助', ['服薬確認', '服薬促し', '点眼', '湿布・軟膏', '座薬']],
    ['環境整備', ['シーツ交換', 'ポータブル清掃', 'その他']],
    ['管理・指導', ['栄養管理指導', '褥瘡予防指導', '服薬管理指導', '家族相談支援']]
  ];
  var PROC = ['酸素管理', '創傷処置', '吸引', '吸入', '膀胱留置カテーテル交換・管理・膀胱洗浄', '褥瘡予防', '褥瘡処置',
    '在宅中心静脈栄養実施、管理', '経管栄養実施・管理', '人工肛門処置・管理', '人工膀胱処置・管理', '胃ろう管理', '腎ろう管理',
    '気管カニューレ交換・管理', '人工呼吸器管理', 'CAPDのかん流液交換・管理', '緩和ケア', '注射、点滴、管理', '浣腸', '摘便', '検査補助', '血糖測定'];
  var PSY = ['生活リズムの確立', '家事能力、社会技能等の獲得', '対人関係の改善（家族含む）', '社会資源活用の支援',
    '薬物療法継続への援助', '身体合併症の発症・悪化の防止', 'その他'];
  // 病気ごとの観察: [名前, 既往歴でこの病気とみなす言葉, 項目]。項目は [名前, 種類, 選ぶもの]
  //   種類 one=1つ選ぶ / multi=いくつでも / text=一言 / num=数字 / time=時刻
  //   既往歴（利用者情報の「医療保険情報」）にあれば最初から出す。前に選んだ病気も覚えておく
  var DZ = [
    ['パーキンソン病', /パーキンソン/, [
      ['振戦（ふるえ）', 'one', ['なし', '軽度', '中等度', '強い']], ['ふるえの部位', 'multi', ['右手', '左手', '右下肢', '左下肢', 'あご・口']],
      ['固縮・動きにくさ', 'one', ['なし', 'あり']], ['歩行', 'one', ['安定', '小刻み・すくみ足あり', '介助が必要']],
      ['転倒', 'one', ['なし', '前回訪問から転倒あり']], ['薬の効き', 'one', ['効いている（on）', '切れている（off）', 'わからない']],
      ['最後に薬を飲んだ時間', 'time'], ['ジスキネジア（勝手に動く）', 'one', ['なし', 'あり']],
      ['臥位の血圧', 'text', '例: 130/80'], ['立位の血圧', 'text', '例: 100/60'], ['幻覚・妄想', 'one', ['なし', 'あり']]]],
    ['がん', /癌|がん|ガン|悪性|腫瘍|肉腫|白血病|リンパ腫|骨髄腫/, [
      ['痛みの部位', 'text', '例: 腰、右わき腹'], ['痛みの性質', 'multi', ['ズキズキ', 'ジンジン・しびれ', '重い・鈍い', 'その他']],
      ['レスキュー薬', 'one', ['使っていない', '使った']], ['レスキューの回数（前回訪問から）', 'num', '回'],
      ['吐き気・嘔吐', 'one', ['なし', '吐き気あり', '嘔吐あり']], ['食欲・食事量', 'one', ['全量', '半分くらい', '少し', '食べられない']],
      ['だるさ', 'one', ['なし', 'あり', '強い']], ['息苦しさ', 'one', ['なし', '動くとある', 'じっとしていてもある']],
      ['皮膚・褥瘡', 'one', ['問題なし', '発赤あり', '褥瘡あり']], ['本人の気持ち・不安', 'text', '例: 家で過ごしたいと話す'],
      ['家族の様子', 'text', '例: 夜間の介護で疲れていると話す']]],
    ['認知症', /認知症|アルツハイマー|レビー|前頭側頭/, [
      ['会話・理解', 'one', ['いつもと同じ', 'つじつまが合わないことが増えた']], ['日時・場所の理解', 'one', ['わかっている', 'あいまい', 'わからない']],
      ['気持ちの様子', 'one', ['穏やか', '落ち込み・意欲低下', 'イライラ・興奮']], ['歩き回る・落ち着かない', 'one', ['なし', 'あり']],
      ['歩き回る時間帯', 'text', '例: 夕方'], ['ケアの受け入れ', 'one', ['受け入れ良好', '声かけで受け入れ', '受け入れにくい']],
      ['昼夜逆転', 'one', ['なし', 'あり']], ['食事量', 'one', ['全量', '半分', '少し']],
      ['排泄の失敗', 'multi', ['なし', '尿失禁あり', '便失禁あり']], ['薬の飲み忘れ', 'one', ['なし', 'あり']],
      ['転倒', 'one', ['なし', '前回訪問から転倒あり']], ['家族の様子', 'text', '例: 夜に起こされて眠れないと話す']]]
,
    ['心不全', /心不全/, [
      ['息切れ', 'one', ['なし', '動くとある', 'じっとしていてもある']], ['横になると苦しい（起座呼吸）', 'one', ['なし', 'あり']],
      ['むくみの範囲', 'multi', ['足背', '下腿', '大腿', '顔・まぶた']], ['体重の変化（前回から）', 'one', ['変わりなし', '増えた', '減った']],
      ['夜間の頻尿', 'one', ['なし', 'あり']], ['水分・塩分の守れ具合', 'one', ['守れている', 'ときどき守れない', '守れていない']]]],
    ['糖尿病', /糖尿/, [
      ['低血糖の症状', 'one', ['なし', 'あり']], ['インスリン・薬', 'one', ['指示どおり', '飲み忘れ・打ち忘れあり']],
      ['足の観察', 'multi', ['問題なし', '傷', '発赤', '水疱', '白癬・爪の異常']], ['食事量', 'one', ['全量', '半分', '少し']]]],
    ['腎臓病', /腎不全|腎臓病|慢性腎|CKD|透析/, [
      ['むくみの範囲', 'multi', ['足背', '下腿', '大腿', '顔・まぶた']], ['尿の出', 'one', ['いつもどおり', '少ない']],
      ['食事・水分の制限', 'one', ['守れている', 'ときどき守れない', '守れていない']], ['かゆみ', 'one', ['なし', 'あり']]]],
    ['呼吸器の病気', /COPD|肺気腫|間質性肺炎|慢性閉塞|呼吸不全|在宅酸素|喘息/, [
      ['息切れ', 'one', ['なし', '動くとある', 'じっとしていてもある']], ['痰', 'one', ['なし', '少量', '多量']],
      ['痰の色', 'one', ['白', '黄色', '緑', '血が混じる']], ['酸素', 'one', ['使っていない', '動くときだけ', '寝るときだけ', 'いつも']],
      ['酸素の量', 'num', 'L/分'], ['口すぼめ呼吸', 'one', ['できている', 'できていない']]]],
    ['嚥下障害・誤嚥', /誤嚥|嚥下/, [
      ['食事の形', 'text', '例: きざみ、とろみ付き'], ['食事中のむせ', 'one', ['なし', 'ときどき', 'よくある']],
      ['痰', 'one', ['なし', '少量', '多量']], ['口の中の状態', 'one', ['きれい', '食べ残しあり', '乾燥']]]],
    ['脳卒中', /脳梗塞|脳出血|くも膜下|脳卒中/, [
      ['麻痺', 'one', ['なし', '右', '左']], ['言葉', 'one', ['いつもどおり', '話しにくい']],
      ['新しい症状', 'multi', ['なし', '手足のしびれ・力が入らない', '顔のゆがみ', 'ろれつが回らない', '頭痛']],
      ['歩行', 'one', ['安定', '見守り', '介助が必要']]]],
    ['骨・関節の病気', /骨折|骨粗|関節症|腰痛|脊柱管|圧迫骨折/, [
      ['痛みの部位', 'text', '例: 腰、右ひざ'], ['動ける範囲', 'one', ['ベッドの上', '家の中', '外も']],
      ['転倒', 'one', ['なし', '前回訪問から転倒あり']]]],
    ['てんかん', /てんかん/, [
      ['発作', 'one', ['なし', '前回訪問から発作あり']], ['発作の様子', 'text', '例: 1分ほど全身がつっぱった'],
      ['薬', 'one', ['指示どおり', '飲み忘れあり']]]],
    ['多発性硬化症', /多発性硬化/, [
      ['しびれ・感覚の変化', 'one', ['なし', 'あり']], ['力の入りにくさ', 'one', ['なし', 'あり']], ['力の入りにくい部位', 'text', '例: 右足'],
      ['見えにくさ', 'one', ['なし', 'あり']], ['歩行', 'one', ['安定', 'ふらつき', '介助が必要']],
      ['排尿', 'one', ['問題なし', '頻尿・急な尿意', '出にくい・残尿感']],
      ['暑さや入浴のあとに症状が強くなる', 'one', ['なし', 'あり']],
      ['新しい症状が丸1日以上続いている', 'one', ['なし', 'あり（主治医へ）']]]],
    ['統合失調症', /統合失調/, [
      ['服薬', 'one', ['飲めている', '飲み忘れあり', '拒否']], ['幻聴・妄想', 'one', ['なし', 'あり', '増えている']],
      ['会話のまとまり・表情', 'one', ['いつも通り', 'いつもと違う']], ['食事・生活リズム', 'one', ['保てている', '乱れている']],
      ['部屋の様子', 'one', ['いつも通り', '散らかりが増えた', 'ゴミ・食べ残しがたまっている']],
      ['薬の副作用', 'multi', ['なし', 'ふるえ・こわばり', 'そわそわして落ち着かない', '便秘・口の渇き']]]],
    ['肝臓の病気', /肝硬変|肝不全|肝炎/, [
      ['黄疸（目や皮膚が黄色い）', 'one', ['なし', 'あり']], ['おなかの張り', 'one', ['なし', 'あり']],
      ['ぼんやり・眠そう', 'one', ['なし', 'あり']]]]
  ];
  // 病気ごとの観察を1つの文に（シート・確認・AIに渡す）
  function dzText(o) {
    return DZ.filter(function (z) { return o && o[z[0]]; }).map(function (z) {
      var v = o[z[0]], t = z[2].map(function (it) {
        var x = v[it[0]];
        if (x == null || x === '' || (Array.isArray(x) && !x.length)) return '';
        return it[0] + ' ' + (Array.isArray(x) ? x.join('・') : x) + (it[1] === 'num' ? it[2] : '');
      }).filter(Boolean);
      return t.length ? z[0] + '：' + t.join('、') : '';
    }).filter(Boolean).join('\n');
  }
  function dzHtml(z, zi, saved) {
    saved = saved || {};
    return '<div class="vs-dz" data-dz="' + zi + '">' + z[2].map(function (it, i) {
      var name = 'dz' + zi + '-' + i, v = saved[it[0]];
      if (it[1] === 'one' || it[1] === 'multi') return field(it[0], chipsOf(name, it[2], v ? [].concat(v) : [], it[1] === 'multi', it[0]), 'vs-wide');
      if (it[1] === 'num') return field(it[0], num(name, v, it[2]));
      if (it[1] === 'time') return field(it[0], '<input type="time" id="v-' + name + '" class="cl-input" value="' + esc(v || '') + '">');
      return field(it[0], '<input id="v-' + name + '" class="cl-input" autocomplete="off" placeholder="' + esc(it[2] || '') + '" value="' + esc(v || '') + '">', 'vs-wide');
    }).join('') + '</div>';
  }
  // バイタル: [送る名前, 画面の名前, 単位, 測定不可を付けるか, 入れられる範囲（外は入力ミスとして止める）, いつもの範囲（外は確認で黄色）, 小数]
  var VITALS = [
    ['体温', '体温', '℃', false, [30, 45], [35, 37.5], true],
    ['血圧高', '血圧（上）', 'mmHg', true, [40, 300], [90, 160], false],
    ['血圧低', '血圧（下）', 'mmHg', false, [20, 200], [50, 100], false],
    ['脈拍', '脈拍', '回/分', true, [20, 250], [50, 110], false],
    ['SpO2', 'SpO2', '%', true, [50, 100], [93, 100], false],
    ['呼吸', '呼吸', '回/分', true, [4, 60], [12, 24], false],
    ['血糖値', '血糖値', 'mg/dL', true, [10, 800], [70, 200], false],
    ['体重', '体重', 'kg', false, [10, 200], null, true]
  ];
  var NOT_MEASURED = { 血圧高: '血圧', 脈拍: '脈拍', SpO2: 'SpO2', 呼吸: '呼吸', 血糖値: '血糖値' };

  // ---------- 小さな道具 ----------
  function $(id) { return document.getElementById('v-' + id); }
  // 観察記録は S・O・A・P の4つの欄。シートの「観察記録」には「S：…」の形で1つの文にして入れる
  var SOAP = [['S', '本人・家族の言葉', 2, '例:「夜トイレに何回も起きて眠れんかった」'], ['O', '欄に入らない観察', 2, '例: 両下肢の浮腫は足背から下腿まで、圧痕あり'],
    ['A', '判断（アセスメント）', 4, '例: 血圧が前回より上昇し、体重も増加していることから…'], ['P', '次回までの計画', 3, '例: 浮腫と体重の推移を観察し、増強すれば主治医に報告する']];
  function micOk() { return !!(window.SpeechRecognition || window.webkitSpeechRecognition); }
  function soapNow() { var o = {}; SOAP.forEach(function (k) { var el = document.getElementById('v-' + k[0]); o[k[0]] = el ? el.value.trim() : ''; }); return o; }
  function soapText(o) { return SOAP.filter(function (k) { return o[k[0]]; }).map(function (k) { return k[0] + '：' + o[k[0]]; }).join('\n'); }
  function nowHM() { var d = new Date(); return ('0' + d.getHours()).slice(-2) + ':' + ('0' + d.getMinutes()).slice(-2); }
  function fmtDate(v) {
    var m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(v || '');
    if (!m) return v || '';
    var d = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
    return Number(m[2]) + '月' + Number(m[3]) + '日（' + '日月火水木金土'.charAt(d.getDay()) + '）';
  }
  function store(k, v) { try { if (v === undefined) return JSON.parse(localStorage.getItem(k) || 'null'); localStorage.setItem(k, JSON.stringify(v)); } catch (_) { return null; } }
  // 利用者情報（前に読んだもの）の既往歴から、病気ごとの観察を選ぶ
  function dzFromHistory(cur) {
    var hist = '';
    if (cur.infoId === cur.id && Array.isArray(cur.info)) cur.info.forEach(function (cat) {
      (cat.項目 || []).forEach(function (f) { if (f.項目 === '既往歴') hist += ' ' + f.値; });
    });
    return hist ? DZ.filter(function (z) { return z[1].test(hist); }).map(function (z) { return z[0]; }) : null;
  }
  function chipsOf(name, list, sel, multi, label) { return K.chips(name, list, sel || [], multi, label); }
  function yn(name, v) { return chipsOf(name, ['無', '有'], v ? [v] : [], false); }
  function field(label, inner, cls) { return '<div class="vs-f' + (cls ? ' ' + cls : '') + '"><span class="vs-l">' + esc(label) + '</span>' + inner + '</div>'; }
  function num(id, v, unit, dec) {
    return '<span class="vs-num"><input id="v-' + id + '" class="cl-input" inputmode="' + (dec ? 'decimal' : 'numeric') + '" autocomplete="off" value="' + esc(v == null ? '' : v) + '">' +
      (unit ? '<i>' + esc(unit) + '</i>' : '') + '</span>';
  }
  function select(id, list, v) {
    return '<select id="v-' + id + '" class="cl-input"><option value="">－</option>' + list.map(function (x) {
      return '<option' + (String(v) === x ? ' selected' : '') + '>' + esc(x) + '</option>';
    }).join('') + '</select>';
  }
  function card(jp, en, inner, cls, desc) {
    return '<section class="cl-card vs-card' + (cls ? ' ' + cls : '') + '">' + K.lab(jp, en, false, 'h2') + (desc ? '<p class="cl-desc">' + esc(desc) + '</p>' : '') + inner + '</section>';
  }
  function one(root, name) { return K.readChips(root, name)[0] || ''; }

  // ---------- 写真（勤怠の遅延証明書と同じ縮め方） ----------
  var MAX_SIDE = 1600, MAX_FILE = 2 * 1024 * 1024, MAX_PHOTOS = 4;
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
  if (I.DEMO && I.demo) {
    I.demo.uploadVisitPhoto = function (d) {
      if (!/^data:image\/jpeg;base64,/.test((d && d.ファイル) || '')) throw new Error('JPEG の写真を送ってください');
      return { 添付ファイルID: 'FILE-DEMO-' + Math.random().toString(36).slice(2, 8).toUpperCase() };
    };
    // 本番（gas/visit-records）は、LINE のログインから職員の名簿で本人の名前を決め、同行者に出す職員の名前も返す
    // 本番は gas/visit-records の visitLast（その利用者のいちばん新しい看護記録のケア）。見本は決まったケアを返す
    I.demo.visitLast = function (q) {
      var d = new Date(Date.now() - 86400000), p = function (n) { return ('0' + n).slice(-2); }, home = /^KP-/.test(String((q || {}).利用者ID || ''));
      return { 訪問日: d.getFullYear() + '-' + p(d.getMonth() + 1) + '-' + p(d.getDate()),
        ケア: { 清拭: ['全身'], 洗面等: ['口腔ケア'], 服薬介助: ['服薬確認'], 医療の実施: [] },
        病気: home ? ['多発性硬化症', '統合失調症'] : [], 精神科: home };
    };
    // 本番は gas/visit-records の soapDraft（Cloudflare Workers AI）。見本は決まった文を返す
    I.demo.soapDraft = function (q) {
      var talk = String(q.話した内容 || ''), quote = (talk.match(/「[^」]+」/g) || []).join('');
      return { S: quote || (talk ? talk.split(/[。\n]/)[0] + '。' : '特に訴えなし。'), O: '',
        A: '（見本）入力されたバイタル・観察に大きな変化はなく、状態は安定している。',
        P: '現在の看護計画を継続する。' };
    };
    I.demo.visitMe = function (q, me) { return { 氏名: me.氏名, 職員: (state.options && state.options.職員) || [] }; };
  }

  // ---------- 見本モード: GAS の addVisitRecord と同じ決まりで確かめる ----------
  var demoSent = {};
  if (I.DEMO && I.demo) {
    I.demo.addVisitRecord = function (q, me) {
      if (q.送信ID && demoSent[q.送信ID]) return demoSent[q.送信ID];
      var e = [];
      if (!/^\d{4}-\d{2}-\d{2}$/.test(q.訪問日 || '')) e.push('訪問日を入れてください');
      if (!/^\d{2}:\d{2}$/.test(q.開始 || '') || !/^\d{2}:\d{2}$/.test(q.終了 || '')) e.push('訪問の時間を入れてください');
      if (['医療保険', '保険外'].indexOf(q.サービス内容) < 0) e.push('サービス内容を選んでください');
      if (e.length) { var x = new Error('入力を確認してください'); x.details = e; throw x; }
      // 過去の記録に出るよう、見本の記録一覧にも 種別「看護記録」で入れる（本番の GAS も同じにする）
      var rec = I.demo.addRecord ? I.demo.addRecord({ 利用者ID: q.利用者ID, 種別: '看護記録', 記録日: q.訪問日, 記録担当者: q.職員名 || me.氏名, メモ: q.メモ || '（看護記録）' }, me) : {};
      var r = { 記録ID: rec.記録ID || 'VIS-DEMO' + Math.random().toString(36).slice(2, 7).toUpperCase(), カイポケ: '反映待ち' };
      if (q.送信ID) demoSent[q.送信ID] = r;
      return r;
    };
  }

  // ---------- 画面 ----------
  // 職員の名前と同行者の一覧（visitMe）。一度読んだら画面を開き直しても使い回す
  var who = null;
  function viewVisit() {
    if (!K.needClient()) return;
    if (K.RO && !K.VISIT) { location.replace('#user'); return; }
    ensureWho('看護記録', draw, viewVisit);
  }
  // 本人の名前（職員シート）を確かめてから onReady(who) を呼ぶ。まだ ○ が無い人には名前の申請を出す。
  // 介護記録（views/clients.js の #user-write）も I.visitEnsure で同じものを使う
  function ensureWho(title, onReady, retry) {
    if (who) return onReady(who);
    app.innerHTML = '<div class="cl-loading" role="status"><p class="cl-loading-t"><span class="cl-spin" aria-hidden="true"></span>' + esc(title) + 'の準備中...</p></div>';
    var g = I.gen;
    api('visitMe', {}).then(function (r) {
      who = r || {};
      if (I.VISIT_LIVE && who.氏名) { var w = document.getElementById('who'); if (w) w.textContent = who.氏名; } // 右上の名前も職員シートの名前に
      if (g === I.gen) onReady(who);
    }).catch(function (e) {
      if (g !== I.gen) return;
      if (e && e.reason === 'notStaff') return joinForm(e, title, retry);
      app.innerHTML = K.shell(title, '', '#user', K.failHtml(e) + '<button type="button" class="cl-go" id="v-retry">もう一度読み込む</button>');
      document.getElementById('v-retry').addEventListener('click', retry);
    });
  }
  I.visitEnsure = ensureWho;
  // まだ職員シートで ○ が無い人: 自分の名前を入れて申請する（管理者が名前と LINE の名前を見て ○ を付ける）
  function joinForm(e, title, retry) {
    var d = (e && e.data) || {}, applied = d.申請した名前 || '';
    title = title || '看護記録'; retry = retry || viewVisit;
    app.innerHTML = K.shell(title, '', '#user',
      '<section class="cl-card vs-card vs-join">' + K.lab(applied ? '申請しています' : 'はじめての方へ', 'JOIN', false, 'h2') +
        '<p class="cl-desc vs-join-t">' + esc(e.message) + '</p>' +
        '<label class="vs-f"><span class="vs-l">お名前（フルネーム）</span><input id="v-jname" class="cl-input" autocomplete="name" placeholder="例: 見本 花子" value="' + esc(applied || '') + '"></label>' +
        (d.LINEの名前 ? '<p class="cl-desc">LINE の名前「' + esc(d.LINEの名前) + '」も一緒に管理者に伝わります。</p>' : '') +
        '<div id="v-jerr"></div>' +
        '<button type="button" class="cl-go" id="v-join">' + (applied ? '名前を直して申請し直す' : 'この名前で申請する') + '</button>' +
        (applied ? '<button type="button" class="cl-mini vs-fix" id="v-recheck">○ が付いたか確かめる</button>' : '') +
      '</section>');
    var btn = document.getElementById('v-join');
    btn.addEventListener('click', function () {
      var name = document.getElementById('v-jname').value.trim(), box = document.getElementById('v-jerr');
      if (!name) { box.innerHTML = I.errorsBox(['お名前を入れてください']); return; }
      btn.disabled = true; btn.textContent = '申請中…'; box.innerHTML = '';
      var g = I.gen;
      api('visitJoin', { 氏名: name }).then(function (r) {
        if (g !== I.gen) return;
        if (r && r.状態 === '登録済み') { who = null; retry(); return; }
        toast('申請しました');
        joinForm({ message: '「' + name + '」で申請しました。管理者が確かめて ○ を付けると、記録を書けるようになります。', data: { 申請した名前: name, LINEの名前: d.LINEの名前 } }, title, retry);
      }).catch(function (x) {
        if (g !== I.gen) return;
        btn.disabled = false; btn.textContent = 'この名前で申請する';
        box.innerHTML = x.details && x.details.length ? I.errorsBox(x.details) : K.failHtml(x);
      });
    });
    var rc = document.getElementById('v-recheck');
    if (rc) rc.addEventListener('click', function () { who = null; retry(); });
  }
  function draw() {
    var cur = K.cur(), c = cur.card || {};
    // 居宅の方（管理シートに載っていない。カイポケの利用者番号で記録する）は、利用者操作の画面が無いので今日の訪問に戻る
    var home = /^KP-/.test(String(cur.id || '')), back = home ? '#visit-today' : '#user';
    var myName = who.氏名 || (state.me && state.me.氏名) || '';
    var dkey = 'ippo.visit.draft.' + cur.id, pkey = 'ippo.visit.proc.' + cur.id;
    var d = null;
    try { d = JSON.parse(sessionStorage.getItem(dkey) || 'null'); } catch (_) {}
    var restored = !!d;
    // 今日の訪問（views/visit-today.js）から開いたとき: その予定の訪問として、予定の日付と時間を入れておく（実際の時間に直してもらう）
    var plan = null;
    try { plan = JSON.parse(sessionStorage.getItem('ippo.visit.plan') || 'null'); } catch (_) {}
    if (plan && plan.利用者ID !== cur.id) plan = null;
    d = d || {};
    var v = d.バイタル || {}, o = d.観察 || {}, care = d.ケア || {}, psy = d.精神科記録 || {};
    var soapD = d.SOAP || (d.観察記録 ? { S: '', O: '', A: d.観察記録, P: '' } : {});
    // 精神科・医療保険は利用者の情報にあれば最初から選ぶ（無ければ医療保険）
    var tags = (c.タグ || []).join(' ');
    var svc = d.サービス内容 || (/保険外/.test(tags) ? '保険外' : '医療保険');
    var isPsy = d.精神科 != null ? d.精神科 : /精神/.test(tags);
    var usedProc = store(pkey) || [];
    var zkey = 'ippo.visit.dz.' + cur.id, dzD = d.病気ごとの観察 || {};
    var dzOn = d.病気 || store(zkey) || dzFromHistory(cur) || [];
    var procSel = care.医療の実施 || [];
    var firstProc = PROC.filter(function (p) { return usedProc.indexOf(p) >= 0 || procSel.indexOf(p) >= 0; });
    var restProc = PROC.filter(function (p) { return firstProc.indexOf(p) < 0; });
    var photos = []; // { url, id? }

    var vitalsHtml = VITALS.map(function (x) {
      var nm = NOT_MEASURED[x[0]];
      if (x[0] === '血圧低') return '';
      if (x[0] === '血圧高') {
        return field('血圧（上／下）', '<span class="vs-bp">' + num('血圧高', v.血圧高, '', false) + '<b>/</b>' + num('血圧低', v.血圧低, 'mmHg', false) + '</span>' +
          chipsOf('nm-血圧', ['測定不可'], v.血圧測定不可 ? ['測定不可'] : [], false), 'vs-wide') ;
      }
      return field(x[1], num(x[0], v[x[0]], x[2], x[6]) + (nm ? chipsOf('nm-' + nm, ['測定不可'], v[nm + '測定不可'] ? ['測定不可'] : [], false) : ''));
    }).join('') +
      field('不整脈', yn('不整脈', v.不整脈)) + field('副雑音（肺雑音）', yn('副雑音', v.副雑音));

    var careHtml = CARE.map(function (g) {
      var sel = care[g[0]] || [];
      return '<details class="cl-card cl-fold vs-fold"' + (sel.length ? ' open' : '') + '><summary>' + K.lab(g[0], '', false, 'span') +
        '<span class="vs-cnt" data-cnt="' + esc(g[0]) + '">' + (sel.length ? sel.length + '件' : '') + '</span></summary>' +
        chipsOf('care-' + g[0], g[1], sel, true, g[0]) +
        (g[0] === '環境整備' ? '<input id="v-環境整備その他" class="cl-input vs-other" placeholder="その他の内容" value="' + esc(care.環境整備その他 || '') + '">' : '') +
        '</details>';
    }).join('') +
      '<details class="cl-card cl-fold vs-fold"' + (procSel.length ? ' open' : '') + '><summary>' + K.lab('医療の実施', '', false, 'span') +
        '<span class="vs-cnt" data-cnt="医療の実施">' + (procSel.length ? procSel.length + '件' : '') + '</span></summary>' +
        (firstProc.length ? '<p class="cl-desc">この方で前に使った処置</p>' + chipsOf('care-医療の実施', firstProc, procSel, true, '医療の実施') : '') +
        (firstProc.length ? '<details class="vs-more"><summary>ほかの処置も出す（' + restProc.length + '）</summary>' : '') +
        chipsOf('care-医療の実施2', restProc, procSel, true, '医療の実施（ほか）') +
        (firstProc.length ? '</details>' : '') +
        '<textarea id="v-医療メモ" class="cl-input vs-short" rows="2" placeholder="処置の内容（任意）">' + esc(care.医療の実施メモ || '') + '</textarea>' +
      '</details>';

    var psyHtml = PSY.map(function (k, i) {
      return '<label class="vs-psy">' + esc(k) + '<textarea id="v-psy' + i + '" class="cl-input vs-short" rows="2">' + esc(psy[k] || '') + '</textarea></label>';
    }).join('') + field('GAF（月のはじめの訪問だけ）', num('GAF', d.GAF, '点', false));

    // 同行した人: visitMe の 職員（職員シートで ○ の人）から2人まで選ぶ（カイポケも職員名は3人まで）。一覧が無いときは文字で入れる
    function partnerHtml(sel) {
      var me = myName;
      var staff = (who.職員 || []).filter(function (n) { return n && n !== me; });
      if (!staff.length) return '<input id="v-同行者" class="cl-input" autocomplete="off" placeholder="名前（2人なら、で区切る）" value="' + esc(sel.join('、')) + '">';
      return '<div class="vs-pair">' + [0, 1].map(function (i) {
        var cur = sel[i] || '', list = cur && staff.indexOf(cur) < 0 ? [cur].concat(staff) : staff;
        return '<select id="v-同行' + i + '" class="cl-input" aria-label="同行した人' + (i + 1) + '人目"><option value="">' + (i ? '（2人目）' : '選ぶ') + '</option>' +
          list.map(function (n) { return '<option' + (n === cur ? ' selected' : '') + '>' + esc(n) + '</option>'; }).join('') + '</select>';
      }).join('') + '</div>';
    }

    var cardHtml = K.clientCard(c);
    app.innerHTML = K.shell('看護記録', 'カイポケの看護記録書Ⅱと同じ項目です。測っていない欄は空のままで大丈夫です。' + (restored ? '' : '書きかけは自動で残ります。'), back,
      cardHtml +
      (restored ? '<p class="cl-warn vs-restored">書きかけを戻しました。<button type="button" class="cl-mini" id="v-clear">消して書き直す</button></p>' : '') +
      '<form id="v-form" class="cl-form vs-form" novalidate>' +
      card('訪問', 'VISIT',
        (plan ? '<p class="cl-warn vs-plan">カイポケの予定 <b>' + esc(fmtDate(plan.訪問日)) + '　' + esc(plan.開始 + '〜' + plan.終了) + '</b> の訪問として記録します。<br>時間は<b>実際に行った時間</b>に直してください。 <button type="button" class="cl-mini" id="v-noplan">予定とは別の訪問にする</button></p>' : '') +
        '<div class="vs-grid">' +
          field('訪問日', '<input type="date" id="v-訪問日" class="cl-input" value="' + esc(d.訪問日 || (plan && plan.訪問日) || I.today()) + '" max="' + I.today() + '">', 'vs-wide') +
          field('はじめ', '<span class="vs-time"><input type="time" id="v-開始" class="cl-input" value="' + esc(d.開始 || (plan && plan.開始) || '') + '"><button type="button" class="cl-mini" data-now="開始">今</button></span>') +
          field('おわり', '<span class="vs-time"><input type="time" id="v-終了" class="cl-input" value="' + esc(d.終了 || (plan && plan.終了) || '') + '"><button type="button" class="cl-mini" data-now="終了">今</button></span>') +
        '</div>' +
        field('サービス内容', chipsOf('svc', ['医療保険', '保険外'], [svc], false, 'サービス内容') + chipsOf('psy', ['精神科'], isPsy ? ['精神科'] : [], false), 'vs-row') +
        field('緊急訪問', chipsOf('emg', ['緊急訪問'], d.緊急訪問 ? ['緊急訪問'] : [], false), 'vs-row') +
        field('職員', '<p class="vs-me">' + esc(myName) + '</p>', 'vs-row') +
        field('同行した人（いれば）', partnerHtml(d.同行者 || []), 'vs-row')
      ) +
      card('バイタル', 'VITALS', '<div class="vs-grid">' + vitalsHtml + '</div>' +
        (I.views['user-vitals'] ? '<a class="vs-vglink" href="#user-vitals">これまでのバイタルをグラフで見る<span aria-hidden="true">›</span></a>' : '')) +
      card('観察', 'OBSERVE',
        '<div class="vs-grid">' +
          field('意識状態（JCS）', select('意識状態', JCS, o.意識状態)) +
          field('浮腫', yn('浮腫', o.浮腫)) +
          field('睡眠', chipsOf('睡眠', SLEEP, o.睡眠 || [], true, '睡眠'), 'vs-wide') +
          field('排便', num('排便回数', o.排便回数, '回/日', false)) +
          field('最終排便日', select('最終排便', LAST, o.最終排便日区分) + '<input type="date" id="v-最終排便日" class="cl-input vs-lastday" value="' + esc(o.最終排便日 || '') + '" max="' + I.today() + '"' + (o.最終排便日区分 === '日付指定' ? '' : ' hidden') + '>') +
          field('便性状', select('便性状', STOOL, o.便性状)) +
          field('腸蠕動音', chipsOf('腸蠕動音', BOWEL, o.腸蠕動音 ? [o.腸蠕動音] : [], false, '腸蠕動音'), 'vs-wide') +
          field('排尿', num('排尿回数', o.排尿回数, '回/日', false)) +
          field('尿量', num('尿量', o.尿量, 'ml/日', false)) +
          field('水分量', num('水分量', o.水分量, 'ml/日', false)) +
          field('むせ込み', yn('むせ込み', o.むせ込み)) +
          field('疼痛スコア（0 痛みなし 〜 10 最も強い）', chipsOf('疼痛', PAIN, o.疼痛スコア != null && o.疼痛スコア !== '' ? [String(o.疼痛スコア)] : [], false, '疼痛スコア'), 'vs-wide') +
        '</div>') +
      card('病気ごとの観察', 'DISEASE',
        field('この方の病気', chipsOf('dz', DZ.map(function (z) { return z[0]; }), dzOn, true, 'この方の病気'), 'vs-wide') +
        '<p class="cl-desc" id="v-dzhint">' + (dzOn.length ? '選んだ病気の観察を出しています。' : '既往歴に当てはまる病気があれば、ここに出ます。選んで出すこともできます。') + '</p>' +
        DZ.map(function (z, zi) {
          return '<div id="v-dzbox' + zi + '"' + (dzOn.indexOf(z[0]) >= 0 ? '' : ' hidden') + '><h3 class="vs-dzh">' + esc(z[0]) + '</h3>' + dzHtml(z, zi, dzD[z[0]]) + '</div>';
        }).join('')) +
      K.lab('ケア', 'CARE', true, 'h2') + '<p class="cl-desc vs-prevnote" id="v-prevnote" hidden></p>' + '<div class="vs-care">' + careHtml + '</div>' +
      card('観察記録（SOAP）', 'NOTE',
        '<div class="vs-f vs-row"><span class="vs-l">話した内容・様子</span>' +
          '<div class="cl-memo-h"><span class="vs-mic-wrap">' + (micOk() ? '<button type="button" class="cl-mini vs-mic" id="v-mic" aria-pressed="false">🎤 話す</button>' : '') + '</span>' +
            '<button type="button" class="cl-mini" id="v-now">今の時刻を入れる</button></div>' +
          '<textarea id="v-話した内容" class="cl-input" rows="4" placeholder="' + (micOk() ? '🎤を押して話すか、書いてください' : 'キーボードのマイクで話すか、書いてください') +
            '&#10;例: 夜トイレに何回も起きて眠れんかったと話す。足がむくんで靴がきついとのこと">' + esc(d.話した内容 || '') + '</textarea></div>' +
        '<button type="button" class="cl-go vs-ai" id="v-ai">AIで下書きを作る</button>' +
        '<p class="cl-desc vs-aist" id="v-aist" role="status">上の「話した内容」と、入れたバイタル・観察・ケアから、S・O・A・P の下書きを作ります。名前はAIに送りません。</p>' +
        SOAP.map(function (k) {
          return '<label class="vs-f vs-row vs-soap"><span class="vs-l"><b class="vs-soap-k">' + k[0] + '</b>' + esc(k[1]) + '</span>' +
            '<textarea id="v-' + k[0] + '" class="cl-input" rows="' + k[2] + '" placeholder="' + esc(k[3]) + '">' + esc(soapD[k[0]] || '') + '</textarea></label>';
        }).join('') +
        '<p class="cl-memo-f"><span id="v-saved"></span><span id="v-len"></span></p>') +
      '<div id="v-psybox"' + (isPsy ? '' : ' hidden') + '>' + card('精神科', 'PSYCHIATRY', psyHtml, 'vs-psycard') + '</div>' +
      card('写真', 'PHOTO', '<div class="vs-photos" id="v-photos"></div>' +
        '<label class="cl-mini vs-addph"><input type="file" id="v-file" accept="image/*" capture="environment" hidden>写真を撮る・選ぶ</label>' +
        '<p class="cl-desc">' + MAX_PHOTOS + '枚まで。送ったあと、この端末には残りません。</p>') +
      '<div id="v-err"></div>' +
      '<button type="submit" class="cl-go">登録する</button>' +
      '</form><div id="v-after"></div>');
    K.fillPhotos();

    var form = $('form');
    if ($('noplan')) $('noplan').addEventListener('click', function () {
      try { sessionStorage.removeItem('ippo.visit.plan'); } catch (_) {}
      plan = null; var p = this.closest('.vs-plan'); if (p) p.remove(); toast('予定とつなげずに記録します');
    });
    // 前回のケア: うすい色（点線）で出す。今日もしたものだけタップで確定。書きかけを戻したときは出さない
    if (!restored) {
      var g1 = I.gen;
      api('visitLast', { 利用者ID: cur.id }).then(function (r) {
        if (g1 !== I.gen || !$('form') || !r) return;
        // 前回の病気・精神科: まだ何も選んでいなければ、前回と同じにする（居宅の方は既往歴が無いため）
        if ((r.病気 || []).length && !K.readChips(form, 'dz').length) {
          form.querySelectorAll('[data-chips="dz"] .cl-chip').forEach(function (b) {
            var hit = r.病気.indexOf(b.dataset.v) >= 0; b.classList.toggle('on', hit); b.setAttribute('aria-pressed', String(hit));
          });
          var on = K.readChips(form, 'dz');
          DZ.forEach(function (z, zi) { $('dzbox' + zi).hidden = on.indexOf(z[0]) < 0; });
          if (on.length) { store(zkey, on); $('dzhint').textContent = '前回の記録から「' + on.join('・') + '」の観察を出しています。'; }
        }
        if (r.精神科 && d.精神科 == null && !K.readChips(form, 'psy').length) {
          var pb = form.querySelector('[data-chips="psy"] .cl-chip');
          if (pb) { pb.classList.add('on'); pb.setAttribute('aria-pressed', 'true'); $('psybox').hidden = false; }
        }
        if (!r.ケア) return;
        var n = 0;
        Object.keys(r.ケア).forEach(function (k) {
          (r.ケア[k] || []).forEach(function (item) {
            var names = k === '医療の実施' ? ['care-医療の実施', 'care-医療の実施2'] : ['care-' + k];
            names.forEach(function (nm) {
              form.querySelectorAll('[data-chips="' + nm + '"] .cl-chip').forEach(function (b) {
                if (b.dataset.v !== item || b.classList.contains('on')) return;
                b.classList.add('vs-prev'); b.title = '前回あり'; n++;
                for (var p = b.parentNode; p && p !== form; p = p.parentNode) if (p.tagName === 'DETAILS') p.open = true;
              });
            });
          });
        });
        if (n) {
          var nt = $('prevnote');
          nt.innerHTML = '前回（' + esc(fmtDate(r.訪問日)) + '）のケアを<b>点線</b>で出しています。<b>今日もしたものをタップ</b>してください。タップしていないものは記録に入りません。';
          nt.hidden = false;
        }
      }).catch(function () {});
    }
    // 病気ごとの観察: まだ選んでいなければ、利用者情報の既往歴を読んで選ぶ（読めなくても記録は書ける）
    if (!d.病気 && !store(zkey) && !dzOn.length) {
      var g0 = I.gen;
      api('clientInfo', { 利用者ID: cur.id }).then(function (r) {
        if (g0 !== I.gen || !$('form')) return;
        cur.info = r.カテゴリ; cur.infoId = cur.id;
        var on = dzFromHistory(cur) || [];
        if (!on.length || K.readChips(form, 'dz').length) return;
        form.querySelectorAll('[data-chips="dz"] .cl-chip').forEach(function (b) {
          var hit = on.indexOf(b.dataset.v) >= 0; b.classList.toggle('on', hit); b.setAttribute('aria-pressed', String(hit));
        });
        DZ.forEach(function (z, zi) { $('dzbox' + zi).hidden = on.indexOf(z[0]) < 0; });
        $('dzhint').textContent = '既往歴から「' + on.join('・') + '」の観察を出しています。';
      }).catch(function () {});
    }
    // ---- 押したとき ----
    K.trackClicks(function (e) {
      if (e.target.closest('.cl-chip') && form.contains(e.target)) {
        K.onChipTap(e);
        var g = e.target.closest('[data-chips]').dataset.chips;
        if (g === 'psy') $('psybox').hidden = !K.readChips(form, 'psy').length;
        if (g === 'dz') { var on = K.readChips(form, 'dz'); DZ.forEach(function (z, zi) { $('dzbox' + zi).hidden = on.indexOf(z[0]) < 0; }); store(zkey, on); }
        if (g.indexOf('care-') === 0) countCare();
        saveSoon();
      }
      var n = e.target.closest('[data-now]');
      if (n) { $(n.dataset.now).value = nowHM(); saveSoon(); }
      var rm = e.target.closest('[data-rmph]');
      if (rm) { photos.splice(Number(rm.dataset.rmph), 1); drawPhotos(); }
    });
    if ($('clear')) $('clear').addEventListener('click', function () {
      try { sessionStorage.removeItem(dkey); } catch (_) {}
      I.route ? I.route() : location.reload();
    });
    $('最終排便').addEventListener('change', function () { $('最終排便日').hidden = this.value !== '日付指定'; });
    $('now').addEventListener('click', function () {
      var m = $('話した内容'), a = m.selectionStart || 0, b = m.selectionEnd || 0, t = m.value;
      var ins = (a > 0 && t[a - 1] !== '\n' ? '\n' : '') + nowHM().replace(/^0/, '') + ' ';
      m.value = t.slice(0, a) + ins + t.slice(b); m.focus(); m.selectionStart = m.selectionEnd = a + ins.length;
      m.dispatchEvent(new Event('input', { bubbles: true }));
    });
    // ---- 🎤 話す（ブラウザの音声入力。LINE の中など使えないときはボタンを出さない） ----
    var rec = null;
    function stopMic() { if (rec) { try { rec.stop(); } catch (_) {} } }
    if ($('mic')) $('mic').addEventListener('click', function () {
      if (rec) { stopMic(); return; }
      var SR = window.SpeechRecognition || window.webkitSpeechRecognition, ta = $('話した内容'), btn = this;
      var r;
      try { r = new SR(); } catch (_) { toast('この画面では音声入力が使えません。キーボードのマイクを使ってください'); return; }
      r.lang = 'ja-JP'; r.continuous = true; r.interimResults = true;
      var base = ta.value; if (base && !/[\n。]\s*$/.test(base)) base += '\n';
      r.onresult = function (e) {
        var fin = '', mid = '';
        for (var i = e.resultIndex; i < e.results.length; i++) { if (e.results[i].isFinal) fin += e.results[i][0].transcript; else mid += e.results[i][0].transcript; }
        if (fin) { base += fin + '。'; }
        ta.value = base + mid;
        ta.dispatchEvent(new Event('input', { bubbles: true }));
      };
      r.onerror = function (e) { if (e && e.error === 'not-allowed') toast('マイクの使用が許可されていません'); };
      r.onend = function () { rec = null; btn.textContent = '🎤 話す'; btn.setAttribute('aria-pressed', 'false'); btn.classList.remove('on'); };
      try { r.start(); } catch (_) { return; }
      rec = r; btn.textContent = '■ 止める'; btn.setAttribute('aria-pressed', 'true'); btn.classList.add('on');
    });
    I.cleanup.push(stopMic);
    // ---- AIで下書きを作る（GAS の soapDraft → Cloudflare Workers AI） ----
    var undoSoap = null;
    $('ai').addEventListener('click', function () {
      var btn = this, st = $('aist'), x = collect(), p = parts(x);
      var obsText = [p.vit, p.obs, p.dz].concat(p.care).concat([x.精神科 ? '精神科訪問看護' : '']).filter(Boolean).join('\n');
      if (!x.話した内容 && !obsText) { st.textContent = '先に「話した内容」を入れるか、バイタル・観察を入れてください'; st.classList.add('vs-aierr'); return; }
      btn.disabled = true; btn.textContent = 'AIが下書きを作っています…'; st.classList.remove('vs-aierr');
      st.textContent = '少し待ってください（10秒くらい）';
      var g = I.gen;
      api('soapDraft', { 利用者ID: cur.id, 利用者名: c.氏名 || '', 話した内容: x.話した内容, 観察: obsText }).then(function (r) {
        if (g !== I.gen) return;
        undoSoap = {}; SOAP.forEach(function (k) { undoSoap[k[0]] = $(k[0]).value; });
        SOAP.forEach(function (k) { $(k[0]).value = (r && r[k[0]]) || ''; });
        st.innerHTML = 'AIの下書きです。<b>話していないことが入っていないか確かめて</b>、違うところは直してください。' +
          (SOAP.some(function (k) { return undoSoap[k[0]]; }) ? ' <button type="button" class="cl-mini" id="v-undo">前の文に戻す</button>' : '');
        if ($('undo')) $('undo').addEventListener('click', function () {
          SOAP.forEach(function (k) { $(k[0]).value = undoSoap[k[0]] || ''; }); st.textContent = '前の文に戻しました'; saveSoon();
        });
        saveSoon();
      }).catch(function (err) {
        if (g !== I.gen) return;
        st.textContent = (err && err.message) || 'AIの下書きを作れませんでした。自分で書いてください';
        st.classList.add('vs-aierr');
      }).then(function () {
        if (g !== I.gen) return;
        btn.disabled = false; btn.textContent = 'AIで下書きを作り直す';
      });
    });
    form.addEventListener('input', saveSoon);
    form.addEventListener('change', saveSoon);
    function countCare() {
      CARE.concat([['医療の実施']]).forEach(function (g) {
        var n = g[0] === '医療の実施' ? K.readChips(form, 'care-医療の実施').length + K.readChips(form, 'care-医療の実施2').length : K.readChips(form, 'care-' + g[0]).length;
        var el = form.querySelector('[data-cnt="' + g[0] + '"]'); if (el) el.textContent = n ? n + '件' : '';
      });
    }

    // ---- 写真 ----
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

    // ---- 入力を集める ----
    function collect() {
      var val = function (id) { var el = $(id); return el ? el.value.trim() : ''; };
      var numv = function (id) { var t = val(id).replace(/[０-９．]/g, function (ch) { return String.fromCharCode(ch.charCodeAt(0) - 0xFEE0); }); return t === '' ? '' : Number(t); };
      var vit = {};
      VITALS.forEach(function (x) { vit[x[0]] = numv(x[0]); });
      Object.keys(NOT_MEASURED).forEach(function (k) { var nm = NOT_MEASURED[k]; vit[nm + '測定不可'] = !!K.readChips(form, 'nm-' + nm).length; });
      vit.不整脈 = one(form, '不整脈'); vit.副雑音 = one(form, '副雑音');
      var last = val('最終排便');
      var careOut = {};
      CARE.forEach(function (g) { careOut[g[0]] = K.readChips(form, 'care-' + g[0]); });
      careOut.環境整備その他 = val('環境整備その他');
      careOut.医療の実施 = K.readChips(form, 'care-医療の実施').concat(K.readChips(form, 'care-医療の実施2'));
      careOut.医療の実施メモ = val('医療メモ');
      var psyOn = !!K.readChips(form, 'psy').length, psyOut = {};
      if (psyOn) PSY.forEach(function (k, i) { psyOut[k] = val('psy' + i); });
      return {
        利用者ID: cur.id, 訪問日: val('訪問日'), 開始: val('開始'), 終了: val('終了'),
        予定ID: plan ? plan.予定ID : '',
        緊急訪問: !!K.readChips(form, 'emg').length, サービス内容: one(form, 'svc'), 精神科: psyOn,
        職員名: myName, 利用者名: c.氏名 || '',
        同行者: $('同行者') ? val('同行者').split(/[、,，]+/).map(function (n) { return n.trim(); }).filter(Boolean)
          : [val('同行0'), val('同行1')].filter(function (n, i, a) { return n && a.indexOf(n) === i; }),
        バイタル: vit,
        観察: {
          意識状態: val('意識状態'), 浮腫: one(form, '浮腫'), 睡眠: K.readChips(form, '睡眠'),
          排便回数: numv('排便回数'), 最終排便日区分: last, 最終排便日: last === '日付指定' ? val('最終排便日') : '',
          便性状: val('便性状'), 腸蠕動音: one(form, '腸蠕動音'), 排尿回数: numv('排尿回数'), 尿量: numv('尿量'), 水分量: numv('水分量'),
          むせ込み: one(form, 'むせ込み'), 疼痛スコア: one(form, '疼痛') === '' ? '' : Number(one(form, '疼痛'))
        },
        ケア: careOut,
        病気: K.readChips(form, 'dz'),
        病気ごとの観察: dzNow(),
        病気ごとの観察文: dzText(dzNow()),
        話した内容: val('話した内容'),
        SOAP: soapNow(),
        観察記録: soapText(soapNow()),
        精神科記録: psyOut, GAF: psyOn ? numv('GAF') : ''
      };
    }
    function dzNow() {
      var on = K.readChips(form, 'dz'), out = {};
      DZ.forEach(function (z, zi) {
        if (on.indexOf(z[0]) < 0) return;
        var o = {};
        z[2].forEach(function (it, i) {
          var name = 'dz' + zi + '-' + i;
          if (it[1] === 'one') o[it[0]] = one(form, name);
          else if (it[1] === 'multi') o[it[0]] = K.readChips(form, name);
          else { var el = $(name); o[it[0]] = el ? el.value.trim() : ''; }
        });
        out[z[0]] = o;
      });
      return out;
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
    // グラフを見に行くときは、書きかけをすぐ残す（戻ったときに続きから書ける）
    var vg = form.querySelector('.vs-vglink');
    if (vg) vg.addEventListener('click', function () { clearTimeout(saveT); try { sessionStorage.setItem(dkey, JSON.stringify(collect())); } catch (_) {} });

    // ---- 確かめる（止めるもの＝errs、確認で知らせるもの＝notes） ----
    function check(x) {
      var errs = [], notes = [], bad = [];
      if (!x.訪問日) { errs.push('訪問日を入れてください'); bad.push('訪問日'); }
      else if (x.訪問日 > I.today()) { errs.push('訪問日は今日までの日付にしてください'); bad.push('訪問日'); }
      if (!x.開始) { errs.push('はじめの時刻を入れてください'); bad.push('開始'); }
      if (!x.終了) { errs.push('おわりの時刻を入れてください'); bad.push('終了'); }
      if (x.開始 && x.終了 && x.開始 >= x.終了) { errs.push('おわりの時刻は、はじめより後にしてください'); bad.push('終了'); }
      if (!x.サービス内容) errs.push('サービス内容（医療保険・保険外）を選んでください');
      VITALS.forEach(function (r) {
        var n = x.バイタル[r[0]];
        if (n === '') return;
        if (isNaN(n) || n < r[4][0] || n > r[4][1]) { errs.push(r[1] + 'の数字を確かめてください（' + r[4][0] + '〜' + r[4][1] + '）'); bad.push(r[0]); }
        else if (r[5] && (n < r[5][0] || n > r[5][1])) notes.push(r[1] + ' ' + n + r[2]);
      });
      if (x.バイタル.血圧高 !== '' && x.バイタル.血圧低 !== '' && x.バイタル.血圧低 >= x.バイタル.血圧高) { errs.push('血圧は上の数字を下より大きくしてください'); bad.push('血圧低'); }
      if (x.バイタル.血圧高 !== '' && x.バイタル.血圧低 === '' || x.バイタル.血圧高 === '' && x.バイタル.血圧低 !== '') { errs.push('血圧は上と下の両方を入れてください'); bad.push(x.バイタル.血圧高 === '' ? '血圧高' : '血圧低'); }
      var hasVital = VITALS.some(function (r) { return x.バイタル[r[0]] !== ''; });
      if (!hasVital && !x.観察記録) errs.push('バイタルか観察記録のどちらかは入れてください');
      if (x.精神科 && x.GAF !== '' && (isNaN(x.GAF) || x.GAF < 0 || x.GAF > 100)) { errs.push('GAF は 0〜100 で入れてください'); bad.push('GAF'); }
      return { errs: errs, notes: notes, bad: bad };
    }

    form.addEventListener('submit', function (e) {
      e.preventDefault();
      form.querySelectorAll('.vs-bad').forEach(function (el) { el.classList.remove('vs-bad'); });
      var x = collect(), r = check(x);
      if (r.errs.length) {
        $('err').innerHTML = I.errorsBox(r.errs);
        r.bad.forEach(function (id) { var el = $(id); if (el) el.closest('.vs-f').classList.add('vs-bad'); });
        var first = form.querySelector('.vs-bad') || $('err');
        first.scrollIntoView({ block: 'center' });
        return;
      }
      $('err').innerHTML = '';
      showConfirm(x, r.notes);
    });

    // ---- 確認カード ----
    function line(k, v) { return v === '' || v == null || (v.length === 0) ? '' : '<dt>' + esc(k) + '</dt><dd>' + esc(v) + '</dd>'; }
    // 確認カードと「過去の記録」に出す文（メモ）で使う、バイタル・観察・ケアの1行ずつ
    function parts(x) {
      var b = x.バイタル, ob = x.観察;
      var vit = [
        b.体温 !== '' ? '体温 ' + b.体温 + '℃' : '',
        b.血圧測定不可 ? '血圧 測定不可' : b.血圧高 !== '' ? '血圧 ' + b.血圧高 + '/' + b.血圧低 : '',
        b.脈拍測定不可 ? '脈拍 測定不可' : b.脈拍 !== '' ? '脈拍 ' + b.脈拍 : '',
        b.SpO2測定不可 ? 'SpO2 測定不可' : b.SpO2 !== '' ? 'SpO2 ' + b.SpO2 + '%' : '',
        b.呼吸測定不可 ? '呼吸 測定不可' : b.呼吸 !== '' ? '呼吸 ' + b.呼吸 : '',
        b.血糖値測定不可 ? '血糖 測定不可' : b.血糖値 !== '' ? '血糖 ' + b.血糖値 : '',
        b.体重 !== '' ? '体重 ' + b.体重 + 'kg' : '',
        b.不整脈 ? '不整脈 ' + b.不整脈 : '', b.副雑音 ? '副雑音 ' + b.副雑音 : ''
      ].filter(Boolean).join('　');
      var obs = [
        ob.意識状態 ? 'JCS ' + ob.意識状態 : '', ob.浮腫 ? '浮腫 ' + ob.浮腫 : '', ob.睡眠.length ? '睡眠 ' + ob.睡眠.join('・') : '',
        ob.排便回数 !== '' ? '排便 ' + ob.排便回数 + '回' : '', ob.最終排便日区分 ? '最終排便 ' + (ob.最終排便日 ? fmtDate(ob.最終排便日) : ob.最終排便日区分) : '',
        ob.便性状 ? ob.便性状 : '', ob.腸蠕動音 ? '腸蠕動音 ' + ob.腸蠕動音 : '', ob.排尿回数 !== '' ? '排尿 ' + ob.排尿回数 + '回' : '',
        ob.尿量 !== '' ? '尿量 ' + ob.尿量 + 'ml' : '', ob.水分量 !== '' ? '水分 ' + ob.水分量 + 'ml' : '',
        ob.むせ込み ? 'むせ込み ' + ob.むせ込み : '', ob.疼痛スコア !== '' ? '疼痛 ' + ob.疼痛スコア : ''
      ].filter(Boolean).join('　');
      var careList = [];
      CARE.forEach(function (g) { if (x.ケア[g[0]].length) careList.push(g[0] + '：' + x.ケア[g[0]].join('・')); });
      if (x.ケア.医療の実施.length) careList.push('医療の実施：' + x.ケア.医療の実施.join('・'));
      return { vit: vit, obs: obs, care: careList, dz: x.病気ごとの観察文 || '' };
    }
    // 過去の記録（記録一覧）にそのまま出せる文。GAS は 種別「看護記録」の記録として メモ に入れる
    function memoText(x) {
      var p = parts(x);
      return [x.開始 + '〜' + x.終了 + '　' + x.サービス内容 + (x.精神科 ? '（精神科）' : '') + (x.緊急訪問 ? '　緊急訪問' : '') + (x.同行者.length ? '　同行: ' + x.同行者.join('、') : ''),
        p.vit, p.obs, p.dz].concat(p.care).concat([x.観察記録]).filter(Boolean).join('\n');
    }
    function showConfirm(x, notes) {
      var p = parts(x), vit = p.vit, obs = p.obs, careList = p.care;
      var prevLeft = Array.prototype.map.call(form.querySelectorAll('.cl-chip.vs-prev:not(.on)'), function (b) { return b.dataset.v; });
      form.hidden = true;
      try { history.pushState({ ippoStep: 'confirm' }, ''); } catch (_) {}
      $('after').innerHTML =
        '<section class="cl-card vs-confirm" aria-labelledby="v-cf-h"><h2 id="v-cf-h" class="vs-cf-h">この内容で登録しますか？</h2>' +
        (prevLeft.length ? '<div class="cl-warn vs-note"><b>前回あって、今回入っていないケアがあります。</b>今日しなかったなら、このまま登録してください。<br>' + esc(prevLeft.join('、')) + '</div>' : '') +
        (notes.length ? '<div class="cl-warn vs-note"><b>いつもと違う値があります。合っていればそのまま登録してください。</b><br>' + esc(notes.join('、')) + '</div>' : '') +
        '<dl class="vs-dl">' +
          line('利用者', (cur.card && cur.card.氏名) || '') +
          line('訪問', fmtDate(x.訪問日) + '　' + x.開始 + '〜' + x.終了 + (x.緊急訪問 ? '　緊急' : '')) +
          line('サービス', x.サービス内容 + (x.精神科 ? '（精神科）' : '')) +
          line('職員', [x.職員名].concat(x.同行者).join('、')) +
          line('バイタル', vit) + line('観察', obs) + line('病気ごとの観察', p.dz) +
          (careList.length ? '<dt>ケア</dt><dd>' + careList.map(esc).join('<br>') + '</dd>' : '') +
          line('観察記録', x.観察記録) +
          (x.精神科 ? line('精神科', PSY.filter(function (k) { return x.精神科記録[k]; }).length + '項目' + (x.GAF !== '' ? '　GAF ' + x.GAF + '点' : '')) : '') +
          line('写真', photos.length ? photos.length + '枚' : '') +
        '</dl><div class="errors" id="v-senderr" role="alert" hidden></div></section>' +
        '<button type="button" class="cl-go" id="v-go">この内容で登録</button>' +
        '<button type="button" class="cl-mini vs-fix" id="v-fix">戻って直す</button>';
      window.scrollTo(0, 0);
      $('fix').addEventListener('click', function () { if (history.state && history.state.ippoStep === 'confirm') history.back(); else backToForm(); });
      $('go').addEventListener('click', function () { send(x); });
    }
    function backToForm() { $('after').innerHTML = ''; form.hidden = false; }
    function onPop() { if (form.hidden && $('go')) backToForm(); }
    window.addEventListener('popstate', onPop);
    I.cleanup.push(function () { window.removeEventListener('popstate', onPop); });

    // ---- 送る ----
    function send(x) {
      var go = $('go'), fix = $('fix'), box = $('senderr');
      go.disabled = true; fix.disabled = true; box.hidden = true; go.textContent = '登録中…';
      I.busy(true);
      var g = I.gen;
      var chain = Promise.resolve();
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
        var data = Object.assign({}, x, { 写真: photos.map(function (p) { return p.id; }), 記録日: x.訪問日, 記録担当者: x.職員名, メモ: memoText(x) });
        data.送信ID = K.sendIdFor(data);
        return api('addVisitRecord', data);
      }).then(function (res) {
        I.busy(false); K.forgetSend();
        clearTimeout(saveT); try { sessionStorage.removeItem(dkey); } catch (_) {}
        // 使った処置を覚えて、次からこの方の「前に使った処置」に出す
        if (x.ケア.医療の実施.length) store(pkey, PROC.filter(function (p) { return usedProc.indexOf(p) >= 0 || x.ケア.医療の実施.indexOf(p) >= 0; }));
        toast('看護記録を登録しました');
        try { sessionStorage.removeItem('ippo.visit.plan'); } catch (_) {}
        if (g !== I.gen) return;
        try { if (history.state && history.state.ippoStep === 'confirm') history.replaceState({ ippoStep: 'done' }, ''); } catch (_) {}
        $('after').innerHTML =
          '<section class="cl-card vs-done"><svg class="vs-done-ic" viewBox="0 0 48 48" aria-hidden="true"><circle cx="24" cy="24" r="21"/><path d="M14 24.5l7 7 13-14"/></svg>' +
          '<h2>看護記録を登録しました</h2><p>' + esc((cur.card && cur.card.氏名) || '') + '　' + esc(fmtDate(x.訪問日)) + '　' + esc(x.開始 + '〜' + x.終了) + '</p>' +
          '<p class="cl-desc">カイポケの看護記録書Ⅱには、あとで自動で入ります。' + (res && res.記録ID ? '（記録番号 ' + esc(res.記録ID) + '）' : '') + '</p></section>' +
          (home ? '<a class="cl-go" href="#visit-today">今日の訪問に戻る</a>' : '<a class="cl-go" href="#user">利用者操作に戻る</a>');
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

  I.views['user-visit'] = viewVisit;
})();
