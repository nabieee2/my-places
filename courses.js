'use strict';
/* 여행 코스. app.js보다 먼저 불러오며, 공용 함수($, esc, tx, findPlace 등)는 app.js에 있다.
   코스: { id, name, status: 'plan' | 'done', start, memo, days: [[장소 id, ...], ...], createdAt, updatedAt } */

let courses = [];
let courseMap = null;
let courseLayer = []; // 코스 지도에 그린 선과 핀

const findCourse = (id) => courses.find((c) => c.id === id);
const courseName = (c) => c.name || '이름 없는 코스';
const courseStops = (c) => c.days.flat().map(findPlace).filter(Boolean);
const courseIsEmpty = (c) => !c.name && !c.memo && !c.days.flat().length;

function closeCourse() {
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
  const total = stops.slice(1).reduce((sum, p, i) => sum + distance(stops[i], p), 0);
  return [
    c.start ? prettyDate(c.start) : '',
    c.days.length > 1 ? `${c.days.length}일` : '',
    `${stops.length}곳`,
    total ? `직선거리 ${kmText(total)}` : '',
  ].filter(Boolean).join(' · ');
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
    return rows.length ? `
      <section><h2 class="text-sm font-medium text-neutral-500">${title}</h2>
        <ul class="divide-y divide-neutral-100">${rows.map((c) => `
          <li><a href="#course/${esc(c.id)}" class="block py-4 active:bg-neutral-50">
            <span class="block truncate font-semibold">${esc(courseName(c))}</span>
            <span class="mt-0.5 block text-sm text-neutral-500">${courseMeta(c)}</span>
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
}

/* ---------- 코스 지도 ---------- */
function drawCourse(c) {
  if (!courseMap) {
    const at = map.center();
    courseMap = createMap('course-map', at.lat, at.lng, map.zoom());
  }
  courseLayer.forEach((x) => x.remove());
  courseLayer = [];
  const stops = courseStops(c);
  if (!stops.length) return;
  courseLayer.push(courseMap.line(stops, c.status === 'plan'));
  // 같은 곳을 두 번 들르면 핀 하나에 번호를 함께 적는다
  const numbers = new Map();
  stops.forEach((p, i) => numbers.set(p, [...(numbers.get(p) || []), i + 1]));
  numbers.forEach((nums, p) => {
    const label = nums.join(',');
    courseLayer.push(courseMap.pin(p.lat, p.lng, {
      cls: 'pin',
      title: p.name,
      onTap: () => toast(p.name),
      html: `<svg width="32" height="40" viewBox="0 0 32 40"><path d="M16 39C10 31 2 24 2 15.500a14 14 0 0 1 28 0C30 24 22 31 16 39Z" fill="${CATS[p.category].color}" stroke="#fff" stroke-width="2"/><text x="16" y="20.500" text-anchor="middle" font-size="${label.length > 2 ? 10 : 14}" font-weight="700" fill="#fff">${label}</text></svg>`,
    }));
  });
  courseMap.fit(stops, [50, 30, 20, 30], 15);
}

/* ---------- 코스 보기 ---------- */
function renderCourse(id) {
  const c = findCourse(id);
  if (!c) { location.replace('#courses'); return; }
  let n = 0;
  let prev = null;
  const dayHtml = (ids, i) => {
    const stops = ids.map(findPlace).filter(Boolean);
    const rows = stops.map((p) => {
      const gap = prev ? `<p class="py-1 pl-10 text-sm text-neutral-500">↓ 직선 ${kmText(distance(prev, p))}</p>` : '';
      prev = p;
      n += 1;
      return `<li>${gap}<a href="#detail/${esc(p.id)}" class="flex items-center gap-3 py-2 active:bg-neutral-50">
        <span class="w-7 shrink-0 text-center text-lg font-bold">${n}</span>${placeSummary(p)}</a></li>`;
    }).join('');
    const title = [c.days.length > 1 ? `${i + 1}일차` : '', dayDate(c, i)].filter(Boolean).join(' · ');
    return `<section>${title ? `<h2 class="mb-1 font-semibold">${title}</h2>` : ''}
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
        <p class="mt-1 text-sm text-neutral-500">${courseMeta(c)}</p>
        ${c.memo ? `<p class="mt-3 whitespace-pre-wrap break-words leading-relaxed text-neutral-600">${esc(c.memo)}</p>` : ''}
      </div>
      ${c.days.map(dayHtml).join('')}
      ${c.status === 'plan' && n ? '<button type="button" data-act="done" class="h-12 rounded-xl bg-neutral-900 font-medium text-white">이 코스 다녀왔어요</button>' : ''}
    </div>`;
  drawCourse(c);
  el.onclick = async (e) => {
    const act = e.target.closest('[data-act]')?.dataset.act;
    if (act === 'back') location.hash = '#courses';
    if (act === 'done') {
      c.status = 'done';
      await saveCourse(c);
      toast(courseStops(c).some(isWish) ? '다녀온 코스로 옮겼어요. 장소를 눌러 평점도 남겨 보세요.' : '다녀온 코스로 옮겼어요');
      if (currentHash === `#course/${c.id}`) render();
    }
  };
}

/* ---------- 코스 편집 ---------- */
function renderCourseEdit(id) {
  const c = findCourse(id);
  if (!c) { location.replace('#courses'); return; }
  const el = $('#view-course');
  el.innerHTML = `
    <header class="sticky top-0 z-10 flex h-14 items-center justify-between bg-white pl-4 pr-2">
      <h1 class="text-xl font-bold">코스 편집</h1>
      <a href="#course/${esc(c.id)}" class="flex h-11 items-center px-3 font-semibold">완료</a>
    </header>
    <div class="flex flex-col gap-6 px-4 pb-10">
      <div id="course-map" class="overflow-hidden rounded-2xl"></div>
      ${segment('course-status', [['plan', '계획 중'], ['done', '다녀온 코스']], c.status)}
      <label class="flex flex-col gap-2"><span class="text-sm font-medium">코스 이름</span>
        <input name="course-name" maxlength="60" autocomplete="off" placeholder="예: 여수 1박 2일" value="${esc(c.name)}" class="h-12 ${inputCls}"></label>
      <label class="flex flex-col gap-2"><span class="text-sm font-medium">시작하는 날 (선택)</span>
        <input name="course-start" type="date" value="${esc(c.start)}" class="h-12 appearance-none ${inputCls}"></label>
      <div id="course-days" class="flex flex-col gap-6"></div>
      <label class="flex flex-col gap-2"><span class="text-sm font-medium">메모</span>
        <textarea name="course-memo" rows="3" maxlength="5000" class="py-3 ${inputCls}">${esc(c.memo)}</textarea></label>
      <p class="text-sm text-neutral-500">바뀐 내용은 바로 저장돼요.</p>
      <button type="button" data-act="delete" class="h-12 rounded-xl font-medium text-red-600">코스 삭제</button>
    </div>`;
  const refresh = () => { renderCourseDays(c); drawCourse(c); };
  refresh();

  el.oninput = (e) => {
    const key = { 'course-name': 'name', 'course-start': 'start', 'course-memo': 'memo', 'course-status': 'status' }[e.target.name];
    if (!key) return;
    c[key] = key === 'name' ? e.target.value.trim() : e.target.value;
    saveCourse(c);
    if (key === 'start') renderCourseDays(c);
    if (key === 'status') drawCourse(c);
  };
  el.onclick = async (e) => {
    const btn = e.target.closest('button[data-act]');
    if (!btn) return;
    const { act } = btn.dataset;
    const day = Number(btn.dataset.day);
    const i = Number(btn.dataset.i);
    if (act === 'pick') { pickStops(c, day, refresh); return; }
    if (act === 'delete') {
      const ok = await ask('이 코스를 삭제할까요?', '코스만 지워지고, 담긴 장소 기록은 그대로 남아요.', [
        { label: '삭제', value: true, style: 'danger' }, { label: '취소', value: null }]);
      if (!ok) return;
      try {
        await tx('readwrite', (_, __, store) => store.delete(c.id));
        courses = courses.filter((x) => x !== c);
        toast('코스를 삭제했어요');
        location.replace('#courses');
      } catch (err) { saveError(err); }
      return;
    }
    if (act === 'add-day') c.days.push([]);
    if (act === 'remove-day') c.days.splice(day, 1);
    if (act === 'remove') c.days[day].splice(i, 1);
    if (act === 'sort') { sortDay(c, day, refresh); return; }
    if (act === 'unsort') c.days[day] = lastSort.before;
    lastSort = null;
    if (act === 'up' || act === 'down') moveStop(c, day, i, act);
    saveCourse(c);
    refresh();
  };
}
/* ---------- 가까운 순서로 정리 ---------- */
let lastSort = null; // 되돌리기용 { c, day, before }. 다른 것을 바꾸면 사라진다
const routeLength = (stops) => stops.slice(1).reduce((sum, p, i) => sum + distance(stops[i], p), 0);
/** from에서 출발해 stops를 모두 들르는 짧은 순서. 가까운 곳부터 고른 뒤, 구간을 뒤집어 더 짧아지면 바꾼다 */
function shortRoute(from, stops) {
  const rest = [...stops];
  let path = [from];
  while (rest.length) {
    const here = path.at(-1);
    const next = rest.reduce((best, p) => (distance(here, p) < distance(here, best) ? p : best));
    path.push(...rest.splice(rest.indexOf(next), 1));
  }
  for (let better = true; better;) {
    better = false;
    for (let i = 1; i < path.length - 1; i++) {
      for (let j = i + 1; j < path.length; j++) {
        const now = distance(path[i - 1], path[i]) + (path[j + 1] ? distance(path[j], path[j + 1]) : 0);
        const turned = distance(path[i - 1], path[j]) + (path[j + 1] ? distance(path[i], path[j + 1]) : 0);
        if (turned < now - 1) {
          path = [...path.slice(0, i), ...path.slice(i, j + 1).reverse(), ...path.slice(j + 1)];
          better = true;
        }
      }
    }
  }
  return path.slice(1);
}
/** 그날 안에서만 순서를 바꾼다. 첫날은 첫 장소에서, 다음 날부터는 전날 마지막 장소에서 출발한다 */
function sortDay(c, day, refresh) {
  const stops = c.days[day].map(findPlace).filter(Boolean);
  const prev = c.days.slice(0, day).flat().map(findPlace).filter(Boolean).at(-1);
  const from = prev || stops[0];
  const before = prev ? stops : stops.slice(1);
  const after = shortRoute(from, before);
  const was = routeLength([from, ...before]);
  const now = routeLength([from, ...after]);
  if (was - now < 10) { toast('이미 가까운 순서예요'); return; }
  lastSort = { c, day, before: c.days[day] };
  c.days[day] = (prev ? after : [from, ...after]).map((p) => p.id);
  saveCourse(c);
  refresh();
  toast(`직선거리 ${kmText(was)} → ${kmText(now)}`);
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
    `<button type="button" data-act="${act}" data-day="${day}" data-i="${i}" aria-label="${esc(label)}" ${disabled ? 'disabled' : ''} class="h-11 w-10 shrink-0 text-lg text-neutral-600 disabled:opacity-20">${text}</button>`;
  $('#course-days').innerHTML = c.days.map((ids, day) => `
    <section>
      <div class="flex h-11 items-center justify-between">
        <h2 class="font-semibold">${day + 1}일차${c.start ? ` <span class="font-normal text-neutral-500">${dayDate(c, day)}</span>` : ''}</h2>
        ${!ids.length && c.days.length > 1 ? `<button type="button" data-act="remove-day" data-day="${day}" class="h-11 px-2 text-sm text-neutral-500">이 날 빼기</button>` : ''}
      </div>
      <ol class="divide-y divide-neutral-100">${ids.map((id, i) => {
        const p = findPlace(id);
        if (!p) return '';
        n += 1;
        return `<li class="flex items-center gap-2 py-1">
          <span class="flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-sm font-bold text-white" style="background:${CATS[p.category].color}">${n}</span>
          <span class="min-w-0 flex-1 truncate">${esc(p.name)}</span>
          ${iconBtn('up', day, i, `${p.name} 위로`, '↑', day === 0 && i === 0)}
          ${iconBtn('down', day, i, `${p.name} 아래로`, '↓', day === c.days.length - 1 && i === ids.length - 1)}
          ${iconBtn('remove', day, i, `${p.name} 코스에서 빼기`, '✕')}</li>`;
      }).join('')}</ol>
      <div class="mt-2 flex gap-2">
        <button type="button" data-act="pick" data-day="${day}" class="h-11 flex-1 rounded-xl bg-neutral-100 font-medium">장소 담기</button>
        ${lastSort?.c === c && lastSort.day === day ? `<button type="button" data-act="unsort" data-day="${day}" class="h-11 flex-1 rounded-xl bg-neutral-100 font-medium">순서 되돌리기</button>`
          : ids.length > (day ? 1 : 2) ? `<button type="button" data-act="sort" data-day="${day}" class="h-11 flex-1 rounded-xl bg-neutral-100 font-medium">가까운 순서로</button>` : ''}
      </div>
    </section>`).join('') + '<button type="button" data-act="add-day" class="h-11 rounded-xl font-medium text-neutral-600 ring-1 ring-neutral-200">하루 추가</button>';
}

/** 기록한 장소를 여러 개 이어서 담는 창. 누른 순서대로 들어간다. */
function pickStops(c, day, onChange) {
  const dlg = $('#dialog');
  dlg.innerHTML = `
    <h2 id="dialog-title" class="text-lg font-semibold">${day + 1}일차에 담기</h2>
    <div class="mt-3 grid grid-cols-2 gap-2">
      <select aria-label="지역" class="h-11 min-w-0 rounded-xl bg-neutral-100 px-3 text-base outline-none focus:ring-2 focus:ring-neutral-900"></select>
      <input type="search" placeholder="이름 검색" aria-label="담을 장소 검색" class="h-11 min-w-0 ${inputCls}">
    </div>
    <ul class="mt-2 h-[42vh] divide-y divide-neutral-100 overflow-y-auto"></ul>
    <div class="mt-3 flex flex-col gap-2">
      <button type="button" data-close class="h-11 rounded-xl bg-neutral-900 font-medium text-white">완료</button>
      <button type="button" data-new class="h-11 rounded-xl bg-neutral-100 font-medium">새 장소 등록해서 담기</button>
    </div>`;
  const input = $('input', dlg);
  const list = $('ul', dlg);
  const region = $('select', dlg);
  renderRegions(region, places);
  const draw = () => {
    const q = input.value.trim().toLowerCase();
    const rows = places
      .filter((p) => !region.value || p.region === region.value)
      .filter((p) => !q || `${p.name}\n${p.region}`.toLowerCase().includes(q))
      .sort((a, b) => (c.status === 'plan' ? isWish(b) - isWish(a) : isWish(a) - isWish(b)) || (b.date || '').localeCompare(a.date || '') || b.createdAt - a.createdAt);
    const top = list.scrollTop;
    list.innerHTML = rows.map((p) => {
      const count = c.days.flat().filter((id) => id === p.id).length;
      const meta = [p.region, isWish(p) ? '가고 싶은 곳' : prettyDate(p.date)].filter(Boolean).map(esc).join(' · ');
      return `<li class="flex items-center"><button type="button" data-pick="${esc(p.id)}" class="flex min-w-0 flex-1 items-center gap-3 py-2.5 text-left active:bg-neutral-50">
        <span class="h-2 w-2 shrink-0 rounded-full" style="background:${CATS[p.category].color}"></span>
        <span class="min-w-0 flex-1"><span class="block truncate font-medium">${esc(p.name)}</span><span class="block truncate text-sm text-neutral-500">${meta}</span></span>
        ${count ? `<span class="shrink-0 text-sm font-medium">담음${count > 1 ? ` ${count}번` : ''}</span>` : ''}</button>
        ${c.days[day].includes(p.id) ? `<button type="button" data-unpick="${esc(p.id)}" aria-label="${esc(p.name)} 빼기" class="h-11 w-11 shrink-0 text-lg text-neutral-600">✕</button>` : ''}</li>`;
    }).join('') || `<li class="py-10 text-center text-sm text-neutral-500">${places.length ? '맞는 장소가 없어요' : '아직 기록한 장소가 없어요'}</li>`;
    list.scrollTop = top;
  };
  draw();
  input.oninput = region.onchange = () => { draw(); list.scrollTop = 0; };
  dlg.oncancel = null;
  dlg.onclick = (e) => {
    const pick = e.target.closest('[data-pick]');
    const unpick = e.target.closest('[data-unpick]');
    if (pick || unpick) {
      if (pick) c.days[day].push(pick.dataset.pick); else c.days[day].splice(c.days[day].lastIndexOf(unpick.dataset.unpick), 1);
      lastSort = null;
      saveCourse(c);
      draw();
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
  if (!r || typeof r !== 'object' || !/^[a-z0-9]{1,40}$/.test(r.id) || !Array.isArray(r.days)) return null;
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
