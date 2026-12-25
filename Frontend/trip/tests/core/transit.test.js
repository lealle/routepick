// 전철 시간 조회: 꺼져 있으면 직접 입력만 보이고, 켜져 있으면 누를 때만 묻고 받은 분을 저장한다.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { savedRoute } from './editorHarness.js';
import { httpError, openScreen } from './screenHarness.js';
import { dayTime, departAt } from '../../src/lib/dayTime.js';

const nested = {
  TabButton: 'components/TabButton.jsx', SearchResultItem: 'components/SearchResultItem.jsx', LodgingStop: 'components/LodgingStop.jsx',
  LegTime: 'components/LegTime.jsx', StayTime: 'components/StayTime.jsx', DayTotal: 'components/DayTotal.jsx',
  ItineraryListOptimized: 'components/ItineraryListOptimized.jsx', MapPage: 'pages/MapPage.jsx',
};
const textOf = (node) => (Array.isArray(node) ? node.map(textOf).join('') : typeof node === 'object' ? textOf(node?.props?.children) : typeof node === 'boolean' ? '' : String(node ?? ''));
const button = (ui, label) => ui.find((node) => node.type === 'button' && label.test(textOf(node)))[0];
const press = (ui, label) => { assert.ok(button(ui, label), `버튼이 있어야 함: ${label}`); return ui.press(button(ui, label)); };
const FOUND = { status: 'found', min: 59, transfers: 1, lines: ['こだま 713'], source: 'transitous' };

/** 하루 일정. 09:30에 시작해 장소 1에서 60분 머문 뒤 장소 2, 3으로 간다. */
function saved() {
  const route = savedRoute([[1, 2, 3]], { startDate: '2026-12-28' });
  route.places[0][0].stayMin = 60;
  route.days = [{ startTime: '09:30', endTime: null, lodging: null, plan: 'A', otherPlans: [], spare: [] }];
  return JSON.parse(JSON.stringify(route));
}
/** log.asked는 켜져 있는지 물은 횟수, log.place는 조회 요청이다. */
async function open({ enabled = true, answer = () => FOUND } = {}) {
  let asked = 0;
  const get = (url) => {
    if (url !== '/sts/api/transit') return saved();
    asked++;
    if (enabled instanceof Error) throw enabled;
    return { enabled };
  };
  const ui = await openScreen('map.jsx', { params: { routeId: 'hash-55' }, viteEnv: { VITE_GOOGLE_MAPS_API_KEY: 'test-only' }, nested,
    api: { get, put: () => 55, place: answer } });
  await ui.settle();
  await press(ui, /나의 일정/);
  return Object.assign(ui, { asked: () => asked });
}
const openLeg = (ui, i = 0) => ui.press(ui.find('rp-leg-time')[i]);

for (const [name, enabled] of [['꺼져 있으면', false], ['켜져 있는지 알 수 없으면', new Error('offline')]]) {
  test(`${name} 조회 단추 없이 직접 입력만 보이고 조회 요청을 보내지 않는다`, async () => {
    const ui = await open({ enabled });
    assert.equal(ui.asked(), 0, '구간을 열기 전에는 묻지 않는다');
    await openLeg(ui);
    assert.equal(button(ui, /시간 조회/), undefined);
    assert.equal(ui.find('rp-time-form').length, 1);
    assert.doesNotMatch(ui.text, /Transitous/);
    assert.deepEqual([ui.log.place, ui.log.alerts], [[], []]);
  });
}

test('누를 때만 그 구간의 출발 시각으로 묻고, 받은 분을 출처와 함께 저장한다', async () => {
  const ui = await open();
  await openLeg(ui);
  assert.deepEqual(ui.log.place, [], '구간을 여는 것만으로는 조회하지 않는다');
  await press(ui, /시간 조회/);
  assert.deepEqual(ui.log.place.map(({ url, body }) => [url, body]), [['/sts/api/transit/leg',
    { from: { lat: 37.01, lng: 127.01 }, to: { lat: 37.02, lng: 127.02 }, departAt: '2026-12-28T10:30' }]]);
  assert.match(textOf(ui.find('rp-leg-time')[0]), /전철 59분자동/);
  assert.match(ui.text, /10:30 출발 기준 59분 · 환승 1회 · こだま 713/);
  assert.ok(ui.find((node) => node.type === 'a' && node.props.href === 'https://transitous.org/sources/').length, '출처 링크');
  assert.ok(ui.find((node) => node.type === 'a' && node.props.href === 'https://www.openstreetmap.org/copyright').length);
  await openLeg(ui, 1);
  assert.equal(ui.asked(), 1, '켜져 있는지는 한 번만 묻는다');
  await press(ui, /수정하기/);
  assert.deepEqual(ui.log.put[0].body.places[0].map(({ travel }) => travel), [null, { mode: 'TRANSIT', min: 59, source: 'transitous' }, null]);
});

test('조회한 시간을 직접 고치면 직접 입력이 된다', async () => {
  const ui = await open();
  await openLeg(ui);
  await press(ui, /시간 조회/);
  ui.find((node) => node.props['aria-label'] === '이동 시간(분)')[0].props.onChange({ target: { value: '70' } });
  ui.refresh();
  ui.find('rp-time-form')[0].props.onSubmit({ preventDefault() {} });
  ui.refresh();
  assert.match(textOf(ui.find('rp-leg-time')[0]), /전철 1시간 10분직접 입력/);
  assert.doesNotMatch(ui.text, /Transitous/);
});

for (const [name, answer, expected] of [
  ['결과가 없으면', () => ({ status: 'none' }), /찾지 못했어요. 지도에서 보고 직접 적어 주세요/],
  ['횟수를 넘으면', () => { const error = httpError(429); error.response.headers = { 'retry-after': '7' }; throw error; }, /1분 뒤에 다시 조회해 주세요/],
  ['실패하면', () => { throw httpError(503); }, /조회하지 못했어요/],
  ['값이 이상하면', () => ({ status: 'found', min: '59' }), /조회하지 못했어요/],
]) {
  test(`${name} 구간을 미입력으로 두고 이유를 알린다`, async () => {
    const ui = await open({ answer });
    await openLeg(ui);
    await press(ui, /시간 조회/);
    assert.match(ui.text, expected);
    assert.match(textOf(ui.find('rp-leg-time')[0]), /시간 미입력/);
  });
}

test('기다리는 동안 다른 곳을 고쳐도 그 내용을 덮지 않고, 닫은 구간의 답은 버린다', async () => {
  const replies = [];
  const ui = await open({ answer: () => new Promise((resolve) => { replies.push(resolve); }) });
  await openLeg(ui);
  await press(ui, /시간 조회/);
  assert.equal(button(ui, /조회하는 중/).props.disabled, true);
  await ui.press(ui.find('rp-stay-time')[2]);
  ui.find((node) => node.props['aria-label'] === '머무는 시간(분)')[0].props.onChange({ target: { value: '25' } });
  ui.refresh();
  ui.find('rp-time-form').at(-1).props.onSubmit({ preventDefault() {} });
  ui.refresh();
  replies[0](FOUND);
  await ui.settle();
  assert.match(textOf(ui.find('rp-stay-time')[2]), /25분 머무름/);
  assert.match(textOf(ui.find('rp-leg-time')[0]), /전철 59분/);

  await openLeg(ui, 0);
  await openLeg(ui, 1);
  await press(ui, /시간 조회/);
  await openLeg(ui, 1);
  replies[1](FOUND);
  await ui.settle();
  assert.match(textOf(ui.find('rp-leg-time')[1]), /시간 미입력/);
});

test('조회할 출발 시각은 앞 장소를 떠나는 때이고, 모르면 그날 시작 시각, 없으면 09:00이다', () => {
  const at = (id, km, more) => ({ id, lat: 35, lng: 139 + km / 91, stayMin: 30, ...more });
  const places = [at('a', 0), at('b', 5), at('c', 10, { returnTravel: null })];
  const { stops, back } = dayTime({ places, end: at('h', 20), startTime: '08:00' });
  assert.deepEqual([stops[1].leg.depart, stops[2].leg.depart, back.depart], [510, 480, 480]);
  assert.equal(departAt('2026-12-31', 1, 510), '2026-12-31T08:30');
  assert.equal(departAt('2026-12-31', 1, 1450), '2027-01-01T00:10');
  assert.equal(departAt('2026-12-28', 3, null), '2026-12-30T09:00');
  assert.equal(departAt(undefined, 1, 510), null);
});
