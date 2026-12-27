// 저장하지 않은 일정: 브라우저에 보관했다가 다시 열면 이어서 할지 묻습니다. Google에서 받은 이름과 위치는 보관하지 않습니다.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { googlePlace, ids, savedRoute, searched, sentIds } from './editorHarness.js';
import { fakeWindow } from './fakeBrowser.js';
import { addFromMap, httpError, lostConnection, openScreen } from './screenHarness.js';
import { AuthError } from '../../src/lib/authSession.js';
import { countLogin, dropAllDrafts, findDraft, keepDraft } from '../../src/lib/draft.js';

const DAY = 24 * 60 * 60 * 1000;
const nested = { TabButton: 'components/TabButton.jsx', ItineraryListOptimized: 'components/ItineraryListOptimized.jsx', MapPage: 'pages/MapPage.jsx' };

/** 브라우저 저장소. 값은 객체의 속성으로 보여 Object.keys로 셀 수 있다. */
const fakeStorage = (start) => Object.assign(Object.create({
  getItem(key) { return Object.hasOwn(this, key) ? this[key] : null; },
  setItem(key, value) { this[key] = String(value); },
  removeItem(key) { delete this[key]; },
}), start);
/** 탭을 옮긴다. localStorage는 모든 탭이 함께 쓰고 sessionStorage는 탭마다 따로다. 새 탭이면 비어 있다. 옮긴 탭을 돌려준다. */
function useTab(tab = fakeStorage()) {
  Object.defineProperty(globalThis, 'sessionStorage', { value: tab, configurable: true, writable: true });
  return tab;
}
function useStorage(t, start) {
  const storage = fakeStorage(start);
  const before = ['localStorage', 'sessionStorage'].map((name) => [name, Object.getOwnPropertyDescriptor(globalThis, name)]);
  Object.defineProperty(globalThis, 'localStorage', { value: storage, configurable: true, writable: true });
  useTab();
  t.after(() => before.forEach(([name, old]) => (old ? Object.defineProperty(globalThis, name, old) : delete globalThis[name])));
  return storage;
}
const drafts = (storage) => Object.keys(storage).filter((key) => key.startsWith('rp-draft:'));

async function open({ routeId, api, confirm = () => true, listen, ...options } = {}) {
  const browser = fakeWindow({ confirm: (text) => { ui.asked.push(text); return confirm(text); } });
  if (listen) { const { addEventListener } = browser; browser.addEventListener = (...args) => { listen(...args); return addEventListener?.apply(browser, args); }; }
  const ui = { asked: [] };
  const screen = await openScreen('map.jsx', { nested, viteEnv: { VITE_GOOGLE_MAPS_API_KEY: 'test-only' }, window: browser,
    ...(routeId && { params: { routeId } }), ...options, api: { post: () => 55, put: () => 55, ...api } });
  screen.asked = ui.asked;
  await screen.settle();
  return screen;
}
const label = (node) => [node.props.children].flat(9).filter((part) => typeof part === 'string').join('');
const button = (ui, text) => ui.find((node) => node.type === 'button' && label(node) === text)[0];
const cards = (ui) => ui.find('place-card').map((node) => node.props.place.name);
const add = async (ui, ...places) => { for (const place of places) { addFromMap(ui, place); ui.refresh(); await ui.settle(); } };

test('담은 장소는 탭이 닫혀도 남아, 다시 열면 물어보고 이름과 위치를 새로 받아 되돌린다', async (t) => {
  const storage = useStorage(t);
  const first = await open();
  assert.deepEqual(drafts(storage), [], '빈 일정은 보관하지 않는다');
  await add(first, searched(1), { id: 'custom-9', isCustom: true, name: '전망 좋은 곳', lat: 35.1, lng: 138.8 });
  first.close();
  const [key] = drafts(storage);
  assert.equal(key, 'rp-draft:7:new');
  for (const google of ['장소 1', '합성 주소', '37.01', 'photo']) assert.ok(!storage[key].includes(google), `Google 값은 보관하지 않는다: ${google}`);

  const again = await open();
  assert.match(again.text, /저장하지 않은 일정이 있어요/);
  assert.match(again.text, /장소 2 곳/);
  assert.deepEqual(again.log.google, [], '고르기 전에는 조회하지 않는다');
  await again.press(button(again, '이어서 하기'));
  assert.deepEqual(again.log.google, ['test-place-01']);
  assert.deepEqual(cards(again), ['장소 1', '전망 좋은 곳']);
  assert.doesNotMatch(again.text, /저장하지 않은 일정이 있어요/);
  assert.deepEqual(again.find('recenter')[0].props.center, { lat: 37.01, lng: 127.01 }, '지도도 그 여행지로 옮긴다');
  assert.equal(drafts(storage).length, 1, '이어서 하는 동안에도 계속 보관한다');
});

test('장소 정보를 받지 못하면 보관한 것을 그대로 두고 다시 누를 수 있다', async (t) => {
  const storage = useStorage(t);
  const first = await open();
  await add(first, searched(1), searched(2));
  first.close();
  let answer = (id) => (id.endsWith('2') ? { ok: false, status: 503 } : googlePlace(id));
  const again = await open({ api: { google: (id) => answer(id) } });
  await again.press(button(again, '이어서 하기'));
  assert.match(again.log.alerts.at(-1), /보관한 일정은 그대로/);
  assert.equal(drafts(storage).length, 1);
  answer = googlePlace;
  await again.press(button(again, '이어서 하기'));
  assert.deepEqual(cards(again), ['장소 1', '장소 2']);
});

test('묻는 동안 새로 담아도 보관한 것을 덮지 않고, 지우면 그때부터 지금 내용을 보관한다', async (t) => {
  const storage = useStorage(t);
  const first = await open();
  await add(first, searched(1));
  first.close();
  const kept = storage[drafts(storage)[0]];
  let answer = false;
  const again = await open({ confirm: () => answer });
  await add(again, searched(3));
  assert.equal(storage[drafts(storage)[0]], kept);
  assert.match(again.text, /지금 담는 내용이 보관되지 않아요/);
  await again.press(button(again, '이어서 하기')); // 지금 담은 것이 사라지므로 묻고, 취소하면 그대로다
  assert.equal(again.asked.length, 1);
  assert.deepEqual(again.log.google, []);
  await again.press(button(again, '지우기'));
  assert.equal(storage[drafts(storage)[0]], kept);
  answer = true;
  await again.press(button(again, '지우기'));
  assert.match(storage[drafts(storage)[0]], /test-place-03/);
  assert.doesNotMatch(storage[drafts(storage)[0]], /test-place-01/);
});

test('저장하면 보관한 것을 지우고, 바꾼 것을 되돌려도 지운다', async (t) => {
  const storage = useStorage(t);
  const ui = await open({ routeId: 'hash-55', api: { get: () => savedRoute([[1, 2], [3]]) } });
  assert.deepEqual(cards(ui), ['장소 1', '장소 2', '장소 3'], '저장한 일정을 고치면 일정부터 보인다');
  assert.deepEqual(drafts(storage), []);
  const move = async (from, to) => {
    ui.find('drag-context')[0].props.onDragEnd({ type: 'PLACE', source: { droppableId: 'day1', index: from }, destination: { droppableId: 'day1', index: to } });
    ui.refresh();
    await ui.settle();
  };
  await move(0, 1);
  assert.deepEqual(drafts(storage), ['rp-draft:7:hash-55']);
  await move(0, 1);
  assert.deepEqual(drafts(storage), []);
  await move(0, 1);
  await ui.press(button(ui, '현재 순서 유지'));
  await ui.press(ui.find('rp-primary')[0]);
  assert.equal(ui.log.put.length, 1);
  assert.deepEqual(drafts(storage), []);
});

test('저장한 일정을 고치던 내용은 날짜와 순서까지 돌아오고, 처음 연 버전으로 저장해 그사이 고친 것을 덮지 않는다', async (t) => {
  useStorage(t);
  const first = await open({ routeId: 'hash-55', api: { get: () => savedRoute([[1, 2], [3]]) } });
  first.find('drag-context')[0].props.onDragEnd({ type: 'PLACE', source: { droppableId: 'day1', index: 0 }, destination: { droppableId: 'day2', index: 0 } });
  first.refresh();
  await first.settle();
  await first.press(button(first, '현재 순서 유지'));
  first.close();
  const again = await open({ routeId: 'hash-55', api: { get: () => ({ ...savedRoute([[1, 2], [3]]), editVersion: 4 }) } });
  assert.match(again.text, /그 뒤에 이 일정을 다시 저장했어요/);
  await again.press(button(again, '이어서 하기'));
  assert.deepEqual(cards(again), ['장소 2', '장소 1', '장소 3']);
  await again.press(again.find('rp-primary')[0]);
  assert.equal(again.log.put.length, 1);
  assert.deepEqual(sentIds(again.log.put[0]), ids([[2], [1, 3]]));
  assert.equal(again.log.put[0].body.editVersion, 3);
});

test('다른 회원의 것은 보이지 않고, 로그인 전에 짜던 것은 로그인한 뒤에도 찾는다', async (t) => {
  const storage = useStorage(t);
  const content = { itinerary: { day1: [searched(1)] }, dayInfo: {}, count: 1, content: 'x' };
  keepDraft(8, null, content);
  assert.equal(findDraft(7, null), null);
  assert.doesNotMatch((await open()).text, /저장하지 않은 일정이 있어요/);
  keepDraft(null, null, content);
  countLogin();
  assert.equal(findDraft(7, null).places[0][0].googlePlaceId, 'test-place-01');
  storage.access_token = 'x';
  dropAllDrafts();
  assert.deepEqual(Object.keys(storage).sort(), ['access_token', 'rp-draft-reset', 'rp-logins'], '로그아웃하면 보관한 일정만 모두 지운다');
});

test('로그인 전후의 것이 둘 다 있으면 나중에 고친 것을 연다', (t) => {
  const storage = useStorage(t);
  const stop = (n) => ({ itinerary: { day1: [searched(n)] }, dayInfo: {}, count: 1 });
  const opened = (now) => findDraft(7, undefined, now)?.places.flat().map(({ googlePlaceId }) => googlePlaceId);
  keepDraft(7, undefined, stop(1), DAY);
  keepDraft(null, undefined, stop(2), 2 * DAY);
  countLogin();
  assert.deepEqual(opened(3 * DAY), ['test-place-02'], '로그인하기 전에 새로 짠 일정');
  keepDraft(7, undefined, stop(3), 4 * DAY);
  assert.deepEqual(opened(5 * DAY), ['test-place-03'], '로그인한 뒤 다시 고친 일정');
  assert.equal(drafts(storage).length, 2, '찾기만 해서는 아무것도 지우지 않는다');
  assert.deepEqual(opened(17 * DAY), ['test-place-03'], '오래된 쪽만 지운다');
  assert.equal(drafts(storage).length, 1);
});

test('14일이 지났거나 읽을 수 없는 것은 지우고, 저장소를 쓸 수 없어도 멈추지 않는다', async (t) => {
  const storage = useStorage(t, { 'rp-draft:7:new': '{broken' });
  assert.equal(findDraft(7, null), null);
  assert.deepEqual(drafts(storage), []);
  keepDraft(7, null, { itinerary: { day1: [searched(1)] }, dayInfo: {}, count: 1 }, 0);
  assert.ok(findDraft(7, null, 14 * DAY - 1));
  assert.equal(findDraft(7, null, 14 * DAY), null);
  assert.deepEqual(drafts(storage), []);
  Object.defineProperty(globalThis, 'localStorage', { configurable: true, get() { throw new Error('SecurityError'); } });
  const ui = await open();
  await add(ui, searched(1));
  assert.equal(findDraft(7, null), null);
});

// n은 담은 장소, at은 고친 때(지금부터 몇 ms 전). who가 null이면 로그인하기 전의 것이다
const put = (who, n, ago) => keepDraft(who, undefined, { itinerary: { day1: [searched(n)] }, dayInfo: {}, count: 1, content: `c${n}` }, Date.now() - ago);
const seen = (storage) => Object.fromEntries(drafts(storage).map((key) => {
  const { places, unassigned } = JSON.parse(storage[key]);
  return [key.slice('rp-draft:'.length), [...places.flat(), ...unassigned].map(({ googlePlaceId }) => googlePlaceId.at(-1)).join('')];
}));
const isAsking = (ui) => /저장하지 않은 일정이 있어요/.test(ui.text);
const resume = (ui) => ui.press(button(ui, '이어서 하기'));
const discard = (ui) => ui.press(button(ui, '지우기'));
/** 이름이 key인 것을 쓸 때만 실패하는 저장소로 바꾼다. 돌려받은 함수를 부르면 다시 쓸 수 있다. */
function failWrites(storage, key) {
  const proto = Object.getPrototypeOf(storage);
  const write = proto.setItem;
  proto.setItem = function setItem(name, value) {
    if (name === key) throw new Error('QuotaExceededError');
    write.call(this, name, value);
  };
  return () => { proto.setItem = write; };
}

test('지우면 물어본 것만 지우고 남은 것을 이어서 묻는다', async (t) => {
  const storage = useStorage(t);
  put(7, 1, 9000);
  put(null, 2, 1000);
  put(8, 3, 500);
  countLogin();
  const ui = await open();
  await discard(ui);
  assert.deepEqual(seen(storage), { '7:new': '1', '8:new': '3' });
  assert.equal(isAsking(ui), true);
  await resume(ui);
  assert.deepEqual(cards(ui), ['장소 1']);
});

test('지우는 동안 다른 탭에서 더 고친 것은 지우지 않고 그것을 묻는다', async (t) => {
  const storage = useStorage(t);
  put(7, 1, 9000);
  const ui = await open({ confirm: () => { put(7, 4, 0); return true; } });
  await discard(ui);
  assert.deepEqual(seen(storage), { '7:new': '4' });
  assert.equal(isAsking(ui), true);
});

test('로그인하기 전의 것을 이어서 하면 회원 것으로 보관하고 사본을 지워 다음 회원에게 보이지 않는다', async (t) => {
  const storage = useStorage(t);
  put(null, 2, 1000);
  countLogin();
  const ui = await open();
  await resume(ui);
  assert.deepEqual(seen(storage), { '7:new': '2' });
  ui.close();
  assert.equal(isAsking(await open({ user: { memberId: 8 } })), false);
});

test('회원 것으로 보관하지 못하면 두 초안을 모두 두고, 다음에 보관한 뒤 사본을 지운다', async (t) => {
  const storage = useStorage(t);
  put(7, 1, 9000);
  put(null, 2, 1000);
  countLogin();
  const recover = failWrites(storage, 'rp-draft:7:new');
  const ui = await open();
  await resume(ui);
  assert.deepEqual(cards(ui), ['장소 2']);
  assert.deepEqual(seen(storage), { '7:new': '1', 'guest:new': '2' });
  assert.equal(isAsking(ui), true, '회원이 전에 짜던 것을 덮기 전에 묻는다');
  await discard(ui);
  assert.deepEqual(seen(storage), { 'guest:new': '2' });
  recover();
  await add(ui, searched(3));
  assert.deepEqual(seen(storage), { '7:new': '23' });
});

for (const [name, from] of [['로그인하기 전의 것을', null], ['내 것을', 7]]) {
  test(`${name} 이어서 하려는 사이 다른 탭에서 더 고쳤으면 덮지 않고 그것을 먼저 묻는다`, async (t) => {
    const storage = useStorage(t);
    put(from, 2, 1000);
    countLogin();
    const ui = await open({ api: { google: (id) => { if (id.endsWith('2')) put(7, 4, 0); return googlePlace(id); } } });
    await resume(ui);
    assert.equal(seen(storage)['7:new'], '4');
    assert.equal(isAsking(ui), true);
    assert.deepEqual(cards(ui), ['장소 2'], '열어 둔 내용은 화면에 그대로 있다');
    await discard(ui); // 다른 탭의 것을 버리기로 하면 지금 내용을 보관한다
    assert.deepEqual(seen(storage), { '7:new': '2' });
    assert.equal(isAsking(ui), false);
  });
}

test('새 탭에서 로그인해도 이어서 하기를 골라야 회원 것으로 보관하고 사본을 지우며, 회원 초안은 덮지 않는다', async (t) => {
  const storage = useStorage(t);
  const session = { user: null };
  const modules = { AuthContext: { useAuth: () => ({ user: session.user, isLoggedIn: Boolean(session.user) }) } };
  const login = async (ui) => { countLogin(); session.user = { memberId: 7 }; ui.refresh(); await ui.settle(); };
  const first = await open({ modules });
  await add(first, searched(2));
  assert.deepEqual(seen(storage), { 'guest:new': '2' });
  await login(first);
  assert.deepEqual(seen(storage), { 'guest:new': '2' }, '로그인만으로는 회원 것이 되지 않는다');
  assert.equal(isAsking(first), true);
  await resume(first);
  assert.deepEqual(seen(storage), { '7:new': '2' });
  assert.deepEqual(first.log.google, [], '이미 열려 있는 내용은 다시 조회하지 않는다');
  first.close();

  storage.removeItem('rp-draft:7:new');
  session.user = null;
  const second = await open({ modules });
  await add(second, searched(2));
  put(7, 4, -1000);
  await login(second);
  assert.deepEqual(seen(storage), { 'guest:new': '2', '7:new': '4' });
  assert.equal(isAsking(second), true);
  await resume(second);
  assert.deepEqual(seen(storage), { 'guest:new': '2', '7:new': '4' }, '회원 초안을 어떻게 할지 고를 때까지 둘 다 남는다');
  assert.equal(isAsking(second), true);
});

test('고친 것이 없는 화면은 다른 탭에서 보관한 것을 지우지 않는다', async (t) => {
  const storage = useStorage(t);
  const ui = await open({ routeId: 'hash-55', api: { get: () => { keepDraft(7, 'hash-55', { itinerary: { day1: [searched(4)] }, dayInfo: {}, count: 1, content: 'c4' }); return savedRoute([[1]]); } } });
  assert.deepEqual(cards(ui), ['장소 1']);
  assert.deepEqual(seen(storage), { '7:hash-55': '4' });
});

test('묻는 것에 답하지 않고 새 일정을 저장해도 그 초안은 남는다', async (t) => {
  const storage = useStorage(t);
  put(7, 1, 1000);
  const ui = await open();
  await ui.press(ui.find('rp-day')[0]);
  await add(ui, searched(3));
  await ui.press(ui.find('tab-button')[1]);
  await ui.press(ui.find('rp-primary')[0]);
  assert.equal(ui.log.post.length, 1);
  assert.deepEqual(seen(storage), { '7:new': '1' });
});

test('저장한 일정을 고치는 사이 다른 탭에서 더 고친 것은 저장해도 남는다', async (t) => {
  const storage = useStorage(t);
  const ui = await open({ routeId: 'hash-55', api: { get: () => savedRoute([[1, 2]]) } });
  ui.find('drag-context')[0].props.onDragEnd({ type: 'PLACE', source: { droppableId: 'day1', index: 0 }, destination: { droppableId: 'day1', index: 1 } });
  ui.refresh();
  await ui.settle();
  keepDraft(7, 'hash-55', { itinerary: { day1: [searched(4)] }, dayInfo: {}, count: 1, content: 'c4' });
  await ui.press(ui.find('rp-primary')[0]);
  assert.equal(ui.log.put.length, 1);
  assert.deepEqual(seen(storage), { '7:hash-55': '4' });
});

// 로그인하기 전의 초안은 그것을 쓴 탭에서, 쓴 뒤 처음 로그인한 회원만 이어서 할 수 있다. 그 밖에는 있다는 것도 보이지 않는다.
const session = (user = null) => {
  const now = { user };
  const modules = { AuthContext: { useAuth: () => ({ user: now.user, isLoggedIn: Boolean(now.user) }) } };
  const login = async (ui, memberId) => { countLogin(); now.user = { memberId }; ui.refresh(); await ui.settle(); };
  return { modules, login };
};
const visit = async (memberId) => {
  const ui = await open({ user: memberId ? { memberId } : null });
  ui.close();
  return isAsking(ui);
};
/** 로그인하지 않고 이 탭에서 n을 담은 뒤 화면을 떠난다. */
const guestWrites = async (n) => { const ui = await open({ user: null }); await add(ui, searched(n)); ui.close(); };

test('로그인 전의 초안은 쓴 탭에서만 이어서 할 수 있고, 다른 탭에는 있다는 것도 보이지 않는다', async (t) => {
  const storage = useStorage(t);
  const writer = globalThis.sessionStorage;
  await guestWrites(2);
  const kept = storage['rp-draft:guest:new'];
  useTab();
  countLogin();
  const other = await open();
  assert.equal(isAsking(other), false);
  assert.doesNotMatch(other.text, /이어서 하기|지우기/);
  await add(other, searched(3));
  other.close();
  assert.equal(storage['rp-draft:guest:new'], kept, '보지 못한 초안은 덮거나 지우지 않는다');
  storage.removeItem('rp-draft:7:new');
  useTab(writer);
  const ui = await open();
  assert.equal(isAsking(ui), true);
  assert.equal(storage['rp-draft:guest:new'], kept, '보기만 해서는 바뀌지 않는다');
  await resume(ui);
  assert.deepEqual(seen(storage), { '7:new': '2' });
});

test('이어서 하지 않은 채 로그인이 끊기면 같은 탭에서도 다른 회원에게는 보이지 않고, 로그인하지 않으면 다시 열린다', async (t) => {
  const storage = useStorage(t);
  await guestWrites(2);
  countLogin();
  assert.equal(await visit(7), true);
  countLogin(); // 로그아웃하지 않고 만료된 뒤 다른 회원이 로그인했다
  assert.equal(await visit(8), false);
  assert.equal(await visit(7), true, '먼저 물어본 회원에게는 다시 묻는다');
  const guest = await open({ user: null });
  await resume(guest);
  assert.deepEqual(cards(guest), ['장소 2']);
  assert.deepEqual(seen(storage), { 'guest:new': '2' });
});

test('첫 회원이 지도를 열지 않고 로그인이 끊겨도 다음 회원에게 넘어가지 않는다', async (t) => {
  const storage = useStorage(t);
  await guestWrites(2);
  countLogin();
  countLogin();
  assert.equal(await visit(8), false);
  assert.deepEqual(seen(storage), { 'guest:new': '2' });
});

test('쓴 탭이라도 그 뒤 다른 사람이 새로 쓴 로그인 전 초안은 보이지 않는다', async (t) => {
  const storage = useStorage(t);
  const writer = globalThis.sessionStorage;
  put(null, 2, 1000);
  useTab();
  put(null, 3, 500);
  useTab(writer);
  countLogin();
  assert.equal(await visit(7), false);
  assert.deepEqual(seen(storage), { 'guest:new': '3' });
});

test('표시를 읽지 못하는 옛 초안과 탭 저장소를 쓸 수 없는 초안은 회원에게 보이지 않고 로그인하지 않으면 열린다', async (t) => {
  useStorage(t);
  Object.defineProperty(globalThis, 'sessionStorage', { configurable: true, get() { throw new Error('SecurityError'); } });
  await guestWrites(2);
  countLogin();
  assert.equal(await visit(7), false);
  assert.equal(await visit(null), true);
});

test('로그인하지 않고 묻는 것을 보던 탭이 로그인하면 자기가 쓰지 않은 초안은 거둔다', async (t) => {
  const storage = useStorage(t);
  await guestWrites(2);
  useTab();
  const { modules, login } = session();
  const ui = await open({ modules });
  assert.equal(isAsking(ui), true);
  await login(ui, 7);
  assert.equal(isAsking(ui), false);
  assert.deepEqual(seen(storage), { 'guest:new': '2' });
});

test('쓰던 탭에서 로그인한 뒤 고르기 전에 고친 것도 로그인 전 초안에 이어서 보관한다', async (t) => {
  const storage = useStorage(t);
  const { modules, login } = session();
  const ui = await open({ modules });
  await add(ui, searched(2));
  await login(ui, 7);
  await add(ui, searched(3));
  assert.deepEqual(seen(storage), { 'guest:new': '23' });
  assert.equal(button(ui, '지우기'), undefined, '열려 있는 내용과 같은 초안에는 지우기를 두지 않는다');
  ui.close();
  const again = await open();
  await resume(again);
  assert.deepEqual(cards(again), ['장소 2', '장소 3']);
  assert.deepEqual(seen(storage), { '7:new': '23' });
});

test('로그인 전에 보관하지 못한 내용도 로그인하면 이어서 할 수 있고, 회원 초안은 덮지 않는다', async (t) => {
  const storage = useStorage(t);
  put(7, 1, 9000);
  const recover = failWrites(storage, 'rp-draft:guest:new');
  const { modules, login } = session();
  const ui = await open({ modules });
  await add(ui, searched(2));
  await login(ui, 7);
  assert.equal(isAsking(ui), true);
  await resume(ui);
  assert.deepEqual(seen(storage), { '7:new': '1' });
  assert.deepEqual(cards(ui), ['장소 2']);
  await discard(ui);
  assert.deepEqual(seen(storage), { '7:new': '2' });
  recover();
});

test('로그인한 뒤 고르기 전에 다른 탭이 새로 쓴 로그인 전 초안은 덮지 않고, 열려 있는 내용은 이어서 할 수 있다', async (t) => {
  const storage = useStorage(t);
  const { modules, login } = session();
  const ui = await open({ modules });
  await add(ui, searched(2));
  await login(ui, 7);
  const writer = globalThis.sessionStorage;
  useTab();
  put(null, 4, 0);
  useTab(writer);
  await add(ui, searched(3));
  assert.deepEqual(seen(storage), { 'guest:new': '4' });
  await resume(ui);
  assert.deepEqual(seen(storage), { 'guest:new': '4', '7:new': '23' });
});

test('쓰던 탭이 첫 로그인을 놓치고 다른 회원으로 바뀌면 묻지 않고, 내용은 로그인 전 초안으로 남는다', async (t) => {
  const storage = useStorage(t);
  const { modules, login } = session();
  const ui = await open({ modules });
  await ui.press(ui.find('rp-day')[0]);
  await add(ui, searched(2));
  countLogin();
  await login(ui, 8);
  assert.equal(isAsking(ui), false);
  await add(ui, searched(3));
  assert.deepEqual(seen(storage), { 'guest:new': '23' });
  await ui.press(ui.find('tab-button')[1]);
  await ui.press(button(ui, '현재 순서 유지'));
  await ui.press(ui.find('rp-primary')[0]);
  assert.equal(ui.log.post.length, 1);
  assert.deepEqual(seen(storage), { 'guest:new': '23' }, '저장해도 다른 사람의 초안일 수 있어 지우지 않는다');
});

test('묻는 사이 다른 탭에서 다른 회원이 로그인하면 묻던 것을 거두고, 돌아오면 다시 묻는다', async (t) => {
  const storage = useStorage(t);
  await guestWrites(2);
  countLogin();
  const listeners = new Set();
  const browser = { addEventListener: (type, run) => type === 'storage' && listeners.add(run), removeEventListener: (type, run) => listeners.delete(run) };
  const ui = await open({ window: { ...fakeWindow(), ...browser, confirm: () => true } });
  assert.equal(isAsking(ui), true);
  const becomes = async (memberId) => {
    storage.user = JSON.stringify({ memberId });
    listeners.forEach((run) => run({ key: 'user', newValue: storage.user }));
    ui.refresh();
    await ui.settle();
  };
  const stale = [button(ui, '이어서 하기'), button(ui, '지우기')];
  storage.user = JSON.stringify({ memberId: 8 }); // 알림이 오기 전에 눌러도 마찬가지다
  for (const node of stale) await ui.press(node);
  assert.deepEqual(ui.log.google, []);
  assert.deepEqual(seen(storage), { 'guest:new': '2' });
  await becomes(8);
  assert.equal(isAsking(ui), false);
  await becomes(7);
  assert.equal(isAsking(ui), true);
});

test('이어서 하기로 해도 회원이 전에 짜던 것은 고를 때까지 덮지 않는다', async (t) => {
  const storage = useStorage(t);
  put(7, 1, 9000);
  await guestWrites(2);
  countLogin();
  const ui = await open();
  await resume(ui);
  assert.deepEqual(cards(ui), ['장소 2']);
  assert.deepEqual(seen(storage), { '7:new': '1', 'guest:new': '2' });
  await resume(ui);
  assert.deepEqual(cards(ui), ['장소 1']);
  assert.deepEqual(seen(storage), { '7:new': '1', 'guest:new': '2' }, '고르지 않은 쪽도 남는다');
});

for (const [name, user] of [['회원', { memberId: 7 }], ['로그인하지 않은 사람', null]]) {
  test(`오래 열어 둔 ${name}의 탭은 다른 탭에서 더 고친 초안을 덮지 않고 먼저 묻는다`, async (t) => {
    const storage = useStorage(t);
    const slot = `${user?.memberId ?? 'guest'}:new`;
    const ui = await open({ user });
    await add(ui, searched(1));
    useTab();
    put(user?.memberId ?? null, 4, 0);
    await add(ui, searched(2));
    assert.deepEqual(seen(storage), { [slot]: '4' });
    assert.equal(isAsking(ui), true);
    await discard(ui);
    assert.deepEqual(seen(storage), { [slot]: '12' });
  });
}

test('로그인 전 초안을 여는 사이 로그인해도 고르기 전에는 회원 것이 되지 않는다', async (t) => {
  const storage = useStorage(t);
  put(null, 2, 1000);
  useTab();
  const { modules, login } = session();
  let ui = null;
  let during = null;
  ui = await open({ modules, api: { google: async (id) => { during ??= login(ui, 7); return googlePlace(id); } } });
  await resume(ui);
  await during;
  await ui.settle();
  assert.deepEqual(cards(ui), ['장소 2']);
  assert.deepEqual(seen(storage), { 'guest:new': '2' });
});

test('로그아웃하면 이 탭의 표시도 지운다', async (t) => {
  useStorage(t);
  await guestWrites(2);
  countLogin();
  await visit(7);
  globalThis.sessionStorage.other = 'x';
  dropAllDrafts();
  assert.deepEqual(Object.keys(globalThis.sessionStorage), ['other']);
});

test('초안의 장소 정보를 기다리는 사이 다른 회원으로 바뀌면 내용을 열지 않는다', async (t) => {
  const storage = useStorage(t);
  await guestWrites(2);
  countLogin();
  const ui = await open({ api: { google: (id) => {
    storage.user = JSON.stringify({ memberId: 8 });
    return googlePlace(id);
  } } });
  await resume(ui);
  assert.equal(ui.log.google.length, 1);
  assert.deepEqual(cards(ui), []);
  assert.equal(isAsking(ui), false);
  assert.deepEqual(seen(storage), { 'guest:new': '2' });
});

test('다른 탭에서 로그아웃한 뒤 열린 화면을 고쳐도 지운 초안은 되살리지 않는다', async (t) => {
  const storage = useStorage(t);
  const ui = await open();
  await add(ui, searched(2));
  assert.equal(drafts(storage).length, 1);
  dropAllDrafts();
  // storage 알림이 늦더라도 이전 화면의 변경은 쓰지 않는다.
  await add(ui, searched(3));
  assert.deepEqual(drafts(storage), []);
  assert.match(ui.text, /로그아웃.*자동 보관이 중단/);
  const fresh = await open();
  await add(fresh, searched(4));
  assert.deepEqual(seen(storage), { '7:new': '4' });
});

test('로그아웃을 알리면 제안을 닫고 이미 눌렀던 이어쓰기도 차단한다', async (t) => {
  const storage = useStorage(t);
  put(7, 2, 0);
  const listeners = new Set();
  const ui = await open({ window: { ...fakeWindow(),
    addEventListener: (type, run) => type === 'storage' && listeners.add(run),
    removeEventListener: (type, run) => listeners.delete(run),
  } });
  const stale = button(ui, '이어서 하기');
  assert.ok(stale);
  dropAllDrafts();
  listeners.forEach((run) => run({ key: 'user', newValue: null }));
  ui.refresh();
  await ui.settle();
  assert.equal(isAsking(ui), false);
  await ui.press(stale);
  assert.deepEqual(ui.log.google, []);
  assert.deepEqual(drafts(storage), []);
});

test('초안의 장소를 받는 도중 로그아웃하면 복원을 취소한다', async (t) => {
  const storage = useStorage(t);
  put(7, 2, 0);
  const ui = await open({ api: { google: (id) => { dropAllDrafts(); return googlePlace(id); } } });
  await resume(ui);
  assert.equal(ui.log.google.length, 1);
  assert.deepEqual(cards(ui), []);
  assert.deepEqual(drafts(storage), []);
});

test('같은 밀리초에 쓴 서로 다른 로그인 전 초안은 작성 탭을 혼동하지 않는다', (t) => {
  useStorage(t);
  const now = Date.now();
  const save = (n) => keepDraft(null, null, {
    content: String(n), itinerary: { day1: [searched(n)] }, dayInfo: {}, count: 1,
  }, now);
  const first = globalThis.sessionStorage;
  save(2);
  const second = useTab();
  save(4);
  countLogin();
  useTab(first);
  assert.equal(findDraft(7, null, now)?.content, undefined);
  useTab(second);
  assert.equal(findDraft(7, null, now)?.content, '4');
});

test('저장을 기다리는 동안에는 고칠 수 없어, 저장에 들어가지 않은 내용이 생기지 않는다', async (t) => {
  const draw = async (ui) => { await ui.press(ui.find('rp-day')[0]); await add(ui, searched(3)); await ui.press(ui.find('tab-button')[1]); };
  const move = async (ui) => {
    ui.find('drag-context')[0].props.onDragEnd({ type: 'PLACE', source: { droppableId: 'day1', index: 0 }, destination: { droppableId: 'day1', index: 1 } });
    ui.refresh();
    await ui.settle();
  };
  for (const [name, options, edit] of [['새 일정', {}, draw], ['저장된 일정', { routeId: 'hash-55' }, move]]) {
    await t.test(name, async (inner) => {
      useStorage(inner);
      const answers = [];
      const wait = () => new Promise((resolve, reject) => { answers.push({ resolve, reject }); });
      const ui = await open({ ...options, api: { get: () => savedRoute([[1, 2]]), post: wait, put: wait } });
      inner.after(ui.close);
      await edit(ui);
      const isLocked = () => ui.find('mappage-container')[0].props.inert === true;
      assert.equal(isLocked(), false);
      const press = () => ui.press(ui.find('rp-primary')[0]);
      await press();
      assert.equal(answers.length, 1);
      assert.equal(isLocked(), true);
      answers[0].reject(Object.assign(new Error('timeout'), { code: 'ECONNABORTED', request: {} }));
      await ui.settle();
      assert.equal(isLocked(), false, '저장하지 못하면 다시 고칠 수 있다');
      await press();
      assert.equal(isLocked(), true);
      answers[1].resolve(55);
      await ui.settle();
      assert.equal(isLocked(), false);
    });
  }
});

// Spring처럼 같은 키와 내용은 처음 일정의 ID, 같은 키와 다른 내용은 409다. lose만큼 저장한 뒤 응답을 잃는다.
function saveServer(lose = 1) {
  const server = { routes: [], keys: [], lose };
  server.post = (url, body, headers) => {
    const key = headers['Idempotency-Key'];
    const sent = JSON.stringify([body.title, body.startDate, body.endDate, body.places]);
    server.keys.push(key);
    const found = server.routes.findIndex((route) => route.key === key);
    if (found >= 0 && server.routes[found].sent !== sent) throw httpError(409, { success: false, code: 'SAVE_KEY_REUSED' });
    if (found < 0) server.routes.push({ key, sent });
    if (server.lose > 0) { server.lose--; throw lostConnection(); }
    return 91 + (found < 0 ? server.routes.length - 1 : found);
  };
  return server;
}
const openList = async (ui) => { if (!ui.find('rp-primary')[0]) await ui.press(ui.find('tab-button')[1]); };
const saveNew = async (ui, title) => {
  if (title) ui.log.answer = () => title;
  await openList(ui);
  await ui.press(ui.find('rp-primary')[0]);
};
const drawDay1 = async (ui, n) => { await ui.press(ui.find('rp-day')[0]); await add(ui, searched(n)); };

test('응답을 잃은 새 일정을 탭을 닫았다 이어서 저장해도 일정은 하나이고 앞서 넣은 제목을 그대로 묻는다', async (t) => {
  const storage = useStorage(t);
  const server = saveServer();
  const first = await open({ api: { post: server.post } });
  await drawDay1(first, 1);
  await saveNew(first, '울산 여행');
  assert.match(first.log.alerts.at(-1), /확인하지 못했습니다/);
  first.close();
  const again = await open({ api: { post: server.post } });
  await resume(again);
  again.log.answer = (initial) => initial;
  await saveNew(again);
  assert.deepEqual(again.log.prompts, ['울산 여행']);
  assert.equal(server.routes.length, 1);
  assert.equal(new Set(server.keys).size, 1);
  assert.deepEqual(again.log.navigate, ['/mapdetail/hash-91']);
  assert.deepEqual(drafts(storage), []);
});

test('저장 응답을 기다리다 탭이 닫혀도 이어서 저장하면 일정이 하나다', async (t) => {
  useStorage(t);
  const server = saveServer(0);
  const first = await open({ api: { post: (...args) => { server.post(...args); return new Promise(() => {}); } } });
  await drawDay1(first, 1);
  await saveNew(first, '울산 여행');
  first.close();
  const again = await open({ api: { post: server.post } });
  await resume(again);
  await saveNew(again, '울산 여행');
  assert.equal(server.routes.length, 1);
});

test('이어서 할지 고르지 않고 같은 장소를 다시 담아 저장해도 앞서 보낸 키를 쓴다', async (t) => {
  useStorage(t);
  const server = saveServer();
  const first = await open({ api: { post: server.post } });
  await drawDay1(first, 1);
  await saveNew(first, '울산 여행');
  first.close();
  const again = await open({ api: { post: server.post } });
  await drawDay1(again, 1);
  await saveNew(again, '울산 여행');
  assert.equal(server.routes.length, 1);
});

test('앞서 보낸 저장과 다른 초안을 이어서 하면 새 키로 저장한다', async (t) => {
  useStorage(t);
  const server = saveServer();
  const ui = await open({ api: { post: server.post } });
  await drawDay1(ui, 1);
  await saveNew(ui, '울산 여행');
  keepDraft(7, undefined, { itinerary: { day1: [searched(4)] }, dayInfo: {}, count: 3, content: 'c4' }, Date.now() + 1000); // 다른 탭에서 짠 것
  await add(ui, searched(2));
  await resume(ui);
  await saveNew(ui, '부산 여행');
  assert.equal(server.routes.length, 2);
  assert.deepEqual(ui.log.navigate, ['/mapdetail/hash-92']);
});

test('이어서 고친 뒤 저장이 거절되면 순서를 확인하지 않았어도 새 일정으로 저장할 수 있고, 더 고치면 다시 거절될 때까지 숨긴다', async (t) => {
  useStorage(t);
  const server = saveServer();
  const first = await open({ api: { post: server.post } });
  await drawDay1(first, 1);
  await saveNew(first, '울산 여행');
  first.close();
  const again = await open({ api: { post: server.post } });
  await resume(again);
  await drawDay1(again, 2);
  await saveNew(again, '울산 여행');
  assert.match(again.log.alerts.at(-1), /새 일정으로 저장/);
  assert.ok(button(again, '새 일정으로 저장'));
  assert.match(again.text, /이미 있을 수 있습니다/);
  await add(again, searched(3));
  assert.equal(button(again, '새 일정으로 저장'), undefined);
  await saveNew(again, '울산 여행');
  assert.equal(server.routes.length, 1);
  await again.press(button(again, '새 일정으로 저장'));
  assert.equal(server.routes.length, 2);
  assert.deepEqual(again.log.navigate, ['/mapdetail/hash-92']);
});

test('로그인이 끝난 뒤 새로 연 화면에서 새 탭으로 로그인하면 그 회원의 초안을 바로 묻는다', async (t) => {
  const storage = useStorage(t);
  put(7, 2, 1000);
  const { modules, login } = session();
  const ui = await open({ modules });
  assert.equal(isAsking(ui), false, '로그인하기 전에는 회원의 초안을 알리지 않는다');
  await login(ui, 8);
  assert.equal(isAsking(ui), false, '다른 회원에게도 알리지 않는다');
  ui.close();
  const again = session();
  const mine = await open({ modules: again.modules });
  await again.login(mine, 7);
  assert.equal(isAsking(mine), true);
  await resume(mine);
  assert.deepEqual(cards(mine), ['장소 2']);
  assert.deepEqual(seen(storage), { '7:new': '2' });
});

test('로그인이 끝나 저장하지 못하면 새 탭 로그인 링크를 보이고, 다시 로그인하거나 저장하면 거둔다', async (t) => {
  for (const [name, error, isShown] of [
    ['로그인 만료', () => new AuthError('AUTH_REQUIRED'), true], ['다른 계정', () => new AuthError('ACCOUNT_MISMATCH'), true], ['401', () => httpError(401, null), true],
    ['연장 실패', () => new AuthError('AUTH_UNAVAILABLE'), false], ['연결 끊김', () => lostConnection(), false],
  ]) {
    await t.test(name, async (inner) => {
      const storage = useStorage(inner);
      const listeners = new Set();
      let answer = () => { throw error(); };
      const ui = await open({ session: { isLoggedIn: true }, api: { post: () => answer() },
        listen: (type, run) => { if (type === 'storage') listeners.add(run); } });
      inner.after(ui.close);
      const links = () => ui.find((node) => node.type === 'a' && node.props.href === '/login').map((node) => node.props.target);
      await drawDay1(ui, 1);
      await openList(ui);
      assert.deepEqual(links(), []);
      await saveNew(ui);
      assert.deepEqual(links(), isShown ? ['_blank'] : []);
      assert.match(ui.text, /저장을 마치지 못했어요/);
      assert.deepEqual([cards(ui), seen(storage)], [['장소 1'], { '7:new': '1' }]);
      if (!isShown) return;
      listeners.forEach((run) => run({ key: 'access_token', newValue: 'new' }));
      ui.refresh();
      assert.deepEqual(links(), [], '새 탭에서 다시 로그인했다');
      await saveNew(ui);
      assert.deepEqual(links(), ['_blank']);
      answer = () => 55;
      await saveNew(ui);
      assert.deepEqual(links(), []);
      assert.deepEqual(ui.log.navigate, ['/mapdetail/hash-55']);
    });
  }
});
