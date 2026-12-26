import { test } from 'node:test';
import assert from 'node:assert/strict';
import { searched } from './editorHarness.js';
import { openScreen } from './screenHarness.js';

const nested = {
  TabButton: 'components/TabButton.jsx', SearchResultItem: 'components/SearchResultItem.jsx',
  ItineraryListNormal: 'components/ItineraryListNormal.jsx', ItineraryListOptimized: 'components/ItineraryListOptimized.jsx',
  FoodSidebar: 'components/FoodSidebar.jsx', NearbyFoodController: 'components/NearbyFoodController.jsx',
  PlaceInfo: 'components/PlaceInfo.jsx', MapPage: 'pages/MapPage.jsx',
};
const focus = ui => ui.find('recenter')[0].props.focus;
const pins = ui => ui.find('map-pin').filter(pin => pin.props.kind === 'nearby');
const stops = ui => ui.find('map-pin').filter(pin => pin.props.kind === 'stop').map(pin => pin.props.place.name);
let nextLat = 35;

async function editor(t, reply) {
  const requests = [], types = [];
  const lat = nextLat++;
  const food = (n, rating = 4.6) => ({
    id: `restaurant-${lat}-${n}`, displayName: `식당 ${n}`, rating, userRatingCount: 112,
    formattedAddress: `테스트로 ${n}`, location: { lat: () => lat + n / 1000, lng: () => 127 },
    photos: [{ getURI: () => `photo-${n}` }],
    regularOpeningHours: { periods: [2, 3].map(day => ({ open: { day, hour: 9, minute: 0 }, close: { day, hour: 18, minute: 0 } })) },
  });
  const lib = { Place: class {
    constructor({ id }) { this.id = id; }
    async fetchFields() { Object.assign(this, { location: { lat: () => lat, lng: () => 127 } }); }
    static async searchNearby({ locationRestriction: { center, radius }, includedTypes }) {
      requests.push({ center, radius });
      types.push(...includedTypes);
      return { places: reply ? await reply(requests.length, food) : [food(1), food(2), food(3, 3.4)] };
    }
  } };
  const ui = await openScreen('map.jsx', {
    nested, state: { schedule: { startDate: '2026-12-29', endDate: '2026-12-30', diffDays: 1 } },
    viteEnv: { VITE_GOOGLE_MAPS_API_KEY: 'test-only' },
    document: { addEventListener() {}, removeEventListener() {} },
    modules: { 'react-google-maps': { Map: 'map', APIProvider: 'provider', useMapsLibrary: () => lib } },
  });
  t.after(ui.close);
  await ui.press(ui.find('rp-day')[0]);
  for (const n of [1, 2]) {
    ui.find('map-click')[0].props.onPlaceSelect({ ...searched(n), lat, lng: 126 + n });
    ui.refresh();
    await ui.press(ui.find('rp-info-add')[0]);
  }
  await ui.press(ui.find('rp-day')[1]); // 다른 날이 담을 날짜여도 기준 장소 뒤에 추가
  await ui.press(ui.find('tab-button')[1]);
  return { ui, requests, types, lat };
}

test('일정 핀은 목록만 스크롤하고 주변 맛집 버튼으로 시점을 옮겨 새로 검색한다', async t => {
  const { ui, requests } = await editor(t);
  const secondPin = () => ui.find('map-pin').filter(pin => pin.props.kind === 'stop')[1];
  const second = secondPin().props.place;
  await ui.press(ui.find('tab-button')[0]);
  await ui.press(ui.find('sidebar-toggle-btn')[0]);
  await ui.press(secondPin());
  assert.equal(focus(ui), null);
  assert.equal(ui.find('sidebar-container')[0].props.inert, false);
  assert.equal(ui.find('rp-info').length, 1);
  assert.equal(ui.find('food-sidebar').length, 0);
  assert.equal(requests.length, 0);
  await ui.press(secondPin());
  assert.equal(ui.log.scrolls.length, 2);
  for (const { node } of ui.log.scrolls) assert.equal(node.props['data-stop-id'], encodeURIComponent(second.id));

  await ui.press(ui.find('place-item')[0]);
  const first = focus(ui);
  assert.equal(first.place.name, '장소 1');
  await ui.press(secondPin());
  assert.equal(focus(ui), first);
  assert.match(ui.text, /기준: 장소 1/);
  assert.equal(requests.length, 1);
  await ui.press(ui.find(node => node.type === 'button' && node.props.children === '주변 맛집')[0]);
  assert.equal(focus(ui).place, second);
  assert.match(ui.text, /기준: 장소 2/);
  assert.equal(requests.length, 2);
});

test('전체 순서에서도 핀으로 해당 일정에 스크롤하고 지도는 그대로 둔다', async t => {
  const { ui } = await editor(t);
  const button = text => ui.find(node => node.type === 'button' && node.props.children === text)[0];
  await ui.press(button('현재 순서 유지'));
  await ui.press(button('전체 순서'));
  const pin = ui.find('map-pin').filter(node => node.props.kind === 'stop')[1];
  await ui.press(pin);
  assert.equal(ui.log.scrolls[0].node.props['data-stop-id'], encodeURIComponent(pin.props.place.id));
  assert.equal(focus(ui), null);
});

const button = (ui, text) => ui.find(node => node.type === 'button' && node.props.children === text)[0];

test('일정 핀의 정보 창에서 주변 관광명소를 찾고, 목록에서 맛집으로 바꿀 수 있다', async t => {
  const { ui, requests, types } = await editor(t);
  await ui.press(ui.find('map-pin').filter(pin => pin.props.kind === 'stop')[1]);
  await ui.press(button(ui, '주변 관광명소'));
  assert.match(ui.text, /기준: 장소 2/);
  assert.deepEqual(types, ['tourist_attraction']);
  assert.equal(requests[0].radius, 2000);
  assert.deepEqual(pins(ui).map(pin => pin.props.place.type), ['tourist_attraction', 'tourist_attraction']);
  assert.deepEqual(['맛집', '관광명소'].map(name => button(ui, name).props['aria-pressed']), [false, true]);

  await ui.press(button(ui, '맛집'));
  assert.match(ui.text, /기준: 장소 2/);
  assert.deepEqual(types, ['tourist_attraction', 'restaurant']);
  assert.deepEqual(requests[1], { ...requests[0], radius: 700 });
  await ui.press(button(ui, '맛집'));
  assert.equal(requests.length, 2, '이미 고른 종류는 다시 찾지 않는다');
});

test('일정 목록에서 연 주변 찾기에서 관광명소로 바꿔 담으면 기준 장소 뒤에 들어가고 다음에도 관광명소를 찾는다', async t => {
  const { ui, types } = await editor(t);
  await ui.press(ui.find('place-item')[0]);
  assert.deepEqual(types, ['restaurant']);
  await ui.press(button(ui, '관광명소'));
  await ui.press(ui.find('food-add-icon')[0]);
  assert.deepEqual(stops(ui), ['장소 1', '식당 1', '장소 2']);
  assert.equal(ui.find('map-pin').filter(pin => pin.props.kind === 'stop')[1].props.place.type, 'tourist_attraction');
  assert.deepEqual(types, ['restaurant', 'tourist_attraction', 'tourist_attraction']);
  assert.deepEqual(pins(ui).map(pin => pin.props.place.type), ['tourist_attraction']);
});

test('추천 목록에서 추가하면 기준 장소 바로 뒤에 넣고 다시 검색한다', async t => {
  const { ui, requests, lat } = await editor(t);
  await ui.press(ui.find('place-item')[0]);
  const first = focus(ui);
  assert.equal(first.place.name, '장소 1');
  assert.equal(pins(ui).length, 2);
  assert.equal(ui.find('food-preview').length, 2);
  await ui.press(ui.find('food-preview')[1]);
  assert.deepEqual(pins(ui).map(pin => pin.props.selected), [false, true]);
  assert.equal(ui.find('rp-info').length, 0);
  await ui.press(pins(ui)[0]);
  assert.equal(ui.find('rp-info').length, 0);
  assert.deepEqual(ui.find('food-item').map(card => !!card.props['data-active']), [true, false]);
  assert.deepEqual(pins(ui).map(pin => pin.props.selected), [true, false]);
  await ui.press(pins(ui)[1]);
  assert.deepEqual(pins(ui).map(pin => pin.props.selected), [false, true]);
  await ui.press(pins(ui)[0]);
  assert.deepEqual(stops(ui), ['장소 1', '장소 2']);
  assert.equal(focus(ui), first);
  assert.equal(requests.length, 1);
  await ui.press(ui.find('food-add-icon')[0]);
  assert.deepEqual(stops(ui), ['장소 1', '식당 1', '장소 2']);
  assert.equal(focus(ui).place.name, '식당 1');
  assert.equal(ui.find('rp-info').length, 0);
  assert.equal(pins(ui).length, 1);
  assert.deepEqual(requests[1], { center: { lat: lat + .001, lng: 127 }, radius: 700 });
  await ui.press(ui.find('food-add-icon')[0]);
  assert.deepEqual(stops(ui), ['장소 1', '식당 1', '식당 2', '장소 2']);
  assert.equal(focus(ui).place.name, '식당 2');
  assert.equal(requests.length, 3);
  assert.equal(pins(ui).length, 0);
});

test('핀과 사진 중 어느 쪽을 눌러도 같은 핀 하나와 카드만 강조한다', async t => {
  const { ui, requests } = await editor(t);
  await ui.press(ui.find('place-item')[0]);
  const first = focus(ui);
  for (const [source, index] of [['pin', 0], ['photo', 0], ['photo', 1], ['pin', 1], ['pin', 0]]) {
    await ui.press(source === 'pin' ? pins(ui)[index] : ui.find('food-preview')[index]);
    const selected = [index === 0, index === 1];
    assert.deepEqual(pins(ui).map(pin => pin.props.selected), selected);
    assert.deepEqual(ui.find('food-preview').map(photo => photo.props['aria-pressed']), selected);
    assert.deepEqual(ui.find('food-item').map(card => !!card.props['data-active']), selected);
    assert.equal(ui.find('rp-info').length, 0);
    assert.equal(focus(ui), first);
    assert.equal(requests.length, 1);
  }
});

test('빈 지도 클릭은 추천 핀과 카드 강조만 해제하고 다음 클릭은 직접 고른 위치를 연다', async t => {
  const { ui, requests, lat } = await editor(t);
  await ui.press(ui.find('place-item')[0]);
  const first = focus(ui);
  const clickEmpty = () => {
    ui.find('map-click')[0].props.onPlaceSelect({ id: 'custom-1', isCustom: true, lat, lng: 127 });
    ui.refresh();
  };
  for (const target of [() => pins(ui)[0], () => ui.find('food-preview')[1]]) {
    await ui.press(target());
    assert.ok(pins(ui).some(pin => pin.props.selected));
    assert.ok(ui.find('food-item').some(card => card.props['data-active']));
    clickEmpty();
    assert.deepEqual(pins(ui).map(pin => pin.props.selected), [false, false]);
    assert.deepEqual(ui.find('food-item').map(card => !!card.props['data-active']), [false, false]);
    assert.equal(ui.find('rp-info').length, 0);
    assert.equal(focus(ui), first);
    assert.equal(requests.length, 1);
  }
  clickEmpty();
  assert.equal(ui.find('rp-info-input').length, 1);
});

test('전체 순서의 실제 카드에서도 이동하며 늦게 온 이전 검색 결과는 무시한다', async t => {
  const wait = Promise.withResolvers();
  const { ui, requests } = await editor(t, async (count, food) => {
    if (count === 1) await wait.promise;
    return [food(count)];
  });
  const button = text => ui.find(node => node.type === 'button' && node.props.children === text)[0];
  await ui.press(button('현재 순서 유지'));
  await ui.press(button('전체 순서'));
  await ui.press(ui.find('result-card')[0]);
  await ui.press(ui.find('result-card')[1]);
  assert.equal(focus(ui).place.name, '장소 2');
  assert.equal(requests.length, 2);
  wait.resolve();
  await ui.settle();
  assert.deepEqual(pins(ui).map(pin => pin.props.place.name), ['식당 2']);
  const prev = focus(ui);
  await ui.press(ui.find('result-card')[1]);
  assert.notEqual(focus(ui), prev);
  assert.equal(requests.length, 2);
});

test('사진이 없는 추천도 선택할 수 있고 반경을 바꾸면 강조가 사라진다', async t => {
  const { ui, requests } = await editor(t, (count, food) => [{ ...food(count), photos: [] }]);
  await ui.press(ui.find('place-item')[0]);
  await ui.press(ui.find('food-preview')[0]);
  assert.equal(pins(ui)[0].props.selected, true);
  await ui.press(pins(ui)[0]);
  assert.equal(ui.find('rp-info').length, 0);
  assert.equal(ui.find('food-item')[0].props['data-active'], true);
  const first = focus(ui);
  assert.equal(first.radius, 700);
  t.mock.timers.enable({ apis: ['setTimeout'] });
  ui.find('input').find(input => input.props.type === 'range').props.onChange({ target: { value: '1200' } });
  ui.refresh();
  t.mock.timers.tick(500);
  ui.refresh();
  await ui.settle();
  assert.equal(ui.find('rp-info').length, 0);
  assert.equal(pins(ui)[0].props.selected, false);
  assert.deepEqual(focus(ui), { place: first.place, radius: 1200 }, '지도가 새 반경에 맞게 커지거나 작아진다');
  assert.deepEqual(requests.map(r => r.radius), [700, 1200]);
  await ui.press(ui.find('food-add-icon')[0]);
  assert.equal(requests[2].radius, 1200);
});

test('맛집 카드의 정보 보기는 그 식당의 정보 창을 열고, 거기서 담아도 기준 장소 뒤에 넣는다', async t => {
  const { ui, requests } = await editor(t);
  await ui.press(ui.find('place-item')[0]);
  const base = focus(ui);
  await ui.press(ui.find('food-info')[1]);
  assert.equal(ui.find('rp-info').length, 1);
  assert.equal(ui.find('h2').at(-1).props.children, '식당 2');
  assert.deepEqual(pins(ui).map(pin => pin.props.selected), [false, true]);
  assert.equal(focus(ui), base, '지도와 맛집 목록은 그대로 둔다');
  assert.equal(requests.length, 1);
  await ui.press(ui.find('rp-info-add')[0]);
  assert.deepEqual(stops(ui), ['장소 1', '식당 2', '장소 2']);
  assert.equal(ui.find('rp-info').length, 0);
});

test('맛집 정보 창의 영업시간은 그 식당을 담을 날을 기준으로 본다', async t => {
  const { ui } = await editor(t); // 담을 날짜는 2일차(12/30)이고 기준 장소는 1일차(12/29)에 있다
  await ui.press(ui.find('place-item')[0]);
  await ui.press(ui.find('food-info')[0]);
  assert.match(ui.text, /12\/29 \(화\)/);
});

test('담은 곳 주변은 찾는 반경이 지도에 차게 맞추고, 종류와 막대를 바꾸면 지도도 따라간다', async t => {
  const { ui, requests } = await editor(t);
  const button = text => ui.find(node => node.type === 'button' && node.props.children === text)[0];
  const pin = ui.find('map-pin').filter(node => node.props.kind === 'stop')[1];
  await ui.press(pin);
  await ui.press(button('주변 맛집'));
  assert.deepEqual([focus(ui).place, focus(ui).radius], [pin.props.place, 700]);
  await ui.press(button('관광명소'));
  assert.deepEqual([focus(ui).place, focus(ui).radius], [pin.props.place, 2000]);
  await ui.press(ui.find('food-close-btn')[0]);
  await ui.press(pin);
  await ui.press(button('주변 맛집'));
  assert.equal(focus(ui).radius, 700);
  assert.deepEqual(requests.map(({ radius }) => radius), [700, 2000], '이미 찾은 반경은 다시 묻지 않는다');
});
