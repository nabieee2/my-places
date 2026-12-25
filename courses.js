'use strict';
/* 여행 코스. app.js보다 먼저 불러오며, 공용 함수($, esc, tx, findPlace 등)는 app.js에 있다.
   코스: { id, name, status: 'plan' | 'done', start, memo, days: [[장소 id, ...], ...], createdAt, updatedAt } */

let courses = [];
let courseMap = null;
let courseLayer = []; // 코스 지도에 그린 선과 핀

const findCourse = (id) => courses.find((c) => c.id === id);
const courseName = (c) => c.name || '이름 없는 코스';
const courseStops = (c) => c.days.flat().map(findPlace).filter(Boolean);
const courseIsEmpty = (c) => !c.name && !c.memo && !c.start && !c.days.flat().length;

function closeCourse() {
  clearTimeout(roadTimer);
  shownCourse = null;
  courseMap?.remove();
  courseMap = null;
  courseLayer = [];
}

/** 편집 화면은 저장 버튼 없이 바뀔 때마다 바로 저장한다 */
async function saveCourse(c) {
  c.updatedAt = Date.now();
  try { await tx('readwrite', (_, __, store) => store.put(c)); } catch (err) { saveError(err); }
}

/* ---------- 날짜 / 거리 ---------- */
function dayDate(c, index) {
  if (!c.start) return '';
  const [y, m, d] = c.start.split('-').map(Number);
  return new Date(y, m - 1, d + index).toLocaleDateString('ko-KR', { month: 'long', day: 'numeric', weekday: 'short' });
}
function kmText(meters) {
  return meters < 1000 ? `${Math.round(meters / 10) * 10}m` : `${(meters / 1000).toFixed(meters < 10000 ? 1 : 0)}km`;
}
const distance = (a, b) => metersBetween(a, b);
function courseMeta(c) {
  const stops = courseStops(c);
  const total = routeLength(stops);
  return [
    c.start ? prettyDate(c.start) : '',
    c.days.length > 1 ? `${c.days.length}일` : '',
    `${stops.length}곳`,
    driveSum(stops) || (total ? `직선거리 ${kmText(total)}` : ''),
  ].filter(Boolean).join(' · ');
}

/* ---------- 차로 가는 길 ----------
   OpenStreetMap 도로로 계산하는 무료 공개 서버(OSRM). 장소 이름은 보내지 않고 좌표만 보낸다.
   구간 { m: 거리, s: 초, ferry: 배를 타는지, far: 찻길이 닿지 않는 거리, none: 길이 없음 }은 기기에 저장해 다시 묻지 않는다 */
const ROAD_SERVERS = ['https://routing.openstreetmap.de/routed-car', 'https://router.project-osrm.org'];
const ROAD_LIMIT = 800;
const roadLines = new Map(); // 지도에 그릴 길. 앱을 켜 둔 동안만 기억한다
const roadFailed = new Set();
let roadCache = null;
let roadTimer;
let shownCourse = null; // 지금 화면에 열린 코스

const coord = (p) => `${p.lng.toFixed(5)},${p.lat.toFixed(5)}`;
const routeKey = (stops) => stops.map(coord).join(';');
function roads() {
  if (!roadCache) {
    try { roadCache = new Map(JSON.parse(prefs.get('roads', '[]'))); } catch { roadCache = new Map(); }
  }
  return roadCache;
}
const roadOf = (a, b) => roads().get(routeKey([a, b]));
function timeText(seconds) {
  const min = Math.max(1, Math.round(seconds / 60));
  return min < 60 ? `${min}분` : `${Math.floor(min / 60)}시간${min % 60 ? ` ${min % 60}분` : ''}`;
}
/** 길이 없으면 null, 서버가 안 되면 예외 */
async function askRoad(kind, stops, query) {
  let last;
  for (const server of ROAD_SERVERS) {
    try {
      const res = await fetch(`${server}/${kind}/v1/driving/${routeKey(stops)}?${query}`, { signal: AbortSignal.timeout?.(10000) });
      const data = await res.json();
      if (data.code === 'Ok') return data;
      if (data.code === 'NoRoute') return null;
      throw new Error(`road ${data.code}`);
    } catch (err) { last = err; }
  }
  throw last;
}
/** 순서대로 들르는 길을 찾아 구간과 선을 기억한다 */
async function loadRoads(stops) {
  let line = [];
  for (let from = 0; from < stops.length - 1; from += 49) line = line.concat(await loadRoadPart(stops.slice(from, from + 50)));
  roadLines.set(routeKey(stops), line);
  prefs.set('roads', JSON.stringify([...roads()].slice(-ROAD_LIMIT)));
}
async function loadRoadPart(stops) {
  const known = stops.slice(1).every((p, i) => roadOf(stops[i], p));
  const data = await askRoad('route', stops, `overview=simplified&geometries=geojson${known ? '' : '&steps=true'}`); // steps: 배를 타는지 알기 위해
  if (!data) {
    if (stops.length === 2) { roads().set(routeKey(stops), { none: true }); return stops; }
    let line = []; // 이어지지 않는 구간이 섞여 있으면 하나씩 찾는다
    for (let i = 1; i < stops.length; i++) line = line.concat(await loadRoadPart([stops[i - 1], stops[i]]));
    return line;
  }
  const route = data.routes[0];
  if (!known) {
    route.legs.forEach((leg, i) => {
      const far = [i, i + 1].map((x) => data.waypoints[x].distance).filter((m) => m >= 500).reduce((sum, m) => sum + m, 0);
      roads().set(routeKey([stops[i], stops[i + 1]]), {
        m: Math.round(leg.distance), s: Math.round(leg.duration), far: Math.round(far), ferry: leg.steps.some((x) => x.mode === 'ferry'),
      });
    });
  }
  return route.geometry.coordinates.map(([lng, lat]) => ({ lat, lng }));
}
/** 모든 구간을 알 때만 합계를 보여 준다 */
function sumLegs(legs) {
  if (!legs.length || !legs.every(Boolean)) return '';
  const drive = legs.filter((x) => !x.none);
  const m = drive.reduce((sum, x) => sum + x.m, 0);
  return m ? `차로 ${kmText(m)} · ${timeText(drive.reduce((sum, x) => sum + x.s, 0))}` : '';
}
const legsOf = (stops) => stops.slice(1).map((p, i) => roadOf(stops[i], p));
const driveSum = (stops) => sumLegs(legsOf(stops));
function legText(a, b, failed) {
  if (distance(a, b) < 50) return '바로 옆';
  const leg = roadOf(a, b);
  const straight = `직선 ${kmText(distance(a, b))}`;
  if (!leg) return failed ? straight : '찻길 찾는 중…';
  if (leg.none) return `찻길로 이어지지 않아요 · ${straight}`;
  return [`차로 ${kmText(leg.m)}`, `${leg.ferry ? '배 포함 ' : ''}${timeText(leg.s)}`, leg.far ? `걷거나 배로 ${kmText(leg.far)} 더` : ''].filter(Boolean).join(' · ');
}
/** 화면의 거리 글자를 채운다. data-leg는 도착하는 장소의 순번 */
function showRoads(c) {
  const el = $('#view-course');
  const stops = courseStops(c);
  const failed = roadFailed.has(routeKey(stops));
  $$('[data-leg]', el).forEach((x) => { const i = Number(x.dataset.leg); x.textContent = legText(stops[i - 1], stops[i], failed); });
  const legs = [null, ...legsOf(stops)];
  let n = 0;
  c.days.forEach((ids, day) => {
    const start = n;
    n += ids.map(findPlace).filter(Boolean).length;
    const box = $(`[data-sum="${day}"]`, el);
    if (box) box.textContent = sumLegs(legs.slice(Math.max(1, start), n));
  });
  const meta = $('#course-meta');
  if (meta) meta.textContent = courseMeta(c);
}
/** 거리를 채우고, 모르는 길은 찾아서 다시 채운다. 편집 중에는 잠깐 기다렸다 한 번만 묻는다 */
function updateRoads(c, delay = 0) {
  clearTimeout(roadTimer);
  const stops = courseStops(c);
  const key = routeKey(stops);
  roadFailed.delete(key);
  showRoads(c);
  if (stops.length < 2 || roadLines.has(key)) return;
  roadTimer = setTimeout(async () => {
    try { await loadRoads(stops); } catch (err) { console.error(err); roadFailed.add(key); }
    if (shownCourse !== c || routeKey(courseStops(c)) !== key) return;
    showRoads(c);
    if (roadLines.has(key)) drawCourse(c);
  }, delay);
}
/** 목록에서 아직 거리를 모르는 코스를 하나씩 채운다 */
async function fillCourseList(list) {
  for (const c of list) {
    const stops = courseStops(c);
    if (stops.length < 2 || legsOf(stops).every(Boolean)) continue;
    try { await loadRoads(stops); } catch (err) { console.error(err); return; }
    if (currentHash !== '#courses') return;
    const box = $(`[data-meta="${c.id}"]`);
    if (box) box.textContent = courseMeta(c);
    await new Promise((r) => setTimeout(r, 1000)); // 무료 서버라 천천히 묻는다
    if (currentHash !== '#courses') return;
  }
}

/* ---------- 코스 목록 ---------- */
async function renderCourses() {
  // 만들기만 하고 아무것도 안 적은 코스는 치운다
  const empty = courses.filter(courseIsEmpty);
  if (empty.length) {
    courses = courses.filter((c) => !courseIsEmpty(c));
    tx('readwrite', (_, __, store) => empty.forEach((c) => store.delete(c.id))).catch(console.error);
  }
  const sorted = [...courses].sort((a, b) => (b.start || '').localeCompare(a.start || '') || b.createdAt - a.createdAt);
  const group = (title, status) => {
    const rows = sorted.filter((c) => c.status === status);
    if (status === 'plan') rows.sort((a, b) => (a.start || '9').localeCompare(b.start || '9')); // 곧 떠날 코스가 위로, 날짜 없는 것은 뒤로
    return rows.length ? `
      <section><h2 class="text-sm font-medium text-neutral-500">${title}</h2>
        <ul class="divide-y divide-neutral-100">${rows.map((c) => `
          <li><a href="#course/${esc(c.id)}" class="block py-4 active:bg-neutral-50">
            <span class="block truncate font-semibold">${esc(courseName(c))}</span>
            <span data-meta="${esc(c.id)}" class="mt-0.5 block text-sm text-neutral-500">${courseMeta(c)}</span>
            <span class="mt-0.5 block truncate text-sm text-neutral-600">${courseStops(c).map((p) => esc(p.name)).join(' → ')}</span>
          </a></li>`).join('')}</ul></section>` : '';
  };
  const el = $('#view-course');
  el.innerHTML = `
    <div class="flex flex-col gap-7 px-4 pb-10 pt-5">
      <header class="flex items-center justify-between">
        <h1 class="text-xl font-bold">여행 코스</h1>
        <button type="button" data-act="new" class="h-11 rounded-xl bg-neutral-900 px-4 font-medium text-white">새 코스</button>
      </header>
      ${courses.length ? group('계획 중', 'plan') + group('다녀온 코스', 'done')
        : '<p class="py-12 text-center leading-relaxed text-neutral-500">다녀온 길을 순서대로 남기거나<br>가고 싶은 곳으로 코스를 짜 보세요</p>'}
    </div>`;
  el.onclick = async (e) => {
    if (!e.target.closest('[data-act="new"]')) return;
    const now = Date.now();
    const c = { id: uid(), name: '', status: 'plan', start: '', memo: '', days: [[]], createdAt: now, updatedAt: now };
    courses.push(c);
    await saveCourse(c);
    location.hash = `#course-edit/${c.id}`;
  };
  fillCourseList(sorted);
}

/* ---------- 코스 지도 ---------- */
function drawCourse(c) {
  shownCourse = c;
  if (!courseMap) {
    const at = map.center();
    courseMap = createMap('course-map', at.lat, at.lng, map.zoom());
  }
  courseLayer.forEach((x) => x.remove());
  courseLayer = [];
  const stops = courseStops(c);
  if (!stops.length) return;
  const road = roadLines.get(routeKey(stops)); // 찻길은 실선, 아직 모르면 점선으로 곧게 잇는다
  courseLayer.push(courseMap.line(road || stops, !road));
  // 같은 곳을 두 번 들르면 핀 하나에 번호를 함께 적는다
  const numbers = new Map();
  stops.forEach((p, i) => numbers.set(p, [...(numbers.get(p) || []), i + 1]));
  numbers.forEach((nums, p) => {
    const label = nums.join(',');
    courseLayer.push(courseMap.pin(p.lat, p.lng, {
      cls: 'pin',
      title: p.name,
      onTap: () => toast(p.name),
      html: `<svg width="32" height="40" viewBox="0 0 32 40">${pinBack(CATS[p.category].color)}<text x="16" y="20.500" text-anchor="middle" font-size="${label.length > 2 ? 10 : 14}" font-weight="700" fill="#fff">${label}</text></svg>`,
    }));
  });
  courseMap.fit([...stops, ...(road || [])], [50, 30, 20, 30], 15);
}

/* ---------- 코스 보기 ---------- */
const kakaoSpot = (p) => `${encodeURIComponent(p.name.replace(/[,/]/g, ' '))},${p.lat},${p.lng}`;
function renderCourse(id) {
  const c = findCourse(id);
  if (!c) { replaceHash('#courses'); return; }
  let n = 0;
  let prev = null;
  const dayHtml = (ids, i) => {
    const stops = ids.map(findPlace).filter(Boolean);
    const rows = stops.map((p) => {
      const gap = prev ? `<a href="https://map.kakao.com/link/by/car/${kakaoSpot(prev)}/${kakaoSpot(p)}" target="_blank" rel="noopener" class="flex min-h-11 items-center gap-2 pl-10 text-sm text-neutral-500 active:bg-neutral-50">
        <span class="min-w-0 flex-1">↓ <span data-leg="${n}"></span></span><span class="shrink-0 font-medium text-neutral-900">길찾기</span></a>` : '';
      prev = p;
      n += 1;
      return `<li>${gap}<a href="#detail/${esc(p.id)}" class="flex items-center gap-3 py-2 active:bg-neutral-50">
        <span class="w-7 shrink-0 text-center text-lg font-bold">${n}</span>${placeSummary(p)}</a></li>`;
    }).join('');
    const title = [c.days.length > 1 ? `${i + 1}일차` : '', dayDate(c, i)].filter(Boolean).join(' · ');
    return `<section>${title ? `<h2 class="font-semibold">${title}</h2>` : ''}${c.days.length > 1 ? `<p data-sum="${i}" class="mb-1 text-sm text-neutral-500"></p>` : ''}
      ${rows ? `<ol>${rows}</ol>` : '<p class="py-2 text-sm text-neutral-500">아직 담은 장소가 없어요</p>'}</section>`;
  };
  const el = $('#view-course');
  el.innerHTML = `
    <header class="sticky top-0 z-10 flex h-14 items-center justify-between bg-white px-2">
      <button type="button" data-act="back" aria-label="뒤로" class="flex h-11 w-11 items-center justify-center">${icon('back')}</button>
      <a href="#course-edit/${esc(c.id)}" class="flex h-11 items-center px-3 font-medium">편집</a>
    </header>
    <div class="flex flex-col gap-6 px-4 pb-10">
      <div id="course-map" class="overflow-hidden rounded-2xl"></div>
      <div>
        <p class="text-sm font-medium text-neutral-500">${c.status === 'plan' ? '계획 중' : '다녀온 코스'}</p>
        <h1 class="mt-1 break-words text-2xl font-bold">${esc(courseName(c))}</h1>
        <p id="course-meta" class="mt-1 text-sm text-neutral-500"></p>
        ${c.memo ? `<p class="mt-3 whitespace-pre-wrap break-words leading-relaxed text-neutral-600">${richText(c.memo)}</p>` : ''}
      </div>
      ${c.days.map(dayHtml).join('')}
      ${n > 1 ? '<p class="text-sm leading-relaxed text-neutral-500">시간은 길이 막히지 않을 때 기준이고, 배를 기다리는 시간은 빠져 있어요. 길찾기를 누르면 카카오맵에서 지금 교통 상황으로 볼 수 있어요. 도로 자료 © OpenStreetMap</p>' : ''}
      ${c.status === 'plan' && n ? '<button type="button" data-act="done" class="h-12 rounded-xl bg-neutral-900 font-medium text-white">이 코스 다녀왔어요</button>' : ''}
      ${n ? '<button type="button" data-act="again" class="-mt-3 h-12 rounded-xl bg-neutral-100 font-medium">이 코스로 다시 가기</button>' : ''}
    </div>`;
  drawCourse(c);
  updateRoads(c);
  el.onclick = async (e) => {
    const act = e.target.closest('[data-act]')?.dataset.act;
    if (act === 'back') location.hash = '#courses';
    if (act === 'again') {
      const btn = e.target.closest('button');
      if (btn.disabled) return;
      btn.disabled = true; // 두 번 눌러도 하나만
      // 예전 코스는 그대로 두고 똑같은 계획을 새로 만든다
      const plainName = (x) => x.name.replace(/ \(\d+번째\)$/, '');
      const name = plainName(c);
      const times = Math.max(...courses.filter((x) => plainName(x) === name).map((x) => Number(x.name.match(/ \((\d+)번째\)$/)?.[1]) || 1)) + 1;
      const now = Date.now();
      const copy = { ...c, id: uid(), name: name && `${name.slice(0, 50)} (${times}번째)`, status: 'plan', start: '', days: c.days.map((d) => [...d]), createdAt: now, updatedAt: now };
      courses.push(copy);
      await saveCourse(copy);
      toast('같은 코스를 새로 만들었어요. 날짜를 정해 보세요.');
      location.hash = `#course-edit/${copy.id}`;
    }
    if (act === 'done') {
      c.status = 'done';
      await saveCourse(c);
      const back = () => planAgain(c.id);
      if (!await visitStops(c, back)) toast('다녀온 코스로 옮겼어요', back);
      if (currentHash === `#course/${c.id}`) render();
    }
  };
}

/** '이 코스 다녀왔어요'를 되돌린다 */
async function planAgain(id) {
  const c = findCourse(id);
  if (!c) return;
  c.status = 'plan';
  await saveCourse(c);
  if (currentHash === '#courses' || currentHash.endsWith(`/${id}`)) render();
  toast('계획 중으로 되돌렸어요');
}
const askedVisits = new Set(); // '그대로 두기'를 고른 코스를 앱을 켜 둔 동안 다시 묻지 않는다
/** 다녀온 코스의 장소에 다녀온 날을 남긴다. 가고 싶은 곳은 다녀온 곳으로 바꾸고, 날짜는 코스 날짜가 지났을 때만 넣는다. 바꿨으면 true. back: 되돌릴 때 함께 할 일 */
async function visitStops(c, back = null) {
  const dates = new Map();
  c.days.forEach((ids, day) => ids.forEach((id) => {
    const p = findPlace(id);
    if (!p) return;
    let date = '';
    if (c.start) {
      const [y, m, d] = c.start.split('-').map(Number);
      date = new Date(Date.UTC(y, m - 1, d + day)).toISOString().slice(0, 10);
    }
    if (date > today()) date = '';
    if (isWish(p) || (date && !visitsOf(p).includes(date))) dates.set(id, [...(dates.get(id) || []), date]);
  }));
  const key = `${c.id}/${c.start}/${[...dates.keys()]}`;
  if (!dates.size || askedVisits.has(key)) return false;
  const stops = [...dates.keys()].map(findPlace);
  const wishes = stops.filter(isWish);
  const names = (list) => `'${list.slice(0, 3).map((p) => p.name).join(', ')}'${list.length > 3 ? ` 외 ${list.length - 3}곳` : ''}`;
  const more = stops.length - wishes.length;
  const ok = await (wishes.length
    ? ask(`아직 안 가본 ${wishes.length}곳도 다녀왔나요?`, `${names(wishes)} 기록이 다녀온 곳으로 바뀌어요.${more ? ` 전에 다녀온 ${more}곳에는 이번에 간 날이 더해져요.` : ''} 평점은 나중에 장소에서 남길 수 있어요.`, [
      { label: '다녀온 곳으로 바꾸기', value: true, style: 'primary' }, { label: '그대로 두기', value: null }])
    : ask(`${more}곳에 이번에 간 날을 남길까요?`, `${names(stops)}의 다녀온 날에 코스 날짜가 더해져요.`, [
      { label: '날짜 남기기', value: true, style: 'primary' }, { label: '그대로 두기', value: null }]));
  if (!ok) { askedVisits.add(key); return false; }
  const now = Date.now();
  const before = [...dates.keys()].map(findPlace).filter(Boolean).map((p) => ({ ...p }));
  const changed = [...dates].filter(([id]) => findPlace(id)).map(([id, days]) => {
    const p = findPlace(id);
    return { ...p, status: 'visited', preset: false, ...withVisits([...(isWish(p) ? [] : visitsOf(p)), ...days]), updatedAt: now };
  });
  try {
    await tx('readwrite', (store) => { changed.forEach((p) => store.put(p)); });
    changed.forEach((p) => Object.assign(findPlace(p.id), p));
    renderMarkers();
    toast(wishes.length ? `${wishes.length}곳을 다녀온 곳으로 바꿨어요` : `${more}곳에 다녀온 날을 남겼어요`, async () => { if (back) await back(); else askedVisits.add(key); await undoMany(before, now); });
    return true;
  } catch (err) { saveError(err); return false; }
}
/* ---------- 코스 편집 ---------- */
function renderCourseEdit(id) {
  const c = findCourse(id);
  if (!c) { replaceHash('#courses'); return; }
  const el = $('#view-course');
  el.innerHTML = `
    <header class="sticky top-0 z-10 flex h-14 items-center justify-between bg-white pl-4 pr-2">
      <h1 class="text-xl font-bold">코스 편집</h1>
      <button type="button" data-act="finish" class="flex h-11 items-center px-3 font-semibold">완료</button>
    </header>
    <div class="flex flex-col gap-6 px-4 pb-10">
      <div id="course-map" class="overflow-hidden rounded-2xl"></div>
      ${segment('course-status', [['plan', '계획 중'], ['done', '다녀온 코스']], c.status)}
      <label class="flex flex-col gap-2"><span class="text-sm font-medium">코스 이름</span>
        <input name="course-name" maxlength="60" autocomplete="off" placeholder="예: 여수 1박 2일" value="${esc(c.name)}" class="h-12 ${inputCls}"></label>
      <label class="flex flex-col gap-2"><span class="text-sm font-medium">시작하는 날 (선택)</span>
        <input name="course-start" type="date" value="${esc(c.start)}" class="h-12 appearance-none ${inputCls}"></label>
      <p id="course-meta" class="text-sm font-medium"></p>
      <div id="course-days" class="flex flex-col gap-6"></div>
      <label class="flex flex-col gap-2"><span class="text-sm font-medium">메모</span>
        <textarea name="course-memo" rows="3" maxlength="5000" class="py-3 ${inputCls}">${esc(c.memo)}</textarea></label>
      <p class="text-sm text-neutral-500">바뀐 내용은 바로 저장돼요.</p>
      <button type="button" data-act="delete" class="h-12 rounded-xl font-medium text-red-600">코스 삭제</button>
    </div>`;
  const refresh = () => { renderCourseDays(c); drawCourse(c); updateRoads(c, 600); };
  refresh();

  el.oninput = (e) => {
    const key = { 'course-name': 'name', 'course-start': 'start', 'course-memo': 'memo', 'course-status': 'status' }[e.target.name];
    if (!key || (key === 'start' && halfDate(e.target))) return;
    c[key] = key === 'name' ? e.target.value.trim() : e.target.value;
    saveCourse(c);
    if (key === 'status' && c.status === 'done' && c.start) visitStops(c);
    if (key === 'start') { renderCourseDays(c); showRoads(c); }
  };
  $('[name=course-start]', el).onblur = (e) => {
    if (!halfDate(e.target)) return;
    e.target.value = ''; // 적다 만 칸은 비워야 다시 채워진다
    e.target.value = c.start;
    toast(c.start ? '날짜를 끝까지 적지 않아 전 날짜로 두었어요' : '날짜를 끝까지 적지 않아 비워 두었어요');
  };
  el.onclick = async (e) => {
    const btn = e.target.closest('button[data-act]');
    if (!btn) return;
    const { act } = btn.dataset;
    const day = Number(btn.dataset.day);
    const i = Number(btn.dataset.i);
    if (act === 'finish') {
      if (c.status === 'done') await visitStops(c); // 날짜를 나중에 정했을 수 있다
      if (currentHash === `#course-edit/${c.id}`) leaveTo(`#course/${c.id}`);
      return;
    }
    if (act === 'pick') { pickStops(c, day, refresh); return; }
    if (act === 'delete') {
      const ok = await ask('이 코스를 삭제할까요?', '코스만 지워지고, 담긴 장소 기록은 그대로 남아요. 지운 직후 잠깐 동안만 되돌릴 수 있어요.', [
        { label: '삭제', value: true, style: 'danger' }, { label: '취소', value: null }]);
      if (!ok) return;
      try {
        await tx('readwrite', (_, __, store) => store.delete(c.id));
        courses = courses.filter((x) => x !== c);
        toast('코스를 삭제했어요', () => undoCourse(c));
        replaceHash('#courses');
      } catch (err) { saveError(err); }
      return;
    }
    if (act === 'add-day') c.days.push([]);
    if (act === 'remove-day') c.days.splice(day, 1);
    const before = [...c.days[day] || []];
    if (act === 'remove') c.days[day].splice(i, 1);
    if (act === 'sort') { sortDay(c, day, refresh, btn); return; }
    if (act === 'unsort') c.days[day] = lastSort.before;
    lastSort = act === 'remove' ? { c, day, before, label: '뺀 곳 되돌리기' } : null; // 실수로 뺐을 때
    if (act === 'up' || act === 'down') moveStop(c, day, i, act);
    saveCourse(c);
    refresh();
  };
}
/** 적다 만 날짜인지. 연도를 적는 동안에는 0002년처럼 잠깐 지나가는 값도 나온다 */
const halfDate = (input) => input.validity.badInput || (input.value !== '' && !/^(19|20)\d\d-/.test(input.value));
async function undoCourse(c) {
  const back = { ...c, days: c.days.map((d) => d.filter(findPlace)), updatedAt: Date.now() }; // 그 사이 지운 장소는 뺀다
  try {
    await tx('readwrite', (_, __, store) => { store.put(back); });
    if (!findCourse(back.id)) courses.push(back);
    if (currentHash === '#courses') renderCourses();
    toast('되돌렸어요');
  } catch (err) { saveError(err); }
}
/* ---------- 빠른 순서로 정리 ---------- */
let lastSort = null; // 되돌리기용 { c, day, before }. 다른 것을 바꾸면 사라진다
const NO_ROAD = 1e7;
const routeLength = (stops, cost = distance) => stops.slice(1).reduce((sum, p, i) => sum + cost(stops[i], p), 0);
/** from에서 출발해 stops를 모두 들르는 좋은 순서. 지금 순서와 가까운 곳부터 고른 순서를 각각 다듬어 나은 쪽을 쓴다 */
function shortRoute(from, stops, cost = distance) {
  const rest = [...stops];
  const greedy = [from];
  while (rest.length) {
    const here = greedy.at(-1);
    const next = rest.reduce((best, p) => (cost(here, p) < cost(here, best) ? p : best));
    greedy.push(...rest.splice(rest.indexOf(next), 1));
  }
  const improve = (path) => { // 구간을 뒤집어 짧아지면 바꾼다. 오가는 길이 다를 수 있어 전체를 다시 잰다
    let best = routeLength(path, cost);
    for (let better = true; better;) {
      better = false;
      for (let i = 1; i < path.length - 1; i++) {
        for (let j = i + 1; j < path.length; j++) {
          const turned = [...path.slice(0, i), ...path.slice(i, j + 1).reverse(), ...path.slice(j + 1)];
          const length = routeLength(turned, cost);
          if (length < best - 1) { path = turned; best = length; better = true; }
        }
      }
    }
    return { path, best };
  };
  const [a, b] = [improve([from, ...stops]), improve(greedy)];
  return (b.best < a.best ? b : a).path.slice(1);
}
/** 그날 안에서만 순서를 바꾼다. 첫날은 첫 장소에서, 다음 날부터는 전날 마지막 장소에서 출발한다 */
async function sortDay(c, day, refresh, btn) {
  const ids = c.days[day].join();
  const stops = c.days[day].map(findPlace).filter(Boolean);
  const prev = c.days.slice(0, day).flat().map(findPlace).filter(Boolean).at(-1);
  const from = prev || stops[0];
  const before = prev ? stops : stops.slice(1);
  btn.disabled = true;
  btn.textContent = '찾는 중…';
  let cost = distance;
  let byRoad = false;
  try {
    const all = [...new Set([from, ...before])];
    const data = all.length > 1 && await askRoad('table', all, 'annotations=duration');
    if (data) {
      const at = new Map(all.map((p, i) => [p, i]));
      cost = (a, b) => data.durations[at.get(a)][at.get(b)] ?? NO_ROAD;
      byRoad = true;
    }
  } catch (err) { console.error(err); }
  if (shownCourse !== c || !btn.isConnected || c.days[day]?.join() !== ids) return; // 기다리는 동안 바뀌었으면 그만둔다
  const after = shortRoute(from, before, cost);
  const was = routeLength([from, ...before], cost);
  const now = routeLength([from, ...after], cost);
  if (was - now < (byRoad ? 60 : 10)) {
    refresh();
    toast(byRoad ? '이미 빠른 순서예요' : '찻길을 못 찾아 직선거리로 봤는데, 이미 가까운 순서예요');
    return;
  }
  lastSort = { c, day, before: c.days[day] };
  c.days[day] = (prev ? after : [from, ...after]).map((p) => p.id);
  saveCourse(c);
  refresh();
  toast(!byRoad ? `찻길을 못 찾아 직선거리로 정리했어요. ${kmText(was)} → ${kmText(now)}`
    : was < NO_ROAD ? `차로 ${timeText(was)} → ${timeText(now)}` : '빠른 순서로 정리했어요');
}
/** 하루의 맨 위/아래에서 더 움직이면 앞날/다음 날로 넘어간다 */
function moveStop(c, day, i, dir) {
  const [id] = c.days[day].splice(i, 1);
  if (dir === 'up') {
    if (i > 0) c.days[day].splice(i - 1, 0, id); else c.days[day - 1].push(id);
  } else if (i < c.days[day].length) c.days[day].splice(i + 1, 0, id);
  else c.days[day + 1].unshift(id);
}
function renderCourseDays(c) {
  let n = 0;
  const iconBtn = (act, day, i, label, text, disabled) =>
    `<button type="button" data-act="${act}" data-day="${day}" data-i="${i}" aria-label="${esc(label)}" ${disabled ? 'disabled' : ''} class="h-11 w-[40px] shrink-0 text-lg text-neutral-600 disabled:opacity-20">${text}</button>`;
  $('#course-days').innerHTML = c.days.map((ids, day) => `
    <section>
      <div class="flex h-11 items-center justify-between">
        <h2 class="font-semibold">${day + 1}일차${c.start ? ` <span class="font-normal text-neutral-500">${dayDate(c, day)}</span>` : ''}${c.days.length > 1 ? ` <span data-sum="${day}" class="text-sm font-normal text-neutral-500"></span>` : ''}</h2>
        ${!ids.length && c.days.length > 1 ? `<button type="button" data-act="remove-day" data-day="${day}" class="h-11 px-2 text-sm text-neutral-500">이 날 빼기</button>` : ''}
      </div>
      <ol class="divide-y divide-neutral-100">${ids.map((id, i) => {
        const p = findPlace(id);
        if (!p) return '';
        n += 1;
        return `<li class="flex items-center gap-2 py-1">
          <span class="flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-sm font-bold text-white" style="background:${CATS[p.category].color}">${n}</span>
          <span class="min-w-0 flex-1"><span class="block break-words">${esc(p.name)}</span>${n > 1 ? `<span data-leg="${n - 1}" class="block text-xs text-neutral-500"></span>` : ''}</span>
          ${iconBtn('up', day, i, `${p.name} 위로`, '↑', day === 0 && i === 0)}
          ${iconBtn('down', day, i, `${p.name} 아래로`, '↓', day === c.days.length - 1 && i === ids.length - 1)}
          ${iconBtn('remove', day, i, `${p.name} 코스에서 빼기`, '✕')}</li>`;
      }).join('')}</ol>
      <div class="mt-2 flex gap-2">
        <button type="button" data-act="pick" data-day="${day}" class="h-11 flex-1 rounded-xl bg-neutral-100 font-medium">장소 담기</button>
        ${lastSort?.c === c && lastSort.day === day ? `<button type="button" data-act="unsort" data-day="${day}" class="h-11 flex-1 rounded-xl bg-neutral-100 font-medium">${lastSort.label || '순서 되돌리기'}</button>`
          : ids.length > (day ? 1 : 2) ? `<button type="button" data-act="sort" data-day="${day}" class="h-11 flex-1 rounded-xl bg-neutral-100 font-medium">빠른 순서로</button>` : ''}
      </div>
    </section>`).join('') + '<button type="button" data-act="add-day" class="h-11 rounded-xl font-medium text-neutral-600 ring-1 ring-neutral-200">하루 추가</button>';
}

let pickRegion = { course: '', value: '' }; // 같은 코스를 짜는 동안 고른 지역을 기억한다
const pickRoads = new Map(); // 담기 창에 보여 줄 차 거리. 앱을 켜 둔 동안만 기억한다
const PICK_ROADS = 40;
/** from에서 가까운 몇 곳까지 차로 얼마나 걸리는지 한 번에 묻는다 */
async function loadPickRoads(from, list) {
  const ask = list.filter((p) => !pickRoads.has(routeKey([from, p])));
  if (!ask.length) return false;
  const data = await askRoad('table', [from, ...ask], 'sources=0&annotations=duration,distance');
  ask.forEach((p, i) => {
    const [m, s] = [data?.distances[0][i + 1], data?.durations[0][i + 1]];
    const far = data ? data.destinations[i + 1].distance : 0;
    pickRoads.set(routeKey([from, p]), m == null ? '' : `차로 ${timeText(s)} · ${kmText(m)}${far >= 500 ? ` · 걷거나 배로 ${kmText(far)} 더` : ''}`);
  });
  return true;
}
/** 기록한 장소를 여러 개 이어서 담는 창. 누른 순서대로 들어가고, 마지막에 담은 곳에서 가까운 순서로 보여 준다 */
function pickStops(c, day, onChange) {
  const dlg = $('#dialog');
  dlg.innerHTML = `
    <h2 id="dialog-title" class="text-lg font-semibold">${day + 1}일차에 담기</h2>
    <div class="mt-3 grid gap-2" style="grid-template-columns:repeat(auto-fit,minmax(7rem,1fr))">
      <select aria-label="지역" class="h-11 min-w-0 rounded-xl bg-neutral-100 px-3 text-base outline-none focus:ring-2 focus:ring-neutral-900"></select>
      <input type="search" placeholder="이름, 숙소" aria-label="담을 장소 검색" class="h-11 min-w-0 ${inputCls}">
    </div>
    <p data-from class="mt-2 truncate text-sm text-neutral-500"></p>
    <ul class="mt-1 h-[42vh] divide-y divide-neutral-100 overflow-y-auto"></ul>
    <div class="mt-3 flex flex-col gap-2">
      <button type="button" data-close class="h-11 rounded-xl bg-neutral-900 font-medium text-white">완료</button>
      <button type="button" data-new class="h-11 rounded-xl bg-neutral-100 font-medium">새 장소 등록해서 담기</button>
    </div>`;
  const input = $('input', dlg);
  const list = $('ul', dlg);
  const region = $('select', dlg);
  region.innerHTML = '';
  renderRegions(region, ownPlaces());
  if (pickRegion.course === c.id) region.value = pickRegion.value;
  if (region.selectedIndex < 0) region.value = ''; // 기억한 지역이 사라졌을 때
  let timer;
  let tapped = 0;
  const draw = () => {
    const from = c.days.slice(0, day + 1).flat().map(findPlace).filter(Boolean).at(-1);
    $('[data-from]', dlg).textContent = from ? `${from.name}에서 가까운 순서` : '';
    const q = input.value.trim();
    const named = (p) => Boolean(q) && textMatches([p.name, p.region], q); // 메모에만 적힌 곳은 뒤로
    const rows = places
      .filter((p) => !p.preset || (named(p) && isNewSpot(p)) || c.days[day].includes(p.id)) // 기본 장소는 이름으로 찾을 때만
      .filter((p) => !region.value || p.region === region.value)
      .filter((p) => !q || matchesQuery(p, q)) // 목록 검색처럼 "숙소", "봄"으로도 찾는다
      .sort((a, b) => named(b) - named(a) || (from ? distance(from, a) - distance(from, b) : 0) || Boolean(a.preset) - Boolean(b.preset) || (c.status === 'plan' ? isWish(b) - isWish(a) : isWish(a) - isWish(b)) || (b.date || '').localeCompare(a.date || '') || b.createdAt - a.createdAt);
    const top = list.scrollTop;
    list.innerHTML = rows.map((p) => {
      const count = c.days.flat().filter((id) => id === p.id).length;
      const gap = !from ? '' : distance(from, p) < 50 ? '' : pickRoads.get(routeKey([from, p])) || `직선 ${kmText(distance(from, p))}`;
      const meta = [p.region, p.preset ? '가볼 만한 곳' : isWish(p) ? '가고 싶은 곳' : from ? '' : prettyDate(p.date), gap].filter(Boolean).map(esc).join(' · ');
      return `<li class="flex items-center"><button type="button" data-pick="${esc(p.id)}" class="flex min-w-0 flex-1 items-center gap-3 py-2.5 text-left active:bg-neutral-50">
        <span class="h-2 w-2 shrink-0 rounded-full" style="background:${CATS[p.category].color}"></span>
        <span class="min-w-0 flex-1"><span class="block truncate font-medium">${esc(p.name)}</span><span class="block truncate text-sm text-neutral-500">${meta}</span></span>
        ${count ? `<span class="shrink-0 text-sm font-medium">담음${count > 1 ? ` ${count}번` : ''}</span>` : ''}</button>
        ${c.days[day].includes(p.id) ? `<button type="button" data-unpick="${esc(p.id)}" aria-label="${esc(p.name)} 빼기" class="h-11 w-11 shrink-0 text-lg text-neutral-600">✕</button>` : ''}</li>`;
    }).join('') || `<li class="py-10 text-center text-sm text-neutral-500">${q || ownPlaces().length ? '맞는 장소가 없어요' : '아직 기록한 장소가 없어요.<br>이름을 검색하면 가볼 만한 곳도 담을 수 있어요'}</li>`;
    list.scrollTop = top;
    clearTimeout(timer);
    if (!from) return;
    const near = rows.filter((p) => distance(from, p) >= 50).slice(0, PICK_ROADS);
    timer = setTimeout(async () => {
      try { if (await loadPickRoads(from, near) && dlg.open && list.isConnected) draw(); } catch (err) { console.error(err); } // 못 찾으면 직선거리로 둔다
    }, 500);
  };
  draw();
  input.oninput = () => { draw(); list.scrollTop = 0; };
  region.onchange = () => { pickRegion = { course: c.id, value: region.value }; draw(); list.scrollTop = 0; };
  dlg.oncancel = null;
  dlg.onclick = (e) => {
    const pick = e.target.closest('[data-pick]');
    const unpick = e.target.closest('[data-unpick]');
    if (pick || unpick) {
      if (Date.now() - tapped < 350) return; // 순서가 바뀐 자리를 잇달아 눌러 다른 곳이 담기지 않게
      tapped = Date.now();
      if (pick) c.days[day].push(pick.dataset.pick); else c.days[day].splice(c.days[day].lastIndexOf(unpick.dataset.unpick), 1);
      lastSort = null;
      saveCourse(c);
      draw();
      list.scrollTop = 0;
      onChange();
    } else if (e.target.closest('[data-close]')) dlg.close();
    else if (e.target.closest('[data-new]')) { dlg.close(); location.hash = `#add/${c.id}/${day}`; }
  };
  dlg.showModal();
}

/* ---------- 다른 기능과 연결 ---------- */
/** 장소를 지울 때 함께 저장할, 그 장소를 뺀 코스들 */
const coursesWithout = (placeId) => courses
  .filter((c) => c.days.flat().includes(placeId))
  .map((c) => ({ ...c, days: c.days.map((d) => d.filter((id) => id !== placeId)), updatedAt: Date.now() }));

/** 백업 속 코스를 검사해 안전한 형태로. knows(id)가 참인 장소만 남긴다. */
function cleanCourse(r, knows) {
  if (!r || typeof r !== 'object' || !/^[a-z0-9_-]{1,40}$/i.test(r.id) || !Array.isArray(r.days)) return null;
  const str = (v, n) => (typeof v === 'string' ? v.slice(0, n) : '');
  const time = (v) => (Number.isFinite(v) ? v : Date.now());
  const days = r.days.filter(Array.isArray).slice(0, 60).map((d) => d.filter((id) => typeof id === 'string' && knows(id)));
  return {
    id: r.id,
    name: str(r.name, 60),
    status: r.status === 'done' ? 'done' : 'plan',
    start: /^\d{4}-\d{2}-\d{2}$/.test(r.start) ? r.start : '',
    memo: str(r.memo, 5000),
    days: days.length ? days : [[]],
    createdAt: time(r.createdAt),
    updatedAt: time(r.updatedAt),
  };
}
