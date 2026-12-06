// キャッシュ名（アプリのファイルを大きく変えたら番号を上げる）
const CACHE_NAME = 'ap-flashcards-v1';
const FILES = ['./', 'index.html', 'style.css', 'app.js', 'cards.js', 'manifest.json', 'app-icon.png'];

// インストール：アプリのファイルを保存しておく（オフラインで学習できるように）
self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE_NAME).then((c) => c.addAll(FILES)));
  self.skipWaiting();
});

// 古いキャッシュを消す
self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys().then((keys) =>
    Promise.all(keys.filter((k) => k !== CACHE_NAME).map((k) => caches.delete(k)))));
  self.clients.claim();
});

// フェッチ：まずネットから最新を取り、つながらないときだけキャッシュを使う
self.addEventListener('fetch', (e) => {
  if (e.request.method !== 'GET') return;
  e.respondWith(
    fetch(e.request)
      .then((res) => {
        const copy = res.clone();
        caches.open(CACHE_NAME).then((c) => c.put(e.request, copy));
        return res;
      })
      .catch(() => caches.match(e.request))
  );
});
