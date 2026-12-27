// 휴대폰 지도: 오른쪽 단추로 찾고, 아래 카드에서 고르고, 담고 되돌리고, 저장한다.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { setImmediate } from 'node:timers/promises';
import { savedRoute } from './editorHarness.js';
import { fakeWindow } from './fakeBrowser.js';
import { httpError, openScreen } from './screenHarness.js';

const nested = {
  RouteLegend: 'components/RouteLegend.jsx', TabButton: 'components/TabButton.jsx', ItineraryListNormal: 'components/ItineraryListNormal.jsx',
  ItineraryListOptimized: 'components/ItineraryListOptimized.jsx', TripInfoForm: 'components/TripInfoForm.jsx',
  PhoneFinder: 'components/PhoneFinder.jsx', SearchPlaceButton: 'components/SearchPlaceButton.jsx', MapPage: 'pages/MapPage.jsx',
};
const at = (n) => ({ lat: 37 + n / 100, lng: 127 + n / 100 }); // editorHarness의 장소 n이 있는 자리
const google = (id, { lat, lng }, rating = 4.5, reviews = 200) => ({
  place_id: id, name: id, rating, user_ratings_total: reviews, vicinity: `${id} 주소`, geometry: { location: { lat: () => lat, lng: () => lng } },
});
const NEAR_THIRD = google('국수집', { lat: 37.031, lng: 127.031 }); // 장소 3에서 약 140m

/** 1일차에 장소 1·2, 2일차에 3·4가 든 저장된 일정을 휴대폰에서 엽니다. nearby는 Google이 주는 답입니다. */
async function open(t, { fresh = false, nearby = async () => [NEAR_THIRD], center = at(3), zoom = 14, phone = true, plan = [[1, 2], [3, 4]], isLoggedIn = true, put = () => 55 } = {}) {
  const asked = [];
  const listeners = [];
  const map = {
    getCenter: () => ({ toJSON: () => map.center }), getZoom: () => map.zoom, getDiv: () => ({ clientWidth: 390, clientHeight: 740 }),
    panBy: (x, y) => map.pans.push([x, y]), panTo: (to) => map.pans.push(to), pans: [],
    addListener: (type, run) => { const item = { type, run }; listeners.push(item); return { remove: () => listeners.splice(listeners.indexOf(item), 1) }; },
    center, zoom, fire: (type) => listeners.filter((item) => item.type === type).forEach(({ run }) => run()),
  };
  const view = fakeWindow({ entries: [{ url: '/history', state: { idx: 0 } }, { url: '/map/55', state: { idx: 1 } }] });
  view.history.back = () => view.history.go(-1);
  const lib = {};
  const ui = await openScreen('map.jsx', {
    params: fresh ? {} : { routeId: 'hash-55' }, session: { isLoggedIn }, nested, viteEnv: { VITE_GOOGLE_MAPS_API_KEY: 'test-only' }, window: view, api: { get: () => savedRoute(plan), put },
    modules: {
      SearchBox: { default: 'search-box' },
      phoneLayout: { phoneSize: () => phone, watchSize: () => () => {} },
      'react-google-maps': { Map: 'map', Marker: 'marker', APIProvider: 'google-provider', ControlPosition: {}, useMap: () => map, useMapsLibrary: () => lib },
      mapsPlaces: {
        nearbyOnce: async (_, where, radius, type) => { asked.push({ where, radius, type }); return nearby(type); },
        nearby: async () => { throw new Error('휴대폰에서는 목록에서 찾지 않는다'); }, receivedPlace: () => null, searchText: async () => [],
      },
    },
  });
  t.after(ui.close);
  await ui.settle();
  return Object.assign(ui, { map, asked, view, back: async () => { view.history.back(); await setImmediate(); await ui.settle(); } });
}
const textOf = (node) => (Array.isArray(node) ? node.map(textOf).join('') : node && typeof node === 'object' ? textOf(node.props?.children) : typeof node === 'boolean' ? '' : String(node ?? ''));
const button = (ui, label) => ui.find((node) => node.type === 'button' && (textOf(node).trim() === label || node.props['aria-label'] === label))[0];
const press = (ui, label) => { assert.ok(button(ui, label), `버튼이 있어야 함: ${label}`); return ui.press(button(ui, label)); };
const isListOpen = (ui) => ui.find('sidebar-toggle-btn')[0].props['aria-expanded'];
const planOf = (ui) => ui.find('map-pin').filter(({ props }) => props.kind === 'stop').map(({ props }) => `${props.day}-${props.order} ${props.place.name.replace('장소 ', '')}`);
const cards = (ui) => ui.find('rp-found-list').flatMap((list) => list.props.children).map((card) => textOf(card));
const info = (ui) => ui.find('place-info')[0]?.props;
const actionsOf = (ui) => {
  const found = [];
  const walk = (node) => { if (Array.isArray(node)) node.forEach(walk); else if (node?.type === 'button') found.push(node); else if (node?.props) walk(node.props.children); };
  walk(info(ui).actions(info(ui).place));
  return found;
};
const pressAction = async (ui, label) => {
  if (label === '일정에서 보기') {
    assert.equal(info(ui).mobileSheet, true);
    info(ui).onShowInList();
    await ui.settle();
  } else await ui.press(actionsOf(ui).find((node) => textOf(node) === label));
};
const saveOnMap = (ui) => ui.press(ui.find('rp-map-save')[0]); // 접힌 목록에도 저장 단추가 있다
const showMap = (ui) => ui.press(ui.find('sidebar-toggle-btn')[0]);

test('맛집 단추를 누르면 보이는 지도에서 찾고, 카드에서 가장 가까운 장소 바로 뒤에 담고 되돌린다', async (t) => {
  const ui = await open(t);
  await showMap(ui);
  assert.equal(ui.find('rp-found').length, 0);
  await press(ui, '맛집');
  assert.equal(ui.asked.length, 1);
  assert.equal(ui.asked[0].type, 'restaurant');
  assert.equal(button(ui, '맛집').props['aria-pressed'], true);
  assert.match(ui.text, /이 화면의 맛집 1 곳/);
  assert.match(cards(ui)[0], /국수집.*장소 3에서 1\d0m.*2일차에담기/);

  await press(ui, '국수집 2일차에 담기');
  assert.deepEqual(planOf(ui), ['1-1 1', '1-2 2', '2-1 3', '2-2 국수집', '2-3 4']);
  assert.match(cards(ui)[0], /2일차 2번째로 담음/);
  assert.equal(ui.find('rp-found').length, 1, '담은 뒤에도 카드가 남아 이어서 고른다');
  assert.equal(ui.find('recenter')[0].props.hold, true, '담았다고 지도가 여행 전체로 물러나지 않는다');

  await press(ui, '되돌리기');
  assert.deepEqual(planOf(ui), ['1-1 1', '1-2 2', '2-1 3', '2-2 4']);
  assert.match(cards(ui)[0], /2일차에담기/);
  assert.equal(ui.asked.length, 1, '담고 되돌리는 동안 다시 찾지 않는다');
});

test('핀과 카드가 서로를 고르고, 카드를 누르면 정보 창이 그날의 영업시간으로 열린다', async (t) => {
  const ui = await open(t, { nearby: async () => [NEAR_THIRD, google('찻집', { lat: 37.029, lng: 127.029 })] });
  await showMap(ui);
  await press(ui, '관광지');
  const found = () => ui.find('map-pin').filter(({ props }) => props.kind === 'nearby');
  assert.deepEqual(found().map(({ props }) => props.selected), [true, false]);
  await ui.press(found()[1]);
  assert.deepEqual(found().map(({ props }) => props.selected), [false, true]);
  assert.equal(ui.find('rp-found-list')[0].props.children.find((card) => card.props['data-chosen']).props.key, '찻집');
  assert.equal(info(ui), undefined, '핀을 눌러도 정보 창이 지도를 덮지 않는다');

  await press(ui, '찻집 정보 보기');
  assert.equal(info(ui).place.id, '찻집');
  assert.equal(info(ui).addLabel, '2일차에 담기');
  assert.equal(info(ui).visitDate.label, '12/2 (수)');
});

test('지도를 옮기면 이 화면에서 다시 찾기가 나오고, 누르기 전에는 찾지 않는다', async (t) => {
  const ui = await open(t);
  await showMap(ui);
  await press(ui, '맛집');
  ui.map.fire('idle');
  ui.refresh();
  assert.equal(button(ui, '이 화면에서 다시 찾기'), undefined);
  ui.map.center = at(6);
  ui.map.fire('idle');
  ui.refresh();
  assert.equal(ui.asked.length, 1);
  await press(ui, '이 화면에서 다시 찾기');
  assert.equal(ui.asked.length, 2);
  assert.ok(Math.abs(ui.asked[1].where.lng - at(6).lng) < 1e-9);
  assert.equal(button(ui, '이 화면에서 다시 찾기'), undefined);
});

test('찾는 중, 실패, 빈 결과를 카드 자리에서 알리고 이어서 할 일을 준다', async (t) => {
  const first = Promise.withResolvers();
  const replies = [() => first.promise, () => [google('별점 낮은 곳', at(3), 3)], () => [NEAR_THIRD]];
  const ui = await open(t, { nearby: () => replies.shift()() });
  await showMap(ui);
  await press(ui, '맛집');
  assert.match(ui.text, /맛집 찾는 중/);
  first.reject(new Error());
  await ui.settle();
  assert.match(ui.text, /찾지 못했어요/);
  await press(ui, '다시 찾기');
  assert.match(ui.text, /평점 3\.5 이상인 곳이 없어요/);
  const radius = ui.asked[1].radius;
  await press(ui, '더 넓게 찾기');
  assert.ok(ui.asked[2].radius > radius);
  assert.equal(cards(ui).length, 1);
  await press(ui, '찾은 곳 닫기');
  assert.equal(ui.find('rp-found').length, 0);
});

test('일정 핀을 눌러도 목록이 지도를 덮지 않고, 정보 창에서 주변 맛집이나 일정으로 간다', async (t) => {
  const ui = await open(t, { nearby: async () => [google('국수집', { lat: 37.041, lng: 127.041 })] });
  await showMap(ui);
  await ui.press(ui.find('map-pin').find(({ props }) => props.place.name === '장소 4'));
  assert.equal(isListOpen(ui), false);
  assert.equal(info(ui).position, '2일차 2번째');
  assert.equal(ui.find('mappage-container')[0].props['data-stop-info'], undefined);

  await pressAction(ui, '주변 맛집');
  assert.equal(info(ui), undefined);
  assert.match(ui.text, /장소 4 주변 맛집/);
  assert.equal(ui.asked.length, 1);
  assert.deepEqual([ui.asked[0].where.lng, isListOpen(ui)], [at(4).lng, false]);
  // 마지막 날의 끝 장소 주변을 찾으면 떠나기 전에 들르게 그 앞에 넣는다
  await press(ui, '국수집 2일차에 담기');
  assert.deepEqual(planOf(ui).slice(2), ['2-1 3', '2-2 국수집', '2-3 4']);

  await ui.press(ui.find('map-pin').find(({ props }) => props.place.name === '장소 4'));
  await pressAction(ui, '일정에서 보기');
  assert.equal(isListOpen(ui), true);
  assert.equal(info(ui), undefined);
  assert.equal(ui.log.scrolls.at(-1).node.props['data-stop-id'], '104');
});

test('목록에서 장소를 누르면 찾지 않고 지도에서 그 장소를, 날짜를 누르면 그날 장소를 다 보인다', async (t) => {
  const ui = await open(t);
  await ui.press(ui.find((node) => node.props['data-stop-id'] === '102')[0]);
  assert.equal(isListOpen(ui), false);
  assert.equal(info(ui).place.name, '장소 2');
  assert.equal(ui.find('recenter')[0].props.focus.place.name, '장소 2');
  assert.equal(ui.asked.length, 0);

  await showMap(ui);
  await ui.press(ui.find('day-header')[1]);
  const { place, radius } = ui.find('recenter')[0].props.focus;
  assert.equal(isListOpen(ui), false);
  assert.ok(Math.abs(place.lat - 37.035) < 1e-9 && radius > 700, JSON.stringify({ place, radius }));
});

test('정보 창에 가리는 핀은 위로 밀고, 닫으면 보던 자리로 돌아온다. 그동안 지도를 직접 옮겼으면 그대로 둔다', async (t) => {
  const low = google('아래쪽', { lat: 37.012, lng: 127.03 }); // 화면 아래쪽에 보인다
  const ui = await open(t, { nearby: async () => [low] });
  await showMap(ui);
  await press(ui, '맛집');
  ui.map.pans.length = 0;
  await press(ui, '아래쪽 정보 보기');
  assert.equal(ui.map.pans.length, 1);
  assert.ok(ui.map.pans[0][1] > 100, '아래쪽 핀이 창 위로 올라온다');
  info(ui).onClose();
  ui.refresh();
  assert.deepEqual(ui.map.pans[1], at(3));

  await press(ui, '아래쪽 정보 보기');
  ui.map.fire('dragstart');
  info(ui).onClose();
  ui.refresh();
  assert.equal(ui.map.pans.length, 3);
});

test('뒤로 가기는 정보 창, 찾은 곳 순서로 닫고 편집 화면은 그대로 둔다', async (t) => {
  const ui = await open(t);
  await showMap(ui);
  await press(ui, '맛집');
  await press(ui, '국수집 정보 보기');
  await ui.back();
  assert.equal(info(ui), undefined);
  assert.equal(ui.find('rp-found').length, 1);
  await ui.back();
  assert.equal(ui.find('rp-found').length, 0);
  assert.equal(ui.view.url(), '/map/55');
});

test('지도에서 저장하면 보던 자리에 남고, 이어서 고친 것은 방금 저장한 버전을 바탕으로 저장한다', async (t) => {
  const ui = await open(t);
  await showMap(ui);
  assert.equal(button(ui, '저장됨').props.disabled, true);
  await press(ui, '맛집');
  await press(ui, '국수집 2일차에 담기');
  await saveOnMap(ui);
  assert.equal(ui.log.put.length, 1);
  assert.equal(ui.log.put[0].body.places[1][1].placeId, '국수집');
  assert.equal(ui.log.put[0].body.editVersion, 3);
  assert.deepEqual(ui.log.navigate, []);
  assert.deepEqual(ui.log.alerts, ['일정을 저장했어요.']);
  assert.equal(button(ui, '저장됨').props.disabled, true);
  assert.equal(ui.find('rp-found').length, 1);

  await ui.press(ui.find('map-pin').find(({ props }) => props.place.name === '국수집'));
  await pressAction(ui, '일정에서 보기');
  ui.find('place-card').find(({ props }) => props.place.name === '국수집' && props.onDelete).props.onDelete('국수집');
  ui.refresh();
  await showMap(ui);
  await saveOnMap(ui);
  assert.equal(ui.log.put[1].body.editVersion, 4);
  assert.equal(ui.log.put[1].body.places[1].length, 2);
});

test('날짜를 정하지 않은 장소가 있으면 날을 고른 뒤 이어서 저장하고 지도에 남는다', async (t) => {
  const far = google('먼 식당', { lat: 38.5, lng: 128.5 });
  const ui = await open(t, { nearby: async () => [far], center: { lat: 38.5, lng: 128.5 } });
  await showMap(ui);
  await press(ui, '맛집');
  await press(ui, '먼 식당 담기');
  assert.match(cards(ui)[0], /날짜 미지정으로 담음/);
  ui.log.choose = ({ choices }) => choices[1].value;
  await saveOnMap(ui);
  assert.deepEqual(ui.log.put[0].body.places[1].map((place) => place.placeId).at(-1), '먼 식당');
  assert.deepEqual(ui.log.navigate, []);
});

test('로그인이 끊긴 채 지도에서 저장하면 로그인하는 길이 있는 목록을 연다', async (t) => {
  const ui = await open(t, { isLoggedIn: false });
  await showMap(ui);
  await press(ui, '맛집');
  await press(ui, '국수집 2일차에 담기');
  await saveOnMap(ui);
  assert.equal(isListOpen(ui), true);
  assert.match(ui.text, /새 탭에서 로그인/);
});

test('지도에서 저장하다 로그인이 끝났거나 충돌하면 다음에 누를 것이 있는 나의 일정을 연다', async (t) => {
  for (const [name, error, next] of [['로그인 만료', httpError(401, null), /새 탭에서 로그인/], ['충돌', httpError(409, { code: 'ROUTE_EDIT_CONFLICT' }), /내 내용으로 덮어쓰기/]]) {
    await t.test(name, async (inner) => {
      const ui = await open(inner, { put: () => { throw error; } });
      await ui.press(ui.find('tab-button')[0]);
      await showMap(ui);
      await press(ui, '맛집');
      await press(ui, '국수집 2일차에 담기');
      await saveOnMap(ui);
      assert.equal(isListOpen(ui), true);
      assert.match(ui.text, next);
    });
  }
});

test('목록에서 저장하면 예전처럼 상세 화면으로 간다', async (t) => {
  const ui = await open(t);
  await showMap(ui);
  await press(ui, '맛집');
  await press(ui, '국수집 2일차에 담기');
  await showMap(ui);
  await ui.press(ui.find('rp-primary')[0]);
  assert.equal(ui.log.put.length, 1);
  assert.deepEqual(ui.log.navigate, ['/mapdetail/hash-55']);
});

test('목록이 지도를 덮는 동안에는 지도를 누르거나 초점을 둘 수 없다', async (t) => {
  const ui = await open(t);
  const isHidden = () => ui.find('map-container')[0].props.inert;
  assert.equal(isHidden(), true);
  await showMap(ui);
  assert.equal(isHidden(), false);
});

test('넓은 화면에는 지도 단추가 없고 목록 옆에서 찾는다', async (t) => {
  const ui = await open(t, { phone: false });
  assert.equal(ui.find('rp-map-button').length, 0);
  assert.equal(ui.find('map-container')[0].props.inert, false);
  await ui.press(ui.find('map-pin').find(({ props }) => props.place.name === '장소 4'));
  assert.equal(isListOpen(ui), true);
  assert.equal(actionsOf(ui).some((node) => textOf(node) === '일정에서 보기'), false);
});

test('찾아 둔 채로 목록에서 다른 장소나 날짜를 보러 가면 앞에서 찾은 것은 닫힌다', async (t) => {
  const ui = await open(t);
  await showMap(ui);
  await press(ui, '맛집');
  await showMap(ui);
  await showMap(ui);
  assert.equal(ui.find('rp-found').length, 1, '목록만 다녀오면 찾은 것이 남아 있다');
  await showMap(ui);
  await ui.press(ui.find('day-header')[0]);
  assert.equal(ui.find('rp-found').length, 0);
  assert.equal(ui.map.pans.length, 0, '그날로 가는 이동에 다른 이동이 끼어들지 않는다');
});

test('장소를 검색하면 목록을 접고 지도 아래 카드로 보이며, 담을 날을 적는다', async (t) => {
  const ui = await open(t);
  await press(ui, '장소 찾기');
  ui.find('search-box')[0].props.onFound([google('동물원', { lat: 37.011, lng: 127.011 })]);
  ui.refresh();
  assert.equal(isListOpen(ui), false);
  assert.match(ui.text, /검색 결과 1 곳/);
  const { place, radius } = ui.find('recenter')[0].props.focus;
  assert.deepEqual([place.lat, place.lng, radius], [37.011, 127.011, 900], '여행 전체를 보고 있었어도 그 둘레로 다가간다');
  await press(ui, '동물원 1일차에 담기');
  assert.deepEqual(planOf(ui).slice(0, 3), ['1-1 1', '1-2 동물원', '1-3 2']);
});

test('지도에서 누른 장소도 가까운 일정 장소 뒤에 담고 정보 창에서 되돌린다', async (t) => {
  const ui = await open(t);
  await showMap(ui);
  const spot = { id: '전망대', name: '전망대', lat: 37.0111, lng: 127.0111 };
  ui.find('map-click')[0].props.onPlaceSelect(spot);
  ui.refresh();
  assert.equal(info(ui).addLabel, '1일차에 담기');
  info(ui).onAdd(spot);
  ui.refresh();
  assert.equal(info(ui).position, '1일차 2번째');
  await pressAction(ui, '담기 되돌리기');
  assert.deepEqual(planOf(ui), ['1-1 1', '1-2 2', '2-1 3', '2-2 4']);
  assert.equal(info(ui).position, null);
});

test('새 여행은 지도로 열고 손잡이를 위아래로 밀어 편집과 지도를 오간다', async (t) => {
  const ui = await open(t, { fresh: true });
  assert.equal(isListOpen(ui), false, '새 여행은 지도를 먼저 보여야 한다');
  const swipe = async (end) => {
    const grip = ui.find('rp-sheet-grip')[0].props;
    grip.onPointerDown({ pointerId: 7, clientY: 510, currentTarget: {} });
    grip.onPointerUp({ pointerId: 7, clientY: end, currentTarget: {} });
    await ui.settle();
  };
  await swipe(400);
  assert.equal(isListOpen(ui), true);
  assert.equal(ui.find('itinerary-tab').length, 1);
  await swipe(600);
  assert.equal(isListOpen(ui), false);
  assert.equal(ui.asked.length, 0);
});

test('관광지를 담으면 사진과 지도에 담은 상태가 보이고 일정을 열고 닫아도 재검색하지 않는다', async (t) => {
  const ui = await open(t);
  await showMap(ui);
  await press(ui, '관광지');
  await press(ui, '국수집 2일차에 담기');
  assert.equal(ui.find('rp-found-list')[0].props.children[0].props['data-added'], true, '담은 사진 표시');
  assert.equal(ui.find('map-pin').find(pin => pin.props.place.name === '국수집').props.picked, true);
  assert.match(textOf(ui.find('rp-basket')[0]), /국수집/);
  await press(ui, '담은 곳 편집');
  assert.equal(isListOpen(ui), true);
  await showMap(ui);
  assert.equal(ui.asked.length, 1);
  assert.equal(ui.find('rp-found').length, 1);
});

test('담은 관광지 핀이 카드에서 이미 받은 사진을 그대로 참조한다', async (t) => {
  const ui = await open(t, { fresh: true });
  await press(ui, '관광지');
  const card = ui.find('photo').find(node => node.props.place.name === '국수집');
  await ui.press(ui.find('rp-found-add')[0]);
  assert.equal(ui.find('map-pin').find(pin => pin.props.picked).props.place, card.props.place);
});

test('평점이 없는 검색 결과는 별점과 리뷰 수를 추정하지 않는다', async (t) => {
  const ui = await open(t, { fresh: true });
  ui.find('search-box')[0].props.onFound([google('산책로', at(1), 0, 0)]);
  await ui.settle();
  assert.match(cards(ui)[0], /산책로/);
  assert.doesNotMatch(cards(ui)[0], /★|\(0\)/);
});

test('손잡이를 끄는 동안에만 패널이 따라오고 취소하면 제자리로 돌아간다', async (t) => {
  const ui = await open(t, { fresh: true });
  const grip = ui.find('rp-sheet-grip')[0].props;
  const style = {};
  const event = { currentTarget: { closest: () => ({ style }) }, pointerId: 1, clientY: 460 };
  grip.onPointerDown(event);
  grip.onPointerMove?.({ ...event, clientY: 432 });
  assert.match(style.translate ?? '', /-\d+px/);
  grip.onPointerCancel(event);
  assert.equal(style.translate, '');
  assert.equal(isListOpen(ui), false);
});

test('직접 검색한 장소도 일정 편집을 열었다 닫으면 다시 볼 수 있다', async (t) => {
  const ui = await open(t, { fresh: true });
  ui.find('search-box')[0].props.onFound([google('오사카성', at(1))]);
  await ui.settle();
  assert.match(cards(ui)[0], /오사카성/);
  await showMap(ui);
  await showMap(ui);
  assert.match(cards(ui)[0], /오사카성/);
  assert.equal(ui.asked.length, 0);
});

test('담은 곳을 펼쳐 지도가 작아지면 가려진 핀을 지도 안으로 옮긴다', async (t) => {
  const ui = await open(t, { fresh: true, nearby: async () => [google('강변', { lat: 37.012, lng: 127.03 })] });
  await press(ui, '관광지');
  ui.map.getDiv = () => ({ clientWidth: 390, clientHeight: 426 });
  ui.map.pans.length = 0;
  await ui.press(ui.find('rp-found-add')[0]);
  assert.ok(ui.map.pans.some(([, y]) => y > 60), '담은 뒤 하단 지도 표시 위로 핀이 와야 한다');
  assert.equal(ui.asked.length, 1);
});

test('휴대폰 일정은 시간표로 시작하고 사진 보기로 전환해도 날짜와 방문 순서를 지킨다', async t => {
  const ui = await open(t);
  assert.equal(button(ui, '사진 보기')?.props['aria-pressed'], false);
  const days = () => ui.find('rp-day');
  await ui.press(days()[1]);
  await press(ui, '사진 보기');
  assert.equal(button(ui, '시간표 보기').props['aria-pressed'], true);
  assert.equal(days()[1].props['aria-pressed'], true);
  assert.deepEqual(planOf(ui), ['1-1 1', '1-2 2', '2-1 3', '2-2 4']);
  await press(ui, '시간표 보기');
  assert.equal(button(ui, '사진 보기').props['aria-pressed'], false);
  assert.equal(ui.asked.length, 0);
  assert.equal(ui.log.put.length, 0);
});

test('휴대폰에서는 담은 곳을 펼쳐 고른 날짜로 한 번만 옮긴다', async t => {
  const far = google('먼 식당', { lat: 38.5, lng: 128.5 });
  const ui = await open(t, { nearby: async () => [far], center: { lat: 38.5, lng: 128.5 } });
  await showMap(ui);
  await press(ui, '맛집');
  await press(ui, '먼 식당 담기');
  await press(ui, '담은 곳 편집');
  await ui.press(ui.find('rp-day')[1]);
  const toggle = () => button(ui, '담은 곳 1개');
  assert.equal(toggle()?.props['aria-expanded'], false);
  await ui.press(toggle());
  assert.equal(toggle().props['aria-expanded'], true);
  await press(ui, '먼 식당 2일차에 추가');
  assert.equal(toggle(), undefined);
  assert.deepEqual(planOf(ui), ['1-1 1', '1-2 2', '2-1 3', '2-2 4', '2-3 먼 식당']);
});

test('데스크톱은 휴대폰 편집 전환 단추가 없다', async t => {
  const ui = await open(t, { phone: false });
  assert.equal(button(ui, '사진 보기'), undefined);
});
