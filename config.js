// 画面の設定。ここに書くのは「画面から見えても問題ない値」だけ。
// 秘密の値（チャネルシークレットなど）や個人情報は絶対に書かない。
window.IPPO_CONFIG = {
  // LINE Developers の LIFF アプリの ID（例 2001234567-AbCdEfGh）。空なら見本モードで動く
  LIFF_ID: '2012837301-x3JBZNQj',
  // GAS をウェブアプリとして公開したときの URL（https://script.google.com/macros/s/.../exec）。空なら見本モード
  API_URL: '',
  // 利用者だけ本物にするときの GAS（gas/clients）の URL。
  // API_URL が空でもこれが入っていれば、LINE でログインして利用者を管理シートから読む。登録・修正の申請は承認したときだけ管理シートに書く（ほかの画面は見本のまま）
  CLIENTS_API_URL: 'https://script.google.com/macros/s/AKfycbxKzF3HP9rSCL6pPe7JB-UJ8AdrF7W7tIdiuuiftZ7kyK4ztWDBnQwfLOxhncRsgWz9/exec',
  // 看護記録を保存する GAS（gas/visit-records）の URL。入っていれば看護記録だけ本物になる（登録・写真・過去の記録）
  VISIT_API_URL: 'https://script.google.com/macros/s/AKfycbx9B2czCHAwE1YZaQq61pqZ4SHRH5_x4KTkBOrzygNYnxh2HKLb3OkzxEBgo8j0wiI1/exec'
};
