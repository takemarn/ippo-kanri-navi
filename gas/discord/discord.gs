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
