'use strict';

/* ---------- 상수 ---------- */
const CATS = {
  travel: { label: '여행지', color: '#2563eb' },
  festival: { label: '축제장', color: '#db2777' },
  stay: { label: '숙소', color: '#7c3aed' },
  food: { label: '식당·카페', color: '#f97316' },
  shop: { label: '쇼핑·체험', color: '#0891b2' },
  fishing: { label: '낚시', color: '#16a34a' },
  etc: { label: '기타', color: '#525252' },
};
/** 합치기 전의 카테고리로 저장된 기록과 백업을 읽을 때 쓴다 */
const OLD_CATS = { cafe: 'food', play: 'shop' };
const newCat = (c) => (Object.hasOwn(OLD_CATS, c) ? OLD_CATS[c] : c);
const FILTERS = { today: '오늘', mine: '내 기록', spot: '가볼 만한 곳', fav: '주요 장소', ...Object.fromEntries(Object.entries(CATS).map(([k, c]) => [k, c.label])), wish: '가고 싶은 곳', again: '또 갈 곳' };
// 저장값은 예전 별점과 같은 1~5라서 이전 기록과 백업이 그대로 이어진다
const RATINGS = { 5: '강력추천', 4: '추천', 3: '쏘쏘', 2: '그저그래', 1: '비추천' };
// 카카오 JavaScript 키. 등록한 주소에서만 작동하는 공개용 키이며, 설정 화면에 넣은 키가 있으면 그것을 쓴다
const KAKAO_KEY = '72576784ed1bc3d7ef989e0d09c8e3c4';
const KOREA = { center: [36.2, 127.9], zoom: 7 };
const MAX_PHOTOS = 5;
const PHOTO_SIZE = 1280;
const BACKUP_APP = 'my-places';
const IMAGE_DATA = /^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/;

/* ---------- 도우미 ---------- */
const $ = (sel, root = document) => root.querySelector(sel);
const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
/** 메모 글. 전화번호와 인터넷 주소는 눌러서 열 수 있게 한다 */
const richText = (s) => String(s ?? '').split(/(https?:\/\/[^\s<>"'가-힣]*[^\s<>"'가-힣.,!?)\]]|(?<![\d-])(?:0\d{1,3}-\d{3,4}-\d{4}|1[5-9]\d{2}-\d{4})(?![\d-]))/).map((part, i) => {
  if (i % 2 === 0) return esc(part);
  const web = part.startsWith('http');
  return `<a href="${web ? esc(part) : `tel:${part}`}" ${web ? 'target="_blank" rel="noopener noreferrer"' : ''} class="break-all py-2 font-medium text-neutral-900 underline underline-offset-4">${esc(part)}</a>`;
}).join('');
const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 10);
const today = () => {
  const d = new Date();
  return [d.getFullYear(), String(d.getMonth() + 1).padStart(2, '0'), String(d.getDate()).padStart(2, '0')].join('-');
};
const thisMonth = () => String(new Date().getMonth() + 1);
const prettyDate = (s) => (s ? s.replaceAll('-', '.') : '');
const isWish = (p) => p.status === 'wish';
/** 다녀온 날들, 오래된 순서. date는 그중 가장 최근이고, 예전 기록에는 date만 있다 */
const visitsOf = (p) => (p.visits?.length ? p.visits : p.date ? [p.date] : []);
function withVisits(dates) {
  const visits = [...new Set(dates.filter(Boolean))].sort();
  return { visits, date: visits.at(-1) || '' };
}

/** 이어진 날은 한 번의 여행으로 묶는다. [[첫날, 마지막 날], ...] 오래된 순서 */
function tripsOf(p) {
  const trips = [];
  for (const d of visitsOf(p)) {
    const last = trips.at(-1);
    if (last && Date.parse(d) - Date.parse(last[1]) <= 86400000) last[1] = d; else trips.push([d, d]);
  }
  return trips;
}
const tripText = ([from, to]) => (from === to ? prettyDate(from) : `${prettyDate(from)} ~ ${prettyDate(from.slice(0, 4) === to.slice(0, 4) ? to.slice(5) : to)}`);

const ICON_PATHS = {
  map: '<path d="M9 4 3 6.5v13.5l6-2.5 6 2.5 6-2.5V4l-6 2.5L9 4Zm0 0v13.5m6-11V20"/>',
  star: '<path d="m12 3.5 2.6 5.3 5.9.9-4.3 4.100 1 5.800-5.200-2.700-5.200 2.700 1-5.800L3.500 9.700l5.900-.9L12 3.500Z"/>',
  season: '<path d="M4 6h16v14H4zM4 10h16M8 3v4M16 3v4"/>',
  list: '<path d="M8 6h13M8 12h13M8 18h13M3.5 6h.01M3.5 12h.01M3.5 18h.01"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  course: '<circle cx="6" cy="18" r="2.5"/><circle cx="18" cy="6" r="2.5"/><path d="M8.5 18H15a3 3 0 0 0 0-6H9a3 3 0 0 1 0-6h6.5"/>',
  settings: '<path d="M4 7h9m5 0h2M4 17h2m5 0h9"/><circle cx="15.5" cy="7" r="2.5"/><circle cx="8.5" cy="17" r="2.5"/>',
  locate: '<circle cx="12" cy="12" r="6"/><path d="M12 2v4m0 12v4M2 12h4m12 0h4"/>',
  back: '<path d="m15 5-7 7 7 7"/>',
  close: '<path d="M6 6l12 12M18 6 6 18"/>',
  camera: '<path d="M4 8h3l2-3h6l2 3h3v11H4V8Z"/><circle cx="12" cy="13" r="3.5"/>',
};
const icon = (name, cls = 'h-6 w-6') =>
  `<svg class="${cls}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ICON_PATHS[name]}</svg>`;
const ratingLabel = (n) => `<span class="whitespace-nowrap ${!n ? 'text-neutral-500' : n > 3 ? 'font-semibold text-neutral-900' : 'font-medium text-neutral-600'}">${RATINGS[n] || '평점 없음'}</span>`;

let toastTimer;
/** undo가 있으면 '되돌리기' 버튼을 함께 잠깐 더 오래 보여 준다 */
function toast(msg, undo = null) {
  const el = $('#toast');
  const hide = () => { el.style.opacity = 0; el.style.pointerEvents = 'none'; $('button', el)?.remove(); };
  el.textContent = msg;
  el.style.opacity = 1;
  el.style.pointerEvents = undo ? 'auto' : 'none';
  if (undo) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = '-my-3 ml-2 h-11 px-2 font-semibold underline underline-offset-4';
    btn.textContent = '되돌리기';
    btn.onclick = () => { clearTimeout(toastTimer); hide(); undo(); };
    el.append(btn);
  }
  clearTimeout(toastTimer);
  toastTimer = setTimeout(hide, undo ? 10000 : 3000);
}

/** 버튼을 고르면 value, 닫으면 null */
function ask(title, body, buttons) {
  const dlg = $('#dialog');
  const styles = {
    primary: 'bg-neutral-900 text-white',
    danger: 'bg-red-600 text-white',
    plain: 'bg-neutral-100 text-neutral-900',
  };
  dlg.innerHTML = `
    <h2 id="dialog-title" class="text-lg font-semibold">${esc(title)}</h2>
    <p class="mt-2 text-sm leading-relaxed text-neutral-600">${esc(body)}</p>
    <div class="mt-5 flex flex-col gap-2">
      ${buttons.map((b, i) => `<button type="button" data-i="${i}" class="h-11 rounded-xl font-medium ${styles[b.style || 'plain']}">${esc(b.label)}</button>`).join('')}
    </div>`;
  return new Promise((resolve) => {
    dlg.onclick = (e) => {
      const btn = e.target.closest('[data-i]');
      if (btn) { dlg.close(); resolve(buttons[btn.dataset.i].value); }
    };
    dlg.oncancel = null;
    dlg.onclose = () => { if (dlg.open) return; dlg.onclose = null; resolve(null); }; // Esc, 휴대폰 뒤로 가기
    dlg.showModal();
  });
}

const prefs = {
  get: (k, fallback) => { try { return localStorage.getItem(k) ?? fallback; } catch { return fallback; } },
  set: (k, v) => { try { localStorage.setItem(k, v); } catch { /* 저장 불가 환경은 기본값 사용 */ } },
};

/* ---------- IndexedDB ---------- */
let db;
function openDB() {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open('my-places', 2);
    req.onupgradeneeded = () => {
      // 있는 저장소는 건드리지 않으므로 이전 버전의 기록이 그대로 남는다
      for (const name of ['places', 'photos', 'courses']) { // photos: { id, blob }
        if (!req.result.objectStoreNames.contains(name)) req.result.createObjectStore(name, { keyPath: 'id' });
      }
    };
    req.onsuccess = () => {
      req.result.onversionchange = () => req.result.close();
      resolve(req.result);
    };
    req.onerror = () => reject(req.error);
  });
}
let reopening = null;
/** 트랜잭션 하나로 묶어 실행. 일부만 저장되는 일이 없다. 휴대폰이 뒤에 있던 앱의 저장소 연결을 끊었으면 다시 열어 한 번 더 한다 */
function tx(mode, fn) {
  const begin = () => db.transaction(['places', 'photos', 'courses'], mode);
  let t;
  try { t = begin(); } catch (err) {
    if (err.name !== 'InvalidStateError') return Promise.reject(err);
    reopening ??= openDB().then((fresh) => { db = fresh; }).finally(() => { reopening = null; });
    return reopening.then(() => runTx(begin(), mode, fn));
  }
  return runTx(t, mode, fn);
}
function runTx(t, mode, fn) {
  return new Promise((resolve, reject) => {
    const out = fn(t.objectStore('places'), t.objectStore('photos'), t.objectStore('courses'));
    t.oncomplete = () => { resolve(out instanceof IDBRequest ? out.result : out); if (mode === 'readwrite') touchSync(); };
    t.onabort = () => reject(t.error);
  });
}
async function loadPhotos(ids) {
  const reqs = await tx('readonly', (_, photos) => ids.map((id) => photos.get(id)));
  return reqs.map((r) => r.result).filter(Boolean);
}
function saveError(err) {
  console.error(err);
  toast(err?.name === 'QuotaExceededError' ? '저장 공간이 부족해요. 사진을 줄여 주세요.' : '저장하지 못했어요. 다시 시도해 주세요.');
}

/* ---------- 상태 ---------- */
let places = [];
let filter = 'mine';
/** 내가 다녀왔거나 가고 싶다고 담은 곳. 기본 장소는 '가볼 만한 곳'에서만 보인다 */
const ownPlaces = () => places.filter((p) => !p.preset);
let knownSpots = new Set(); // 내 기록에 이미 있는 기본 장소의 id. 핀을 다시 그릴 때마다 맞춘다
/** 아직 안 가 봤고 가고 싶다고 담지도 않은 기본 장소 */
const isNewSpot = (p) => Boolean(p.preset) && !knownSpots.has(p.id);
const homeFilter = () => (!places.length || ownPlaces().length ? 'mine' : 'spot');
let selectedId = null;
const findPlace = (id) => places.find((p) => p.id === id);
/** 네이버에서 옮긴 뒤 한 번도 고치지 않은 '여행지'는 이름을 보고 새 카테고리로 나눈다 */
function sortImported(p) {
  if (p.category !== 'travel' || !p.id.startsWith('nv') || p.updatedAt - p.createdAt > 3000) return p.category;
  if (/축제/.test(p.name)) return 'festival';
  if (/호텔|리조트|펜션|빌리지|캠핑장|캠프타운/.test(p.name)) return 'stay';
  if (/시장$|아울렛|이케아/.test(p.name)) return 'shop';
  return 'travel';
}
function matches(p) {
  if (filter === 'spot') return isNewSpot(p);
  if (filter === 'fav') return Boolean(p.fav); // 별은 직접 누른 것이라 기본 장소도 보여 준다
  if (p.preset) return false;
  if (filter === 'mine') return true;
  if (filter === 'today') return inSeason(p, thisMonth());
  if (filter === 'wish') return isWish(p);
  if (filter === 'again') return !isWish(p) && p.revisit;
  if (filter.startsWith('when-')) return inSeason(p, filter.slice(5)); // 계절 화면에서 넘어온 것
  return p.category === filter;
}

async function reload() {
  places = (await tx('readonly', (store) => store.getAll())).map((p) => ({ ...p, category: newCat(p.category) }));
  courses = await tx('readonly', (_, __, store) => store.getAll());
  renderMarkers();
}

/* ---------- 지도 ---------- */
let map;
const markers = new Map();

const PIN_BODY = 'M16 38.500C10 30.500 2 23.500 2 15.500a14 14 0 0 1 28 0C30 23.500 22 30.500 16 38.500Z';
const PIN_MARKS = { // 핀 가운데 그림
  check: '<path d="m10.200 16.200 4.200 4.200 7.800-8.600" fill="none" stroke-linecap="round" stroke-linejoin="round"/>',
  heart: '<path d="M16 23.500c-3.500-2.400-7.300-5.600-7.300-9.400 0-4.500 5.500-5.600 7.300-1.900 1.800-3.700 7.300-2.600 7.300 1.900 0 3.800-3.800 7-7.300 9.400Z" stroke-linejoin="round"/>',
  star: '<path d="m16 7.600 2.500 5.100 5.600.8-4 4 .9 5.600-5-2.700-5 2.700.9-5.600-4-4 5.600-.8Z" stroke-linejoin="round"/>',
  dot: '<circle cx="16" cy="15.500" r="5"/>',
};
/** 핀 가운데 그림 고르기: 별을 누른 곳은 별, 가고 싶은 곳은 하트, 다녀온 곳은 체크 */
const pinMark = (p) => (p.fav ? 'star' : p.preset ? 'dot' : isWish(p) ? 'heart' : 'check');
/** 내 기록 핀의 바탕. 코스의 번호 핀도 함께 쓴다 */
const pinBack = (color) => `<path d="${PIN_BODY}" fill="${color}" stroke="${color}" stroke-width="2"/>
      <path d="M27.500 8C28 18 21 26.500 9.500 28.500L16 37.500C21.500 30 29 23.500 29 15.500 29 12.500 28.500 10 27.500 8Z" fill="#000" opacity=".12"/>
      <path d="M4.700 15.500A11.300 11.300 0 0 1 15 4.300" fill="none" stroke="#fff" stroke-opacity=".45" stroke-width="2" stroke-linecap="round"/>
      <path d="${PIN_BODY}" fill="none" stroke="#000" stroke-opacity=".28" stroke-width="2"/>`;
/** 핀 모양. 지도의 pin()에 넘길 { html, cls }. 색은 종류를 나타내고, 기본 장소는 흰 핀이라 내 기록과 구분된다 */
function pinShape(category, mark, selected, spot = false) {
  const { color } = CATS[category];
  const shape = PIN_MARKS[mark];
  const line = mark === 'check';
  const body = spot
    ? `<path d="${PIN_BODY}" fill="#fff" stroke="${color}" stroke-width="2"/><g fill="${color}">${shape}</g>`
    : `${pinBack(color)}
      <g fill="none" stroke="#000" stroke-opacity=".28" stroke-width="${line ? 6.500 : 2.500}">${shape}</g>
      <g fill="#fff" stroke="#fff" stroke-width="${line ? 4 : 0}">${shape}</g>`;
  return { cls: `pin${selected ? ' selected' : ''}`, html: `<svg width="32" height="40" viewBox="0 0 32 40">${body}</svg>` };
}
/** 큰 지도를 (다시) 만든다. 지도 모양을 바꿔도 보던 자리를 유지한다.
    카카오가 늦으면 기본 지도로 먼저 열고, 준비되는 대로 바꾼다. 카카오 때문에 앱이 멈추는 일이 없어야 한다 */
async function initMap() {
  if (mapStyle() === 'kakao') {
    let late = false;
    const ready = loadKakao().then(
      () => { if (late && mapStyle() === 'kakao' && map.kind !== 'kakao') redrawMap().catch(console.error); },
      (err) => { console.error(err); toast('카카오맵을 열지 못해 기본 지도로 보여요'); },
    );
    await Promise.race([ready, new Promise((r) => setTimeout(r, 1500))]);
    late = true;
  }
  const at = map ? { ...map.center(), zoom: map.zoom() } : { lat: KOREA.center[0], lng: KOREA.center[1], zoom: KOREA.zoom };
  found = null;
  map?.remove();
  markers.clear();
  map = createMap('map', at.lat, at.lng, at.zoom);
  map.onTap(tapMap);
  map.onZoom(drawPins);
}
const CLUSTER_PX = 56; // 화면에서 이보다 가까운 핀은 하나로 묶는다
/** 지금 확대 단계에서 겹치는 곳끼리 묶는다. 고른 곳은 늘 따로 보여 준다 */
function groupPlaces(list, zoom) {
  const scale = 256 * 2 ** zoom;
  const groups = [];
  for (const p of list) {
    const sin = Math.sin(p.lat * Math.PI / 180);
    const x = (p.lng / 360) * scale;
    const y = (0.5 - Math.log((1 + sin) / (1 - sin)) / (4 * Math.PI)) * scale;
    const near = p.id === selectedId ? null : groups.find((g) => !g.alone && Math.hypot(g.x - x, g.y - y) < CLUSTER_PX);
    if (near) { near.items.push(p); near.sx += x; near.sy += y; near.n += 1; }
    else groups.push({ x, y, sx: x, sy: y, n: 1, items: [p], alone: p.id === selectedId });
  }
  // 묶음은 가운데에 그리므로, 그린 자리가 겹치는 묶음끼리는 합친다
  const middle = (g) => [g.sx / g.n, g.sy / g.n];
  for (let i = 0; i < groups.length; i++) {
    const a = groups[i];
    if (a.items.length < 2) continue;
    const j = groups.findIndex((b, k) => {
      if (k <= i || b.items.length < 2) return false;
      const [[ax, ay], [bx, by]] = [middle(a), middle(b)];
      return Math.hypot(ax - bx, ay - by) < CLUSTER_PX - 8;
    });
    if (j < 0) continue;
    const [b] = groups.splice(j, 1);
    a.items.push(...b.items);
    a.sx += b.sx; a.sy += b.sy; a.n += b.n;
    i = -1; // 자리가 옮겨졌으니 처음부터 다시 본다
  }
  return groups.map((g) => g.items);
}
function drawPins() {
  markers.forEach((m) => m.remove());
  markers.clear();
  for (const items of groupPlaces(places.filter((p) => matches(p) || p.id === selectedId), map.zoom())) {
    const [p] = items;
    if (items.length === 1) {
      markers.set(p.id, map.pin(p.lat, p.lng, { ...pinShape(p.category, pinMark(p), p.id === selectedId, p.preset), title: p.name, onTap: () => select(p.id) }));
      continue;
    }
    const middle = (key) => items.reduce((sum, i) => sum + i[key], 0) / items.length;
    const regions = new Map();
    items.forEach((i) => regions.set(i.region, (regions.get(i.region) || 0) + 1));
    const [main, count] = [...regions].sort((a, b) => b[1] - a[1])[0];
    const label = main && `${main.slice(0, 4)}${count * 2 < items.length ? ' 등' : ''}`; // 가장 많은 지역 이름
    markers.set(`group-${p.id}`, map.pin(middle('lat'), middle('lng'), {
      cls: 'cluster', html: `<span>${items.length}${label ? `<small>${esc(label)}</small>` : ''}</span>`, title: `${label ? `${label} 근처 ` : ''}${items.length}곳 모여 있음`, round: true, onTap: () => openGroup(items),
    }));
  }
}
/** 묶음을 누르면 나뉘어 보일 만큼 확대하고, 같은 자리라 나눌 수 없으면 목록으로 보여 준다 */
function openGroup(items) {
  select(null);
  const before = map.zoom();
  if (before < 17 && items.some((p) => metersBetween(p, items[0]) > 15)) {
    map.fit(items, mapPadding(), 17);
    if (map.zoom() <= before) map.view(map.center().lat, map.center().lng, before + 1);
    return;
  }
  mapHits = items.map((place) => ({ place }));
  mapSearchNo++;
  showHits();
}
function renderMarkers() {
  const mine = ownPlaces();
  knownSpots = new Set(places.filter((s) => s.preset && mine.some((p) => isTwin(p, s))).map((s) => s.id));
  if (!places.some((p) => p.id === selectedId && matches(p))) selectedId = null;
  drawPins();
  renderCard();
}
function select(id) {
  clearFound();
  const results = $('#map-results');
  if (results) results.innerHTML = '';
  fromHits = false;
  const prev = selectedId;
  selectedId = id;
  if (id && !markers.has(id)) drawPins(); // 묶음 안에 있던 곳을 꺼내 보여 준다
  for (const key of [prev, id]) {
    const p = findPlace(key);
    if (!p || !markers.has(key)) continue;
    const { html, cls } = pinShape(p.category, pinMark(p), key === id, p.preset);
    markers.get(key).update(html, cls);
  }
  renderCard();
}
/** 지도 가장자리 여백. 오늘 카드가 아래를 덮는 만큼 비운다 */
const mapPadding = () => [140, 60, filter === 'today' ? 210 : 80, 60];
function fitAll() {
  const shown = places.filter(matches);
  if (shown.length) map.fit(shown, mapPadding(), 14);
}

/* ---------- 오늘 가기 좋은 곳 ---------- */
let myPos = null; // 내 위치 { lat, lng }. 알면 가까운 곳부터 보여 준다
let myPosAt = 0;
let myDot = null; // 지도에 찍은 내 위치
let dotAt = null;
function showMe(pos = dotAt) {
  myDot?.remove();
  dotAt = pos;
  myDot = map.dot(...pos);
}
let todayScroll = 0;
const byNear = (a, b) => metersBetween(myPos, a) - metersBetween(myPos, b);
const nearText = (p) => `직선 ${kmText(metersBetween(myPos, p))}`;
function todayPlaces() {
  return places.filter(matches).sort((a, b) => (myPos ? byNear(a, b)
    : Boolean(b.fav) - Boolean(a.fav) || a.region.localeCompare(b.region, 'ko')));
}
function todayCards() {
  const list = todayPlaces();
  const [, m, d] = today().split('-').map(Number);
  return `<p class="mb-2 w-fit rounded-full bg-white px-3 py-1.5 text-sm font-semibold shadow-md">오늘 ${m}월 ${d}일 · 가기 좋은 곳 ${list.length}</p>
    <div data-today class="no-bar -mx-4 flex snap-x snap-mandatory scroll-px-4 gap-2 overflow-x-auto px-4 pb-1">${list.map((p) => `
      <button type="button" data-spot="${esc(p.id)}" class="${list.length > 1 ? 'w-[86%]' : 'w-full'} shrink-0 snap-start rounded-2xl bg-white p-3 text-left shadow-lg active:bg-neutral-50">
        <span class="flex items-center gap-3">${placeSummary({ ...p, when: '' })}</span>${p.when || myPos ? `<span class="mt-1 block break-words pl-[76px] text-sm">${[p.when && `<b class="font-semibold">${esc(p.when)}</b>`, myPos && `<span class="text-neutral-500">여기서 ${nearText(p)}</span>`].filter(Boolean).join(' · ')}</span>` : ''}</button>`).join('')}</div>`;
}
/** 새 내 위치로 순서를 다시 맞춘다. 거의 그 자리면 보던 순서를 흔들지 않는다 */
function setMyPos([lat, lng]) {
  const moved = !myPos || metersBetween(myPos, { lat, lng }) > 300;
  myPosAt = Date.now();
  if (!moved) return;
  myPos = { lat, lng };
  todayScroll = 0;
  if (filter === 'today') renderCard();
  if (currentHash === '#season') renderSeason();
  if (currentHash === '#list' && $('#sort').value === 'near') renderList();
}
/** 위치를 이미 허용해 둔 휴대폰에서만 조용히 내 위치를 알아본다. 허용을 묻는 창은 띄우지 않는다 */
async function findMe() {
  try {
    if (Date.now() - myPosAt < 180000 || (await navigator.permissions.query({ name: 'geolocation' })).state !== 'granted') return;
    setMyPos(await locate());
  } catch { /* 위치를 몰라도 그대로 쓴다 */ }
}
/** 가까운 순서를 직접 골랐을 때. 아직 허용하지 않았으면 휴대폰이 묻는다 */
async function askMe() {
  try { setMyPos(await locate()); return true; } catch (err) { toast(err.message.replace(' 지도를 탭해 주세요.', ' 잠시 뒤 다시 눌러 주세요.')); return false; }
}
/** 앱을 켜 둔 채 날이 바뀌면 오늘과 이번 달을 다시 맞춘다 */
let shownDay = today();
function checkDay() {
  if (shownDay === today()) return;
  const before = String(Number(shownDay.slice(5, 7)));
  shownDay = today();
  if (before !== thisMonth() && seasonKey === before) { seasonKey = thisMonth(); if (currentHash === '#season') renderSeason(); }
  if (filter === 'today') { todayScroll = 0; renderMarkers(); refreshList(); }
}
function renderCard() {
  const p = findPlace(selectedId);
  const box = $('#card');
  if ($('[data-today]', box)) todayScroll = $('[data-today]', box).scrollLeft;
  if (p) {
    box.innerHTML = `<a href="#detail/${esc(p.id)}" class="flex items-center gap-3 rounded-2xl bg-white p-3 shadow-lg active:bg-neutral-50">${placeSummary(p)}</a>`;
  } else if (found) {
    const { name, sub, category } = found.r;
    box.innerHTML = `<div class="rounded-2xl bg-white p-4 shadow-lg">
      <p class="flex items-center gap-2"><span class="min-w-0 flex-1 truncate font-semibold">${esc(name)}</span><button type="button" data-unfound aria-label="닫기" class="-my-3 -mr-3 flex h-11 w-11 shrink-0 items-center justify-center text-neutral-500">${icon('close', 'h-5 w-5')}</button></p>
      <p class="mt-0.5 truncate text-sm text-neutral-500">${category ? `${CATS[category].label} · ` : ''}${esc(sub)}</p>
      <div class="mt-3 grid grid-cols-2 gap-2">
        <button type="button" data-found="visited" class="h-11 rounded-xl bg-neutral-900 font-medium text-white">다녀왔어요</button>
        <button type="button" data-found="wish" class="h-11 rounded-xl bg-neutral-100 font-medium">가고 싶어요</button>
      </div></div>`;
  } else if (!places.some(matches)) {
    const none = !ownPlaces().length && filter !== 'spot';
    const title = none ? '아직 기록한 곳이 없어요' : {
      fav: '별을 누른 주요 장소가 없어요', spot: '가볼 만한 곳을 모두 지웠어요', today: `${thisMonth()}월에 갈 곳을 아직 안 골랐어요`,
    }[filter] || '여기에 맞는 곳이 없어요';
    const first = 'flex h-11 w-full items-center justify-center rounded-xl bg-neutral-900 font-medium text-white';
    const second = 'h-11 w-full rounded-xl bg-neutral-100 font-medium';
    box.innerHTML = `<div class="flex flex-col gap-2 rounded-2xl bg-white p-4 text-center shadow-lg">
      <p class="mb-1 font-medium">${title}</p>
      ${none ? `<a href="#add" class="${first}">첫 장소 기록하기</a>${places.length ? `<button type="button" data-filter="spot" class="${second}">가볼 만한 곳 보기</button>` : ''}`
        : filter === 'today' ? `<button type="button" data-choose class="${first}">내 장소에서 고르기</button><button type="button" data-filter="mine" class="${second}">내 기록 보기</button>`
        : `<button type="button" data-filter="mine" class="${first}">내 기록 보기</button>`}</div>`;
  } else if (filter === 'today') {
    box.innerHTML = todayCards();
    $('[data-today]', box).scrollLeft = todayScroll;
  } else {
    box.innerHTML = '';
  }
  if (fromHits && mapHits.length > 1 && (p || found)) box.insertAdjacentHTML('afterbegin', `<button type="button" data-hits class="mb-2 flex h-11 items-center rounded-full bg-white px-4 text-sm font-semibold shadow-md">‹ 찾은 곳 ${mapHits.length}곳 다시 보기</button>`);
}
/* ---------- 지도 검색 ---------- */
let found = null; // 지도에서 찾아 놓은, 아직 기록하지 않은 곳 { r: 검색 결과, pin }
let toRecord = null; // 기록 화면으로 넘길 { r, status }
let mapHits = []; // 화면에 보이는 결과: { place } 또는 { r }
let mapSearchNo = 0;
let fromHits = false; // 여러 결과 가운데 하나를 열어 본 것인지. 카드에 '다른 결과'를 보여 준다

function clearFound() {
  found?.pin.remove();
  found = null;
}
const plain = (s) => s.toLowerCase().replace(/\s/g, '');
/** 띄어쓰기가 달라도, 여러 칸에 나뉜 낱말이어도 찾는다. 예: "순천만 습지", "여수 향일암" */
function textMatches(fields, q) {
  const text = fields.map(plain).join('\n');
  return text.includes(plain(q)) || q.toLowerCase().split(/\s+/).filter(Boolean).every((w) => text.includes(w));
}
/** 검색 결과와 같은 곳을 이미 기록했으면 그 기록 */
function recordedAt(name, lat, lng, list = places.filter((p) => !p.preset), strict = false) {
  const n = plain(name);
  return list.find((p) => {
    const m = plain(p.name);
    const gap = metersBetween(p, { lat, lng });
    if (m === n) return gap < 2000;
    if (gap >= 100 || !(m.includes(n) || n.includes(m))) return false;
    if (!strict) return true;
    const [a, b] = [m, n].map((x) => x.replace(plain(p.region), '').length); // '경주 불국사'와 '불국사'는 같고, '오동도'와 '오동도횟집'은 다르다
    return Math.min(a, b) / Math.max(a, b) >= 0.7;
  });
}
/** 지도에서 찾은 곳이 이미 앱에 있으면 그 장소. 내 기록이 먼저다 */
const placeAt = (r) => recordedAt(r.name, r.lat, r.lng, ownPlaces(), true) || recordedAt(r.name, r.lat, r.lng, places, true);
const showPanel = (html) => { $('#map-results').innerHTML = `<div class="max-h-[45vh] overflow-y-auto rounded-2xl bg-white shadow-lg">${html}</div>`; };
function showHits(note = '') { // note: 목록 아래에 덧붙이는 안내
  const row = (i, name, sub, tag) => `<li><button type="button" data-hit="${i}" class="w-full px-4 py-3 text-left active:bg-neutral-50">
    <span class="flex items-center gap-2"><span class="truncate font-medium">${esc(name)}</span>${tag ? `<span class="shrink-0 text-sm text-neutral-500">${tag}</span>` : ''}</span>
    <span class="block truncate text-sm text-neutral-500">${esc(sub)}</span></button></li>`;
  showPanel(`<ul class="divide-y divide-neutral-100">${mapHits.map(({ place: p, r }, i) => (p
    ? row(i, p.name, [p.region, CATS[p.category].label].filter(Boolean).join(' · '), p.preset ? '가볼 만한 곳' : '내 기록')
    : row(i, r.name, r.sub, r.approx ? '근처' : r.category ? CATS[r.category].label : ''))).join('')}</ul>${note && `<p class="border-t border-neutral-100 px-4 py-3 text-sm text-neutral-500">${note}</p>`}`);
}
async function searchMap() {
  const input = $('#map-q');
  const q = cleanQuery(input.value);
  if (!q) return;
  const no = ++mapSearchNo;
  const isCurrent = () => no === mapSearchNo;
  input.blur(); // 키보드를 내려 결과가 보이게
  select(null);
  // "여수 향일암"처럼 지역을 함께 써도 내 기록을 찾는다
  const words = q.split(' ').length;
  const mine = places.filter((p) => (!p.preset || isNewSpot(p)) && textMatches(words > 1 ? [p.region, p.name] : [p.name], q))
    .sort((a, b) => Boolean(a.preset) - Boolean(b.preset));
  const own = mine.filter((p) => !p.preset).length;
  mine.splice(Math.max(5, Math.min(own, 30))); // 내 기록은 빠뜨리지 않고, 기본 장소는 자리가 남을 때만
  // 내 기록은 인터넷을 기다리지 않고 먼저 보여 준다
  mapHits = mine.map((place) => ({ place }));
  if (mine.length) showHits('다른 곳도 찾는 중…'); else showPanel('<p class="px-4 py-3 text-sm text-neutral-500">찾는 중…</p>');
  let rows = [];
  let failed = false;
  try { rows = await findPlaces(q, isCurrent, map.zoom() >= 12 ? map.center() : null); } catch (err) { console.error(err); failed = true; }
  if (!isCurrent() || (selectedId && !fromHits)) return; // 기다리는 동안 다른 핀을 눌렀다
  const top = $('#map-results > div')?.scrollTop || 0;
  const fresh = [];
  for (const r of rows) {
    const place = r.name && placeAt(r);
    if (!place) fresh.push({ r }); else if (!mine.includes(place)) mine.push(place);
  }
  mapHits = [...mine.map((place) => ({ place })), ...fresh];
  if (selectedId) { renderCard(); return; } // 먼저 나온 내 기록을 열어 보는 중이면 '다시 보기'에만 더한다
  if (mapHits.length) { showHits(failed ? '인터넷 연결이 안 되어 앱에 있는 곳만 찾았어요' : ''); $('#map-results > div').scrollTop = top; }
  else showPanel(`<p class="px-4 py-3 text-sm text-neutral-500">${failed ? '검색하지 못했어요. 인터넷 연결을 확인해 주세요.' : '결과가 없어요. 다른 이름이나 주소로 찾아 보세요.'}</p>`);
}
const TAP_ZOOM = 14; // 장소 이름이 지도에 보이기 시작하는 단계
let tapTimer;
/** 지도의 글씨는 그림이라 눌리지 않는다. 누른 자리 둘레의 장소를 찾아 보여 준다 */
function tapMap(lat, lng) {
  clearTimeout(tapTimer);
  const open = Boolean($('#map-results').innerHTML);
  const zoom = map.zoom();
  const quiet = Boolean(selectedId || found);
  mapSearchNo++;
  select(null);
  if (open || zoom < TAP_ZOOM || map.kind !== 'kakao') return; // 결과가 열려 있으면 닫기만 한다
  tapTimer = setTimeout(() => { if (map.zoom() === zoom && currentHash === '#map') searchTap(lat, lng, zoom, quiet); }, 280); // 두 번 눌러 확대하는 것과 가른다
}
async function searchTap(lat, lng, zoom, quiet) { // quiet: 카드를 닫으려고 누른 것일 수 있어 못 찾아도 알리지 않는다
  const no = ++mapSearchNo;
  const px = 156543 * Math.cos(lat * Math.PI / 180) / 2 ** zoom; // 화면 한 점이 몇 m인지
  showPanel('<p class="px-4 py-3 text-sm text-neutral-500">이 자리의 장소를 찾는 중…</p>');
  let near = [];
  let failed = false;
  try { near = await kakaoAround(lat, lng, Math.max(40, px * 60), px * 18); } catch (err) { console.error(err); failed = true; }
  if (no !== mapSearchNo) return;
  $('#map-results').innerHTML = ''; // 다른 화면에 가 있어도 '찾는 중'은 지운다
  if (selectedId || currentHash !== '#map') return;
  if (!near.length) { if (!quiet) toast(failed ? '장소를 찾지 못했어요. 인터넷 연결을 확인해 주세요.' : '여기에서는 장소를 못 찾았어요. 아이콘 가까이를 눌러 보세요.'); return; }
  const seen = new Set();
  mapHits = [];
  for (const { row: r } of near) {
    const place = placeAt(r);
    if (place && seen.has(place.id)) continue;
    if (place) seen.add(place.id);
    mapHits.push(place ? { place } : { r });
    if (mapHits.length === 10) break;
  }
  const [a, b] = near;
  if (mapHits.length === 1 || (a.gap < px * 25 && a.rank * 3 < b.rank && !near.some((x) => x !== a && x.known && x.gap < px * 45))) openHit(mapHits[0]); // 하나로 뚜렷하면 바로 연다
  else showHits();
}
function openHit({ place, r }) {
  if (place) { showOnMap(place); fromHits = true; renderCard(); return; }
  select(null);
  found = { r, pin: map.pin(r.lat, r.lng, pinShape(r.category || 'etc', 'dot', true)) };
  map.view(r.lat, r.lng, Math.max(map.zoom(), 16));
  fromHits = true;
  renderCard();
}
function initMapSearch() {
  const form = $('#map-search');
  if (!form) return; // 예전 index.html이 남아 있는 경우
  form.onsubmit = (e) => { e.preventDefault(); searchMap(); };
  $('#map-q').oninput = (e) => { if (!e.target.value) { mapSearchNo++; $('#map-results').innerHTML = ''; fromHits = false; clearFound(); renderCard(); } };
  $('#map-results').onclick = (e) => {
    const btn = e.target.closest('[data-hit]');
    if (btn) openHit(mapHits[btn.dataset.hit]);
  };
  $('#card').onclick = (e) => {
    const spot = findPlace(e.target.closest('[data-spot]')?.dataset.spot);
    if (spot) { showOnMap(spot); return; }
    if (e.target.closest('[data-choose]')) { chooseSeason(thisMonth()); return; }
    if (e.target.closest('[data-unfound]')) { select(null); return; }
    if (e.target.closest('[data-hits]')) {
      select(null);
      mapHits = mapHits.filter((h) => h.r || findPlace(h.place.id)); // 그 사이 지운 곳은 뺀다
      showHits();
      return;
    }
    const status = e.target.closest('[data-found]')?.dataset.found;
    if (!status || !found) return;
    toRecord = { r: found.r, status };
    clearFound();
    renderCard();
    location.hash = '#add';
  };
}

/** 미니 카드와 목록이 함께 쓰는 요약 */
function placeSummary(p, gap = '') {
  const c = CATS[p.category];
  const thumb = p.thumb
    ? `<img src="${esc(p.thumb)}" alt="" class="h-16 w-16 shrink-0 rounded-xl object-cover">`
    : `<span class="flex h-16 w-16 shrink-0 items-center justify-center rounded-xl bg-neutral-100 text-sm font-medium" style="color:${c.color}">${c.label}</span>`;
  const times = tripsOf(p).length;
  const meta = [gap, p.region, p.preset ? p.when : isWish(p) ? '' : prettyDate(p.date), times > 1 ? `${times}번`  : ''].filter(Boolean).map(esc).join(' · ');
  return `${thumb}
    <span class="min-w-0 flex-1">
      <span class="flex items-center gap-2">
        <span class="h-2 w-2 shrink-0 rounded-full" style="background:${c.color}"></span>
        <span class="truncate font-semibold">${esc(p.name)}</span>
      </span>
      <span class="mt-0.5 flex items-center gap-2 text-sm text-neutral-500">
        ${isWish(p) ? `<span class="whitespace-nowrap font-medium text-neutral-700">${p.preset ? '가볼 만한 곳' : '가고 싶은 곳'}</span>` : ratingLabel(p.rating)}
        <span class="truncate">${meta}</span>
      </span>
      ${p.summary ? `<span class="mt-0.5 block truncate text-sm text-neutral-600">${esc(p.summary)}</span>` : ''}
    </span>`;
}
function locate() {
  return new Promise((resolve, reject) => {
    if (!navigator.geolocation) return reject(new Error('이 브라우저는 위치 기능을 지원하지 않아요.'));
    navigator.geolocation.getCurrentPosition(
      (pos) => resolve([pos.coords.latitude, pos.coords.longitude]),
      (err) => reject(new Error(err.code === 1 ? '위치 권한이 꺼져 있어요. 브라우저 설정에서 허용해 주세요.' : '현재 위치를 찾지 못했어요. 지도를 탭해 주세요.')),
      { enableHighAccuracy: true, timeout: 10000, maximumAge: 30000 },
    );
  });
}

/* ---------- 필터 칩 / 탭 ---------- */
function renderChips() {
  const season = filter.startsWith('when-') ? `
    <button type="button" data-filter="mine" class="flex h-10 shrink-0 items-center rounded-full bg-neutral-900 px-4 text-sm font-medium text-white shadow-sm ring-1 ring-neutral-900">${seasonAt(filter.slice(5))} 좋은 곳 ✕</button>` : '';
  const html = season + Object.entries(FILTERS).map(([key, label]) => `
    <button type="button" data-filter="${key}" aria-pressed="${filter === key}"
      class="flex h-10 shrink-0 items-center gap-1.5 rounded-full px-4 text-sm font-medium shadow-sm ring-1 ${filter === key ? 'bg-neutral-900 text-white ring-neutral-900' : 'bg-white text-neutral-700 ring-neutral-200'}">
      ${CATS[key] ? `<span class="h-2 w-2 rounded-full" style="background:${CATS[key].color}"></span>` : ''}${label}</button>`).join('');
  $$('[data-chips]').forEach((el) => {
    const x = season ? 0 : el.scrollLeft; // 계절 표시는 맨 앞에 있으니 보이게 한다
    el.innerHTML = html;
    el.scrollLeft = x;
  });
}
function setFilter(key) {
  filter = key;
  renderChips();
  renderMarkers();
  refreshList();
  const shown = places.filter(matches);
  if (shown.length && (key === 'today' || !shown.some((p) => map.sees(p)))) map.fit(shown, mapPadding(), 14); // 화면에 하나도 없으면 있는 곳으로
}
function renderTabs(active) {
  const tabs = [['map', '지도', 'map'], ['list', '목록', 'list'], ['season', '계절', 'season'], ['add', '추가', 'plus'], ['courses', '코스', 'course'], ['settings', '설정', 'settings']];
  $('#tabs').style.gridTemplateColumns = `repeat(${tabs.length}, minmax(0, 1fr))`;
  $('#tabs').innerHTML = tabs.map(([id, label, ic]) => `
    <a href="#${id}" ${active === id ? 'aria-current="page"' : ''}
       class="flex h-16 flex-col items-center justify-center gap-1 text-xs ${active === id ? 'font-semibold text-neutral-900' : 'text-neutral-500'}">${icon(ic)}${label}</a>`).join('');
}

/* ---------- 목록 ---------- */
/** 지역 고르기. 기록에 있는 지역만, 몇 곳인지와 함께 보여 준다 */
function renderRegions(el = $('#region'), list = places.filter(matches)) {
  const count = new Map();
  list.forEach((p) => count.set(p.region, (count.get(p.region) || 0) + 1));
  const chosen = el.value;
  if (chosen && !count.has(chosen)) count.set(chosen, 0); // 카테고리를 바꿔도 고른 지역은 유지한다
  const names = [...count.keys()].filter(Boolean).sort((a, b) => a.localeCompare(b, 'ko'));
  el.innerHTML = `<option value="">모든 지역</option>${names.map((n) => `<option value="${esc(n)}">${esc(n)} (${count.get(n)})</option>`).join('')}`;
  el.value = chosen;
}
/** 찾는 곳이 지금 조건에 없을 때, 있는 곳으로 바로 가는 버튼 */
function elsewhere(q, region) {
  const count = (list) => list.filter((p) => !q || matchesQuery(p, q)).length;
  const go = [];
  if (region) go.push([filter, '모든 지역에서', count(places.filter(matches))]);
  if (q && filter !== 'mine') go.push(['mine', "'내 기록'에서", count(ownPlaces())]);
  if (q && filter !== 'spot') go.push(['spot', "'가볼 만한 곳'에서", count(places.filter(isNewSpot))]);
  return go.filter(([, , n]) => n).map(([key, label, n]) => `<button type="button" data-go="${esc(key)}" class="mx-auto mt-3 block h-11 rounded-xl bg-neutral-100 px-5 font-medium text-neutral-900">${label} ${n}곳 보기</button>`).join('');
}
let listScroll = 0; // 장소를 보고 돌아왔을 때 이어 볼 자리
function refreshList() { // 조건을 바꾸면 맨 위부터
  renderList();
  $('#view-list').scrollTop = 0;
}
function renderList() {
  renderRegions();
  const region = $('#region').value;
  const q = $('#q').value.trim();
  const byDate = (a, b) => (b.date || '').localeCompare(a.date || '') || b.createdAt - a.createdAt;
  const near = $('#sort').value === 'near' && myPos;
  const sorter = near ? byNear : $('#sort').value === 'rating' ? (a, b) => b.rating - a.rating || byDate(a, b) : byDate;
  const rows = places
    .filter(matches)
    .filter((p) => !region || p.region === region)
    .filter((p) => !q || matchesQuery(p, q))
    .sort(sorter);
  $('#list').innerHTML = rows.length
    ? `<p class="px-4 pt-3 text-sm text-neutral-500">${rows.length}곳</p><ul class="divide-y divide-neutral-100">${rows.map((p) => `<li class="flex items-center"><a href="#detail/${esc(p.id)}" class="flex min-w-0 flex-1 items-center gap-3 py-3 pl-4 active:bg-neutral-50">${placeSummary(p, near ? nearText(p) : '')}</a>${favButton(p, 'mr-1')}</li>`).join('')}</ul>`
    : `<p class="px-4 py-16 text-center text-neutral-500">${places.length ? (filter === 'fav' && !places.some((p) => p.fav) ? '목록에서 별을 누르면<br>주요 장소로 여기에 모여요'
      : filter === 'today' && !places.some(matches) ? '계절 화면의 장소 고르기에서<br>이번 달에 갈 곳을 골라 두세요' : filter === 'mine' && !ownPlaces().length ? '아직 기록한 곳이 없어요' : '조건에 맞는 기록이 없어요') : '아직 기록한 곳이 없어요'}${elsewhere(q, region)}</p>`;
}

/* ---------- 상세 ---------- */
let viewUrls = []; // 화면을 떠날 때 해제할 사진 URL
const photoUrl = (blob) => { const u = URL.createObjectURL(blob); viewUrls.push(u); return u; };

/** 사진을 화면 가득. 옆으로 밀어 넘기고, 두 손가락으로 확대한다. 휴대폰 뒤로 가기로도 닫힌다 */
function showPhotos(urls, index, name) {
  const dlg = document.createElement('dialog');
  dlg.className = 'photo-view';
  dlg.setAttribute('aria-label', `${name} 사진`);
  dlg.innerHTML = `
    <div class="no-bar flex h-full snap-x snap-mandatory overflow-x-auto">
      ${urls.map((u, i) => `<img src="${u}" alt="${esc(name)} 사진 ${i + 1}" class="h-full w-full shrink-0 snap-center object-contain">`).join('')}</div>
    <button type="button" aria-label="닫기" class="absolute right-3 flex h-11 w-11 items-center justify-center rounded-full bg-black/60 text-white">${icon('close')}</button>
    ${urls.length > 1 ? '<p class="pointer-events-none absolute inset-x-0 text-center text-sm text-white"></p>' : ''}
    ${urls.length > 1 && matchMedia('(hover: hover)').matches ? [[-1, '이전 사진', 'left-3'], [1, '다음 사진', 'right-3 -scale-x-100']].map(([step, label, cls]) => `<button type="button" data-step="${step}" aria-label="${label}" style="top:calc(50% - 1.5rem)" class="absolute ${cls} flex h-12 w-12 items-center justify-center rounded-full bg-black/60 text-white disabled:opacity-0">${icon('back')}</button>`).join('') : ''}`;
  document.body.append(dlg);
  const strip = $('div', dlg);
  const count = $('p', dlg);
  const shown = () => Math.round(strip.scrollLeft / strip.clientWidth);
  const showCount = () => {
    if (count) count.textContent = `${shown() + 1} / ${urls.length}`;
    $$('[data-step]', dlg).forEach((b) => { b.disabled = !urls[shown() + Number(b.dataset.step)]; });
  };
  const go = (step) => { if (urls[shown() + step]) strip.scrollLeft = (shown() + step) * strip.clientWidth; }; // PC에서 마우스와 키보드로 넘긴다
  $$('[data-step]', dlg).forEach((b) => { b.onclick = () => go(Number(b.dataset.step)); });
  dlg.onkeydown = (e) => { const step = { ArrowLeft: -1, ArrowRight: 1 }[e.key]; if (step) { e.preventDefault(); go(step); } };
  strip.onscroll = showCount;
  $('button', dlg).onclick = () => dlg.close();
  dlg.onclose = () => dlg.remove();
  dlg.showModal();
  strip.scrollLeft = index * strip.clientWidth;
  showCount();
}

async function renderDetail(id, isCurrent) {
  const p = findPlace(id);
  if (!p) { replaceHash('#list'); return; }
  const photos = await loadPhotos(p.photos);
  if (!isCurrent()) return;
  const c = CATS[p.category];
  const el = $('#view-detail');
  el.innerHTML = `
    <header class="sticky top-0 z-10 flex h-14 items-center justify-between bg-white px-2">
      <button type="button" data-act="back" aria-label="뒤로" class="flex h-11 w-11 items-center justify-center">${icon('back')}</button>
      <span class="flex items-center">${favButton(p, '')}<a href="#edit/${esc(p.id)}" class="flex h-11 items-center px-3 font-medium">수정</a></span>
    </header>
    ${photos.length ? `<div class="no-bar flex snap-x snap-mandatory gap-2 overflow-x-auto px-4">
      ${photos.map((ph, i) => `<button type="button" data-photo="${i}" aria-label="사진 ${i + 1} 크게 보기" class="snap-center ${photos.length > 1 ? 'w-[88%] shrink-0' : 'w-full'}"><img src="${photoUrl(ph.blob)}" alt="${esc(p.name)} 사진 ${i + 1}" class="aspect-[4/3] w-full rounded-2xl bg-neutral-100 object-contain"></button>`).join('')}</div>` : ''}
    <div class="px-4 pb-10 pt-5">
      <p class="text-sm font-medium" style="color:${c.color}">${c.label}${p.region ? ` <span class="text-neutral-500">· ${esc(p.region)}</span>` : ''}</p>
      <h1 class="mt-1 break-words text-2xl font-bold">${esc(p.name)}</h1>
      ${isWish(p)
        ? `<p class="mt-2 text-neutral-600">${!p.preset ? '아직 안 가본, 가고 싶은 곳' : p.category === 'festival' ? '전국 유명 축제 · 날짜는 해마다 달라요' : '전국 유명 관광지'}</p>`
        : `<p class="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1"><span class="text-lg">${ratingLabel(p.rating)}</span></p>
           ${p.revisit ? '<p class="mt-2 text-sm font-medium text-neutral-700">또 가고 싶어요</p>' : ''}`}
      ${p.summary ? `<p class="mt-5 break-words text-lg leading-relaxed">${esc(p.summary)}</p>` : ''}
      ${p.memo ? `<p class="mt-3 whitespace-pre-wrap break-words leading-relaxed text-neutral-600">${richText(p.memo)}</p>` : ''}
      ${isWish(p) ? '' : `<button type="button" data-act="visits" class="mt-5 block w-full rounded-xl bg-neutral-100 px-4 py-3 text-left active:bg-neutral-200">
        <span class="flex justify-between text-sm text-neutral-500"><span>다녀온 날${tripsOf(p).length > 1 ? ` · ${tripsOf(p).length}번` : ''}</span><span class="font-medium text-neutral-900">${visitsOf(p).length ? '또 갔어요' : '적기'}</span></span>
        ${visitsOf(p).length ? `<span class="mt-1 block font-medium leading-relaxed">${tripsOf(p).reverse().map((d) => `<span class="inline-block whitespace-nowrap pr-3">${tripText(d)}</span>`).join('')}</span>` : ''}</button>`}
      <button type="button" data-act="when" class="${isWish(p) ? 'mt-5' : 'mt-2'} block w-full rounded-xl bg-neutral-100 px-4 py-3 text-left active:bg-neutral-200">
        <span class="flex justify-between text-sm text-neutral-500"><span>언제 가면 좋아요</span><span class="font-medium text-neutral-900">${p.when || seasonText(p) ? '고치기' : '적기'}</span></span>
        ${p.when ? `<span class="mt-1 block break-words font-medium">${esc(p.when)}</span>` : ''}${seasonText(p) ? `<span class="mt-1 block text-sm text-neutral-700">${esc(seasonText(p))}</span>` : ''}</button>
      <div class="mt-8 flex flex-col gap-2">
        ${isWish(p) ? `<a href="#visit/${esc(p.id)}" class="flex h-12 items-center justify-center rounded-xl bg-neutral-900 font-medium text-white">다녀왔어요</a>` : ''}
        ${p.preset ? '<button type="button" data-act="want" class="h-12 rounded-xl bg-neutral-100 font-medium">가고 싶은 곳에 담기</button>' : ''}
        <a href="https://map.kakao.com/link/to/${kakaoSpot(p)}" target="_blank" rel="noopener" class="flex h-12 items-center justify-center rounded-xl bg-neutral-100 font-medium">카카오맵 길찾기</a>
        <button type="button" data-act="show" class="h-12 rounded-xl bg-neutral-100 font-medium">지도에서 보기</button>
        <button type="button" data-act="delete" class="h-12 rounded-xl font-medium text-red-600">삭제</button>
      </div>
    </div>`;
  el.onclick = async (e) => {
    const star = e.target.closest('[data-fav]');
    if (star) { toggleFav(star); return; }
    const photo = e.target.closest('[data-photo]');
    if (photo) { showPhotos($$('[data-photo] img', el).map((x) => x.src), Number(photo.dataset.photo), p.name); return; }
    const act = e.target.closest('[data-act]')?.dataset.act;
    if (act === 'back') goBack();
    if (act === 'show') showOnMap(p);
    const here = currentHash;
    const again = () => { if (currentHash === here) renderDetail(p.id, () => currentHash === here); };
    if (act === 'when') editSeason(p.id, again);
    if (act === 'visits') editVisits(p.id, again);
    if (act === 'want' && await patchPlace(p.id, { preset: false })) { renderMarkers(); toast('가고 싶은 곳에 담았어요'); again(); }
    if (act === 'delete') {
      const used = coursesWithout(p.id);
      const note = used.length ? ` 코스 '${used[0].name || '이름 없는 코스'}'${used.length > 1 ? ` 외 ${used.length - 1}개` : ''}에서도 빠져요.` : '';
      const ok = await ask('이 기록을 삭제할까요?', `'${p.name}'${p.preset ? ' 기본 장소를 지워요. 설정에서 초기화하면 다시 생겨요.' : '의 내용과 사진이 지워져요. 지운 직후 잠깐 동안만 되돌릴 수 있어요.'}${note}`, [
        { label: '삭제', value: true, style: 'danger' }, { label: '취소', value: null }]);
      if (!ok) return;
      try {
        const lost = { place: findPlace(p.id) || p, photos: await loadPhotos(p.photos), courses: courses.filter((c) => c.days.flat().includes(p.id)) };
        const left = coursesWithout(p.id);
        await tx('readwrite', (store, ph, courseStore) => {
          store.delete(p.id);
          p.photos.forEach((x) => ph.delete(x));
          left.forEach((c) => courseStore.put(c));
        });
        await reload();
        toast('삭제했어요', () => undoDelete(lost, left));
        goBack();
      } catch (err) { saveError(err); }
    }
  };
}
/** 방금 지운 장소를 사진과 함께 되살린다. 코스는 지운 뒤에 고치지 않았을 때만 원래대로 돌린다 */
async function undoDelete({ place, photos, courses: before }, after) {
  const now = Date.now();
  const back = before.filter((c) => findCourse(c.id)?.updatedAt === after.find((x) => x.id === c.id)?.updatedAt);
  try {
    await tx('readwrite', (store, photoStore, courseStore) => {
      store.put({ ...place, updatedAt: place.updatedAt && now }); // 손대지 않은 기본 장소는 0 그대로 둔다
      photos.forEach((x) => photoStore.put(x));
      back.forEach((c) => courseStore.put({ ...c, updatedAt: now }));
    });
    await reload();
    if (!draft && currentHash !== '#map') render();
    toast('되돌렸어요');
  } catch (err) { saveError(err); }
}
/** 여러 곳을 한꺼번에 바꾸거나 지운 것을 되돌린다. at: 바꾼 시각. 그 뒤에 다시 고친 곳은 건드리지 않는다 */
async function undoMany(before, at = 0) {
  const now = Date.now();
  const list = before.filter((p) => (at ? findPlace(p.id)?.updatedAt === at : !findPlace(p.id)));
  try {
    await tx('readwrite', (store) => { list.forEach((p) => store.put({ ...p, updatedAt: p.updatedAt && now })); });
    await reload();
    if (!draft && currentHash !== '#map') render();
    toast(`${list.length}곳을 되돌렸어요`);
  } catch (err) { saveError(err); }
}
/** replace: 지금 화면(저장을 마친 입력 화면)을 뒤로 가기에 남기지 않는다 */
function showOnMap(p, replace = false) {
  if (!matches(p)) setFilter(p.preset ? 'spot' : 'mine');
  select(p.id);
  map.view(p.lat, p.lng, Math.max(map.zoom(), 15));
  if (replace) replaceHash('#map'); else location.hash = '#map';
}

/** 날짜 칸의 잘못. 적다 만 날짜는 값이 빈칸으로 나와서 따로 봐야 한다 */
function dayError(input) {
  const day = input.value;
  return input.validity.badInput ? '날짜를 끝까지 적어 주세요.'
    : day > today() ? '방문일은 오늘까지만 고를 수 있어요.'
    : day && day < '1900' ? '연도를 다시 확인해 주세요.' : '';
}
/** 다녀온 날을 더하고 빼는 창. 누를 때마다 바로 저장한다 */
function editVisits(id, done) {
  const dlg = $('#dialog');
  let changed = false;
  let asking = ''; // 지울지 묻고 있는 날
  let picked = false; // 날짜를 골라 놓고 아직 추가하지 않았는지
  dlg.innerHTML = `
    <h2 id="dialog-title" class="text-lg font-semibold">다녀온 날</h2>
    <form novalidate class="mt-4 flex gap-2">
      <input name="day" type="date" max="${today()}" value="${today()}" aria-label="다녀온 날" class="h-12 min-w-0 flex-1 appearance-none ${inputCls}">
      <button type="submit" class="h-12 shrink-0 rounded-xl bg-neutral-900 px-4 font-medium text-white">추가</button>
    </form>
    <p role="alert" class="mt-2 text-sm font-medium text-red-600"></p>
    <ul class="mt-1 max-h-[38vh] divide-y divide-neutral-100 overflow-y-auto"></ul>
    <button type="button" data-close class="mt-3 h-11 w-full rounded-xl bg-neutral-100 font-medium">완료</button>`;
  const draw = () => {
    const days = [...visitsOf(findPlace(id))].reverse();
    $('ul', dlg).innerHTML = days.map((d) => (d === asking ? `<li class="flex items-center justify-between gap-2"><span class="font-medium">${prettyDate(d)}</span>
      <span class="flex gap-2"><button type="button" data-sure="${d}" class="my-1 h-11 rounded-xl bg-red-600 px-4 font-medium text-white">지우기</button><button type="button" data-keep class="my-1 h-11 rounded-xl bg-neutral-100 px-4 font-medium">취소</button></span></li>`
      : `<li class="flex items-center justify-between"><span class="font-medium">${prettyDate(d)}</span>
      <button type="button" data-drop="${d}" aria-label="${prettyDate(d)} 빼기" class="my-1 h-11 w-11 text-lg text-neutral-600">✕</button></li>`)).join('')
      || '<li class="py-6 text-center text-sm text-neutral-500">아직 적은 날이 없어요</li>';
  };
  const save = async (days) => {
    if (!await patchPlace(id, withVisits(days))) return;
    changed = true;
    draw();
  };
  draw();
  $('form', dlg).onsubmit = (e) => {
    e.preventDefault();
    const day = e.target.day.value;
    const days = visitsOf(findPlace(id));
    const error = dayError(e.target.day) || (!day ? '날짜를 골라 주세요.' : days.includes(day) ? '이미 적은 날이에요.' : '');
    $('[role=alert]', dlg).textContent = error;
    if (!error) { picked = false; asking = ''; save([...days, day]); }
  };
  $('form', dlg).oninput = () => { picked = true; };
  dlg.oncancel = null;
  dlg.onclick = (e) => {
    const drop = e.target.closest('[data-drop]')?.dataset.drop;
    const sure = e.target.closest('[data-sure]')?.dataset.sure;
    if (drop || e.target.closest('[data-keep]')) { asking = drop || ''; draw(); }
    if (sure) { asking = ''; save(visitsOf(findPlace(id)).filter((d) => d !== sure)); }
    if (!e.target.closest('[data-close]')) return;
    const day = $('[name=day]', dlg).value;
    if (picked && day && !visitsOf(findPlace(id)).includes(day)) { // 고르기만 하고 닫으면 적힌 줄 알기 쉽다
      picked = false;
      $('[role=alert]', dlg).textContent = `${prettyDate(day)}은 아직 안 적혔어요. 적으려면 '추가'를 누르세요.`;
      return;
    }
    dlg.close();
  };
  dlg.onclose = () => { if (dlg.open) return; dlg.onclose = null; if (changed) done(); };
  dlg.showModal();
}

/* ---------- 추가 / 수정 ---------- */
let draft = null; // { base, lat, lng, status, category, rating, photos, dirty, busy }
let pickMap;
let pickMarker;

/* 쓰던 글 보관: 앱이 꺼져도 이어 쓸 수 있게 photos 저장소의 'draft' 한 칸에 넣어 둔다 */
const DRAFT_ID = 'draft';
const DRAFT_FIELDS = ['name', 'region', 'date', 'summary', 'memo', 'when'];
let pendingDraft = null; // 지난번에 쓰다 만 글
let draftTimer;
function touch() {
  draft.dirty = true;
  clearTimeout(draftTimer);
  draftTimer = setTimeout(keepDraft, 500);
}
function keepDraft() {
  clearTimeout(draftTimer);
  const form = $('#view-form form');
  if (!draft?.dirty || !form) return;
  const { lat, lng, approx, status, category, pickedCat, rating, months, themes, base } = draft;
  const el = form.elements;
  const record = {
    id: DRAFT_ID, hash: currentHash, baseAt: base?.updatedAt ?? null,
    state: { lat, lng, approx, status, category, pickedCat, rating, months, themes },
    fields: Object.fromEntries(DRAFT_FIELDS.map((k) => [k, el[k].value])),
    auto: { name: el.name.dataset.auto, region: el.region.dataset.auto },
    revisit: el.revisit.checked,
    photos: draft.photos.map(({ id, blob }) => ({ id, blob })),
  };
  draft.kept = true;
  pendingDraft = null;
  tx('readwrite', (_, store) => { store.put(record); }).catch(console.error);
}
function dropDraft() {
  clearTimeout(draftTimer);
  pendingDraft = null;
  tx('readwrite', (_, store) => { store.delete(DRAFT_ID); }).catch(console.error);
}
/** 앱을 켰을 때 쓰다 만 글이 있으면 이어 쓸지 묻는다. 그 화면에서 새로고침한 것이면 묻지 않고 잇는다 */
async function offerDraft() {
  if (!pendingDraft || pendingDraft.hash === currentHash) return;
  const name = pendingDraft.fields.name.trim();
  const go = await ask('쓰던 기록이 있어요', `${name ? `'${name}' 기록을` : '기록을'} 저장하지 않고 앱이 닫혔어요. 이어서 쓸까요?`, [
    { label: '이어서 쓰기', value: 'go', style: 'primary' }, { label: '지우기', value: 'drop' }]);
  if (go === 'go' && pendingDraft) location.hash = pendingDraft.hash;
  if (go === 'drop') dropDraft();
}

const segment = (name, options, value, cols = options.length) => `
  <div class="grid gap-2" style="grid-template-columns:repeat(auto-fit,minmax(max(4rem,(100% - ${(cols - 1) * 0.5 + 0.1}rem)/${cols}),1fr))" role="radiogroup">
    ${options.map(([v, label]) => `<label class="cursor-pointer">
      <input type="radio" name="${name}" value="${v}" ${v === value ? 'checked' : ''} class="peer sr-only">
      <span class="flex h-11 items-center justify-center rounded-xl bg-neutral-100 text-sm font-medium text-neutral-600 peer-checked:bg-neutral-900 peer-checked:text-white peer-focus-visible:ring-2 peer-focus-visible:ring-neutral-400">${label}</span>
    </label>`).join('')}
  </div>`;
const inputCls = 'w-full rounded-xl bg-neutral-100 px-4 text-base outline-none focus:ring-2 focus:ring-neutral-900';

/** course가 있으면 저장한 장소를 그 코스의 day번째 날에 담고 코스로 돌아간다 */
async function renderForm(id, markVisited, isCurrent, course = null, day = 0) {
  const base = id ? findPlace(id) : null;
  if (id && !base) { replaceHash('#list'); return; }
  const photos = base ? await loadPhotos(base.photos) : [];
  if (!isCurrent()) return;
  const chosen = base || course ? null : toRecord; // 지도 검색에서 고른 곳
  toRecord = null;
  let saved = !chosen && pendingDraft?.hash === currentHash ? pendingDraft : null;
  if (saved && saved.baseAt !== (base?.updatedAt ?? null)) { dropDraft(); saved = null; } // 그 사이 기록이 바뀌었으면 옛 글로 덮지 않는다

  draft = {
    base,
    course,
    day,
    lat: base?.lat ?? null,
    lng: base?.lng ?? null,
    status: markVisited ? 'visited' : base?.status ?? chosen?.status ?? (course?.status === 'plan' ? 'wish' : 'visited'),
    category: base?.category ?? (CATS[filter] ? filter : 'travel'),
    rating: base?.rating ?? 0,
    months: base?.months ?? [],
    themes: base?.themes ?? [],
    photos: (saved?.photos ?? photos).map((p) => ({ id: p.id, blob: p.blob, url: photoUrl(p.blob) })),
    dirty: Boolean(saved),
    kept: Boolean(saved),
    busy: false,
    ...saved?.state,
  };
  draft.category = newCat(draft.category);
  if (saved) { // 첫 판에서 쓰다 만 글일 수 있다
    const { months, themes, when } = cleanSeason({ ...saved.state, when: saved.fields.when });
    Object.assign(draft, { months, themes });
    saved.fields.when = when;
  }
  const regions = [...new Set(ownPlaces().sort((a, b) => b.updatedAt - a.updatedAt).map((p) => p.region).filter(Boolean))].slice(0, 8);

  const el = $('#view-form');
  el.scrollTop = 0;
  el.innerHTML = `
    <form novalidate class="flex flex-col gap-6 px-4 pb-8 pt-5">
      <h1 class="text-xl font-bold">${base ? '기록 수정' : course ? '새 장소 담기' : '기록 추가'}</h1>

      <div class="flex flex-col gap-2">
        <div class="flex gap-2">
          <input id="place-q" type="search" enterkeyhint="search" placeholder="주소나 장소 이름으로 찾기" aria-label="주소나 장소 이름으로 위치 찾기" class="h-11 min-w-0 flex-1 ${inputCls}">
          <button type="button" data-act="search" class="h-11 shrink-0 rounded-xl bg-neutral-100 px-4 font-medium">검색</button>
        </div>
        <div id="place-results"></div>
        <div class="relative">
          <div id="pick-map" class="overflow-hidden rounded-2xl"></div>
          <button type="button" data-act="here" class="absolute right-3 top-3 flex h-10 items-center gap-1.5 rounded-full bg-white px-3 text-sm font-medium shadow-md">${icon('locate', 'h-4 w-4')}현재 위치</button>
        </div>
        <p id="pos-hint" class="text-sm text-neutral-500"></p>
      </div>

      ${segment('status', [['visited', '다녀온 곳'], ['wish', '가고 싶은 곳']], draft.status)}

      <label class="flex flex-col gap-2"><span class="text-sm font-medium">장소명</span>
        <input name="name" maxlength="60" autocomplete="off" value="${esc(base?.name)}" class="h-12 ${inputCls}"></label>

      <div class="flex flex-col gap-2"><span class="text-sm font-medium">카테고리</span>
        ${segment('category', Object.entries(CATS).map(([k, c]) => [k, c.label]), draft.category, 4)}</div>

      <div class="flex flex-col gap-2">
        <label class="flex flex-col gap-2"><span class="text-sm font-medium">지역</span>
          <input name="region" maxlength="20" autocomplete="off" placeholder="예: 여수, 부산" value="${esc(base?.region)}" class="h-12 ${inputCls}"></label>
        ${regions.length ? `<div class="no-bar flex gap-2 overflow-x-auto">${regions.map((r) => `<button type="button" data-region="${esc(r)}" class="h-11 shrink-0 rounded-full bg-neutral-100 px-4 text-sm text-neutral-600">${esc(r)}</button>`).join('')}</div>` : ''}
      </div>

      <div id="visited-fields" class="flex flex-col gap-6">
        <div class="flex flex-col gap-2"><label for="visit-date" class="text-sm font-medium">${base && visitsOf(base).length > 1 ? '가장 최근에 간 날' : '방문일 (선택)'}</label>
          <span class="flex gap-2"><input id="visit-date" name="date" type="date" max="${today()}" value="${esc(base?.status === 'visited' ? base.date : '')}" class="h-12 min-w-0 flex-1 appearance-none ${inputCls}">
          <button type="button" data-act="today" class="h-12 shrink-0 rounded-xl bg-neutral-100 px-4 font-medium">오늘</button></span></div>
        <div class="flex flex-col gap-2"><span class="text-sm font-medium">평점 (선택)</span><div id="rating" class="grid grid-cols-5 gap-1.5"></div></div>
        <label class="flex h-11 items-center gap-3"><input name="revisit" type="checkbox" ${base?.revisit ? 'checked' : ''} class="h-5 w-5 accent-neutral-900"><span>또 가고 싶어요</span></label>
      </div>

      <div class="flex flex-col gap-2"><span class="text-sm font-medium">언제 가면 좋아요? (선택)</span>
        <div id="season-input" class="flex flex-col gap-1.5"></div>
        <input name="when" maxlength="100" autocomplete="off" aria-label="언제 가면 좋은지 메모" placeholder="예: 4월 첫째 주 아침 일찍" value="${esc(base?.when)}" class="h-12 ${inputCls}"></div>

      <label class="flex flex-col gap-2"><span class="text-sm font-medium">한줄평</span>
        <input name="summary" maxlength="100" autocomplete="off" value="${esc(base?.summary)}" class="h-12 ${inputCls}"></label>
      <label class="flex flex-col gap-2"><span class="text-sm font-medium">메모</span>
        <textarea name="memo" rows="4" maxlength="5000" class="py-3 ${inputCls}">${esc(base?.memo)}</textarea></label>

      <div class="flex flex-col gap-2"><span class="text-sm font-medium">사진 (최대 ${MAX_PHOTOS}장)</span><div id="photos" class="grid grid-cols-4 gap-2"></div></div>

      <p id="form-error" role="alert" class="text-sm font-medium text-red-600"></p>
      <div class="flex gap-2">
        ${base || course ? '<button type="button" data-act="cancel" class="h-12 flex-1 rounded-xl bg-neutral-100 font-medium">취소</button>' : ''}
        <button id="btn-save" type="submit" class="h-12 flex-[2] rounded-xl bg-neutral-900 font-medium text-white disabled:opacity-40">저장</button>
      </div>
    </form>`;

  const form = $('form', el);
  if (base) form.region.dataset.auto = base.region; // 손대지 않은 지역은 위치를 옮기면 따라 바뀐다
  if (saved) {
    DRAFT_FIELDS.forEach((k) => { form.elements[k].value = saved.fields[k] ?? ''; });
    for (const k of ['name', 'region']) if (saved.auto[k] !== undefined) form.elements[k].dataset.auto = saved.auto[k];
    form.revisit.checked = saved.revisit;
    pendingDraft = null;
    toast('쓰던 내용을 이어서 열었어요');
  }
  initPickMap();
  renderStatus();
  renderRating();
  renderSeasonInput();
  renderDraftPhotos();

  form.onsubmit = (e) => {
    e.preventDefault();
    // 휴대폰 키보드의 검색/엔터 키도 폼 제출로 들어온다 (한글 조합 중에도 안정적)
    if (document.activeElement?.id === 'place-q') searchPlace(); else saveForm(form);
  };
  form.onkeydown = (e) => { // 글을 쓰다 엔터를 누르면 저장하지 않고 키보드만 내린다
    if (e.key === 'Enter' && !e.isComposing && e.target.matches('input[name]:not([type])')) { e.preventDefault(); e.target.blur(); }
  };
  form.oninput = (e) => { if (e.target.id !== 'place-q') touch(); };
  form.onchange = (e) => {
    if (e.target.name === 'status') { draft.status = e.target.value; renderStatus(); }
    if (e.target.name === 'category') { draft.category = e.target.value; draft.pickedCat = true; drawPick(); }
    if (e.target.id === 'photo-input') addPhotos([...e.target.files]);
  };

  form.onclick = (e) => {
    const btn = e.target.closest('button');
    if (!btn) return;
    const { act, region, star, remove, result, season } = btn.dataset;
    if (season) { Object.assign(draft, toggleSeason(draft, season)); touch(); renderSeasonInput(); }
    if (act === 'search') searchPlace();
    if (act === 'here') useCurrentLocation(btn);
    if (act === 'today') { form.date.value = today(); touch(); }
    if (act === 'cancel') goBack();
    if (region) { form.region.value = region; touch(); }
    if (star) { draft.rating = draft.rating === Number(star) ? 0 : Number(star); // 같은 평점을 다시 누르면 지움
      touch(); renderRating(); }
    if (remove) { draft.photos = draft.photos.filter((p) => p.id !== remove); touch(); renderDraftPhotos(); }
    if (result) pickResult(searchResults[result], form);
  };
  if (chosen) { pickResult(chosen.r, form); draft.dirty = false; clearTimeout(draftTimer); } // 직접 적은 것이 없으면 그냥 나갈 수 있게
}
function closeForm() {
  if (!draft) return;
  clearTimeout(draftTimer);
  if (draft.kept) dropDraft(); // 저장했거나 나가기로 한 글
  pickMap?.remove();
  pickMap = pickMarker = null;
  draft = null;
  $('#view-form').innerHTML = '';
}

function initPickMap() {
  const has = draft.lat !== null;
  const at = has ? draft : map.center();
  pickMap = createMap('pick-map', at.lat, at.lng, has ? 16 : map.zoom());
  pickMap.onTap((lat, lng) => { setPos(lat, lng); lookupRegion(lat, lng); });
  drawPick();
}
function setPos(lat, lng, zoom, approx = false) {
  draft.approx = approx;
  draft.lat = lat;
  draft.lng = lng;
  touch();
  if (zoom) pickMap.view(lat, lng, zoom);
  drawPick();
}
function drawPick() {
  const has = draft.lat !== null;
  $('#pos-hint').textContent = !has ? '주소로 찾거나 지도를 탭해서 위치를 찍어 주세요.'
    : draft.approx ? '정확한 번지를 못 찾아 근처에 찍었어요. 지도를 탭해서 맞춰 주세요.'
    : '위치를 찍었어요. 다른 곳을 탭하면 옮겨져요.';
  $('#pos-hint').className = `text-sm ${has && draft.approx ? 'font-medium text-neutral-900' : 'text-neutral-500'}`;
  if (!has) return;
  pickMarker?.remove();
  pickMarker = pickMap.pin(draft.lat, draft.lng, pinShape(draft.category, 'dot', false));
}
async function useCurrentLocation(btn) {
  const d = draft;
  btn.disabled = true;
  try {
    const [lat, lng] = await locate();
    if (draft === d) { setPos(lat, lng, 17); lookupRegion(lat, lng); }
  } catch (err) { toast(err.message); }
  btn.disabled = false;
}

let searchResults = []; // { name, sub, lat, lng, region, fill: 장소명에 넣을 이름, category, approx: 번지까지 일치하지 않음 }
let lastSearch = 0;

/** 우편번호, 괄호, 층/호수는 지도 검색을 방해하므로 뺀다 */
const cleanQuery = (q) => q
  .replace(/\([^)]*\)/g, ' ').replace(/,/g, ' ').replace(/\s+/g, ' ').trim()
  .replace(/^\d{5}\s+/, '')
  .replace(/\s(지하\s?|B)?\d+(층|호)(\s.*)?$/i, '');

/** Nominatim 이용 정책: 초당 1회 이하, 자동완성 금지 → 버튼/엔터로만 검색 */
async function geocode(q) {
  const wait = lastSearch + 1100 - Date.now();
  lastSearch = Math.max(Date.now(), lastSearch + 1100);
  if (wait > 0) await new Promise((r) => setTimeout(r, wait));
  const params = new URLSearchParams({ q, format: 'jsonv2', limit: '5', addressdetails: '1', 'accept-language': 'ko' });
  const res = await fetch(`https://nominatim.openstreetmap.org/search?${params}`, { signal: AbortSignal.timeout?.(10000) }); // 신호가 약해도 끝없이 기다리지 않는다
  if (!res.ok) throw new Error(`search ${res.status}`);
  return res.json();
}
const shortRegion = (s) => s.replace(/(특별자치시|특별자치도|통합특별시|특별시|광역시|시|군)$/, '');

/** 직접 쓴 지역을 같은 이름으로 모은다. "여수시", "전남 여수시" → 여수 */
function tidyRegion(s) {
  const text = s.trim().replace(/^#/, '').replace(/\s+/g, ' ');
  const last = text.split(' ').at(-1);
  return last.length > 2 && /[시군]$/.test(last) ? shortRegion(last) || text : text;
}

/** OpenStreetMap 검색. 없으면 뒤에서부터 한 단어씩 줄여 근처라도 찾는다 (최대 3번) */
async function searchOsm(q, isCurrent) {
  const words = q.split(' ');
  const number = /^(\d+(-\d+)?)(번지)?$/.exec(words.at(-1))?.[1];
  let found = [];
  let used = words.length;
  for (let tries = 0; tries < 3 && used > 0; tries++, used--) {
    found = await geocode(words.slice(0, used).join(' '));
    if (!isCurrent()) return [];
    if (found.length) break;
  }
  const shortened = used < words.length;
  return found.map((r) => {
    const a = r.address || {};
    const approx = shortened || Boolean(number && a.house_number !== number);
    // 번지로 찾았을 때는 도로 이름이 장소명이 되지 않게 비워 둔다. 근처만 찾았으면 입력한 이름을 쓴다
    const road = number && (approx || r.category === 'highway' || r.category === 'boundary');
    return {
      name: r.name || r.display_name.split(',')[0], sub: shortAddress(r), lat: Number(r.lat), lng: Number(r.lon), approx,
      region: shortRegion(a.city || a.town || a.county || a.province || a.state || ''),
      fill: road ? '' : approx ? q : r.name || '',
    };
  });
}

/* 카카오 장소 검색: 키가 있을 때만 쓰고, 안 되면 OpenStreetMap으로 찾는다 */
const kakaoKey = () => prefs.get('kakaoKey', '') || KAKAO_KEY;
const KAKAO_CATS = { FD6: 'food', CE7: 'food', AD5: 'stay', AT4: 'travel', CT1: 'travel', MT1: 'shop', CS2: 'shop' };
let kakaoReady = null;
function loadKakao(key = kakaoKey()) {
  kakaoReady ??= new Promise((resolve, reject) => {
    const s = document.createElement('script');
    const fail = () => { clearTimeout(timer); s.remove(); kakaoReady = null; reject(new Error('kakao')); };
    const timer = setTimeout(fail, 8000);
    s.onerror = fail;
    s.onload = () => {
      if (!window.kakao?.maps?.load) { fail(); return; }
      window.kakao.maps.load(() => { clearTimeout(timer); resolve(window.kakao.maps.services); });
    };
    s.src = `https://dapi.kakao.com/v2/maps/sdk.js?appkey=${encodeURIComponent(key)}&libraries=services&autoload=false`;
    document.head.append(s);
  });
  return kakaoReady;
}
/** 콜백 방식의 카카오 검색을 Promise로. 결과 없음은 빈 배열, 오류와 무응답은 예외 */
const kakaoCall = (services, run) => new Promise((resolve, reject) => {
  const timer = setTimeout(() => reject(new Error('kakao timeout')), 8000);
  run((data, status) => {
    clearTimeout(timer);
    if (status === services.Status.OK) resolve(data);
    else if (status === services.Status.ZERO_RESULT) resolve([]);
    else reject(new Error('kakao search'));
  });
});
/** "전남 여수시 수정동" → 여수, "부산 해운대구 …" → 부산 */
function kakaoRegion(address) {
  const [first = '', second = ''] = address.split(' ');
  if (/[시군]$/.test(second)) return shortRegion(second);
  return first.startsWith('전남광주') ? '광주' : shortRegion(first);
}
const kakaoRow = (r) => ({
  name: r.place_name, sub: r.road_address_name || r.address_name, lat: Number(r.y), lng: Number(r.x), approx: false,
  region: kakaoRegion(r.address_name || r.road_address_name), fill: r.place_name, category: /낚시/.test(r.category_name) ? 'fishing' : KAKAO_CATS[r.category_group_code],
});
/** 그 자리에서 radius(m) 안에 있는 장소를 가까운 순서로. 지도 글씨로 보이는 명소는 조금 멀어도 앞에 둔다 */
async function kakaoAround(lat, lng, radius, lift = 0) { // lift(m): 글씨는 아이콘 아래에 있으므로 그만큼 위쪽도 누른 자리로 본다
  const services = await loadKakao();
  const search = new services.Places();
  const options = { location: new window.kakao.maps.LatLng(lat, lng), radius: Math.ceil(radius), size: 15, sort: services.SortBy.DISTANCE };
  const areas = await kakaoCall(services, (cb) => new services.Geocoder().coord2RegionCode(lng, lat, cb)).catch(() => []);
  // 동네 이름으로 찾으면 그 동네의 장소가 종류와 상관없이 나온다. 바다 위처럼 동네가 없는 곳은 종류로 찾는다
  const words = [...new Set([...areas.map((a) => a.region_3depth_name.split(' ').at(-1)), ...areas.map((a) => a.region_4depth_name), '관광지', '항'].filter(Boolean))];
  const lists = await Promise.allSettled([
    ...words.map((w) => kakaoCall(services, (cb) => search.keywordSearch(w, cb, options))),
    ...['AT4', 'CT1', 'AD5', 'FD6', 'CE7'].map((c) => kakaoCall(services, (cb) => search.categorySearch(c, cb, options))),
  ]);
  if (lists.every((x) => x.status === 'rejected')) throw lists[0].reason;
  const rows = [...new Map(lists.flatMap((x) => x.value || []).map((r) => [r.id, r])).values()]
    .filter((r) => !/주차장|전기차|지명|현금인출기|공중전화|화장실/.test(`${r.category_name} ${r.place_name}`));
  const famous = (r) => /관광,명소|문화시설|문화유적|항구|캠핑장|기차역|대형마트|시장|종합병원|대학교/.test(r.category_name);
  return rows.map((r) => { const row = kakaoRow(r); const gap = Math.min(metersBetween({ lat, lng }, row), metersBetween({ lat: lat + lift / 111000, lng }, row)); return { row, gap, known: famous(r), rank: famous(r) ? gap / 3 : gap }; })
    .filter((x) => x.gap <= radius).sort((a, b) => a.rank - b.rank);
}
/** near({lat,lng})가 있으면 그 10km 안의 결과를 먼저, 이름이 똑같은 곳은 어디든 맨 위에 보여 준다 */
async function searchKakao(q, near) {
  const services = await loadKakao();
  const keyword = (options) => kakaoCall(services, (cb) => new services.Places().keywordSearch(q, cb, { size: 10, ...options }));
  const lists = await Promise.all([
    near ? keyword({ location: new window.kakao.maps.LatLng(near.lat, near.lng), radius: 10000 }) : [],
    keyword({}),
  ]);
  const unique = [...new Map(lists.flat().map((r) => [r.id, r])).values()];
  const same = (r) => r.place_name.replace(/\s/g, '') === q.replace(/\s/g, '');
  const places = near ? [...unique.filter(same), ...unique.filter((r) => !same(r))] : unique;
  const rows = places.map(kakaoRow);
  // 번지로 끝나는 검색은 그 주소 자체를 맨 위에 보여 준다
  if (!rows.length || /\d(번지)?$/.test(q)) {
    const found = await kakaoCall(services, (cb) => new services.Geocoder().addressSearch(q, cb));
    rows.unshift(...found.map((r) => ({
      name: r.road_address?.building_name || r.address_name, sub: r.address_name, lat: Number(r.y), lng: Number(r.x), approx: false,
      region: kakaoRegion(r.address_name), fill: r.road_address?.building_name || '',
    })));
  }
  return rows;
}
async function findPlaces(q, isCurrent, near = null) {
  let rows = [];
  if (kakaoKey()) rows = await searchKakao(q, near).catch((err) => { console.error(err); return []; });
  if (!rows.length && isCurrent()) rows = await searchOsm(q, isCurrent);
  return rows;
}
async function searchPlace() {
  const input = $('#place-q');
  const q = cleanQuery(input.value);
  if (!q || draft.searching) return;
  const d = draft;
  const box = $('#place-results');
  d.searching = true;
  input.blur(); // 키보드를 내려 결과가 보이게
  box.innerHTML = '<p class="py-2 text-sm text-neutral-500">찾는 중…</p>';
  try {
    const rows = await findPlaces(q, () => draft === d, pickMap.zoom() >= 12 ? pickMap.center() : null); // 지도 검색처럼 보고 있는 곳 근처를 먼저
    if (draft !== d) return;
    searchResults = rows;
    box.innerHTML = rows.length
      ? `<ul class="divide-y divide-neutral-100 rounded-xl ring-1 ring-neutral-200">${rows.map(({ name, sub, approx, lat, lng }, i) => `
          <li><button type="button" data-result="${i}" class="w-full px-4 py-3 text-left active:bg-neutral-50">
            <span class="flex items-center gap-2"><span class="truncate font-medium">${esc(name)}</span>${approx || recordedAt(name, lat, lng) ? `<span class="shrink-0 text-sm text-neutral-500">${approx ? '근처' : '내 기록'}</span>` : ''}</span>
            <span class="block truncate text-sm text-neutral-500">${esc(sub)}</span></button></li>`).join('')}</ul>`
      : '<p class="py-2 text-sm text-neutral-500">결과가 없어요. 동네나 도로 이름으로 찾은 뒤 지도를 탭해 보세요.</p>';
  } catch (err) {
    console.error(err);
    if (draft === d) box.innerHTML = '<p class="py-2 text-sm text-neutral-500">검색하지 못했어요. 인터넷 연결을 확인하거나 지도를 탭해 주세요.</p>';
  } finally { d.searching = false; }
}
/** "번지, 도로, 동, 시, 우편번호, 대한민국" → 한국식 순서 */
function shortAddress(r) {
  const parts = r.display_name.split(', ');
  if (r.address?.country_code !== 'kr') return r.display_name;
  return parts.filter((p) => p !== '대한민국' && !/^\d{5}$/.test(p)).reverse().join(' ');
}
function pickResult(r, form) {
  // 새 기록이고 카테고리를 직접 고르지 않았을 때만 검색 결과에 맞춘다
  if (r.category && !draft.base && !draft.pickedCat) {
    draft.category = r.category;
    $(`[name=category][value=${r.category}]`, form).checked = true;
  }
  setPos(r.lat, r.lng, r.approx ? 16 : 17, r.approx);
  autoFill(form.elements.name, r.fill, 60);
  fillRegion(r.region);
  $('#place-results').innerHTML = '';
}
/** 수정할 때 3km 안에서 옮긴 것은 자리만 맞춘 것이므로 쓰던 지역을 둔다 */
function fillRegion(region) {
  const { base } = draft;
  const value = base?.region && metersBetween(base, draft) < 3000 ? base.region : region;
  if (value || !base) autoFill($('#view-form [name=region]'), value, 20);
}
/** 지도에서 찍은 곳의 지역. 카카오가 없거나 못 찾으면 그대로 둔다 */
async function lookupRegion(lat, lng) {
  const services = window.kakao?.maps?.services;
  const d = draft;
  if (!services) return;
  try {
    const rows = await kakaoCall(services, (cb) => new services.Geocoder().coord2RegionCode(lng, lat, cb));
    if (rows.length && draft === d && d.lat === lat && d.lng === lng) { fillRegion(kakaoRegion(rows[0].address_name)); touch(); }
  } catch (err) { console.error(err); }
}
/** 비어 있거나 지난 검색이 채운 값만 바꾼다. 직접 쓴 글은 그대로 둔다 */
function autoFill(input, value, max) {
  if (input.value.trim() && input.value !== input.dataset.auto) return;
  input.value = input.dataset.auto = value.slice(0, max);
}
function renderStatus() {
  $('#visited-fields').style.display = draft.status === 'wish' ? 'none' : '';
}
function renderRating() {
  $('#rating').innerHTML = [5, 4, 3, 2, 1].map((n) => `
    <button type="button" data-star="${n}" aria-pressed="${draft.rating === n}"
      class="h-11 whitespace-nowrap rounded-xl text-[13px] font-medium tracking-tighter ${n === draft.rating ? 'bg-neutral-900 text-white' : 'bg-neutral-100 text-neutral-600'}">${RATINGS[n]}</button>`).join('');
}
function renderDraftPhotos() {
  $('#photos').innerHTML = draft.photos.map((p, i) => `
    <div class="relative aspect-square">
      <img src="${p.url}" alt="첨부 사진 ${i + 1}" class="h-full w-full rounded-xl object-cover">
      <button type="button" data-remove="${esc(p.id)}" aria-label="사진 ${i + 1} 빼기" class="absolute right-0 top-0 flex h-9 w-9 items-center justify-center">
        <span class="rounded-full bg-black/60 p-1 text-white">${icon('close', 'h-3.5 w-3.5')}</span></button>
    </div>`).join('') + (draft.photos.length < MAX_PHOTOS ? `
    <label class="flex aspect-square cursor-pointer flex-col items-center justify-center gap-1 rounded-xl bg-neutral-100 text-xs text-neutral-500 focus-within:ring-2 focus-within:ring-neutral-900">
      ${icon('camera')}${draft.busy ? '처리 중' : '추가'}
      <input id="photo-input" type="file" accept="image/*" multiple ${draft.busy ? 'disabled' : ''} class="sr-only"></label>` : '');
  $('#btn-save').disabled = draft.busy;
}
/** 긴 변을 max로 줄인 JPEG. square면 가운데를 정사각형으로 자른다. (캔버스를 거치며 사진 속 GPS 정보도 제거) */
async function resizeImage(blob, max, square) {
  const url = URL.createObjectURL(blob);
  try {
    const img = new Image();
    img.src = url;
    await img.decode();
    const { naturalWidth: w, naturalHeight: h } = img;
    const side = Math.min(w, h);
    const [sw, sh] = square ? [side, side] : [w, h];
    const scale = Math.min(1, max / Math.max(sw, sh));
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(sw * scale));
    canvas.height = Math.max(1, Math.round(sh * scale));
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = '#fff';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(img, (w - sw) / 2, (h - sh) / 2, sw, sh, 0, 0, canvas.width, canvas.height);
    return await new Promise((res, rej) => canvas.toBlob((b) => (b ? res(b) : rej(new Error('encode'))), 'image/jpeg', 0.82));
  } finally { URL.revokeObjectURL(url); }
}
async function addPhotos(files) {
  const d = draft;
  const room = MAX_PHOTOS - d.photos.length;
  if (files.length > room) toast(`사진은 ${MAX_PHOTOS}장까지 넣을 수 있어요`);
  d.busy = d.dirty = true;
  renderDraftPhotos();
  for (const file of files.slice(0, room)) {
    try {
      const blob = await resizeImage(file, PHOTO_SIZE);
      if (draft !== d) return;
      d.photos.push({ id: uid(), blob, url: photoUrl(blob) });
    } catch { toast('열 수 없는 사진이 있어 건너뛰었어요'); }
  }
  if (draft !== d) return;
  d.busy = false;
  renderDraftPhotos();
  touch();
}
const toDataURL = (blob) => new Promise((resolve, reject) => {
  const r = new FileReader();
  r.onload = () => resolve(r.result);
  r.onerror = () => reject(r.error);
  r.readAsDataURL(blob);
});

async function saveForm(form) {
  const d = draft;
  if (d.busy) return;
  const visited = d.status === 'visited';
  const name = form.name.value.trim();
  const error =
    d.lat === null ? '지도에서 위치를 찍어 주세요.'
    : !name ? '장소명을 입력해 주세요.'
    : visited ? dayError(form.date) : '';
  $('#form-error').textContent = error;
  if (error) { // 빠진 칸이 화면 밖에 있을 수 있으니 그 자리로 데려간다
    const spot = d.lat === null ? $('#pick-map') : !name ? form.elements.name : form.date;
    spot.scrollIntoView({ block: 'center' });
    if (spot.matches('input')) spot.focus({ preventScroll: true });
    toast(error);
    return;
  }
  const same = d.base ? null : recordedAt(name, d.lat, d.lng);
  if (same) {
    const ok = await ask('이미 기록한 곳이에요', `'${same.name}' 기록이 있어요. 하나 더 만들까요?`, [
      { label: '그만두기', value: null, style: 'primary' }, { label: '하나 더 저장', value: true }]);
    if (!ok || draft !== d || d.busy) return;
  }

  const wiped = !visited && d.base && !isWish(d.base) && (visitsOf(d.base).length || d.base.rating || d.base.revisit) ? { ...d.base } : null;
  const canUndo = wiped && d.photos.map((p) => p.id).join() === wiped.photos.join(); // 사진까지 바꿨으면 예전 모습으로 온전히 돌릴 수 없다
  if (wiped) {
    const ok = await ask('가고 싶은 곳으로 바꿀까요?', `다녀온 날${visitsOf(d.base).length ? ` ${visitsOf(d.base).length}일` : ''}과 평점이 지워져요. ${canUndo ? '저장한 직후 잠깐 동안만 되돌릴 수 있어요.' : '사진도 함께 바꿔서 되돌릴 수 없어요.'}`, [
      { label: '그만두기', value: null, style: 'primary' }, { label: '지우고 바꾸기', value: true, style: 'danger' }]);
    if (!ok || draft !== d || d.busy) return;
  }

  d.busy = true;
  $('#btn-save').disabled = true;
  try {
    const now = Date.now();
    const place = {
      id: d.base?.id ?? uid(),
      name,
      category: d.category,
      status: d.status,
      region: tidyRegion(form.region.value),
      ...withVisits(visited ? [...(d.base ? visitsOf(d.base).slice(0, -1) : []), form.date.value] : []),
      rating: visited ? d.rating : 0,
      revisit: visited && form.revisit.checked,
      fav: d.base?.fav === true,
      months: d.months,
      themes: d.themes,
      when: form.when.value.trim(),
      summary: form.summary.value.trim(),
      memo: form.memo.value.trim(),
      photos: d.photos.map((p) => p.id),
      thumb: d.photos.length ? await toDataURL(await resizeImage(d.photos[0].blob, 200, true)) : '',
      lat: d.lat,
      lng: d.lng,
      createdAt: d.base?.createdAt ?? now,
      updatedAt: now,
    };
    const old = d.base?.photos ?? [];
    const target = d.course && findCourse(d.course.id);
    const day = target && Math.min(d.day, target.days.length - 1);
    const course = target && { ...target, days: target.days.map((ids, i) => (i === day ? [...ids, place.id] : ids)), updatedAt: now };
    await tx('readwrite', (store, photos, courseStore) => {
      store.put(place);
      if (course) courseStore.put(course);
      photos.delete(DRAFT_ID);
      old.filter((id) => !place.photos.includes(id)).forEach((id) => photos.delete(id));
      d.photos.filter((p) => !old.includes(p.id)).forEach((p) => photos.put({ id: p.id, blob: p.blob }));
    });
    d.dirty = false;
    protectStorage();
    await reload();
    await dropTwins();
    toast(course ? '코스에 담았어요' : '저장했어요', canUndo ? () => undoMany([wiped], now) : null);
    if (course) leaveTo(`#course-edit/${course.id}`); else if (d.base) leaveTo(`#detail/${place.id}`); else showOnMap(place, true);
  } catch (err) {
    saveError(err);
    d.busy = false;
    if (draft === d) $('#btn-save').disabled = false;
  }
}

/* ---------- 설정 / 백업 ---------- */
/** 공간이 부족해도 이 앱의 기록은 지우지 말아 달라고 브라우저에 요청한다 */
function protectStorage() { navigator.storage?.persist?.().catch(() => {}); }

const DAY = 86400000;
/** 백업하지 않은 변경이 2주 넘게 쌓였으면 알린다. 미루면 일주일 뒤에 다시. 서버에도 기록이 있으면 한 달에 한 번만 */
async function remindBackup() {
  const last = Number(prefs.get('lastBackup', 0));
  const waiting = [...places, ...courses].filter((x) => x.updatedAt > last);
  const oldest = waiting.reduce((min, x) => Math.min(min, x.updatedAt), Infinity);
  if (Date.now() - oldest < (syncOn ? 30 : 14) * DAY || Date.now() - Number(prefs.get('remindedAt', 0)) < (syncOn ? 30 : 7) * DAY) return;
  prefs.set('remindedAt', Date.now());
  const ok = await ask('백업할 때가 됐어요', `${last ? '지난 백업 뒤에 바뀐' : '아직 백업하지 않은'} 기록이 있어요. ${syncOn ? '잘못 지운 것도 다른 기기에 똑같이 맞춰지니, 백업 파일이 있어야 되돌릴 수 있어요.' : '기록은 이 기기에만 있어서, 기기를 잃어버리면 되찾을 수 없어요.'}`, [
    { label: '지금 백업하기', value: true, style: 'primary' }, { label: '나중에', value: null }]);
  if (!ok) return;
  try { await exportBackup(); } catch (err) { console.error(err); toast('백업 파일을 만들지 못했어요'); }
}

function renderSettings() {
  const visited = places.filter((p) => !isWish(p));
  const last = Number(prefs.get('lastBackup', 0));
  const changed = [...places, ...courses].some((x) => x.updatedAt > last);
  const el = $('#view-settings');
  el.innerHTML = `
    <div class="flex flex-col gap-9 px-4 pb-10 pt-5">
      <section>
        <h1 class="text-xl font-bold">설정</h1>
        <p class="mt-5 text-sm text-neutral-500">다녀온 곳</p>
        <p class="text-4xl font-bold">${visited.length}<span class="ml-1 text-lg font-medium">곳</span></p>
        <dl class="mt-4 divide-y divide-neutral-100">
          ${Object.entries(CATS).map(([k, c]) => `<div class="flex items-center justify-between py-3">
            <dt class="flex items-center gap-2"><span class="h-2 w-2 rounded-full" style="background:${c.color}"></span>${c.label}</dt>
            <dd class="font-semibold">${visited.filter((p) => p.category === k).length}</dd></div>`).join('')}
          <div class="flex items-center justify-between py-3"><dt>가고 싶은 곳</dt><dd class="font-semibold">${places.filter((p) => isWish(p) && !p.preset).length}</dd></div>
          <div class="flex items-center justify-between py-3"><dt>다녀온 코스</dt><dd class="font-semibold">${courses.filter((c) => c.status === 'done').length}</dd></div>
        </dl>
      </section>
      <section id="sync-box"></section>
      <section>
        <h2 class="text-lg font-bold">백업</h2>
        <p id="backup-note" class="mt-1 text-sm leading-relaxed text-neutral-600"></p>
        <p class="mt-2 text-sm ${places.length && changed && !syncOn ? 'font-medium text-red-600' : 'text-neutral-500'}">
          ${last ? `마지막 백업: ${esc(new Date(last).toLocaleString('ko-KR', { dateStyle: 'medium', timeStyle: 'short' }))}` : '아직 백업한 적이 없어요'}${last && changed ? ' · 이후 바뀐 기록이 있어요' : ''}</p>
        <div class="mt-4 flex flex-col gap-2">
          <button type="button" data-act="export" ${places.length ? '' : 'disabled'} class="h-12 rounded-xl bg-neutral-900 font-medium text-white disabled:opacity-40">백업 파일 내보내기</button>
          <label class="flex h-12 cursor-pointer items-center justify-center rounded-xl bg-neutral-100 font-medium focus-within:ring-2 focus-within:ring-neutral-900">백업 파일 불러오기
            <input id="import-input" type="file" accept=".json,application/json" class="sr-only"></label>
        </div>
      </section>
      <section>
        <h2 class="text-lg font-bold">카카오맵</h2>
        <p class="mt-1 text-sm leading-relaxed text-neutral-600">${window.kakao?.maps?.Map ? '켜져 있어요. 장소 검색과 배경 지도에 카카오맵을 써요.' : KAKAO_KEY ? '지금은 카카오에 연결되지 않아 기본 지도와 검색을 쓰고 있어요. 인터넷이 연결되면 저절로 카카오맵으로 바뀌어요.' : '카카오 JavaScript 키를 넣으면 식당, 카페, 숙소까지 카카오맵의 장소로 찾아요.'}</p>
        <form id="kakao-form" ${KAKAO_KEY ? 'hidden' : ''} class="mt-3 gap-2 ${KAKAO_KEY ? '' : 'flex'}">
          <input name="key" autocomplete="off" autocapitalize="off" spellcheck="false" placeholder="JavaScript 키" aria-label="카카오 JavaScript 키" value="${esc(prefs.get('kakaoKey', ''))}" class="h-11 min-w-0 flex-1 ${inputCls}">
          <button type="submit" class="h-11 shrink-0 rounded-xl bg-neutral-900 px-4 font-medium text-white disabled:opacity-40">저장</button>
        </form>
        <p id="kakao-msg" role="status" class="mt-2 text-sm text-neutral-600"></p>
      </section>
      <section>
        <h2 class="text-lg font-bold">위치 확인</h2>
        <p class="mt-1 text-sm leading-relaxed text-neutral-600">내 기록의 위치를 카카오맵에서 같은 이름으로 찾은 자리와 견줘, 많이 어긋난 곳을 바로잡아요.</p>
        <button type="button" data-act="check-pos" ${ownPlaces().length ? '' : 'disabled'} class="mt-3 h-12 w-full rounded-xl bg-neutral-100 font-medium disabled:opacity-40">어긋난 위치 찾기</button>
      </section>
      <section ${places.some((p) => p.rating === 3) ? '' : 'hidden'}>
        <h2 class="text-lg font-bold">평점 정리</h2>
        <p class="mt-1 text-sm leading-relaxed text-neutral-600">네이버 지도에서 옮겨 온 곳은 모두 '쏘쏘'로 들어와 있어요. '평점 없음'으로 바꿔 두면 직접 매긴 평점만 보여요.</p>
        <button type="button" data-act="unrate" ${places.some((p) => p.rating === 3) ? '' : 'disabled'} class="mt-3 h-12 w-full rounded-xl bg-neutral-100 font-medium disabled:opacity-40">'쏘쏘' ${places.filter((p) => p.rating === 3).length}곳을 평점 없음으로</button>
      </section>
      <section>
        <h2 class="mb-3 text-lg font-bold">지도 모양</h2>
        ${segment('tiles', Object.entries(MAP_STYLES).filter(([k]) => k !== 'kakao' || kakaoKey()), mapStyle())}
      </section>
      <section>
        <h2 class="text-lg font-bold">기본 장소</h2>
        <p class="mt-1 text-sm leading-relaxed text-neutral-600">전국 유명 축제와 관광지 가운데 아직 내 기록에 없는 ${places.filter(isNewSpot).length}곳이 지도와 목록의 '가볼 만한 곳'에 따로 모여 있어요. '가고 싶은 곳에 담기'를 누르면 내 기록으로 옮겨져요. 장소를 열어 하나씩 지울 수도 있어요. 축제 날짜는 해마다 달라서 가기 전에 확인하세요.</p>
        <button type="button" data-act="clear-spots" ${places.some((p) => p.preset) ? '' : 'disabled'} class="mt-3 h-12 w-full rounded-xl bg-neutral-100 font-medium disabled:opacity-40">기본 장소만 모두 지우기</button>
      </section>
      <section>
        <h2 class="text-lg font-bold">초기화</h2>
        <p class="mt-1 text-sm leading-relaxed text-neutral-600">내 기록과 코스, 사진을 모두 지우고 기본 장소를 처음 상태로 다시 깔아요.</p>
        <button type="button" data-act="reset" class="mt-3 h-12 w-full rounded-xl font-medium text-red-600 ring-1 ring-red-200">초기화</button>
      </section>
    </div>`;
  drawSync();
  el.onclick = async (e) => {
    if (e.target.closest('[data-act="unrate"]')) { clearMiddleRatings(); return; }
    if (e.target.closest('[data-act="clear-spots"]')) { clearSpots(); return; }
    if (e.target.closest('[data-act="reset"]')) { resetAll(); return; }
    const check = e.target.closest('[data-act="check-pos"]');
    if (check) { checkPositions(check); return; }
    const btn = e.target.closest('[data-act="export"]');
    if (!btn) return;
    btn.disabled = true;
    try { await exportBackup(); } catch (err) { console.error(err); toast('백업 파일을 만들지 못했어요'); }
    if (btn.isConnected) renderSettings();
  };
  $('#kakao-form').onsubmit = (e) => { e.preventDefault(); saveKakaoKey(e.target); };
  el.onchange = async (e) => {
    if (e.target.name === 'tiles') {
      prefs.set('tiles', e.target.value);
      await redrawMap();
    }
    if (e.target.id === 'import-input' && e.target.files[0]) {
      const file = e.target.files[0];
      e.target.value = '';
      await importBackup(file);
    }
  };
}

/* ---------- 위치 확인 ---------- */
/** 카카오맵에서 같은 지역, 같은 이름으로 찾은 자리와 700m 넘게 다른 기록을 찾아 고르게 한다 */
async function checkPositions(btn) {
  const label = btn.textContent;
  const list = ownPlaces().filter((p) => p.region);
  const off = [];
  let failed = 0;
  let done = 0;
  btn.disabled = true;
  const bare = (name, region) => plain(name).replace(/[^\p{L}\p{N}]/gu, '').replaceAll(plain(region), '').replace(/(방문자센터|매표소|안내소)$/, '');
  try { await loadKakao(); } catch { toast('카카오맵에 연결되지 않아 확인할 수 없어요'); btn.textContent = label; btn.disabled = false; return; }
  for (let i = 0; i < list.length; i += 4) {
    if (!btn.isConnected) return; // 다른 화면으로 나갔다
    btn.textContent = `확인하는 중… ${done}/${list.length}`;
    await Promise.all(list.slice(i, i + 4).map(async (p) => {
      done++;
      try {
        const name = bare(p.name, p.region);
        const r = name && (await searchKakao(`${p.region} ${p.name}`, null)).find((x) => x.region === p.region && (plain(x.name) === plain(p.name) || (name.length > 2 && bare(x.name, p.region) === name)));
        const gap = r ? metersBetween(p, r) : 0;
        if (gap > 700 && gap < 50000) off.push({ p, r, gap, on: true });
      } catch (err) { console.error(err); failed++; }
    }));
  }
  while ($('#dialog').open) await new Promise((r) => $('#dialog').addEventListener('close', r, { once: true })); // 다른 창을 보는 중이면 닫을 때까지 기다린다
  if (!btn.isConnected) return;
  btn.textContent = label;
  btn.disabled = false;
  if (failed === list.length) { toast('카카오맵에 연결되지 않아 확인할 수 없어요'); return; }
  if (!off.length) { toast(failed ? `${failed}곳은 확인하지 못했고, 나머지는 어긋난 곳이 없어요` : '어긋난 곳이 없어요'); return; }
  off.sort((a, b) => b.gap - a.gap);
  const dlg = $('#dialog');
  dlg.innerHTML = `
    <h2 id="dialog-title" class="text-lg font-semibold">위치가 어긋난 ${off.length}곳</h2>
    <p class="mt-1 text-sm leading-relaxed text-neutral-600">고른 곳을 카카오맵 자리로 옮겨요. 일부러 다른 곳에 찍었으면 눌러서 빼세요.</p>
    <ul class="mt-2 max-h-[46vh] divide-y divide-neutral-100 overflow-y-auto"></ul>
    <div class="mt-3 flex flex-col gap-2">
      <button type="button" data-fix class="h-11 rounded-xl bg-neutral-900 font-medium text-white disabled:opacity-40"></button>
      <button type="button" data-close class="h-11 rounded-xl bg-neutral-100 font-medium">취소</button>
    </div>`;
  const item = (x, i) => `<button type="button" data-n="${i}" aria-pressed="${x.on}" class="flex w-full items-center gap-3 py-2.5 text-left active:bg-neutral-50">
    <span class="flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-sm font-bold ${x.on ? 'bg-neutral-900 text-white' : 'ring-1 ring-neutral-300'}">${x.on ? '✓' : ''}</span>
    <span class="min-w-0 flex-1"><span class="block truncate font-medium">${esc(x.p.name)}</span><span class="block text-sm text-neutral-500">${kmText(x.gap)} 어긋남 · ${esc(x.r.sub)}</span></span></button>`;
  const count = () => {
    const n = off.filter((x) => x.on).length;
    $('[data-fix]', dlg).textContent = `${n}곳 바로잡기`;
    $('[data-fix]', dlg).disabled = !n;
  };
  $('ul', dlg).innerHTML = off.map((x, i) => `<li>${item(x, i)}</li>`).join('');
  count();
  dlg.oncancel = null;
  dlg.onclick = async (e) => {
    const row = e.target.closest('[data-n]');
    if (row) { const x = off[row.dataset.n]; x.on = !x.on; row.parentElement.innerHTML = item(x, row.dataset.n); count(); return; }
    if (e.target.closest('[data-close]')) { dlg.close(); return; }
    if (!e.target.closest('[data-fix]')) return;
    dlg.close();
    const now = Date.now();
    const chosen = off.filter((x) => x.on && findPlace(x.p.id));
    const before = chosen.map(({ p }) => ({ ...findPlace(p.id) }));
    const moved = chosen.map(({ r }, i) => ({ ...before[i], lat: r.lat, lng: r.lng, updatedAt: now }));
    try {
      await tx('readwrite', (store) => { moved.forEach((p) => store.put(p)); });
      await reload();
      await dropTwins();
      if (currentHash === '#settings') renderSettings();
      toast(`${moved.length}곳의 위치를 바로잡았어요`, () => undoMany(before, now));
    } catch (err) { saveError(err); }
  };
  dlg.showModal();
}

/* ---------- 기본 장소와 초기화 ---------- */
/** 이미 기록한 곳과 같은 기본 장소인지 */
function isTwin(mine, spot, byName = false) { // byName: 이름까지 비슷할 때만
  const [a, b] = [plain(mine.name), plain(spot.name)];
  if (Math.abs(mine.lat - spot.lat) > 0.1) return false; // 11km 넘게 떨어진 곳은 더 재지 않는다
  const gap = metersBetween(mine, spot);
  if (a === b) return gap < 10000; // 산이나 섬은 찍은 자리가 멀 수 있다
  if (!['travel', 'festival', 'shop', 'fishing', 'etc'].includes(mine.category)) return false; // '경복궁 카페'를 경복궁으로 보지 않는다
  if (!byName && spot.category !== 'festival' && gap < 150) return true; // 이름이 달라도 그 자리다. 축제는 장소에 가 봤어도 축제는 안 가 봤을 수 있다
  if (!(a.includes(b) || b.includes(a))) return false;
  return gap < (Math.min(a.length, b.length) / Math.max(a.length, b.length) >= 0.6 ? 3000 : 300);
}
/** 없는 기본 장소를 넣는다. 이미 기록한 곳은 건너뛴다 */
async function addSpots(only = null) { // only: 이 id들만
  const fresh = spotPlaces().filter((s) => (!only || only.has(s.id)) && !findPlace(s.id) && !places.some((p) => !p.preset && isTwin(p, s, true)));
  await tx('readwrite', (store) => { fresh.forEach((p) => store.put(p)); });
  await reload();
  return fresh.length;
}
const inCourse = (id) => courses.some((c) => c.days.flat().includes(id));
async function removeSpots(list) {
  if (!list.length) return;
  await tx('readwrite', (store) => { list.forEach((p) => store.delete(p.id)); });
  await reload();
}
/** 같은 곳을 직접 기록했으면 손대지 않은 기본 장소는 치운다. 이름이 다르면 지우지 않고 숨기기만 한다 */
const dropTwins = () => removeSpots(places.filter((s) => s.preset && !s.updatedAt && !inCourse(s.id) && places.some((p) => !p.preset && isTwin(p, s, true))));

async function clearSpots() {
  const list = places.filter((p) => p.preset && !inCourse(p.id));
  const kept = places.filter((p) => p.preset).length - list.length;
  if (!list.length) { toast('남은 기본 장소는 모두 코스에 담겨 있어요'); return; }
  const starred = list.filter((p) => p.fav).length;
  const ok = await ask(`기본 장소 ${list.length}곳을 지울까요?`, `내 기록은 그대로예요.${starred ? ` 별을 누른 ${starred}곳도 함께 지워져요.` : ''}${kept ? ` 코스에 담은 ${kept}곳은 남겨요.` : ''} 기본 장소는 초기화할 때만 다시 생겨요.`, [
    { label: '지우기', value: true, style: 'danger' }, { label: '취소', value: null }]);
  if (!ok) return;
  try {
    await removeSpots(list);
    if (filter === 'spot') setFilter(homeFilter());
    if (currentHash === '#settings') renderSettings();
    toast('기본 장소를 지웠어요', () => undoMany(list));
  } catch (err) { saveError(err); }
}

/** 두 번째 확인. 글자를 직접 적어야 버튼이 켜진다 */
function confirmReset() {
  const dlg = $('#dialog');
  dlg.innerHTML = `
    <form novalidate>
      <h2 id="dialog-title" class="text-lg font-semibold">정말 초기화할까요?</h2>
      <p class="mt-2 text-sm leading-relaxed text-neutral-600">되돌릴 수 없어요. 계속하려면 아래 칸에 <b>초기화</b>라고 적어 주세요.</p>
      <input name="word" autocomplete="off" aria-label="초기화라고 적기" placeholder="초기화" class="mt-4 h-12 ${inputCls}">
      <div class="mt-4 flex flex-col gap-2">
        <button type="submit" disabled class="h-11 rounded-xl bg-red-600 font-medium text-white disabled:opacity-30">모두 지우고 초기화</button>
        <button type="button" data-close class="h-11 rounded-xl bg-neutral-100 font-medium">취소</button>
      </div>
    </form>`;
  return new Promise((resolve) => {
    const form = $('form', dlg);
    const typed = () => form.word.value.trim() === '초기화';
    let ok = false;
    form.oninput = () => { $('[type=submit]', form).disabled = !typed(); };
    form.onsubmit = (e) => { e.preventDefault(); if (typed()) { ok = true; dlg.close(); } };
    dlg.oncancel = null;
    dlg.onclick = (e) => { if (e.target.closest('[data-close]')) dlg.close(); };
    dlg.onclose = () => { if (dlg.open) return; dlg.onclose = null; resolve(ok); }; // 앞 창이 닫힌 신호가 늦게 올 수 있다
    dlg.showModal();
  });
}
async function resetAll() {
  const mine = places.filter((p) => !p.preset).length;
  const first = await ask('모두 초기화할까요?', `내 기록 ${mine}곳과 코스 ${courses.length}개, 사진이 모두 지워지고 되돌릴 수 없어요. 기본 장소는 처음 상태로 다시 깔려요.${syncOn ? ' 이 기기만 로그아웃되고, 서버와 다른 기기의 기록은 그대로예요.' : ''}`, [
    ...(mine || courses.length ? [{ label: '백업 먼저 하기', value: 'backup', style: 'primary' }] : []),
    { label: '초기화 계속하기', value: 'go', style: 'danger' }, { label: '취소', value: null }]);
  if (first === 'backup') {
    try { await exportBackup(); } catch (err) { console.error(err); toast('백업 파일을 만들지 못했어요'); }
    if (currentHash === '#settings') renderSettings();
    return;
  }
  if (first !== 'go' || !await confirmReset()) return;
  try {
    const fresh = spotPlaces();
    if (syncOn) { await stopSync(); syncOn = false; } // 이 기기에서 지운 것이 다른 기기까지 지우지 않게
    await tx('readwrite', (store, photoStore, courseStore) => {
      store.clear(); photoStore.clear(); courseStore.clear();
      fresh.forEach((p) => store.put(p));
    });
    ['filter', 'lastBackup', 'remindedAt', 'roads'].forEach((k) => prefs.set(k, ''));
    prefs.set('spots', '1');
    roadCache = null;
    roadLines.clear();
    pickRoads.clear();
    pendingDraft = null;
    selectedId = null;
    listScroll = seasonScroll = 0;
    $('#q').value = $('#region').value = '';
    await reload();
    setFilter(homeFilter());
    fitAll();
    if (currentHash === '#settings') renderSettings();
    toast(`초기화했어요. 기본 장소 ${fresh.length}곳을 깔았어요.`);
  } catch (err) { saveError(err); }
}
async function clearMiddleRatings() {
  const list = places.filter((p) => p.rating === 3);
  const ok = await ask(`'쏘쏘' ${list.length}곳을 평점 없음으로 바꿀까요?`, '직접 쏘쏘를 준 곳도 함께 바뀌어요. 바꾼 직후 잠깐 동안만 되돌릴 수 있어요. 다른 평점은 그대로예요.', [
    { label: '바꾸기', value: true, style: 'primary' }, { label: '취소', value: null }]);
  if (!ok) return;
  try {
    const now = Date.now();
    await tx('readwrite', (store) => { list.forEach((p) => store.put({ ...p, rating: 0, updatedAt: now })); });
    await reload();
    if (currentHash === '#settings') renderSettings();
    toast(`${list.length}곳을 평점 없음으로 바꿨어요`, () => undoMany(list, now));
  } catch (err) { saveError(err); }
}
async function redrawMap() {
  await initMap();
  renderMarkers();
  if (myDot) showMe();
}
let kakaoTriedAt = 0;
/** 신호가 약한 곳에서 기본 지도로 열렸으면, 인터넷이 돌아왔을 때 조용히 카카오맵으로 바꾼다 */
async function retryKakao() {
  if (!map || map.kind === 'kakao' || mapStyle() !== 'kakao' || document.hidden || !navigator.onLine || Date.now() - kakaoTriedAt < 30000) return;
  kakaoTriedAt = Date.now();
  try { await loadKakao(); } catch { return; } // 아직 안 되면 다음에 다시 한다
  if (map.kind === 'kakao' || mapStyle() !== 'kakao' || found) return; // 찾아 놓은 곳을 보는 중이면 그대로 둔다
  await redrawMap();
  if (currentHash === '#settings') renderSettings();
}
/** 실제로 검색이 되는 키만 저장한다 */
async function saveKakaoKey(form) {
  const key = form.key.value.trim();
  const msg = $('#kakao-msg');
  const btn = $('button', form);
  if (!key) { prefs.set('kakaoKey', ''); renderSettings(); await redrawMap(); toast('카카오 검색을 껐어요'); return; }
  if (!/^[0-9a-f]{32}$/i.test(key)) { msg.textContent = '키는 영문과 숫자 32자예요. 다시 복사해 주세요.'; return; }
  if (window.kakao?.maps && key !== kakaoKey()) { prefs.set('kakaoKey', key); location.reload(); return; } // 카카오 지도는 한 화면에서 키를 바꿀 수 없다
  btn.disabled = true;
  msg.textContent = '확인하는 중…';
  try {
    const services = await loadKakao(key);
    await kakaoCall(services, (cb) => new services.Places().keywordSearch('서울시청', cb));
    prefs.set('kakaoKey', key);
    if (form.isConnected) renderSettings();
    await redrawMap();
    toast('카카오맵을 켰어요');
  } catch (err) {
    console.error(err);
    msg.textContent = `연결하지 못했어요. JavaScript 키가 맞는지, 카카오맵 사용 설정이 ON인지, 도메인에 ${location.origin} 을 등록했는지 확인해 주세요.`;
    btn.disabled = false;
  }
}

async function exportBackup() {
  const startedAt = Date.now();
  let lost = 0;
  // 사진이 많아도 거대한 문자열 하나를 만들지 않도록 조각으로 이어 붙인다
  const parts = [`{"app":"${BACKUP_APP}","version":1,"spots":1,"exportedAt":"${new Date().toISOString()}","places":[`];
  for (const [i, p] of places.entries()) {
    const photos = [];
    const stored = await loadPhotos(p.photos);
    lost += p.photos.length - stored.length;
    for (const ph of stored) { // 읽지 못하는 사진이 있어도 나머지는 백업한다
      try { photos.push(await toDataURL(ph.blob)); } catch (err) { console.error(err); lost++; }
    }
    parts.push(new Blob([(i ? ',' : '') + JSON.stringify({ ...p, photos })]));
  }
  parts.push(`],"courses":${JSON.stringify(courses)}}`);
  const file = new File(parts, `발자국-백업-${today()}.json`, { type: 'application/json' });

  // 아이폰 홈 화면 앱은 다운로드가 불편해서 공유 시트(파일에 저장)를 먼저 시도
  let shared = false;
  if (navigator.standalone && navigator.canShare?.({ files: [file] })) {
    try { await navigator.share({ files: [file] }); shared = true; } catch (err) { if (err.name === 'AbortError') return; }
  }
  if (!shared) {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(file);
    a.download = file.name;
    document.body.append(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 60000);
  }
  prefs.set('lastBackup', startedAt);
  toast(lost ? `백업 파일을 만들었어요. 읽지 못한 사진 ${lost}장은 빠졌어요.` : '백업 파일을 만들었어요');
}

/** 백업 속 장소를 검사해 안전한 형태로. 잘못된 항목은 null */
function cleanPlace(r) {
  if (!r || typeof r !== 'object') return null;
  const str = (v, n) => (typeof v === 'string' ? v.slice(0, n) : '');
  const name = str(r.name, 60).trim();
  const okPos = Number.isFinite(r.lat) && Number.isFinite(r.lng) && Math.abs(r.lat) <= 90 && Math.abs(r.lng) <= 180;
  if (!name || !okPos || !Object.hasOwn(CATS, newCat(r.category))) return null;
  const wish = r.status === 'wish';
  const time = (v) => (Number.isFinite(v) ? v : Date.now());
  const isDay = (v) => typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v);
  const category = newCat(r.category);
  const place = {
    id: /^[a-z0-9_-]{1,40}$/i.test(r.id) ? r.id : uid(),
    name,
    category,
    status: wish ? 'wish' : 'visited',
    region: tidyRegion(str(r.region, 20)),
    preset: wish && r.preset === true,
    ...withVisits(wish ? [] : [...(Array.isArray(r.visits) ? r.visits.slice(0, 500) : []), r.date].filter(isDay)),
    rating: wish ? 0 : Math.min(5, Math.max(0, Math.round(r.rating) || 0)),
    revisit: !wish && r.revisit === true,
    ...cleanSeason(r),
    summary: str(r.summary, 100),
    memo: str(r.memo, 5000),
    photos: [],
    thumb: IMAGE_DATA.test(r.thumb) ? r.thumb : '',
    lat: r.lat,
    lng: r.lng,
    createdAt: time(r.createdAt),
    updatedAt: time(r.updatedAt),
  };
  place.category = sortImported(place);
  return place;
}
function dataURLToBlob(url) {
  const [head, body] = url.split(',');
  const bin = atob(body);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return new Blob([bytes], { type: head.slice(5, head.indexOf(';')) });
}
/** 번호가 다른 같은 장소 둘을 하나로. 지금 기록을 바탕으로 날짜는 더하고 빈 칸만 채운다 */
function joinPlace(mine, other) {
  const visited = !isWish(mine) || !isWish(other);
  return {
    ...mine,
    ...(!mine.photos.length && { photos: other.photos, thumb: other.thumb }),
    status: visited ? 'visited' : 'wish',
    ...withVisits([...visitsOf(mine), ...visitsOf(other)]),
    rating: mine.rating || other.rating,
    revisit: Boolean(mine.revisit || other.revisit),
    fav: Boolean(mine.fav || other.fav),
    ...(!seasonText(mine) && { months: other.months, themes: other.themes }),
    when: mine.when || other.when,
    summary: mine.summary || other.summary,
    memo: mine.memo || other.memo,
    updatedAt: Date.now(),
  };
}
async function importBackup(file) {
  let incoming;
  let rawCourses;
  let hasSpots;
  let skipped = 0;
  const ids = new Map(); // 백업 속 번호 → 실제로 쓸 번호
  try {
    const data = JSON.parse(await file.text());
    if (data.app !== BACKUP_APP || !Array.isArray(data.places)) throw new Error('format');
    incoming = new Map();
    hasSpots = Boolean(data.spots); // 기본 장소가 생기기 전의 백업에는 없다
    rawCourses = Array.isArray(data.courses) ? data.courses : []; // 코스 기능 이전의 백업에는 없다
    for (const raw of data.places) {
      const place = cleanPlace(raw);
      if (!place) { skipped++; continue; }
      const photos = (Array.isArray(raw.photos) ? raw.photos : [])
        .filter((u) => typeof u === 'string' && IMAGE_DATA.test(u)).slice(0, MAX_PHOTOS)
        .map((u) => ({ id: uid(), blob: dataURLToBlob(u) }));
      place.photos = photos.map((p) => p.id);
      incoming.set(place.id, { place, photos });
      ids.set(raw.id, place.id);
    }
  } catch (err) {
    console.error(err);
    toast('이 앱의 백업 파일이 아니거나 파일이 손상됐어요');
    return;
  }
  if (!incoming.size) { toast('불러올 기록이 없어요'); return; }

  const mine = places.filter((p) => !p.preset).length;
  const found = [...incoming.values()].filter(({ place }) => !place.preset).length;
  const spotIds = new Set(places.map((p) => p.id).filter((id) => id.startsWith('spot')));
  let mode = 'replace'; // 새 휴대폰처럼 내 것이 없으면 백업 그대로 되살린다. 지웠던 기본 장소도 지운 채로
  if (mine || courses.length || places.some((p) => p.updatedAt)) {
    mode = await ask(`백업에서 내 기록 ${found}곳을 찾았어요`,
      `합치기는 지금 기록에 더하고, 같은 기록은 최근에 수정한 쪽을 남겨요. 전체 교체는 지금 있는 ${mine}곳과 코스를 모두 지우고 되돌릴 수 없어요.${syncOn ? ' 맞추고 있는 다른 기기의 기록도 똑같이 바뀌어요.' : ''}`, [
        { label: '합치기', value: 'merge', style: 'primary' },
        { label: '전체 교체', value: 'replace', style: 'danger' },
        { label: '취소', value: null }]);
    if (!mode) return;
    if (mode === 'replace') {
      const sure = await ask('정말 전체 교체할까요?', `지금 있는 ${mine}곳과 코스 ${courses.length}개, 사진이 지워지고 백업 속 ${found}곳으로 바뀌어요. 되돌릴 수 없어요.${syncOn ? ' 맞추고 있는 다른 기기에서도 똑같이 지워져요.' : ''}`, [
        { label: '그만두기', value: null, style: 'primary' }, { label: '모두 지우고 교체', value: true, style: 'danger' }]);
      if (!sure) return;
    }
  }
  try {
    let count = 0;
    if (mode === 'merge') { // 지운 기본 장소가 백업 때문에 되살아나지 않게 한다. 코스에 담긴 것은 남긴다
      const used = new Set(rawCourses.flatMap((c) => (Array.isArray(c?.days) ? c.days.flat() : [])));
      for (const [id, { place }] of incoming) if (place.preset && !place.updatedAt && !used.has(id)) incoming.delete(id);
    }
    const joined = [];
    if (mode === 'merge') { // 번호가 달라도 이름과 지역이 같으면 같은 장소다
      for (const [id, { place, photos }] of [...incoming]) {
        if (place.preset || findPlace(id)) continue;
        const same = places.find((p) => {
          const gap = !p.preset && plain(p.name) === plain(place.name) ? metersBetween(p, place) : Infinity;
          return gap < 2000 || (gap < 30000 && p.region && p.region === place.region);
        });
        if (!same || incoming.has(same.id)) continue;
        incoming.delete(id);
        for (const [raw, to] of ids) if (to === id) ids.set(raw, same.id);
        if (same.createdAt !== place.createdAt) {
          const next = joinPlace(same, place);
          const text = (p) => JSON.stringify({ ...p, visits: visitsOf(p), updatedAt: 0 });
          if (text(next) !== text(same)) joined.push({ next, photos: same.photos.length ? [] : photos }); // 더할 것이 있을 때만
        }
        else if (same.updatedAt < place.updatedAt) incoming.set(same.id, { place: { ...place, id: same.id }, photos });
      }
    }
    rawCourses = rawCourses.map((c) => (Array.isArray(c?.days) ? { ...c, days: c.days.map((d) => (Array.isArray(d) ? d.map((id) => ids.get(id) ?? id) : d)) } : c));
    const knows = (id) => incoming.has(id) || (mode === 'merge' && Boolean(findPlace(id)));
    const newCourses = rawCourses.map((r) => cleanCourse(r, knows)).filter(Boolean)
      .filter((c) => mode === 'replace' || !(findCourse(c.id)?.updatedAt >= c.updatedAt));
    const kept = await loadPhotos([SYNC_ID]); // 어디까지 맞췄는지는 남겨야 바뀐 것을 다른 기기에 알릴 수 있다
    await tx('readwrite', (store, photoStore, courseStore) => {
      if (mode === 'replace') { store.clear(); photoStore.clear(); courseStore.clear(); kept.forEach((r) => photoStore.put(r)); }
      newCourses.forEach((c) => courseStore.put(c));
      joined.forEach(({ next, photos }) => { store.put(next); photos.forEach((p) => photoStore.put(p)); count++; });
      for (const { place, photos } of incoming.values()) {
        const mine = mode === 'merge' ? findPlace(place.id) : null;
        if (mine && mine.updatedAt >= place.updatedAt) continue;
        mine?.photos.forEach((id) => photoStore.delete(id));
        store.put(place);
        photos.forEach((p) => photoStore.put(p));
        if (!place.preset) count++;
      }
    });
    protectStorage();
    await reload();
    if (mode === 'replace' && !hasSpots) await addSpots(spotIds);
    await dropTwins();
    setFilter(homeFilter()); // 불러온 기록이 바로 보이게
    fitAll();
    if (location.hash === '#settings') renderSettings();
    toast(!count && !newCourses.length ? '이미 모두 들어 있어요. 새로 더할 기록이 없어요.' : `${[count && `${count}곳`, newCourses.length && `코스 ${newCourses.length}개`].filter(Boolean).join(', ')} 불러왔어요${skipped ? ` (잘못된 항목 ${skipped}개 제외)` : ''}`);
  } catch (err) { saveError(err); }
}

/* ---------- 화면 이동 (주소의 # 사용 → 휴대폰 뒤로 가기 지원) ---------- */
let currentHash = '';
let depth = 0;
let trail = []; // 지나온 화면. 바로 앞 화면이 무엇인지 알기 위해
let replacing = false;
let courseScroll = { hash: '', top: 0 }; // 코스에서 장소를 보고 돌아왔을 때 이어 볼 자리
let shownHash = '';
let restoring = false;
let renderToken = 0;

/** 지금 화면을 뒤로 가기에 남기지 않고 옮겨 간다 */
function replaceHash(hash) {
  if (location.hash === hash) return;
  replacing = true;
  location.replace(hash);
}
/** 할 일을 마친 입력 화면에서 hash로. 바로 앞 화면이 그곳이면 뒤로 가서 같은 화면이 두 번 쌓이지 않게 한다 */
function leaveTo(hash) {
  if (trail.at(-2) === hash) history.back(); else replaceHash(hash);
}
function goBack() {
  if (depth > 1) history.back(); else location.hash = '#map';
}
async function render() {
  const token = ++renderToken;
  const isCurrent = () => token === renderToken;
  const [name, id, extra] = (currentHash.slice(1) || 'map').split('/');
  closeForm();
  closeCourse();
  viewUrls.forEach((u) => URL.revokeObjectURL(u));
  viewUrls = [];

  const view = { map: 'map', list: 'list', season: 'season', add: 'form', edit: 'form', visit: 'form', detail: 'detail', settings: 'settings',
    courses: 'course', course: 'course', 'course-edit': 'course' }[name] || 'map';
  if (!$('#view-course').hidden) courseScroll = { hash: shownHash, top: $('#view-course').scrollTop };
  const detailTop = shownHash === currentHash ? $('#view-detail').scrollTop : 0; // 다른 기기의 기록을 받아 다시 그릴 때는 보던 자리에 둔다
  shownHash = currentHash;
  if (!$('#view-list').hidden) listScroll = $('#view-list').scrollTop;
  if (!$('#view-season').hidden) seasonScroll = $('#view-season').scrollTop;
  for (const v of ['list', 'season', 'form', 'detail', 'course', 'settings']) $(`#view-${v}`).hidden = v !== view;
  $('#view-map').inert = view !== 'map';
  renderTabs(view === 'form' ? (name === 'add' ? 'add' : '') : view === 'course' ? 'courses' : view);
  if (view === 'list') { renderList(); $('#view-list').scrollTop = listScroll; if ($('#sort').value === 'near') findMe(); }
  if (view === 'season') { renderSeason(); $('#view-season').scrollTop = seasonScroll; findMe(); }
  if (view === 'settings') renderSettings();
  try {
    if (view === 'course') {
      const el = $('#view-course');
      el.oninput = null;
      if (name === 'courses') renderCourses(); else if (name === 'course') renderCourse(id); else renderCourseEdit(id);
      el.scrollTop = courseScroll.hash === currentHash ? courseScroll.top : 0;
    }
    if (view === 'detail') { $('#view-detail').innerHTML = ''; await renderDetail(id, isCurrent); if (isCurrent()) $('#view-detail').scrollTop = detailTop; }
    if (view === 'form') {
      if (name === 'add') await renderForm(null, false, isCurrent, findCourse(id), Number(extra) || 0);
      else await renderForm(id, name === 'visit', isCurrent);
    }
  } catch (err) { console.error(err); toast('기록을 열지 못했어요'); }
}
async function onHashChange() {
  if (restoring) { restoring = false; return; }
  const next = location.hash || '#map';
  if (draft?.dirty && next !== currentHash) {
    restoring = true;
    replacing = false;
    trail = [currentHash]; // 되돌리며 앞 화면이 달라질 수 있다
    location.hash = currentHash;
    const leave = await ask('저장하지 않고 나갈까요?', '입력한 내용이 사라져요.', [
      { label: '계속 작성', value: null, style: 'primary' }, { label: '나가기', value: true }]);
    if (leave && draft) { draft.dirty = false; location.hash = next; }
    return;
  }
  currentHash = next;
  if (replacing) trail[Math.max(0, trail.length - 1)] = next;
  else if (trail.at(-2) === next) trail.pop(); else trail.push(next);
  replacing = false;
  depth++;
  render();
}

/** PC 마우스 휠로 칩과 오늘 카드를 옆으로 넘긴다. 카드는 한 번에 한 장씩 */
let wheeledAt = 0;
function wheelSideways(e) {
  const strip = e.target.closest?.('[data-chips], [data-today]');
  if (!strip || e.ctrlKey || Math.abs(e.deltaY) <= Math.abs(e.deltaX) || strip.scrollWidth <= strip.clientWidth) return;
  e.preventDefault();
  if (strip.matches('[data-chips]')) { strip.scrollLeft += e.deltaMode ? e.deltaY * 40 : e.deltaY; return; }
  if (Date.now() - wheeledAt < 200) return;
  wheeledAt = Date.now();
  const [a, b] = strip.children;
  strip.scrollLeft += Math.sign(e.deltaY) * (b.offsetLeft - a.offsetLeft);
}

/* ---------- 시작 ---------- */
const KEPT_FILTERS = ['today', 'spot', 'fav'];
async function start() {
  $('#btn-locate').innerHTML = icon('locate');
  renderChips();
  renderTabs('map');
  // 휴대폰에 남은 예전 index.html과 섞여도 시작되게 한다
  for (const [ready, file] of [[typeof createMap === 'function', 'maps.js'], [typeof renderSeason === 'function', 'seasons.js'], [typeof spotPlaces === 'function', 'spots.js'], [typeof initSync === 'function', 'sync.js']]) {
    if (ready) continue;
    await new Promise((resolve, reject) => {
      const s = document.createElement('script');
      s.onload = resolve;
      s.onerror = () => reject(new Error(file));
      s.src = file;
      document.head.append(s);
    });
  }
  if (!$('#view-season')) $('#view-settings').insertAdjacentHTML('beforebegin', '<section id="view-season" hidden class="safe-top absolute inset-0 overflow-y-auto bg-white"></section>');
  await initMap();
  initMapSearch();
  document.addEventListener('click', (e) => {
    const chip = e.target.closest('[data-filter]');
    if (!chip) return;
    if (chip.dataset.filter === 'today') { todayScroll = 0; select(null); findMe(); }
    setFilter(chip.dataset.filter);
    prefs.set('filter', KEPT_FILTERS.includes(filter) ? filter : ''); // 내 기록이나 주요 장소만 보던 것은 다음에 열 때도 이어진다
    if (filter === 'fav' && !places.some((p) => p.fav)) toast('목록에서 별을 누르면 주요 장소가 돼요');
  });
  document.addEventListener('wheel', wheelSideways, { passive: false });
  $('#list').onclick = (e) => { const star = e.target.closest('[data-fav]'); if (star) toggleFav(star);
    const go = e.target.closest('[data-go]')?.dataset.go;
    if (go) { $('#region').value = ''; setFilter(go); }
  };
  $('#q').oninput = refreshList;
  $('#sort').onchange = async (e) => {
    if (e.target.value === 'near' && !myPos && !await askMe()) e.target.value = 'date';
    refreshList();
  };
  $('#region').onchange = refreshList;
  $('#btn-locate').onclick = async () => {
    try {
      const pos = await locate();
      showMe(pos);

      setMyPos(pos);
      map.view(...pos, 15);
    } catch (err) { toast(err.message.replace(' 지도를 탭해 주세요.', ' 잠시 뒤 다시 눌러 주세요.')); }
  };

  try {
    db = await openDB();
    await reload();
    const moved = places.map((p) => ({ ...p, category: sortImported(p), region: tidyRegion(p.region), ...(hasOldSeason(p) && cleanSeason(p)) }))
      .filter((p, i) => hasOldSeason(places[i]) || p.category !== places[i].category || p.region !== places[i].region);
    if (moved.length) {
      await tx('readwrite', (store) => { moved.forEach((p) => store.put(p)); });
      await reload();
    }
    if (!prefs.get('spots', '')) { // 처음 한 번만. 지운 기본 장소는 초기화할 때까지 다시 넣지 않는다
      const added = await addSpots();
      prefs.set('spots', '1');
      toast(`전국 유명 축제와 관광지 ${added}곳을 '가볼 만한 곳'에 넣었어요`);
    }
    await dropTwins();
    const kept = prefs.get('filter', '');
    filter = KEPT_FILTERS.includes(kept) ? kept : homeFilter();
    if (!places.some(matches)) filter = homeFilter();
    renderChips();
    renderMarkers();
    if (filter === 'today') findMe();
    fitAll();
  } catch (err) {
    console.error(err);
    renderTabs('map');
    await ask('저장소를 열 수 없어요', '시크릿 모드에서는 기록을 저장할 수 없을 수 있어요. 일반 창에서 다시 열어 주세요.', [{ label: '확인', value: true, style: 'primary' }]);
    return;
  }
  addEventListener('hashchange', onHashChange);
  addEventListener('visibilitychange', () => { if (document.hidden) keepDraft(); else { checkDay(); retryKakao(); } });
  addEventListener('online', () => retryKakao());
  setInterval(retryKakao, 60000);
  currentHash = location.hash || '#map';
  trail = [currentHash];
  [pendingDraft = null] = await loadPhotos([DRAFT_ID]).catch(() => []);
  syncOn = Boolean(await syncRecord().catch(() => null)); // 설정과 백업 알림의 글이 처음부터 맞게 나오게
  render();
  if (places.length) protectStorage();
  if (pendingDraft) offerDraft(); else if (currentHash === '#map') remindBackup();
  initSync().catch(console.error);
  if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(console.error);
}
start().catch(async (err) => {
  console.error(err);
  await ask('앱을 여는 중에 문제가 생겼어요', `기록은 이 기기에 그대로 있어요. 다시 열어도 같으면 이 화면을 캡처해 주세요. (${err?.message || err})`, [{ label: '다시 열기', value: true, style: 'primary' }]);
  location.reload();
});
