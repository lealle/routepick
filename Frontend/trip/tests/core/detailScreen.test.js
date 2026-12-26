// 상세 화면: 장소를 눌러도 오류가 나지 않고, 열지 못한 이유를 구분해 알려 줍니다.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { openEditor, savedRoute, searched } from './editorHarness.js';
import { httpError, lostConnection, openScreen } from './screenHarness.js';

const LIST = 'components/ItineraryListOptimized.jsx';
const nested = { ItineraryListOptimized: LIST, MapDetailPage: 'pages/MapDetailPage.jsx' };
const openDetail = (get) => openScreen('mapdetail.jsx', { params: { id: 'hash-55' }, api: { get }, nested, viteEnv: { VITE_GOOGLE_MAPS_API_KEY: 'test-only' } });
const button = (ui, label) => ui.find((node) => node.type === 'button' && [node.props.children].flat().join('').trim() === label)[0];

test('상세에서 장소를 눌러도 오류가 없고 날짜·순서·수정하기가 그대로다', async () => {
  const ui = await openDetail(() => savedRoute([[2, 1], [], [3]]));
  await ui.settle();
  const names = () => ui.find('place-card').map((node) => node.props.place.name);
  assert.deepEqual(names(), ['장소 2', '장소 1', '장소 3']);
  assert.equal(ui.find('day-box').length, 3);
  for (const place of ui.find('place-item')) await assert.doesNotReject(ui.press(place));
  assert.deepEqual(names(), ['장소 2', '장소 1', '장소 3']);
  assert.deepEqual(ui.log.alerts, []);
  await ui.press(button(ui, '수정하기'));
  assert.deepEqual(ui.log.navigate, ['/map/hash-55']);
});

test('저장 일정 상세에서 번호 핀을 누르면 기존 미리보기를 유지하고 목록만 스크롤한다', async t => {
  const ui = await openDetail(() => savedRoute([[1, 2]]));
  t.after(ui.close);
  await ui.settle();
  const pin = ui.find('map-pin')[1];
  assert.equal(pin.props.previewOnClick, true);
  await ui.press(pin);
  assert.equal(ui.find('recenter')[0].props.focus, undefined);
  assert.equal(ui.log.scrolls[0].node.props['data-stop-id'], encodeURIComponent(pin.props.place.id));
  assert.deepEqual(ui.log.navigate, []);
});

test('저장된 일정을 열면 서버가 준 리뷰 수를 상세와 편집 화면에 표시한다', async () => {
  const detail = await openDetail(() => savedRoute([[1]]));
  await detail.settle();
  assert.deepEqual(detail.find('place-card').map((node) => node.props.place.reviews), [10]);
  const editor = await openEditor({ routeId: 'hash-55', api: { get: () => savedRoute([[1]]) } });
  await editor.settle();
  assert.deepEqual(Object.values(editor.itinerary).flat().map((place) => place.reviews), [10]);
});

test('편집 화면이 넘긴 장소 선택 처리기는 장소·날짜·순서를 받아 한 번 불린다', async () => {
  const picked = [];
  const [a, b] = [searched(1), searched(2)];
  const ui = await openScreen(LIST, { props: { itineraryByDay: { day1: [], day2: [a, b] }, onSelectPlace: (...args) => picked.push(args) } });
  await ui.press(ui.find('place-item')[1]);
  assert.deepEqual(picked, [[b, 'day2', 1]]);
});

const FAILURES = [
  ['비로그인(401)', () => httpError(401, ''), /로그인/, false, 1],
  ['다른 회원(403)', () => httpError(403, ''), /작성자만/, false, 1],
  ['없는 일정(404)', () => httpError(404), /찾을 수 없/, false, 0],
  ['없는 일정(현재 서버는 400)', () => httpError(400), /찾을 수 없/, false, 0],
  ['연결 끊김', () => lostConnection(), /연결/, true, 0],
  ['서버 오류(500)', () => httpError(500), /서버/, true, 0],
];
for (const [name, error, message, retry, alerts] of FAILURES) {
  test(`상세를 열지 못한 이유를 구분한다: ${name}`, async () => {
    let respond = () => { throw error(); };
    const ui = await openDetail(() => respond());
    await ui.settle();
    assert.equal(ui.find((node) => node.props.role === 'alert').length, 1);
    assert.match(ui.text, message);
    if (!/연결/.test(String(message))) assert.doesNotMatch(ui.text, /연결 상태/);
    assert.equal(ui.log.alerts.length, alerts);
    assert.equal(Boolean(button(ui, '다시 시도')), retry);
    assert.ok(ui.find((node) => node.props.to === '/history').length > 0);
    if (!retry) return;
    respond = () => savedRoute([[1]]);
    await ui.press(button(ui, '다시 시도'));
    assert.equal(ui.find('place-item').length, 1);
  });
}

test('상세를 열지 못한 화면은 꾸밈이 정해진 이름만 쓴다', async () => {
  const css = readFileSync(new URL('../../src/mapdetail.css', import.meta.url), 'utf8');
  for (const error of [() => httpError(401, ''), () => httpError(404), () => lostConnection()]) {
    const ui = await openDetail(() => { throw error(); });
    await ui.settle();
    const actions = ui.find((node) => ['a', 'button'].includes(node.type));
    assert.equal(actions.filter((node) => node.props.className === 'trip-failed-main').length, 1, '먼저 누를 단추는 하나다');
    for (const { props } of [...ui.find((node) => node.props.role === 'alert'), ...actions]) {
      for (const name of props.className.split(' ')) assert.ok(css.includes(`.${name}`), `${name}의 꾸밈이 있다`);
    }
  }
});

test('완전하지 않은 상세 응답을 연결 문제로 안내하지 않는다', async () => {
  const ui = await openDetail(() => ({ title: '합성' }));
  await ui.settle();
  assert.equal(ui.find((node) => node.props.role === 'alert').length, 1);
  assert.doesNotMatch(ui.text, /연결 상태/);
});

for (const [name, error, message] of [FAILURES[1], FAILURES[2], FAILURES[4]]) {
  test(`저장된 일정을 열지 못한 편집 화면은 고치지 못하게 막고 이유를 알린다: ${name}`, async () => {
    const ui = await openEditor({ routeId: 'hash-55', api: { get: () => { throw error(); } } });
    await ui.settle();
    ui.log.alerts.length = 0;
    await ui.act(() => ui.add(searched(1)));
    await ui.act(() => ui.update());
    assert.equal(ui.log.put.length, 0);
    assert.equal(ui.log.alerts.length, 2);
    for (const text of ui.log.alerts) {
      assert.match(text, /수정할 수 없습니다/);
      assert.match(text, message);
    }
  });
}

test("'수정하기'는 작성자에게만 보이고, 누구나 홈으로 갈 수 있다", async () => {
  for (const [user, own] of [[{ memberId: 7 }, true], [{ memberId: 8 }, false], [null, false]]) {
    const ui = await openScreen('mapdetail.jsx', {
      params: { id: 'hash-55' }, api: { get: () => savedRoute([[1]]) }, user, nested, viteEnv: { VITE_GOOGLE_MAPS_API_KEY: 'test-only' },
    });
    await ui.settle();
    const links = ui.nodes.map(({ props }) => props.to).filter(Boolean);
    assert.equal(Boolean(button(ui, '수정하기')), own);
    assert.equal(links.includes('/history'), own);
    assert.ok(links.includes('/'));
  }
});

test('읽기만 하는 상세의 빈 날은 장소를 추가하라고 하지 않는다', async () => {
  const ui = await openDetail(() => savedRoute([[1], []]));
  await ui.settle();
  assert.doesNotMatch(ui.text, /장소를 추가해주세요/);
  assert.match(ui.text, /정해진 장소가 없어요/);
});

test('저장한 일정의 핀, 경로 선, 목록, 범례가 날짜마다 같은 색을 쓴다', async () => {
  const ui = await openScreen('mapdetail.jsx', {
    params: { id: 'hash-55' }, api: { get: () => savedRoute([[1, 2], [], [3]]) }, viteEnv: { VITE_GOOGLE_MAPS_API_KEY: 'test-only' },
    nested: { RouteLegend: 'components/RouteLegend.jsx', ...nested }, modules: { PlacePin: { default: 'pin' } },
  });
  await ui.settle();
  const colors = ui.find('day-box').map((box) => box.props.style['--day-color']);
  assert.deepEqual(ui.find('pin').map(({ props }) => [props.kind, props.day, props.order, props.color]),
    [['stop', 1, 1, colors[0]], ['stop', 1, 2, colors[0]], ['stop', 3, 1, colors[2]]]);
  assert.deepEqual(ui.find('directions').map((n) => n.props.color), [colors[0]]);
  assert.deepEqual(ui.find('rp-legend-day').map((n) => n.props.style['--day-color']), [colors[0], colors[2]]);
});
