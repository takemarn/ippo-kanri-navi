/* IPPO管理ナビ 看護記録の SOAP 下書きを作る中継（Cloudflare Workers + Workers AI）
   - 無料の範囲（1日 10,000 ニューロン）で使う。Workers Free のままなら、超えても請求されず止まるだけ
   - 送られてくる文は、アプリ側で利用者さん・職員の名前を「利用者A」「職員」に置きかえてある前提
   - 設定（Cloudflare の画面で入れる。ここには書かない）
       バインディング: Workers AI を名前 AI で
       シークレット:   APP_TOKEN（アプリと決めた合言葉）
   - POST /soap  ヘッダー X-App-Token
       本文 { 話した内容: "...", 観察: "体温36.5 …", 前回: "…（任意）", 見る項目: ["血圧","浮腫"]（任意）, model: "…"（試すとき用、任意） }
       返事 { ok: true, soap: { S, O, A, P }, model, raw }
*/
const MODELS = {
  gemma: '@cf/google/gemma-4-26b-a4b-it',
  qwen: '@cf/qwen/qwen3-30b-a3b-fp8',
  gptoss: '@cf/openai/gpt-oss-120b'
};
const DEFAULT_MODEL = 'gemma';

const SYSTEM = [
  'あなたは訪問看護ステーションの経験豊富な看護師です。',
  '看護師が訪問後に話した内容と、入力した観察の数値から、訪問看護記録（SOAP形式）の下書きを日本語で作ります。',
  '決まり:',
  '- S: 利用者さん本人や家族の言葉。話した内容に本人の言葉があれば「」で書く。なければ「特に訴えなし。」',
  '- O: 観察した事実だけ。数値・状態・実施したケア。推測は書かない。',
  '- A: O と S から、看護師としての判断を書く。「〜のため、〜と考えられる」「〜に注意が必要」のように、なぜそう判断したかがわかる文にする。前回と比べて変化があれば触れる。',
  '- P: 次回までの計画。主治医への報告が要るときはそう書く。変化がなければ「現在の看護計画を継続する。」',
  '- 話した内容・観察にないことを作らない。病名や薬の名前を勝手に足さない。',
  '- 「利用者A」はそのまま使う。人の名前を作らない。',
  '- です・ます調ではなく、看護記録の書き方（〜あり。〜なし。〜している。）で書く。',
  '- 返事は JSON だけ: {"S":"…","O":"…","A":"…","P":"…"}'
].join('\n');

function json(obj, status) {
  return new Response(JSON.stringify(obj), {
    status: status || 200,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Access-Control-Allow-Origin': '*',
      'Access-Control-Allow-Headers': 'Content-Type, X-App-Token',
      'Access-Control-Allow-Methods': 'POST, OPTIONS'
    }
  });
}

function pickJson(text) {
  const s = String(text || '').replace(/<think>[\s\S]*?<\/think>/g, '');
  const a = s.indexOf('{'), b = s.lastIndexOf('}');
  if (a < 0 || b <= a) return null;
  try { return JSON.parse(s.slice(a, b + 1)); } catch (e) { return null; }
}

export default {
  async fetch(request, env) {
    if (request.method === 'OPTIONS') return json({ ok: true });
    const url = new URL(request.url);
    if (url.pathname !== '/soap' || request.method !== 'POST') return json({ ok: false, error: 'not found' }, 404);
    if (!env.APP_TOKEN || request.headers.get('X-App-Token') !== env.APP_TOKEN) return json({ ok: false, error: '合言葉がちがいます' }, 401);

    let q;
    try { q = await request.json(); } catch (e) { return json({ ok: false, error: '送られた内容が読めません' }, 400); }
    const talk = String(q.話した内容 || '').slice(0, 3000);
    const obs = String(q.観察 || '').slice(0, 3000);
    const prev = String(q.前回 || '').slice(0, 2000);
    const items = Array.isArray(q.見る項目) ? q.見る項目.slice(0, 30).join('、') : '';
    if (!talk && !obs) return json({ ok: false, error: '話した内容か観察を入れてください' }, 400);

    const user = [
      items ? '【この利用者さんで見る項目】' + items : '',
      prev ? '【前回の記録】\n' + prev : '',
      '【今回の観察（入力した数値・チェック）】\n' + (obs || 'なし'),
      '【看護師が話した内容】\n' + (talk || 'なし')
    ].filter(Boolean).join('\n\n');

    const model = MODELS[q.model] || MODELS[DEFAULT_MODEL];
    let out;
    try {
      out = await env.AI.run(model, {
        messages: [{ role: 'system', content: SYSTEM }, { role: 'user', content: user }],
        max_tokens: 800,
        temperature: 0.2
      });
    } catch (e) {
      return json({ ok: false, error: 'AIが使えませんでした（今日の無料の分を超えたかもしれません）', detail: String(e && e.message || e) }, 503);
    }
    const raw = typeof out === 'string' ? out
      : out && out.response != null ? (typeof out.response === 'string' ? out.response : JSON.stringify(out.response))
      : out && out.choices && out.choices[0] ? (out.choices[0].message && out.choices[0].message.content) || ''
      : JSON.stringify(out);
    const soap = pickJson(raw);
    if (!soap || !soap.A) return json({ ok: false, error: 'AIの返事を読めませんでした', raw: raw, model: model }, 502);
    return json({ ok: true, soap: { S: soap.S || '', O: soap.O || '', A: soap.A || '', P: soap.P || '' }, model: model, usage: out && out.usage || null });
  }
};
