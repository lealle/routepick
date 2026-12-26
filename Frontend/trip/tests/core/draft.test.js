// 저장하지 않은 일정: 브라우저에 보관했다가 다시 열면 이어서 할지 묻습니다. Google에서 받은 이름과 위치는 보관하지 않습니다.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { googlePlace, ids, savedRoute, searched, sentIds } from './editorHarness.js';
import { fakeWindow } from './fakeBrowser.js';
import { addFromMap, openScreen } from './screenHarness.js';
import { dropAllDrafts, findDraft, keepDraft } from '../../src/lib/draft.js';

const DAY = 24 * 60 * 60 * 1000;
const nested = { TabButton: 'components/TabButton.jsx', ItineraryListOptimized: 'components/ItineraryListOptimized.jsx', MapPage: 'pages/MapPage.jsx' };

/** 브라우저 저장소. 값은 객체의 속성으로 보여 Object.keys로 셀 수 있다. */
function useStorage(t, start = {}) {
  const storage = Object.create({
    getItem(key) { return Object.hasOwn(this, key) ? this[key] : null; },
    setItem(key, value) { this[key] = String(value); },
    removeItem(key) { delete this[key]; },
  });
  Object.assign(storage, start);
  const before = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
  Object.defineProperty(globalThis, 'localStorage', { value: storage, configurable: true, writable: true });
  t.after(() => (before ? Object.defineProperty(globalThis, 'localStorage', before) : delete globalThis.localStorage));
  return storage;
}
const drafts = (storage) => Object.keys(storage).filter((key) => key.startsWith('rp-draft:'));

async function open({ routeId, api, confirm = () => true, ...options } = {}) {
  const browser = fakeWindow({ confirm: (text) => { ui.asked.push(text); return confirm(text); } });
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
  assert.equal(findDraft(7, null).places[0][0].googlePlaceId, 'test-place-01');
  storage.access_token = 'x';
  dropAllDrafts();
  assert.deepEqual(Object.keys(storage), ['access_token'], '로그아웃하면 보관한 일정만 모두 지운다');
});

test('로그인 전후의 것이 둘 다 있으면 나중에 고친 것을 연다', (t) => {
  const storage = useStorage(t);
  const stop = (n) => ({ itinerary: { day1: [searched(n)] }, dayInfo: {}, count: 1 });
  const opened = (now) => findDraft(7, undefined, now)?.places.flat().map(({ googlePlaceId }) => googlePlaceId);
  keepDraft(7, undefined, stop(1), DAY);
  keepDraft(null, undefined, stop(2), 2 * DAY);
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
  const recover = failWrites(storage, 'rp-draft:7:new');
  const ui = await open();
  await resume(ui);
  assert.deepEqual(cards(ui), ['장소 2']);
  assert.deepEqual(seen(storage), { '7:new': '1', 'guest:new': '2' });
  recover();
  await add(ui, searched(3));
  assert.deepEqual(seen(storage), { '7:new': '23' });
});

for (const [name, from] of [['로그인하기 전의 것을', null], ['내 것을', 7]]) {
  test(`${name} 이어서 하려는 사이 다른 탭에서 더 고쳤으면 덮지 않고 그것을 먼저 묻는다`, async (t) => {
    const storage = useStorage(t);
    put(from, 2, 1000);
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

test('새 탭에서 로그인해도 보관한 뒤에 사본을 지우고, 더 나중에 고친 회원 초안은 덮지 않는다', async (t) => {
  const storage = useStorage(t);
  const session = { user: null };
  const modules = { AuthContext: { useAuth: () => ({ user: session.user, isLoggedIn: Boolean(session.user) }) } };
  const login = async (ui) => { session.user = { memberId: 7 }; ui.refresh(); await ui.settle(); };
  const first = await open({ modules });
  await add(first, searched(2));
  assert.deepEqual(seen(storage), { 'guest:new': '2' });
  await login(first);
  assert.deepEqual(seen(storage), { '7:new': '2' });
  first.close();

  storage.removeItem('rp-draft:7:new');
  session.user = null;
  const second = await open({ modules });
  await add(second, searched(2));
  put(7, 4, -1000);
  await login(second);
  assert.deepEqual(seen(storage), { 'guest:new': '2', '7:new': '4' });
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
