// 날짜 색이 서로 구분되는지와, 핀 종류마다 모양·글자·읽어 주는 이름이 다른지 확인합니다.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { displayPhoto, photoFor } from '../../src/lib/displayedPhotos.js';
import { DAY_COLORS, UNASSIGNED_COLOR } from '../../src/lib/routePalette.js';
import { openScreen } from './screenHarness.js';
import { searched } from './editorHarness.js';

const linear = (c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
const rgb = (hex) => [1, 3, 5].map((i) => linear(parseInt(hex.slice(i, i + 2), 16) / 255));
// 색각 이상을 흉내 내는 행렬(Machado 외 2009, 심함 1.0). 선형 RGB에 곱한다.
const VISION = {
  보통: [[1, 0, 0], [0, 1, 0], [0, 0, 1]],
  적색약: [[0.152286, 1.052583, -0.204868], [0.114503, 0.786281, 0.099216], [-0.003882, -0.048116, 1.051998]],
  녹색약: [[0.367322, 0.860646, -0.227968], [0.280085, 0.672501, 0.047413], [-0.01182, 0.04294, 0.968881]],
  청색약: [[1.255528, -0.076749, -0.178779], [-0.078411, 0.930809, 0.147602], [0.004733, 0.691367, 0.3039]],
};
function oklab(hex, matrix) {
  const seen = rgb(hex);
  const [r, g, b] = matrix.map((row) => Math.min(1, Math.max(0, row.reduce((sum, m, i) => sum + m * seen[i], 0))));
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
  const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
  return [0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s,
    1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s, 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s];
}
// OKLab 거리의 100배
function distance(a, b, matrix) {
  const other = oklab(b, matrix);
  return 100 * Math.hypot(...oklab(a, matrix).map((v, i) => v - other[i]));
}
const whiteContrast = (hex) => {
  const [r, g, b] = rgb(hex);
  return 1.05 / (0.2126 * r + 0.7152 * g + 0.0722 * b + 0.05);
};
// Google 기본 지도의 땅, 도로, 물, 공원, 큰길에 가까운 색
const MAP_GROUND = ['#F5F5F5', '#FFFFFF', '#AADAFF', '#90DAEE', '#C3ECB2', '#D3F8E2', '#FDE293', '#E8EAED'];

for (const [vision, matrix] of Object.entries(VISION)) {
  test(`날짜 색 다섯 개가 서로, 미지정 회색, 지도 배경과 구분된다: ${vision}`, () => {
    DAY_COLORS.forEach((color, i) => {
      for (const other of DAY_COLORS.slice(i + 1)) {
        assert.ok(distance(color, other, matrix) >= 12, `${color} ${other}: ${distance(color, other, matrix).toFixed(1)}`);
      }
      assert.ok(distance(color, UNASSIGNED_COLOR, matrix) >= 9, `${color} 회색: ${distance(color, UNASSIGNED_COLOR, matrix).toFixed(1)}`);
    });
    for (const color of [...DAY_COLORS, UNASSIGNED_COLOR]) for (const ground of MAP_GROUND) {
      assert.ok(distance(color, ground, matrix) >= 20, `${color} 배경 ${ground}`);
    }
  });
}

test('핀 색 위의 흰 글자는 대비가 4.5 이상이다', () => {
  for (const color of [...DAY_COLORS, UNASSIGNED_COLOR]) assert.ok(whiteContrast(color) >= 4.5, `${color} ${whiteContrast(color)}`);
});

async function pin(props) {
  const styles = {};
  const host = { style: { setProperty: (name, value) => { styles[name] = value; } } };
  const ui = await openScreen('components/PlacePin.jsx', {
    props: { place: searched(1), ...props },
    modules: { 'react-google-maps': { useMap: () => null, useMapsLibrary: () => null }, pinLayout: {}, displayedPhotos: { observePhoto: () => () => {}, photoFor: () => undefined } },
    document: { createElement: () => host },
  });
  const button = ui.find('rp-stop')[0];
  return { ui, styles, button, kind: button.props['data-kind'], label: button.props['aria-label'], text: ui.text };
}

test('날짜에 담은 핀은 일차와 순서를 적고, 다른 핀은 번호 없이 종류마다 다른 그림을 쓴다', async () => {
  const stop = await pin({ kind: 'stop', day: 2, order: 3, color: '#123456' });
  assert.deepEqual([stop.kind, stop.text, stop.styles['--pin-color']], ['stop', '2·3', '#123456']);
  assert.match(stop.label, /2일차 · 3번째, 장소 1/);

  const drawings = new Set();
  for (const [kind, name] of [['unassigned', /날짜 미지정/], ['search', /검색 결과/], ['nearby', /근처 장소/], ['lodging', /숙소/]]) {
    const other = await pin({ kind });
    assert.equal(other.kind, kind);
    assert.equal(other.text, '', `${kind}에는 번호가 없다`);
    assert.match(other.label, name);
    drawings.add(`${kind === 'unassigned' || kind === 'search' ? kind : JSON.stringify(other.ui.find('path').map((n) => n.props.d))}`);
  }
  assert.equal(drawings.size, 4);
  assert.equal((await pin({ kind: 'unassigned' })).styles['--pin-color'], UNASSIGNED_COLOR);
});

test('주변 핀은 음식점과 다른 장소를 그림과 이름으로 나눈다', async () => {
  const food = await pin({ kind: 'nearby', place: { ...searched(1), type: 'restaurant' } });
  const sight = await pin({ kind: 'nearby', place: { ...searched(1), type: 'tourist_attraction' } });
  assert.match(food.label, /주변 맛집/);
  assert.match(sight.label, /관광명소/);
  assert.notDeepEqual(food.ui.find('path').map((n) => n.props.d), sight.ui.find('path').map((n) => n.props.d));
});

test('필수와 선택은 값이 있을 때만 다른 모양과 이름으로 표시한다', async () => {
  const [must, maybe, none] = [await pin({ kind: 'stop', day: 1, order: 1, optional: false }),
    await pin({ kind: 'stop', day: 1, order: 1, optional: true }), await pin({ kind: 'stop', day: 1, order: 1 })];
  const mark = ({ ui }) => ui.find('rp-need').map((n) => n.props['data-need']);
  assert.deepEqual([mark(must), mark(maybe), mark(none)], [['must'], ['optional'], []]);
  assert.match(must.label, /필수/);
  assert.match(maybe.label, /선택/);
  assert.doesNotMatch(none.label, /필수|선택/);
});

test('고르지 않은 날의 핀은 번호 없는 점이지만 이름과 순서를 읽어 준다', async () => {
  const dot = await pin({ kind: 'stop', day: 3, order: 2, optional: false, faint: true, color: '#123456' });
  assert.equal(dot.text, '');
  assert.equal(dot.button.props['data-faint'], true);
  assert.equal(dot.ui.find('rp-need').length, 0);
  assert.match(dot.label, /3일차 · 2번째/);
  assert.equal(dot.styles['--pin-color'], '#123456');
  assert.equal((await pin({ kind: 'stop', day: 3, order: 2 })).button.props['data-faint'], undefined);
});

test('묶음 단추는 든 날과 장소 수를 보이고 숙소는 장소로 세지 않는다', async () => {
  const cluster = async (members) => {
    const ui = await openScreen('components/PinCluster.jsx', { props: { members, onClick() {} } });
    return [ui.text.replace(/\s/g, ''), ui.find('rp-pin-cluster')[0].props['aria-label'], ui.find('svg').length];
  };
  const stop = (day) => ({ kind: 'stop', day, color: '#123456' });
  assert.deepEqual(await cluster([stop(4), stop(1), stop(3), stop(1), { kind: 'lodging' }]), ['1·3·4일차4곳', '1, 3, 4일차 장소 4곳 숙소 포함, 누르면 확대', 1]);
  assert.deepEqual(await cluster([stop(2), stop(2)]), ['2일차2곳', '2일차 장소 2곳, 누르면 확대', 0]);
  assert.deepEqual(await cluster([{ kind: 'unassigned' }, { kind: 'unassigned' }]), ['장소2곳', '장소 2곳, 누르면 확대', 0]);
  assert.deepEqual(await cluster([{ kind: 'lodging' }, { kind: 'lodging' }]), ['숙소2곳', '숙소 2곳, 누르면 확대', 1]);
});

test('같은 장소를 두 목록이 그리다 하나가 닫히면 핀은 남은 목록의 사진을 쓴다', () => {
  const place = searched(1);
  const entry = () => ({ image: { complete: true, naturalWidth: 100, removeEventListener() {} } });
  const [list, plan] = [entry(), entry()];
  const closeList = displayPhoto(place, list);
  const closePlan = displayPhoto(place, plan);
  assert.equal(photoFor(place), plan);
  closePlan();
  assert.equal(photoFor(place), list);
  const reopen = displayPhoto(place, plan);
  closeList();
  assert.equal(photoFor(place), plan, '먼저 연 목록이 닫혀도 보이는 사진은 그대로다');
  reopen();
  assert.equal(photoFor(place), undefined, '둘 다 닫히면 남지 않는다');
});
