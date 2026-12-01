// 画面の設定。ここに書くのは「画面から見えても問題ない値」だけ。
// 秘密の値（チャネルシークレットなど）や個人情報は絶対に書かない。
window.IPPO_CONFIG = {
  // LINE Developers の LIFF アプリの ID（例 2001234567-AbCdEfGh）。空なら見本モードで動く
  LIFF_ID: '2012837301-x3JBZNQj',
  // GAS をウェブアプリとして公開したときの URL（https://script.google.com/macros/s/.../exec）。空なら見本モード
  API_URL: '',
  // 利用者一覧だけ本物にするときの、見るだけの GAS（gas/clients-readonly）の URL。
  // API_URL が空でもこれが入っていれば、LINE でログインして利用者一覧だけ管理シートから読む（ほかの画面は見本のまま）
  CLIENTS_API_URL: 'https://script.google.com/macros/s/AKfycbxKzF3HP9rSCL6pPe7JB-UJ8AdrF7W7tIdiuuiftZ7kyK4ztWDBnQwfLOxhncRsgWz9/exec'
};
