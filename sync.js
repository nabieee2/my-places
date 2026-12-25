'use strict';
/* 기기끼리 기록 맞추기(Firebase). app.js보다 먼저 불러오며, 공용 함수($, esc, tx, reload 등)는 app.js에 있다.
   기록은 늘 이 기기에 먼저 저장하고, 서버와는 나중에 맞춘다. 인터넷이 없거나 서버가 안 돼도 앱은 그대로 쓴다.
   서버: users/{uid}/items/{p_장소 id | c_코스 id} = { d: 기록 JSON, at: 고친 때, gone: 지웠는지, t: 서버 시각 }, users/{uid}/photos/{id} = { b }
   이 기기: photos 저장소의 'sync' 한 칸 = { uid, base: { 키: 마지막으로 맞춘 모습 }, up: [서버에 있는 사진], cursor, at } */

// 공개용 연결 정보. 기록은 서버 규칙이 주인 계정에만 열어 준다
const FIREBASE = { apiKey: 'AIzaSyAf8daKJtnFdTlejigootb2gb62igtr20I', authDomain: 'my-places-d6056.firebaseapp.com', projectId: 'my-places-d6056', appId: '1:85892017149:web:d62a60768c3b2c58f60794' };
const FIREBASE_SDK = 'https://www.gstatic.com/firebasejs/13.5.1/firebase-';
const SYNC_ID = 'sync';
const SYNC_EVERY = 60000;

let syncServer = null; // 준비되면 { pull, push, getPhoto, putPhoto, dropPhotos, signIn, signOut }
let syncLoading = null;
let syncUser = null; // { uid, email }
let syncOn = false; // 이 기기가 맞추기를 시작했는지
let syncBusy = false;
let syncAgain = false;
let syncTimer;
let syncError = '';
let syncAt = 0;

/* ---------- 서버 ---------- */
function loadServer() {
  syncLoading ??= (async () => {
    const [app, auth, fs] = await Promise.all(['app', 'auth', 'firestore-lite'].map((x) => import(`${FIREBASE_SDK}${x}.js`)));
    const fire = app.initializeApp(FIREBASE);
    const login = auth.getAuth(fire);
    login.languageCode = 'ko';
    const db = fs.getFirestore(fire);
    const at = (...path) => fs.doc(db, 'users', syncUser.uid, ...path);
    syncServer = {
      /** cursor([초, 나노초]) 뒤에 바뀐 것. wide면 5분 앞부터 다시 본다 */
      async pull(cursor, wide) {
        const items = fs.collection(db, 'users', syncUser.uid, 'items');
        const from = cursor && new fs.Timestamp(cursor[0] - (wide ? 300 : 0), cursor[1]);
        const snap = await fs.getDocs(from ? fs.query(items, fs.where('t', '>', from), fs.orderBy('t')) : fs.query(items, fs.orderBy('t')));
        return snap.docs.map((x) => { const { d, at: time, gone, t } = x.data(); return { key: x.id, d, at: time, gone, t: [t.seconds, t.nanoseconds] }; });
      },
      async push(rows) {
        const batch = fs.writeBatch(db);
        rows.forEach(({ key, d, at: time, gone }) => batch.set(at('items', key), { d, at: time, gone, t: fs.serverTimestamp() }));
        await batch.commit();
      },
      async getPhoto(id) {
        const snap = await fs.getDoc(at('photos', id));
        return snap.exists() ? new Blob([snap.data().b.toUint8Array()], { type: 'image/jpeg' }) : null;
      },
      async putPhoto(id, blob) { await fs.setDoc(at('photos', id), { b: fs.Bytes.fromUint8Array(new Uint8Array(await blob.arrayBuffer())) }); },
      async dropPhotos(ids) {
        const batch = fs.writeBatch(db);
        ids.forEach((id) => batch.delete(at('photos', id)));
        await batch.commit();
      },
      async signIn() {
        const provider = new auth.GoogleAuthProvider();
        provider.setCustomParameters({ prompt: 'select_account' }); // 여럿이 쓰는 PC에서 다른 사람 계정으로 들어가지 않게 늘 고른다
        syncUser = (await auth.signInWithPopup(login, provider)).user;
      },
      signOut: () => auth.signOut(login),
    };
    await login.authStateReady();
    syncUser = login.currentUser;
    auth.onAuthStateChanged(login, (user) => { syncUser = user; drawSync(); });
  })();
  syncLoading.catch(() => { syncLoading = null; });
  return syncLoading;
}

/* ---------- 견주기 ---------- */
/** 기록의 지금 모습. 고칠 때마다 달라진다 */
const sigOf = (x) => `${x.updatedAt}${x.photos?.length ? `/${x.photos.join()}` : ''}`;
const keyOf = (x) => (Array.isArray(x.days) ? 'c_' : 'p_') + x.id;
/** 서버에서 온 것을 검사한다. 읽을 수 없으면 null */
function readRow({ key, d, at, gone, t }) {
  if (gone) return { key, at, gone: true, sig: `x${at}`, t };
  try {
    const raw = JSON.parse(d);
    const item = key.startsWith('c_') ? cleanCourse(raw, () => true) : cleanPlace(raw);
    if (!item || keyOf(item) !== key) return null;
    if (!item.days) item.photos = (Array.isArray(raw.photos) ? raw.photos : []).filter((id) => /^[a-z0-9_-]{1,40}$/i.test(id)).slice(0, MAX_PHOTOS);
    return { key, at: item.updatedAt, item, sig: sigOf(item), t };
  } catch { return null; }
}
/** 서버의 변경(rows)을 이 기기의 기록(mine)에 합친 결과. 저장은 하지 않는다.
    한쪽만 고쳤으면 고친 쪽, 둘 다 고쳤으면 나중에 고친 쪽을 남긴다. first: 처음 맞추는 기기라 번호가 다른 같은 장소도 하나로 합친다 */
function mergeRows(rows, mine, oldBase, first = false) {
  const items = new Map(mine.map((x) => [keyOf(x), x]));
  const base = { ...oldBase };
  const put = new Map();
  const del = new Set();
  const count = { there: 0, joined: [], differ: [] };
  const known = new Set(rows.map((r) => r.key));
  const used = new Set();
  const swap = new Map(); // 합쳐져 사라지는 장소 번호 → 남는 번호
  for (const r of rows) {
    if (r.sig === base[r.key]) continue;
    const here = items.get(r.key);
    const before = base[r.key];
    base[r.key] = r.sig;
    if (here && sigOf(here) === r.sig) continue;
    if (first && here && !r.gone && here.updatedAt) count.differ.push(here.name || '이름 없는 코스');
    if (here && sigOf(here) !== before && here.updatedAt > r.at) continue; // 이 기기에서 나중에 고쳤다. 곧 서버로 올린다
    if (r.gone) { if (here) { del.add(r.key); items.delete(r.key); } continue; }
    let next = r.item;
    if (!here && first && !next.preset && !next.days) {
      const same = mine.find((p) => {
        if (p.days || p.preset || known.has(keyOf(p)) || used.has(p.id) || plain(p.name) !== plain(next.name)) return false;
        const gap = metersBetween(p, next);
        return gap < 2000 || (gap < 30000 && p.region && p.region === next.region);
      });
      if (same) {
        used.add(same.id);
        swap.set(same.id, next.id);
        count.joined.push(next.name);
        del.add(keyOf(same));
        items.delete(keyOf(same));
        const [a, b] = same.updatedAt > next.updatedAt ? [same, next] : [next, same];
        const text = (p) => JSON.stringify([p.name, p.category, p.status, visitsOf(p), p.rating, p.revisit, Boolean(p.fav), monthsOf(p), themesOf(p), p.when, p.summary, p.memo, p.photos.length]);
        const joined = same.createdAt === next.createdAt ? a : joinPlace(a, b);
        if (text(joined) !== text(next)) next = { ...joined, id: next.id };
      }
    }
    if (!next.preset && (!here || here.preset) && ![...swap.values()].includes(next.id)) count.there++;
    put.set(r.key, next);
    items.set(r.key, next);
  }
  if (swap.size) {
    for (const [key, c] of items) {
      if (!c.days?.flat().some((id) => swap.has(id))) continue;
      const next = { ...c, days: c.days.map((d) => d.map((id) => swap.get(id) ?? id)) };
      items.set(key, next);
      put.set(key, next);
    }
  }
  for (const [key, x] of items) if (x.preset && !x.updatedAt) base[key] ??= '0'; // 손대지 않은 기본 장소는 기기마다 있으니 올리지 않고, 지웠을 때만 알린다
  return { items, base, put, del, count };
}
/** 이 기기에서 바뀌어 서버에 올릴 것 */
function changesOf(mine, base) {
  const now = Date.now();
  const rows = [];
  const keys = new Set();
  for (const x of mine) {
    const key = keyOf(x);
    keys.add(key);
    if (base[key] === sigOf(x) || (x.days && courseIsEmpty(x)) || (x.preset && !x.updatedAt && base[key] === undefined)) continue;
    rows.push({ key, d: JSON.stringify(x), at: x.updatedAt, gone: false, sig: sigOf(x), photos: x.photos || [] });
  }
  for (const [key, sig] of Object.entries(base)) if (!keys.has(key) && !sig.startsWith('x')) rows.push({ key, d: '', at: now, gone: true, sig: `x${now}`, photos: [] });
  return rows;
}

/* ---------- 맞추기 ---------- */
const syncRecord = async () => (await loadPhotos([SYNC_ID]))[0] || null;
async function readMine() {
  const [a, b] = await tx('readonly', (store, _, courseStore) => [store.getAll(), courseStore.getAll()]);
  return [...a.result, ...b.result];
}
/** 기록 칸을 고친다. 그 사이 초기화로 사라졌으면 되살리지 않는다 */
const patchRecord = (change) => tx('readwrite', (_, photos) => {
  const req = photos.get(SYNC_ID);
  req.onsuccess = () => { if (req.result) photos.put(change(req.result)); };
});
/** 쓰는 중인 화면을 갑자기 바꾸지 않는다 */
const isEditing = () => Boolean(draft || currentHash.startsWith('#course-edit') || $('dialog[open]'));
const later = (a, b) => (!a || b[0] > a[0] || (b[0] === a[0] && b[1] > a[1]) ? b : a);

/** first: 처음 맞추기, wide: 조금 앞부터 다시 보기, quiet: 이 기기에서 바뀐 것이 있을 때만 */
async function syncOnce({ first = false, wide = false, quiet = false } = {}) {
  const { uid } = syncUser;
  let record = await syncRecord();
  if (record && record.uid !== uid) { if (!first) return null; record = null; }
  if (!record && !first) return null;
  if (record) first = false;
  if (quiet && !changesOf(await readMine(), record.base).length) return null;

  const rows = (await syncServer.pull(record?.cursor, wide)).map((x) => ({ x, r: readRow(x) }));
  const cursor = rows.reduce((max, { x }) => later(max, x.t), record?.cursor || null);
  const known = record?.base || {};
  const fresh = rows.map(({ r }) => r).filter((r) => r && r.sig !== known[r.key]);
  if (fresh.length && isEditing()) { syncAgain = true; return null; } // 다 쓰고 나면 다시 한다

  // 사진을 먼저 받아 둔다. 사진 없이 장소만 들어오면, 그 장소를 고칠 때 사진이 빠진다
  const wanted = [...new Set(fresh.flatMap((r) => r.item?.photos || []))];
  const have = new Set((await loadPhotos(wanted)).map((p) => p.id));
  const got = [];
  for (const id of wanted.filter((x) => !have.has(x))) {
    const blob = await syncServer.getPhoto(id);
    if (blob) got.push({ id, blob });
  }
  if (syncUser?.uid !== uid || (fresh.length && isEditing())) { syncAgain = true; return null; }

  let result = null;
  await tx('readwrite', (store, photos, courseStore) => {
    const a = store.getAll();
    const b = courseStore.getAll();
    const c = photos.get(SYNC_ID);
    c.onsuccess = () => {
      if (!first && !c.result) return; // 그 사이 초기화했다
      const mine = [...a.result, ...b.result];
      result = mergeRows(fresh, mine, c.result?.uid === uid ? c.result.base : {}, first);
      result.before = mine;
      const storeOf = (key) => (key.startsWith('c_') ? courseStore : store);
      result.del.forEach((key) => storeOf(key).delete(key.slice(2)));
      result.put.forEach((x, key) => storeOf(key).put(x));
      got.forEach((p) => photos.put(p));
      const refs = new Set([...result.items.values()].flatMap((x) => x.photos || []));
      mine.flatMap((x) => x.photos || []).filter((id) => !refs.has(id)).forEach((id) => photos.delete(id));
      photos.put({ id: SYNC_ID, uid, base: result.base, up: [...new Set([...(c.result?.up || []), ...wanted])], cursor, at: Date.now() });
    };
  });
  if (!result) return null;
  syncOn = true;
  if (result.put.size || result.del.size) {
    await reload();
    await dropTwins();
    if (currentHash !== '#map' && !isEditing()) render();
  }
  await pushChanges(uid);
  syncAt = Date.now();
  await patchRecord((r) => ({ ...r, at: syncAt }));
  return result;
}
async function pushChanges(uid) {
  const record = await syncRecord();
  if (!record || syncUser?.uid !== uid) return;
  const mine = await readMine();
  const changes = changesOf(mine, record.base);
  const up = new Set(record.up);
  const refs = new Set(mine.flatMap((x) => x.photos || []));
  for (const id of new Set(changes.flatMap((r) => r.photos))) { // 사진이 먼저 올라가 있어야 다른 기기가 받을 수 있다
    if (up.has(id)) continue;
    const [photo] = await loadPhotos([id]);
    if (!photo) continue;
    let { blob } = photo;
    try { await blob.arrayBuffer(); } catch (err) { console.error(err); continue; } // 읽지 못하는 사진 한 장 때문에 다른 기록까지 멈추지 않게
    for (const size of [1280, 1024, 800]) { if (blob.size < 950000 && blob.type === 'image/jpeg') break; blob = await resizeImage(photo.blob, size); } // 서버는 한 칸에 1MB까지만 받는다
    await syncServer.putPhoto(id, blob);
    await patchRecord((r) => ({ ...r, up: [...new Set([...r.up, id])] }));
  }
  for (let i = 0; i < changes.length; i += 100) {
    const part = changes.slice(i, i + 100);
    await syncServer.push(part);
    await patchRecord((r) => ({ ...r, base: { ...r.base, ...Object.fromEntries(part.map((x) => [x.key, x.sig])) } }));
  }
  const unused = record.up.filter((id) => !refs.has(id)).slice(0, 100);
  if (unused.length) {
    await syncServer.dropPhotos(unused);
    await patchRecord((r) => ({ ...r, up: r.up.filter((id) => !unused.includes(id)) }));
  }
}
/** 한 번에 하나씩만 맞춘다. 못 하면 이유를 남기고 다음에 다시 한다 */
async function runSync(options = {}) {
  if (!syncServer || !syncUser || !db || (!syncOn && !options.first)) return null;
  if (syncBusy) { syncAgain = true; return null; }
  syncBusy = true;
  syncAgain = false;
  if (!options.quiet) drawSync();
  let result = null;
  try {
    result = await syncOnce(options);
    syncError = '';
  } catch (err) {
    console.error(err);
    syncError = !navigator.onLine ? '인터넷이 연결되면 다시 맞춰요.'
      : err?.code === 'permission-denied' ? '이 계정으로는 쓸 수 없어요. 로그아웃하고 내 계정으로 다시 로그인해 주세요.'
      : err?.code === 'resource-exhausted' ? '오늘 무료로 쓸 수 있는 양을 다 썼어요. 내일 다시 맞춰요.'
      : '서버에 연결하지 못했어요. 잠시 뒤 다시 맞춰요.';
    if (options.first) throw err;
  } finally {
    syncBusy = false;
    drawSync();
  }
  if (syncAgain && !syncError) touchSync(5000);
  return result;
}
/** 이 기기에 무언가 저장될 때마다 불린다 */
function touchSync(delay = 1500) {
  if (!syncOn || !syncServer) return;
  clearTimeout(syncTimer);
  syncTimer = setTimeout(() => runSync({ quiet: !syncAgain }), delay);
}
/** 로그인이 풀렸거나 며칠째 못 맞췄으면 한 번 알린다. 설정을 열기 전에는 알 수 없어서다. 직접 로그아웃했으면 말하지 않는다 */
let syncWarned = false;
function warnSync() {
  if (syncWarned || !syncOn || !navigator.onLine || prefs.get('syncOut', '') || $('dialog[open]')) return;
  const lost = syncServer && !syncUser;
  if (!lost && !(syncError && Date.now() - syncAt > 3 * DAY)) return;
  syncWarned = true;
  toast(lost ? '로그인이 풀려서 다른 기기와 맞추지 못하고 있어요. 설정에서 다시 로그인해 주세요.' : '며칠째 다른 기기와 맞추지 못했어요. 설정에서 확인해 주세요.');
}
/** 앱을 켤 때. 맞추기를 쓰지 않는 기기에서는 아무것도 불러오지 않는다 */
async function initSync() {
  const record = await syncRecord();
  syncOn = Boolean(record);
  syncAt = record?.at || 0;
  const wake = async (wide) => {
    if (!syncOn || document.hidden) return;
    try { await loadServer(); } catch (err) { console.error(err); syncError = '인터넷이 연결되면 다시 맞춰요.'; drawSync(); warnSync(); return; }
    await runSync({ wide });
    warnSync();
  };
  addEventListener('online', () => wake(false));
  addEventListener('visibilitychange', () => wake(false));
  setInterval(() => wake(false), SYNC_EVERY);
  await wake(true);
}

/* ---------- 설정 화면 ---------- */
async function startSync(btn) {
  btn.disabled = true;
  try {
    if (!syncUser) await syncServer.signIn(); // 누른 순간에 바로 열어야 창이 막히지 않는다
    prefs.set('syncOut', '');
  } catch (err) {
    console.error(err);
    if (!/popup-closed|cancelled-popup/.test(err?.code)) toast(err?.code === 'auth/popup-blocked' ? '로그인 창이 막혔어요. 팝업을 허용하고 다시 눌러 주세요.' : '로그인하지 못했어요. 인터넷 연결을 확인하고 다시 눌러 주세요.');
    drawSync();
    return;
  }
  try {
    if (syncOn && (await syncRecord())?.uid === syncUser.uid) { await runSync({ wide: true }); return; } // 로그아웃했다 다시 들어왔다
    const there = (await syncServer.pull(null)).filter((x) => !x.gone).length; // 이 계정으로 쓸 수 있는지도 함께 확인한다
    const n = ownPlaces().length;
    if (n || courses.length) {
      const ok = await ask(there ? '이 기기의 기록을 서버와 합칠까요?' : `이 기기의 기록 ${n}곳을 서버에 올릴까요?`,
        `먼저 지금 기록을 백업 파일로 저장해요.${there ? ' 한쪽에만 있는 기록은 모두 남기고, 서로 다르게 고친 기록은 나중에 고친 쪽을 남겨요.' : ''}`, [
          { label: '백업하고 시작하기', value: true, style: 'primary' }, { label: '취소', value: null }]);
      if (!ok) { await stopSync(); return; }
      const last = prefs.get('lastBackup', '');
      await exportBackup();
      if (prefs.get('lastBackup', '') === last) { await stopSync(); toast('백업을 하지 않아 시작하지 않았어요'); return; }
    }
    const result = await runSync({ first: true });
    if (!result) { toast('시작하지 못했어요. 다시 눌러 주세요.'); return; }
    if (currentHash === '#settings') renderSettings();
    const { count } = result;
    const names = (list) => `'${list.slice(0, 5).join(', ')}'${list.length > 5 ? ` 외 ${list.length - 5}곳` : ''}`;
    await ask('기록을 맞췄어요', [
      `모두 ${ownPlaces().length}곳, 코스 ${courses.length}개예요.`,
      count.there && `다른 기기에서 ${count.there}개를 받았어요.`,
      count.joined.length && `같은 장소 ${count.joined.length}곳은 하나로 합쳤어요: ${names(count.joined)}.`,
      count.differ.length && `서로 달랐던 ${count.differ.length}개는 나중에 고친 쪽을 남겼어요: ${names(count.differ)}. 이 기기의 예전 내용은 방금 만든 백업 파일에 있어요.`,
      '이제 이 기기에서 바뀐 기록은 자동으로 맞춰져요.',
    ].filter(Boolean).join(' '), [{ label: '확인', value: true, style: 'primary' }]);
  } catch (err) {
    console.error(err);
    if (err?.code === 'permission-denied') { await stopSync(); toast('이 계정으로는 쓸 수 없어요. 내 구글 계정으로 다시 로그인해 주세요.'); }
    else toast('맞추지 못했어요. 인터넷 연결을 확인하고 다시 눌러 주세요.');
  } finally { drawSync(); }
}
/** 로그아웃. 이 기기의 기록은 그대로 둔다 */
async function stopSync() {
  clearTimeout(syncTimer);
  prefs.set('syncOut', '1');
  if (syncUser) { try { await loadServer(); await syncServer.signOut(); } catch (err) { console.error(err); } }
  syncUser = null;
  syncError = '';
  drawSync();
}
function drawSync() {
  const box = $('#sync-box');
  if (!box) return;
  const working = syncOn && syncUser;
  const note = $('#backup-note'); // 맞추기를 확인하기 전에 설정이 먼저 열려도 안내가 맞게 바뀐다
  if (note) note.textContent = syncOn ? '실수로 지운 것도 다른 기기에 똑같이 맞춰져요. 되돌릴 수 있게 가끔 백업 파일을 받아 두세요.' : '기록은 이 기기의 브라우저에만 저장돼요. 가끔 백업 파일을 받아 두세요.';
  const time = syncAt ? new Date(syncAt).toLocaleString('ko-KR', { dateStyle: 'medium', timeStyle: 'short' }) : '';
  const lost = syncOn && syncServer && !syncUser && !prefs.get('syncOut', '');
  const about = working ? '켜져 있어요. 기록을 고치면 로그인한 다른 기기에도 자동으로 들어가요.'
    : lost ? '로그인이 풀려서 지금은 맞추지 못하고 있어요. 다시 로그인하면 그동안 바뀐 기록까지 이어서 맞춰요.'
    : syncOn && !syncServer ? '로그인을 확인하는 중이에요.'
    : syncOn ? '로그아웃해 두었어요. 다시 로그인하면 그동안 바뀐 기록까지 이어서 맞춰요.'
    : '구글 계정으로 로그인하면 PC와 폰의 기록이 자동으로 같아져요. 기기마다 한 번씩만 하면 돼요.';
  const status = !working ? '' : syncBusy ? '맞추는 중…' : syncError || `마지막으로 맞춘 때: ${time}`;
  box.innerHTML = `
    <h2 class="text-lg font-bold">PC와 폰 맞추기</h2>
    <p class="mt-1 text-sm leading-relaxed ${lost ? 'font-medium text-red-600' : 'text-neutral-600'}">${about}</p>
    ${status ? `<p role="status" class="mt-2 text-sm ${syncError && !syncBusy ? 'font-medium text-red-600' : 'text-neutral-500'}">${esc(status)}</p>` : ''}
    ${working ? `<p class="mt-1 break-all text-sm text-neutral-500">${esc(syncUser.email)}</p>
      <div class="mt-3 grid grid-cols-2 gap-2">
        <button type="button" data-sync="now" ${syncBusy ? 'disabled' : ''} class="h-12 rounded-xl bg-neutral-900 font-medium text-white disabled:opacity-40">지금 맞추기</button>
        <button type="button" data-sync="out" ${syncBusy ? 'disabled' : ''} class="h-12 rounded-xl bg-neutral-100 font-medium disabled:opacity-40">로그아웃</button></div>`
      : `<button type="button" data-sync="in" ${syncServer && !syncBusy ? '' : 'disabled'} class="mt-3 h-12 w-full rounded-xl bg-neutral-900 font-medium text-white disabled:opacity-40">${syncBusy ? '맞추는 중…' : syncServer ? '구글로 로그인' : '준비하는 중…'}</button>`}`;
  box.onclick = async (e) => {
    const btn = e.target.closest('[data-sync]');
    if (!btn) return;
    if (btn.dataset.sync === 'in') startSync(btn);
    if (btn.dataset.sync === 'now') { await runSync({ wide: true }); if (!syncError) toast('맞췄어요'); }
    if (btn.dataset.sync === 'out' && await ask('로그아웃할까요?', '이 기기의 기록은 그대로 남고, 다시 로그인할 때까지 다른 기기와 맞춰지지 않아요.', [
      { label: '로그아웃', value: true, style: 'primary' }, { label: '취소', value: null }])) stopSync();
  };
  if (!syncServer) {
    loadServer().then(drawSync, (err) => {
      console.error(err);
      const btn = $('[data-sync="in"]');
      if (btn) btn.textContent = '인터넷 연결을 확인해 주세요';
    });
  }
}
