'use strict';
/* 언제 가면 좋은지와 주요 장소. app.js보다 먼저 불러오며, 공용 함수($, esc, tx, findPlace 등)는 app.js에 있다.
   장소에 더해지는 것: { fav: 주요 장소, months: [1~12], themes: [THEMES의 이름], when: 짧은 메모 }. 예전 기록에는 없을 수 있다 */

const THEMES = {
  blossom: { label: '벚꽃', at: '벚꽃 필 때', months: [3, 4], color: '#ec4899' },
  flower: { label: '꽃', at: '꽃 필 때', months: [4, 5, 6], color: '#a855f7' },
  summer: { label: '여름', at: '여름에', months: [6, 7, 8], color: '#0284c7' },
  autumn: { label: '단풍', at: '단풍 들 때', months: [10, 11], color: '#ea580c' },
  snow: { label: '눈', at: '눈 올 때', months: [12, 1, 2], color: '#64748b' },
};
const MONTHS = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12];
const monthsOf = (p) => p.months || [];
const themesOf = (p) => p.themes || [];
/** key: 테마 이름 또는 '1'~'12' */
const inSeason = (p, key) => (THEMES[key] ? themesOf(p).includes(key) : monthsOf(p).includes(Number(key)));
const seasonName = (key) => THEMES[key]?.label || `${key}월`;
const seasonAt = (key) => THEMES[key]?.at || `${key}월에`;

/** [3,4] → "3~4월", [12,1,2] → "12~2월" */
function monthRange(months) {
  if (months.length === 12) return '1년 내내';
  const has = (m) => months.includes((m + 11) % 12 + 1);
  return MONTHS.filter((m) => has(m) && !has(m - 1)).map((from) => {
    let to = from;
    while (has(to + 1)) to += 1;
    return to === from ? `${from}월` : `${from}~${(to + 11) % 12 + 1}월`;
  }).join(', ');
}
const seasonText = (p) => [themesOf(p).map((t) => THEMES[t].label).join(', '), monthRange(monthsOf(p))].filter(Boolean).join(' · ');

/** 테마나 달을 켜고 끈 결과. 테마를 켜면 보통 좋은 달도 함께 켠다 */
function toggleSeason(p, key) {
  const months = monthsOf(p);
  const themes = themesOf(p);
  const sorted = (list) => MONTHS.filter((m) => list.includes(m));
  if (!THEMES[key]) {
    const m = Number(key);
    return { themes, months: sorted(months.includes(m) ? months.filter((x) => x !== m) : [...months, m]) };
  }
  if (!themes.includes(key)) return { themes: [...themes, key], months: sorted([...months, ...THEMES[key].months]) };
  const rest = themes.filter((t) => t !== key);
  const kept = rest.flatMap((t) => THEMES[t].months);
  return { themes: rest, months: months.filter((m) => !THEMES[key].months.includes(m) || kept.includes(m)) };
}
/** 백업에서 온 값을 검사한다 */
const cleanSeason = (r) => ({
  fav: r.fav === true,
  months: MONTHS.filter((m) => Array.isArray(r.months) && r.months.includes(m)),
  themes: Object.keys(THEMES).filter((t) => Array.isArray(r.themes) && r.themes.includes(t)),
  when: typeof r.when === 'string' ? r.when.slice(0, 100) : '',
});
/** 장소 하나의 일부만 바꿔 저장한다 */
async function patchPlace(id, changes) {
  const next = { ...findPlace(id), ...changes, updatedAt: Date.now() };
  try {
    await tx('readwrite', (store) => { store.put(next); });
    const p = findPlace(id);
    if (p) Object.assign(p, next);
    return true;
  } catch (err) { saveError(err); return false; }
}

/* ---------- 주요 장소 별 ---------- */
const favButton = (p, cls) => `<button type="button" data-fav="${esc(p.id)}" aria-pressed="${Boolean(p.fav)}" aria-label="${esc(p.name)} 주요 장소" class="${cls} flex h-11 w-11 shrink-0 items-center justify-center ${p.fav ? 'text-amber-500' : 'text-neutral-300'}">${icon('star').replace('fill="none"', p.fav ? 'fill="currentColor"' : 'fill="none"')}</button>`;
async function toggleFav(btn) {
  const p = findPlace(btn.dataset.fav);
  if (!p || !await patchPlace(p.id, { fav: !p.fav })) return;
  const box = document.createElement('div');
  box.innerHTML = favButton(findPlace(p.id), '');
  btn.replaceWith(box.firstElementChild);
  renderMarkers();
  toast(findPlace(p.id).fav ? '주요 장소로 표시했어요' : '주요 장소에서 뺐어요');
}

/* ---------- 기록 화면의 '언제 가면 좋아요?' ---------- */
function renderSeasonInput() {
  const chip = (key, on, label) => `<button type="button" data-season="${key}" aria-pressed="${on}" class="h-11 rounded-xl text-sm font-medium ${on ? 'bg-neutral-900 text-white' : 'bg-neutral-100 text-neutral-600'}">${label}</button>`;
  $('#season-input').innerHTML = `
    <div class="grid grid-cols-5 gap-1.5">${Object.entries(THEMES).map(([k, t]) => chip(k, draft.themes.includes(k), t.label)).join('')}</div>
    <div class="grid grid-cols-6 gap-1.5">${MONTHS.map((m) => chip(m, draft.months.includes(m), `${m}월`)).join('')}</div>`;
}

/* ---------- 계절 화면 ---------- */
let seasonKey = String(new Date().getMonth() + 1);
let seasonScroll = 0;

function renderSeason() {
  const key = seasonKey;
  const name = seasonName(key);
  const good = places.filter((p) => inSeason(p, key))
    .sort((a, b) => Boolean(b.fav) - Boolean(a.fav) || a.region.localeCompare(b.region, 'ko') || a.name.localeCompare(b.name, 'ko'));
  const been = THEMES[key] ? [] : places.filter((p) => !isWish(p) && p.date && Number(p.date.slice(5, 7)) === Number(key) && !inSeason(p, key))
    .sort((a, b) => b.date.localeCompare(a.date));
  const trips = courses.filter((c) => {
    const stops = courseStops(c);
    return stops.length && ((!THEMES[key] && c.start && Number(c.start.slice(5, 7)) === Number(key)) || stops.filter((p) => inSeason(p, key)).length * 2 >= stops.length);
  });
  const row = (p) => `<li><a href="#detail/${esc(p.id)}" class="block py-3 active:bg-neutral-50">
    <span class="flex items-center gap-3">${placeSummary(p)}</span>
    ${p.when || seasonText(p) ? `<span class="mt-1.5 block break-words pl-[76px] text-sm text-neutral-700">${[p.when && `<b class="font-semibold">${esc(p.when)}</b>`, esc(seasonText(p))].filter(Boolean).join(' · ')}</span>` : ''}</a></li>`;
  const el = $('#view-season');
  el.innerHTML = `
    <div class="flex flex-col gap-6 px-4 pb-10 pt-5">
      <h1 class="text-xl font-bold">언제 어디로 갈까</h1>
      <div class="flex flex-col gap-2">
        <div class="grid grid-cols-5 gap-1.5">${Object.entries(THEMES).map(([k, t]) => `
          <button type="button" data-key="${k}" aria-pressed="${k === key}" class="flex h-14 flex-col items-center justify-center rounded-xl text-sm font-semibold ${k === key ? 'text-white' : 'bg-neutral-100'}" style="${k === key ? 'background' : 'color'}:${t.color}">${t.label}<span class="text-xs font-normal">${places.filter((p) => inSeason(p, k)).length}곳</span></button>`).join('')}</div>
        <div class="grid grid-cols-6 gap-1.5">${MONTHS.map((m) => `
          <button type="button" data-key="${m}" aria-pressed="${String(m) === key}" class="flex h-12 flex-col items-center justify-center rounded-xl text-sm font-medium ${String(m) === key ? 'bg-neutral-900 text-white' : 'bg-neutral-100 text-neutral-700'}">${m}월<span class="text-xs font-normal opacity-70">${places.filter((p) => inSeason(p, m)).length || '-'}</span></button>`).join('')}</div>
      </div>
      <section>
        <h2 class="text-lg font-bold">${seasonAt(key)} 가면 좋은 곳 <span class="text-neutral-500">${good.length}</span></h2>
        <div class="mt-3 flex gap-2">
          <button type="button" data-act="choose" class="h-11 flex-1 rounded-xl bg-neutral-900 font-medium text-white">장소 고르기</button>
          ${good.length ? '<button type="button" data-act="map" class="h-11 flex-1 rounded-xl bg-neutral-100 font-medium">지도에서 보기</button>' : ''}
        </div>
        ${good.length ? `<ul class="mt-2 divide-y divide-neutral-100">${good.map(row).join('')}</ul>`
          : `<p class="py-6 text-center text-sm leading-relaxed text-neutral-500">장소 고르기를 눌러<br>${seasonAt(key)} 가고 싶은 곳을 골라 두세요</p>`}
      </section>
      ${trips.length ? `<section><h2 class="text-lg font-bold">${name} 코스</h2>
        <ul class="divide-y divide-neutral-100">${trips.map((c) => `<li><a href="#course/${esc(c.id)}" class="block py-3 active:bg-neutral-50">
          <span class="block truncate font-semibold">${esc(courseName(c))}</span><span class="mt-0.5 block text-sm text-neutral-500">${courseMeta(c)}</span></a></li>`).join('')}</ul></section>` : ''}
      ${been.length ? `<section><h2 class="text-lg font-bold">${name}에 다녀온 곳 <span class="text-neutral-500">${been.length}</span></h2>
        <ul class="divide-y divide-neutral-100">${been.map(row).join('')}</ul></section>` : ''}
    </div>`;
  el.onclick = (e) => {
    const btn = e.target.closest('button');
    if (!btn) return;
    if (btn.dataset.key) { seasonKey = btn.dataset.key; renderSeason(); el.scrollTop = 0; }
    if (btn.dataset.act === 'choose') chooseSeason(key);
    if (btn.dataset.act === 'map') {
      setFilter(`when-${key}`);
      map.fit(good, [140, 60, 80, 60], 14);
      location.hash = '#map';
    }
  };
}
/** 여러 장소를 이어서 눌러 한 번에 표시하는 창 */
function chooseSeason(key) {
  const dlg = $('#dialog');
  dlg.innerHTML = `
    <h2 id="dialog-title" class="text-lg font-semibold">${seasonAt(key)} 가면 좋은 곳</h2>
    <div class="mt-3 grid grid-cols-2 gap-2">
      <select aria-label="지역" class="h-11 min-w-0 rounded-xl bg-neutral-100 px-3 text-base outline-none focus:ring-2 focus:ring-neutral-900"></select>
      <input type="search" placeholder="이름 검색" aria-label="장소 검색" class="h-11 min-w-0 ${inputCls}">
    </div>
    <ul class="mt-2 h-[46vh] divide-y divide-neutral-100 overflow-y-auto"></ul>
    <button type="button" data-close class="mt-3 h-11 w-full rounded-xl bg-neutral-900 font-medium text-white">완료</button>`;
  const [region, input, list] = [$('select', dlg), $('input', dlg), $('ul', dlg)];
  renderRegions(region, places);
  const item = (p) => {
    const on = inSeason(p, key);
    return `<button type="button" data-id="${esc(p.id)}" aria-pressed="${on}" class="flex w-full items-center gap-3 py-2.5 text-left active:bg-neutral-50">
      <span class="flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-sm font-bold ${on ? 'bg-neutral-900 text-white' : 'ring-1 ring-neutral-300'}">${on ? '✓' : ''}</span>
      <span class="min-w-0 flex-1"><span class="block truncate font-medium">${esc(p.name)}</span><span class="block truncate text-sm text-neutral-500">${[p.region, seasonText(p)].filter(Boolean).map(esc).join(' · ')}</span></span></button>`;
  };
  const draw = () => {
    const q = input.value.trim();
    const rows = places.filter((p) => !region.value || p.region === region.value).filter((p) => !q || textMatches([p.name, p.region], q))
      .sort((a, b) => Boolean(b.fav) - Boolean(a.fav) || a.region.localeCompare(b.region, 'ko') || a.name.localeCompare(b.name, 'ko'));
    list.innerHTML = rows.map((p) => `<li>${item(p)}</li>`).join('') || `<li class="py-10 text-center text-sm text-neutral-500">${places.length ? '맞는 장소가 없어요' : '아직 기록한 장소가 없어요'}</li>`;
    list.scrollTop = 0;
  };
  draw();
  input.oninput = region.onchange = draw;
  dlg.oncancel = null;
  dlg.onclose = () => { dlg.onclose = null; renderMarkers(); if (currentHash === '#season') renderSeason(); };
  dlg.onclick = async (e) => {
    if (e.target.closest('[data-close]')) { dlg.close(); return; }
    const btn = e.target.closest('[data-id]');
    if (!btn || btn.disabled) return;
    btn.disabled = true;
    const { id } = btn.dataset;
    await patchPlace(id, toggleSeason(findPlace(id), key));
    if (btn.isConnected) btn.parentElement.innerHTML = item(findPlace(id));
  };
  dlg.showModal();
}
