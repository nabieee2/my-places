'use strict';
// 앱 파일: 인터넷 우선(항상 최신), 안 되면 저장본
// 외부 라이브러리: 버전이 고정돼 있어 저장본 우선
// 지도 타일: 한 번 본 지역만 저장 (최대 TILE_LIMIT장)
const V = 42; // index.html의 ?v= 와 같게
const SHELL = `places-shell-v${V}`;
const TILES = 'places-tiles-v1';
const TILE_LIMIT = 400;

const LOCAL = ['./', `app.js?v=${V}`, `maps.js?v=${V}`, `courses.js?v=${V}`, `seasons.js?v=${V}`, `spots.js?v=${V}`, `sync.js?v=${V}`, 'manifest.json', 'icons/icon-192.png?v=26'];
const LIBS = [
  'https://unpkg.com/leaflet@1.9.4/dist/leaflet.css',
  'https://unpkg.com/leaflet@1.9.4/dist/leaflet.js',
];
const TAILWIND = 'https://cdn.tailwindcss.com/3.4.17'; // CORS 미지원이라 no-cors로 저장

self.addEventListener('install', (event) => {
  event.waitUntil((async () => {
    const cache = await caches.open(SHELL);
    await cache.addAll([...LOCAL.map((x) => new Request(x, { cache: 'reload' })), ...LIBS]); // 브라우저가 들고 있던 예전 파일을 넣지 않는다
    await cache.put(TAILWIND, await fetch(TAILWIND, { mode: 'no-cors' }));
    await self.skipWaiting();
  })());
});

self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    const old = (await caches.keys()).filter((k) => k.startsWith('places-') && k !== SHELL && k !== TILES);
    await Promise.all(old.map((k) => caches.delete(k)));
    await self.clients.claim();
  })());
});

async function networkFirst(request) {
  const cache = await caches.open(SHELL);
  const network = fetch(request, { cache: 'no-cache' }).then(async (res) => {
    if (res.ok) await cache.put(request, res.clone());
    return res;
  });
  network.catch(() => {});
  const timeout = new Promise((resolve) => setTimeout(resolve, 3000));
  const fast = await Promise.race([network.catch(() => null), timeout]);
  if (fast) return fast;
  return (await cache.match(request, { ignoreSearch: request.mode === 'navigate' })) || network;
}

async function tile(request, event) {
  const cache = await caches.open(TILES);
  const hit = await cache.match(request);
  if (hit) return hit;
  const res = await fetch(request);
  if (res.ok) {
    const copy = res.clone();
    event.waitUntil((async () => {
      await cache.put(request, copy);
      const keys = await cache.keys();
      await Promise.all(keys.slice(0, Math.max(0, keys.length - TILE_LIMIT)).map((k) => cache.delete(k)));
    })().catch(() => {}));
  }
  return res;
}

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET') return;
  const url = new URL(request.url);
  if (url.origin === location.origin) {
    event.respondWith(networkFirst(request));
  } else if (LIBS.includes(request.url) || request.url === TAILWIND) {
    event.respondWith(caches.match(request.url).then((hit) => hit || fetch(request)));
  } else if (url.href.startsWith('https://www.gstatic.com/firebasejs/')) { // 버전이 주소에 있어 한 번 받으면 바뀌지 않는다
    event.respondWith(caches.match(request.url).then((hit) => hit || fetch(request).then((res) => {
      if (res.ok) { const copy = res.clone(); event.waitUntil(caches.open(SHELL).then((cache) => cache.put(request.url, copy)).catch(() => {})); }
      return res;
    })));
  } else if (url.hostname === 'tile.openstreetmap.org') {
    event.respondWith(tile(request, event));
  }
});
