'use strict';
/* 언제 가면 좋은지와 주요 장소. app.js보다 먼저 불러오며, 공용 함수($, esc, tx, findPlace 등)는 app.js에 있다.
   장소에 더해지는 것: { fav: 주요 장소, themes: [고른 계절, SEASONS의 이름], months: [따로 고른 달 1~12], when: 짧은 메모 }.
   예전 기록에는 없을 수 있다 */

const SEASONS = {
  spring: { label: '봄', at: '봄에', months: [3, 4, 5], color: '#db2777' },
  summer: { label: '여름', at: '여름에', months: [6, 7, 8], color: '#0369a1' },
  fall: { label: '가을', at: '가을에', months: [9, 10, 11], color: '#c2410c' },
  winter: { label: '겨울', at: '겨울에', months: [12, 1, 2], color: '#475569' },
  always: { label: '언제나', at: '언제 가도', months: [], color: '#15803d' },
};
const MONTHS = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12];
const monthsOf = (p) => p.months || [];
const themesOf = (p) => p.themes || [];
const isAlways = (p) => themesOf(p).includes('always');
const sortMonths = (list) => MONTHS.filter((m) => list.includes(m));
const seasonOfMonth = (m) => Object.keys(SEASONS).find((k) => SEASONS[k].months.includes(Number(m)));
/** 그 계절이나 달을 골라 둔 곳인지. key: 계절 이름 또는 '1'~'12'. '언제나'인 곳은 언제나에만 든다 */
function inSeason(p, key) {
  if (key === 'always' || isAlways(p)) return key === 'always' && isAlways(p);
  if (SEASONS[key]) return themesOf(p).includes(key) || monthsOf(p).some((m) => SEASONS[key].months.includes(m));
  return monthsOf(p).includes(Number(key)) || themesOf(p).includes(seasonOfMonth(key));
}
const seasonAt = (key) => SEASONS[key]?.at || `${key}월에`;
const seasonTitle = (key) => (key === 'always' ? '언제 가도 좋은 곳' : `${seasonAt(key)} 가면 좋은 곳`);

/** [3,4] → "3~4월", [12,1,2] → "12~2월" */
function monthRange(months) {
  if (months.length === 12) return '1~12월';
  const has = (m) => months.includes((m + 11) % 12 + 1);
  return MONTHS.filter((m) => has(m) && !has(m - 1)).map((from) => {
    let to = from;
    while (has(to + 1)) to += 1;
    return to === from ? `${from}월` : `${from}~${(to + 11) % 12 + 1}월`;
  }).join(', ');
}
function seasonText(p) {
  if (isAlways(p)) return '언제나';
  const themes = themesOf(p);
  const extra = monthsOf(p).filter((m) => !themes.includes(seasonOfMonth(m))); // 고른 계절에 이미 든 달은 다시 쓰지 않는다
  return [themes.map((t) => SEASONS[t]?.label).filter(Boolean).join(', '), monthRange(extra)].filter(Boolean).join(' · ');
}
/** 검색에 쓰는 종류 이름. "식당·카페"는 "식당"과 "카페" 어느 쪽으로도 찾는다 */
const KIND_WORDS = { 축제: 'festival', 맛집: 'food', 호텔: 'stay' };
const kindOf = (w) => KIND_WORDS[w] || Object.keys(CATS).find((k) => CATS[k].label === w || CATS[k].label.split('·').includes(w));
/** "여수 4월", "봄", "여수 숙소"처럼 때나 종류를 섞어 써도 찾는다. "1월"로 11월인 곳이 나오지 않게 달은 따로 견준다.
    "2025년"이나 "2025"는 그해에 다녀온 곳, "2025년 4월"은 그달에 다녀온 곳이다 */
function matchesQuery(p, q) {
  const isMonth = (w) => /^([1-9]|1[0-2])월$/.test(w);
  const isName = (w) => Object.values(SEASONS).some((s) => s.label === w);
  const isYear = (w) => /^(19|20)\d\d년?$/.test(w);
  const written = [p.name, p.region, p.summary, p.memo, p.when || ''];
  let words = q.trim().split(/\s+/).filter(Boolean);
  const years = words.filter(isYear);
  if (years.length) {
    const months = words.filter(isMonth);
    const went = visitsOf(p).some((d) => years.some((y) => d.startsWith(y.slice(0, 4))) && (!months.length || months.includes(`${Number(d.slice(5, 7))}월`)));
    if (!went && !textMatches(written, [...years, ...months].join(' '))) return false;
    words = words.filter((w) => !isYear(w) && !isMonth(w));
  }
  if (!words.every((w) => !kindOf(w) || p.category === kindOf(w) || textMatches(written, w))) return false;
  words = words.filter((w) => !kindOf(w));
  const onTime = words.filter((w) => isMonth(w) || isName(w)).every((w) => {
    const key = isMonth(w) ? w.slice(0, -1) : Object.keys(SEASONS).find((k) => SEASONS[k].label === w);
    return inSeason(p, key) || (isMonth(w) ? new RegExp(`(^|[^0-9])${w}`).test(written.join('\n')) : textMatches(written, w));
  });
  const rest = words.filter((w) => !isMonth(w) && !isName(w)).join(' ');
  return onTime && (!rest || textMatches(written, rest));
}

/** 버튼이 켜져 보이는지. 계절을 고르면 그 달들도 켜져 보인다 */
const chipOn = (p, key) => (SEASONS[key] ? key === 'always' || !isAlways(p) ? themesOf(p).includes(key) : false : inSeason(p, key));
/** 버튼을 누른 결과. 계절을 켰다 꺼도 따로 고른 달은 남는다 */
function toggleSeason(p, key) {
  const months = monthsOf(p);
  const themes = themesOf(p);
  const some = themes.filter((t) => t !== 'always');
  if (key === 'always') return { months, themes: isAlways(p) ? some : [...themes, 'always'] };
  if (SEASONS[key]) return { months, themes: chipOn(p, key) ? some.filter((t) => t !== key) : [...some.filter((t) => t !== key), key] };
  const m = Number(key);
  if (!chipOn(p, key)) return { themes: some, months: sortMonths([...months, m]) };
  const season = seasonOfMonth(m);
  const whole = themes.includes(season) ? SEASONS[season].months : []; // 봄에서 3월만 빼면 4월과 5월이 남는다
  return { themes: some.filter((t) => t !== season), months: sortMonths([...months, ...whole].filter((x) => x !== m)) };
}
/** 장소 고르기에서 켜고 끈 결과. 끄면 그 계절의 달도 함께 뺀다 */
function chooseToggle(p, key) {
  if (!inSeason(p, key) || !SEASONS[key] || key === 'always') return toggleSeason(p, key);
  return { themes: themesOf(p).filter((t) => t !== key), months: monthsOf(p).filter((m) => !SEASONS[key].months.includes(m)) };
}

/** 첫 판의 벚꽃·꽃·단풍·눈은 달과 메모로 옮긴다 */
const OLD_THEMES = { blossom: ['벚꽃', [3, 4]], flower: ['꽃', [4, 5, 6]], autumn: ['단풍', [10, 11]], snow: ['눈', [12, 1, 2]] };
function tidySeason({ months, themes, when }) {
  for (const [key, [word, usual]] of Object.entries(OLD_THEMES)) {
    if (!themes.includes(key)) continue;
    themes = themes.filter((t) => t !== key);
    if (!usual.some((m) => months.includes(m))) months = sortMonths([...months, ...usual]);
    if (!when.includes(word)) when = [word, when].filter(Boolean).join(', ').slice(0, 100);
  }
  return { months, themes, when };
}
/** 저장돼 있던 값이나 백업에서 온 값을 검사한다 */
function cleanSeason(r) {
  const known = [...Object.keys(SEASONS), ...Object.keys(OLD_THEMES)];
  return {
    fav: r.fav === true,
    ...tidySeason({
      months: MONTHS.filter((m) => Array.isArray(r.months) && r.months.includes(m)),
      themes: known.filter((t) => Array.isArray(r.themes) && r.themes.includes(t)),
      when: typeof r.when === 'string' ? r.when.slice(0, 100) : '',
    }),
  };
}
const hasOldSeason = (p) => themesOf(p).some((t) => OLD_THEMES[t]);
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
  box.innerHTML = favButton(findPlace(p.id), btn.classList.contains('mr-1') ? 'mr-1' : '');
  btn.replaceWith(box.firstElementChild);
  renderMarkers();
  toast(findPlace(p.id).fav ? '주요 장소로 표시했어요' : '주요 장소에서 뺐어요');
}

/* ---------- '언제 가면 좋아요?' 고르기. 기록 화면과 장소 화면이 함께 쓴다 ---------- */
function seasonChips(p) {
  const chip = (key, label) => {
    const on = chipOn(p, String(key));
    return `<button type="button" data-season="${key}" aria-pressed="${on}" class="h-11 whitespace-nowrap rounded-xl text-sm font-medium ${on ? 'bg-neutral-900 text-white' : 'bg-neutral-100 text-neutral-600'}">${label}</button>`;
  };
  return `
    <div class="grid gap-1.5" style="grid-template-columns:repeat(auto-fit,minmax(max(3rem,(100% - 1.6rem)/5),1fr))">${Object.entries(SEASONS).map(([k, s]) => chip(k, s.label)).join('')}</div>
    <div class="grid gap-1.5" style="grid-template-columns:repeat(auto-fit,minmax(max(2.3rem,(100% - 2rem)/6),1fr))">${MONTHS.map((m) => chip(m, `${m}월`)).join('')}</div>`;
}
function renderSeasonInput() { $('#season-input').innerHTML = seasonChips(draft); }

/** 장소 화면에서 바로 적는 창 */
function editSeason(id, done) {
  const dlg = $('#dialog');
  const p = findPlace(id);
  let now = { months: monthsOf(p), themes: themesOf(p) };
  dlg.innerHTML = `
    <form novalidate>
      <h2 id="dialog-title" class="text-lg font-semibold">언제 가면 좋아요?</h2>
      <div data-chips-box class="mt-4 flex flex-col gap-1.5">${seasonChips(now)}</div>
      <input name="when" maxlength="100" autocomplete="off" aria-label="언제 가면 좋은지 메모" placeholder="예: 4월 첫째 주 아침 일찍" value="${esc(p.when)}" class="mt-1.5 h-12 w-full ${inputCls}">
      <div class="mt-4 flex gap-2">
        <button type="button" data-close class="h-11 flex-1 rounded-xl bg-neutral-100 font-medium">취소</button>
        <button type="submit" class="h-11 flex-[2] rounded-xl bg-neutral-900 font-medium text-white">저장</button>
      </div>
    </form>`;
  dlg.oncancel = null;
  dlg.onclick = (e) => {
    if (e.target.closest('[data-close]')) { dlg.close(); return; }
    const btn = e.target.closest('[data-season]');
    if (!btn) return;
    now = toggleSeason(now, btn.dataset.season);
    $('[data-chips-box]', dlg).innerHTML = seasonChips(now);
  };
  $('form', dlg).onsubmit = async (e) => {
    e.preventDefault();
    const when = e.target.when.value.trim();
    dlg.close();
    if (await patchPlace(id, { ...now, when })) { renderMarkers(); toast('저장했어요'); done(); }
  };
  dlg.showModal();
}
/* ---------- 계절 화면 ---------- */
let seasonKey = String(new Date().getMonth() + 1);
let seasonScroll = 0;

function renderSeason() {
  const key = seasonKey;
  const isSeason = Boolean(SEASONS[key]);
  const mine = ownPlaces(); // 다녀온 곳과 가고 싶은 곳만. 기본 장소는 권하지 않는다
  const always = key === 'always' ? [] : mine.filter(isAlways).sort(myPos ? byNear : () => 0);
  const good = mine.filter((p) => inSeason(p, key))
    .sort(myPos ? byNear : (a, b) => Boolean(b.fav) - Boolean(a.fav) || a.region.localeCompare(b.region, 'ko') || a.name.localeCompare(b.name, 'ko'));
  const been = isSeason ? [] : places.filter((p) => !isWish(p) && visitsOf(p).some((d) => Number(d.slice(5, 7)) === Number(key)) && !inSeason(p, key))
    .sort(myPos ? byNear : (a, b) => b.date.localeCompare(a.date));
  const trips = courses.filter((c) => {
    const stops = courseStops(c);
    return stops.length && ((!isSeason && c.start && Number(c.start.slice(5, 7)) === Number(key)) || stops.filter((p) => inSeason(p, key)).length * 2 >= stops.length);
  });
  const row = (p) => `<li><a href="#detail/${esc(p.id)}" class="block py-3 active:bg-neutral-50">
    <span class="flex items-center gap-3">${placeSummary(p)}</span>
    ${myPos || p.when || seasonText(p) ? `<span class="mt-1.5 block break-words pl-[76px] text-sm text-neutral-700">${[myPos && `여기서 ${nearText(p)}`, p.when && `<b class="font-semibold">${esc(p.when)}</b>`, esc(seasonText(p))].filter(Boolean).join(' · ')}</span>` : ''}</a></li>`;
  const el = $('#view-season');
  el.innerHTML = `
    <div class="flex flex-col gap-6 px-4 pb-10 pt-5">
      <h1 class="text-xl font-bold">언제 어디로 갈까</h1>
      <div class="flex flex-col gap-2">
        <div class="grid grid-cols-5 gap-1.5">${Object.entries(SEASONS).map(([k, t]) => `
          <button type="button" data-key="${k}" aria-pressed="${k === key}" class="flex h-14 flex-col items-center justify-center rounded-xl text-sm font-semibold ${k === key ? 'text-white' : 'bg-neutral-100'}" style="${k === key ? 'background' : 'color'}:${t.color}">${t.label}<span class="text-xs font-normal">${mine.filter((p) => inSeason(p, k)).length}곳</span></button>`).join('')}</div>
        <div class="grid grid-cols-6 gap-1.5">${MONTHS.map((m) => `
          <button type="button" data-key="${m}" aria-pressed="${String(m) === key}" class="flex h-12 flex-col items-center justify-center rounded-xl text-sm font-medium ${String(m) === key ? 'bg-neutral-900 text-white' : 'bg-neutral-100 text-neutral-700'}">${m}월<span class="text-xs font-normal opacity-70">${mine.filter((p) => inSeason(p, m)).length || '-'}</span></button>`).join('')}</div>
      </div>
      <section>
        <h2 class="text-lg font-bold">${seasonTitle(key)} <span class="text-neutral-500">${good.length}</span></h2>
        <div class="mt-3 flex gap-2">
          <button type="button" data-act="choose" class="h-11 flex-1 rounded-xl bg-neutral-900 font-medium text-white">장소 고르기</button>
          ${good.length ? '<button type="button" data-act="map" class="h-11 flex-1 rounded-xl bg-neutral-100 font-medium">지도에서 보기</button>' : ''}
        </div>
        ${!good.length ? '' : myPos ? '<p class="mt-3 text-sm text-neutral-500">내 위치에서 가까운 순서</p>'
          : '<button type="button" data-act="near" class="mt-2 h-11 w-full rounded-xl bg-neutral-100 font-medium disabled:opacity-40">내 위치에서 가까운 순서로</button>'}
        ${good.length ? `<ul class="mt-2 divide-y divide-neutral-100">${good.map(row).join('')}</ul>`
          : `<p class="py-6 text-center text-sm leading-relaxed text-neutral-500">장소 고르기를 눌러 내 기록에서<br>${seasonTitle(key)}을 골라 두세요</p>`}
      </section>
      ${trips.length ? `<section><h2 class="text-lg font-bold">${SEASONS[key]?.label || `${key}월`} 코스</h2>
        <ul class="divide-y divide-neutral-100">${trips.map((c) => `<li><a href="#course/${esc(c.id)}" class="block py-3 active:bg-neutral-50">
          <span class="block truncate font-semibold">${esc(courseName(c))}</span><span class="mt-0.5 block text-sm text-neutral-500">${courseMeta(c)}</span></a></li>`).join('')}</ul></section>` : ''}
      ${always.length ? `<section><h2 class="text-lg font-bold">언제 가도 좋은 곳 <span class="text-neutral-500">${always.length}</span></h2>
        <ul class="divide-y divide-neutral-100">${always.map(row).join('')}</ul></section>` : ''}
      ${been.length ? `<section><h2 class="text-lg font-bold">${key}월에 다녀온 곳 <span class="text-neutral-500">${been.length}</span></h2>
        <ul class="divide-y divide-neutral-100">${been.map(row).join('')}</ul></section>` : ''}
    </div>`;
  el.onclick = (e) => {
    const btn = e.target.closest('button');
    if (!btn) return;
    if (btn.dataset.key) { seasonKey = btn.dataset.key; renderSeason(); el.scrollTop = 0; }
    if (btn.dataset.act === 'choose') chooseSeason(key);
    if (btn.dataset.act === 'near') { btn.disabled = true; btn.textContent = '위치 찾는 중…'; askMe().then((ok) => { if (!ok && currentHash === '#season') renderSeason(); }); }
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
    <h2 id="dialog-title" class="text-lg font-semibold">${seasonTitle(key)}</h2>
    <div class="mt-3 grid gap-2" style="grid-template-columns:repeat(auto-fit,minmax(7rem,1fr))">
      <select aria-label="지역" class="h-11 min-w-0 rounded-xl bg-neutral-100 px-3 text-base outline-none focus:ring-2 focus:ring-neutral-900"></select>
      <input type="search" placeholder="이름 검색" aria-label="장소 검색" class="h-11 min-w-0 ${inputCls}">
    </div>
    <ul class="mt-2 h-[46vh] divide-y divide-neutral-100 overflow-y-auto"></ul>
    <button type="button" data-close class="mt-3 h-11 w-full rounded-xl bg-neutral-900 font-medium text-white">완료</button>`;
  const [region, input, list] = [$('select', dlg), $('input', dlg), $('ul', dlg)];
  renderRegions(region, ownPlaces());
  const item = (p) => {
    const on = inSeason(p, key);
    return `<button type="button" data-id="${esc(p.id)}" aria-pressed="${on}" class="flex w-full items-center gap-3 py-2.5 text-left active:bg-neutral-50">
      <span class="flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-sm font-bold ${on ? 'bg-neutral-900 text-white' : 'ring-1 ring-neutral-300'}">${on ? '✓' : ''}</span>
      <span class="min-w-0 flex-1"><span class="block truncate font-medium">${esc(p.name)}</span><span class="block truncate text-sm text-neutral-500">${[p.region, seasonText(p)].filter(Boolean).map(esc).join(' · ')}</span></span></button>`;
  };
  const draw = () => {
    const q = input.value.trim();
    const rows = ownPlaces().filter((p) => !region.value || p.region === region.value).filter((p) => !q || matchesQuery(p, q))
      .sort((a, b) => Boolean(b.fav) - Boolean(a.fav) || a.region.localeCompare(b.region, 'ko') || a.name.localeCompare(b.name, 'ko'));
    list.innerHTML = rows.map((p) => `<li>${item(p)}</li>`).join('') || `<li class="py-10 text-center text-sm text-neutral-500">${ownPlaces().length ? '맞는 장소가 없어요' : '아직 기록한 장소가 없어요'}</li>`;
    list.scrollTop = 0;
  };
  draw();
  input.oninput = region.onchange = draw;
  dlg.oncancel = null;
  dlg.onclose = () => { if (dlg.open) return; dlg.onclose = null; renderMarkers(); if (currentHash === '#season') renderSeason(); };
  dlg.onclick = async (e) => {
    if (e.target.closest('[data-close]')) { dlg.close(); return; }
    const btn = e.target.closest('[data-id]');
    if (!btn || btn.disabled) return;
    btn.disabled = true;
    const { id } = btn.dataset;
    await patchPlace(id, chooseToggle(findPlace(id), key));
    if (btn.isConnected) btn.parentElement.innerHTML = item(findPlace(id));
  };
  dlg.showModal();
}
