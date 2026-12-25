// 숙소에서 출발해 숙소로 돌아오는 하루의 순서. 외부 요청 없이 직선거리로 정합니다.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { orderDay } from '../../src/lib/dayOrder.js';
import { calcDistance } from '../../src/utils/calcDistance.js';

const at = (id, lng, lat = 35) => ({ id, lat, lng });
const names = (places) => places.map(({ id }) => id).join('');
const meters = (stops) => stops.slice(1).reduce((sum, stop, i) => sum + calcDistance(stops[i].lat, stops[i].lng, stop.lat, stop.lng), 0);
const [a, b, c, d] = [at('a', 139.1), at('b', 139.2), at('c', 139.3), at('d', 139.4)];

test('시작 숙소에서 가까운 곳부터, 끝 숙소에 가까운 곳으로 끝난다', () => {
  assert.equal(names(orderDay([c, a, d, b], { start: at('s', 139), end: at('e', 139.5) })), 'abcd');
  assert.equal(names(orderDay([c, a, d, b], { start: at('s', 139.5), end: at('e', 139) })), 'dcba');
});

test('첫날처럼 끝만 있거나 마지막 날처럼 시작만 있어도 그쪽을 고정한다', () => {
  assert.equal(names(orderDay([c, a, b], { end: at('e', 139) })), 'cba');
  assert.equal(names(orderDay([c, a, b], { start: at('s', 139) })), 'abc');
});

test('숙소가 없거나 이미 가장 짧으면 받은 목록을 그대로 돌려준다', () => {
  const places = [c, a, b];
  assert.equal(orderDay(places), places);
  const best = [a, b, c];
  assert.equal(orderDay(best, { start: at('s', 139) }), best);
  // 같은 숙소로 돌아오면 거꾸로 돌아도 거리가 같다. 다시 눌러도 뒤집지 않는다.
  const round = [at('x', 139, 35.1), at('y', 139.1, 35.1), at('z', 139.1)];
  const home = at('h', 139);
  assert.equal(orderDay(round, { start: home, end: home }), round);
  assert.deepEqual(orderDay([], { start: home }), []);
});

test('모든 순서를 비교한 가장 짧은 거리와 같고 원본을 바꾸지 않는다', () => {
  let seed = 7;
  const random = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
  const permutations = (list) => (list.length < 2 ? [list] : list.flatMap((item, i) => permutations(list.toSpliced(i, 1)).map((rest) => [item, ...rest])));
  for (let round = 0; round < 12; round++) {
    const places = Array.from({ length: 6 }, (_, i) => at(String(i), 139 + random(), 35 + random()));
    const [start, end] = [at('s', 139 + random(), 35 + random()), at('e', 139 + random(), 35 + random())];
    const before = [...places];
    const found = meters([start, ...orderDay(places, { start, end }), end]);
    const best = Math.min(...permutations(places).map((list) => meters([start, ...list, end])));
    assert.ok(Math.abs(found - best) < 0.02, `${found} > ${best}`);
    assert.deepEqual(places, before);
  }
});

test('한 날에 장소가 많아도 빠뜨리지 않고 바로 끝난다', () => {
  const line = Array.from({ length: 30 }, (_, i) => at(String(i), 139 + i / 100));
  const mixed = line.map((_, i) => line[(i * 7) % 30]);
  const started = Date.now();
  assert.deepEqual(orderDay(mixed, { start: at('s', 138.9), end: at('e', 139.5) }), line);
  assert.ok(Date.now() - started < 1000);
});
