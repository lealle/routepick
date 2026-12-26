// 휴대폰 첫 화면(여행 홈): 고른 여행 유지, 목록을 받는 동안과 실패, 깨진 다음 장소 사진.
import { afterEach, beforeEach, mock, test } from 'node:test';
import assert from 'node:assert/strict';
import { httpError, lostConnection, openScreen } from './screenHarness.js';

const listed = (routeId, title, startDate = '2026-12-27', endDate = '2026-12-30') => ({ routeId, title, startDate, endDate });
const TRIPS = [listed(1, '누마즈'), listed(2, '시즈오카')];
const EMPTY = '어디로 떠날까요?';
const realStorage = Object.getOwnPropertyDescriptor(globalThis, 'sessionStorage');
const useStorage = (value) => Object.defineProperty(globalThis, 'sessionStorage', { configurable: true, ...value });

beforeEach(() => {
  mock.timers.reset(); // 하위 테스트마다 다시 부른다
  mock.timers.enable({ apis: ['Date'], now: new Date(2026, 11, 28, 9, 30) }); // 여행 둘째 날 아침
  const kept = new Map();
  useStorage({ value: { getItem: (key) => kept.get(key) ?? null, setItem: (key, value) => kept.set(key, String(value)), removeItem: (key) => kept.delete(key) } });
});
afterEach(() => {
  mock.reset();
  mock.timers.reset();
  if (realStorage) useStorage(realStorage);
  else delete globalThis.sessionStorage;
});

/** 휴대폰 홈을 엽니다. list는 일정 목록의, detail은 일정 하나의 답입니다. */
async function openHome(t, list = () => TRIPS, { nested, detail = { places: [[], []], days: [] }, ...options } = {}) {
  const ui = await openScreen('components/TodayTrip.jsx', {
    props: { phone: true }, nested: { ...nested, TripHome: 'components/TripHome.jsx' },
    api: { get: (url) => (url.includes('/member/') ? list(url) : typeof detail === 'function' ? detail() : detail) }, ...options,
  });
  t.after(ui.close);
  await ui.settle();
  return ui;
}
const titleOf = (ui) => [ui.find('h1')[0].props.children].flat().join('');
const textOf = (node) => [node].flat(9).map((child) => (child?.props ? textOf(child.props.children) : typeof child === 'string' ? child : '')).join('');
const button = (ui, label) => ui.find((node) => node.type === 'button' && textOf(node).includes(label))[0];
const touch = { currentTarget: { focus() {} } };
async function choose(ui, title) {
  await ui.press(button(ui, '여행 전환'), touch);
  await ui.press(button(ui, title), touch);
}

test('고른 여행은 다른 화면에 다녀와도 그대로 보인다', async (t) => {
  const first = await openHome(t);
  assert.equal(titleOf(first), '누마즈');
  await choose(first, '시즈오카');
  assert.equal(titleOf(first), '시즈오카');
  first.close();
  assert.equal(titleOf(await openHome(t)), '시즈오카');
});

test('고른 여행이 목록에 없으면 첫 여행을 보인다', async (t) => {
  const first = await openHome(t);
  await choose(first, '시즈오카');
  first.close();
  const next = await openHome(t, () => [listed(8, '강릉'), listed(9, '속초')], { user: { memberId: 8 } });
  assert.equal(titleOf(next), '강릉');
});

test('저장소를 막아 둔 브라우저에서도 여행을 바꿀 수 있다', async (t) => {
  useStorage({ get() { throw new Error('SecurityError'); } });
  const ui = await openHome(t);
  await choose(ui, '시즈오카');
  assert.equal(titleOf(ui), '시즈오카');
});

test('목록을 받는 동안에는 여행이 없다고 하지 않는다', async (t) => {
  const ui = await openHome(t, () => new Promise(() => {}));
  assert.doesNotMatch(ui.text, new RegExp(EMPTY.replace('?', '\\?')));
  assert.equal(titleOf(ui), '여행을 불러오는 중');
  assert.equal(button(ui, '다시 시도'), undefined);
});

test('목록을 받지 못하면 빈 일정과 구분하고 다시 시도할 수 있다', async (t) => {
  for (const [name, fail] of [['서버 오류', () => { throw httpError(503); }], ['연결 끊김', () => { throw lostConnection(); }], ['배열이 아닌 응답', () => '<html>']]) {
    await t.test(name, async (inner) => {
      let answer = fail;
      const ui = await openHome(inner, () => answer());
      assert.equal(titleOf(ui), '여행을 불러오지 못했어요');
      assert.equal(ui.find((node) => node.props.role === 'alert').length, 1);
      answer = () => TRIPS;
      await ui.press(button(ui, '다시 시도'), touch);
      assert.equal(titleOf(ui), '누마즈');
      assert.equal(ui.find((node) => node.props.role === 'alert').length, 0);
    });
  }
});

test('로그인이 끝났으면 다시 시도 대신 로그인으로 보낸다', async (t) => {
  const ui = await openHome(t, () => { throw httpError(401, ''); });
  assert.equal(titleOf(ui), '여행을 불러오지 못했어요');
  assert.equal(button(ui, '다시 시도'), undefined);
  assert.ok(ui.find((node) => node.type === 'a' && node.props.to === '/login' && textOf(node).includes('다시 로그인')).length);
  assert.deepEqual([ui.log.alerts, ui.log.navigate], [[], []], '첫 화면에서는 저절로 옮기지 않는다');
});

test('여행이 정말 없거나 로그인하지 않았으면 계획하기를 보인다', async (t) => {
  for (const [name, list, user] of [['빈 목록', () => [], { memberId: 7 }], ['지난 여행뿐', () => [listed(1, '지난 여행', '2026-12-01', '2026-12-03')], { memberId: 7 }], ['비로그인', () => { throw new Error('묻지 않아야 한다'); }, null]]) {
    await t.test(name, async (inner) => {
      const ui = await openHome(inner, list, { user });
      assert.equal(titleOf(ui), EMPTY);
      assert.equal(ui.find((node) => node.props.role === 'alert').length, 0);
    });
  }
});

test('다음 장소 사진을 받지 못하면 깨진 그림과 출처를 남기지 않는다', async (t) => {
  // 첫 방문지(표지)와 다음 장소가 다른 날. Google의 답만 가짜다.
  mock.method(globalThis, 'fetch', async (url) => {
    const id = String(url).match(/places\/([\w-]+)/)[1];
    return Response.json({ displayName: { text: '다음 카페' }, photos: [{ name: `places/${id}/photos/1`, authorAttributions: [{ displayName: '사진가' }] }] });
  });
  const detail = {
    places: [[], [{ googlePlaceId: 'first-place', stayMin: 60 }, { googlePlaceId: 'next-place', travel: { mode: 'WALK', min: 10, source: 'manual' } }]],
    days: [{}, { startTime: '09:00' }],
  };
  const ui = await openHome(t, () => TRIPS, {
    detail, viteEnv: { VITE_GOOGLE_MAPS_API_KEY: 'test-only' }, nested: { PlacePhoto: 'components/PlacePhoto.jsx' },
    modules: { displayedPhotos: { displayPhoto: () => () => {} } },
  });
  const thumbnail = () => ui.find((node) => node.type === 'img' && !node.props.className);
  assert.match(ui.text, /다음 카페/);
  assert.equal(thumbnail().length, 1);
  assert.equal(ui.find('google-credit').length, 2, '표지와 썸네일의 출처');
  thumbnail()[0].props.onError?.();
  ui.refresh();
  assert.equal(thumbnail().length, 0);
  assert.equal(ui.find('google-credit').length, 1, '표지의 출처만 남는다');
  assert.match(ui.text, /다음 카페/, '장소 이름과 시각은 그대로 남는다');
});

// 여행 둘째 날 08:30에 숙소를 나서 09:00 미술관, 도보 10분 다음 카페. 미술관에 머무는 시간은 적지 않았다.
const usualDay = {
  places: [[], [{ googlePlaceId: 'museum-1', travel: { mode: 'TRANSIT', min: 30, source: 'manual' } }, { googlePlaceId: 'cafe-1', travel: { mode: 'WALK', min: 10, source: 'manual' } }]],
  days: [{ lodging: { googlePlaceId: 'hotel-1' } }, { startTime: '08:30' }],
};
/** Google의 답만 가짜다. asked에는 { id, fields }가 쌓인다. */
function answerPlaces(answer) {
  const asked = [];
  mock.method(globalThis, 'fetch', async (url, { headers }) => {
    const id = String(url).match(/places\/([\w-]+)/)[1];
    const fields = headers['X-Goog-FieldMask'];
    asked.push({ id, fields });
    return answer(id, fields);
  });
  return asked;
}
const usual = { detail: usualDay, viteEnv: { VITE_GOOGLE_MAPS_API_KEY: 'test-only' }, nested: { PlacePhoto: 'components/PlacePhoto.jsx' }, modules: { displayedPhotos: { displayPhoto: () => () => {} } } };
const names = { 'museum-1': '미술관', 'cafe-1': '다음 카페' };

test('머무는 시간을 적지 않은 곳을 지나도 하루 목록과 같은 다음 장소와 시각을 보인다', async (t) => {
  const asked = answerPlaces((id, fields) => Response.json(fields === 'types' ? { types: ['museum'] } : { displayName: { text: names[id] } }));
  const ui = await openHome(t, () => TRIPS, usual); // 09:30. 미술관의 기본값은 2시간이다
  assert.match(ui.text, /다음 장소 · 11:10/);
  assert.match(ui.text, /다음 카페/);
  assert.match(ui.text, /이전 장소에서 도보 10분/);
  assert.deepEqual(asked.filter(({ fields }) => fields === 'types').map(({ id }) => id), ['museum-1'], '지나온 곳의 종류만 묻는다');
});

test('첫 장소에 가기 전에는 종류를 묻지 않고, 숙소에서 출발한다고 적는다', async (t) => {
  mock.timers.setTime(new Date(2026, 11, 28, 8, 0).getTime());
  const asked = answerPlaces((id) => Response.json({ displayName: { text: names[id] } }));
  const ui = await openHome(t, () => TRIPS, usual);
  assert.match(ui.text, /다음 장소 · 09:00/);
  assert.match(ui.text, /숙소에서 전철 30분/);
  assert.equal(asked.some(({ fields }) => fields === 'types'), false);
});

test('지나온 곳의 종류를 받지 못하면 틀릴 수 있는 시각 대신 오늘 일정을 보인다', async (t) => {
  answerPlaces((id, fields) => (fields === 'types' ? new Response('', { status: 503 }) : Response.json({ displayName: { text: names[id] } })));
  const ui = await openHome(t, () => TRIPS, usual);
  assert.match(ui.text, /오늘 일정 · 2곳/);
  assert.doesNotMatch(ui.text, /다음 장소/);
});

test('다른 계정에서는 같은 여행 번호가 있어도 이전 선택을 쓰지 않는다', async (t) => {
  const first = await openHome(t, () => TRIPS, { user: { memberId: 1 } });
  await choose(first, '시즈오카');
  first.close();
  const next = await openHome(t, () => TRIPS, { user: { memberId: 2 } });
  assert.equal(titleOf(next), '누마즈');
  next.close();
  assert.equal(titleOf(await openHome(t, () => TRIPS, { user: { memberId: 1 } })), '누마즈');
});

test('끝난 여행의 선택을 지운다', async (t) => {
  const first = await openHome(t);
  await choose(first, '시즈오카');
  first.close();
  const next = await openHome(t, () => TRIPS.slice(0, 1));
  next.close();
  assert.equal(titleOf(await openHome(t)), '누마즈');
});

test('오늘 일정이 실패하면 선택은 유지하고 상세만 다시 받는다', async (t) => {
  let lists = 0;
  let requests = 0;
  const ui = await openHome(t, () => { lists++; return TRIPS; }, { detail: () => {
    if (++requests === 1) throw httpError(503);
    return { places: [[], []] };
  } });
  assert.match(ui.text, /오늘 일정을 불러오지 못했어요/);
  await ui.press(button(ui, '다시 시도'), touch);
  assert.match(ui.text, /오늘 일정 · 0곳/);
  assert.deepEqual([lists, requests], [1, 2]);
});

for (const status of [401, 403]) {
  test('오늘 일정 접근 거절은 계정 확인을 안내한다 ' + status, async (t) => {
    const ui = await openHome(t, () => TRIPS, { detail: () => { throw httpError(status); } });
    assert.ok(ui.find((node) => node.props.to === '/login' && textOf(node).includes('다시 로그인')).length);
    assert.equal(button(ui, '다시 시도'), undefined);
  });
}

const at = (month, day, hour = 9) => mock.timers.setTime(new Date(2026, month - 1, day, hour).getTime());

test('떠나기 전날에는 내일 떠나는 여행과 첫날 일정을 보인다', async (t) => {
  at(12, 26, 21);
  const place = { place_id: 'a', name: '누마즈항', googlePlaceId: 'a' };
  const ui = await openHome(t, () => [listed(1, '누마즈')], { detail: { places: [[place, { ...place, place_id: 'b' }], []], days: [{ startTime: '23:00' }] } });
  assert.equal(titleOf(ui), '누마즈');
  assert.match(ui.text, /12\.27 - 12\.30 · 내일 출발/);
  assert.match(ui.text, /첫날 일정 · 2곳/);
  assert.match(ui.text, /일정 보기/);
  assert.doesNotMatch(ui.text, /오늘 일정|다음 장소/, '아직 떠나지 않았으므로 지금 시각으로 다음 장소를 고르지 않는다');
  assert.ok(ui.find((node) => /^\/mapdetail\//.test(node.props.to ?? '')).length > 0);
});

test('떠날 여행이 여럿이면 가장 먼저 떠나는 여행부터 보이고 바꿀 수 있다', async (t) => {
  at(12, 24);
  const ui = await openHome(t, () => [listed(2, '시즈오카', '2027-01-10', '2027-01-12'), listed(1, '누마즈'), listed(3, '지난 여행', '2026-12-01', '2026-12-03')]);
  assert.equal(titleOf(ui), '누마즈');
  assert.match(ui.text, /3일 뒤 출발/);
  await ui.press(button(ui, '여행 전환'), touch);
  assert.equal(button(ui, '지난 여행'), undefined);
  assert.match(textOf(button(ui, '시즈오카')), /17일 뒤 출발/);
  await ui.press(button(ui, '시즈오카'), touch);
  assert.equal(titleOf(ui), '시즈오카');
});

test('여행 중이면 다음에 떠날 여행 대신 오늘 여행만 보인다', async (t) => {
  const ui = await openHome(t, () => [listed(2, '시즈오카', '2027-01-10', '2027-01-12'), listed(1, '누마즈')]);
  assert.equal(titleOf(ui), '누마즈');
  assert.match(ui.text, /2일차/);
  assert.match(ui.text, /오늘 일정 보기/);
  assert.equal(button(ui, '여행 전환'), undefined);
});
