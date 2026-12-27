import { test } from 'node:test';
import assert from 'node:assert/strict';
import { openScreen } from './screenHarness.js';

async function trip(t, title = '나의 멋진 여행') {
  const place = { id: 'forest', name: '십리대숲', lat: 35.55, lng: 129.29, address: '대한민국 울산광역시 중구 태화동' };
  const ui = await openScreen('components/TripDay.jsx', {
    props: {
      today: 3, now: new Date(2026, 11, 27, 10), dayInfo: {},
      calendar: Array.from('금토일월화', (weekday, i) => ({ number: 25 + i, weekday })),
      itinerary: { day3: [place], day4: [{ ...place, id: 'bridge', name: '다리' }] },
      schedule: { title, startDate: '2026-12-25', endDate: '2026-12-29' },
      children: () => null,
    },
    nested: { MapLink: 'components/MapLink.jsx' },
  });
  t.after(ui.close);
  return ui;
}

test('지도에서는 날짜를 접고, 날짜를 고르면 그날의 장소로 전환한다', async t => {
  const ui = await trip(t);
  const picker = () => ui.find(n => n.props['aria-label'] === '여행 날짜 선택')[0];
  assert.equal(picker()?.props['aria-expanded'], false);
  assert.equal(ui.find('rt-dates')[0].props.hidden, true);
  await ui.press(picker());
  assert.equal(ui.find('rt-dates')[0].props.hidden, false);
  await ui.press(ui.find('rt-dates')[0].props.children[3]);
  assert.equal(picker().props['aria-expanded'], false);
  assert.equal(ui.find('rp-map-link')[0].props['aria-label'], '다리까지 길찾기');
});

test('저장한 기본 제목만 지역명으로 보여 주고 직접 정한 이름을 보존한다', async t => {
  const ui = await trip(t);
  assert.match(ui.text, /울산 여행/);
  assert.doesNotMatch(ui.text, /나의 멋진 여행/);
  assert.match((await trip(t, '우리의 겨울')).text, /우리의 겨울/);
});

test('한 곳인 날도 카드를 올려 일정을 열고 내려서 같은 장소로 돌아온다', async t => {
  const ui = await trip(t);
  const gesture = (dx, dy) => {
    const card = ui.find('rt-drawer')[0]?.props;
    card?.onTouchStart({ touches: [{ clientX: 150, clientY: 360 }] });
    card?.onTouchEnd({ changedTouches: [{ clientX: 150 + dx, clientY: 360 + dy }] });
    ui.refresh();
  };
  const view = () => ui.find('rt-day')[0].props['data-view'];
  gesture(100, -60);
  assert.equal(view(), 'map');
  gesture(1, -90);
  assert.equal(view(), 'list');
  assert.equal(ui.find('rt-dates')[0].props.hidden, false);
  const list = ui.find('rt-stops')[0].props.ref;
  list.current.scrollTop = 60;
  gesture(0, 80);
  assert.equal(view(), 'list');
  list.current.scrollTop = 0;
  gesture(0, 90);
  assert.equal(view(), 'map');
  assert.equal(ui.find('rp-map-link')[0].props['aria-label'], '십리대숲까지 길찾기');
});

test('지도 핀은 기본 카드와 사진을 중복하지 않고 확대했을 때만 사진을 요청한다', async t => {
  const ui = await trip(t);
  const pin = () => ui.find('map-pin')[0];
  assert.equal(pin().props.showPhotos, false);
  await ui.press(ui.find('rt-zoom')[0]);
  assert.equal(pin().props.showPhotos, true);
});

test('장소로 이동은 선택 좌표를 넘기고 다음 날짜에 이전 좌표를 남기지 않는다', async t => {
  const ui = await trip(t);
  await ui.press(ui.find('rt-locate')[0]);
  assert.equal(ui.find('recenter')[0].props.focus.place.name, '십리대숲');
  await ui.press(ui.find(n => n.props['aria-label'] === '다음 날')[0]);
  assert.equal(ui.find('recenter')[0].props.focus, null);
});
test('여행 홈의 표지와 다음 일정 스타일이 저장 일정의 제목과 메뉴에 섞이지 않는다', async t => {
  const ui = await trip(t);
  assert.equal(ui.find('rt-heading').length, 0);
  assert.equal(ui.find('rt-next').length, 0);
  const toggle = () => ui.find('rt-strip')[0].props.children.find(child => child?.type === 'button');
  await ui.press(toggle());
  assert.equal(ui.find('rt-day')[0].props['data-view'], 'list');
  await ui.press(toggle());
  assert.equal(ui.find('rt-day')[0].props['data-view'], 'map');
});
