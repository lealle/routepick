// 지도에서 찾은 곳을 일정의 어디에 담을지 정합니다.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { distanceText, seatFor } from '../../src/lib/seat.js';

const at = (id, lat, lng) => ({ id, name: id, lat, lng });
const itinerary = {
  day0: [at('later', 35.63, 139.79)],
  day1: [at('airport', 35.5449, 139.768), at('akihabara', 35.6984, 139.7731)],
  day2: [at('bigsight', 35.63, 139.7946), at('diver', 35.6252, 139.7755)],
  day3: [at('sensoji', 35.7148, 139.7967), at('airport-again', 35.5449, 139.768)],
};
const days = ['day1', 'day2', 'day3'];
const seat = (place, more) => { const { day, index } = seatFor(place, { itinerary, days, ...more }); return [day, index]; };

test('가장 가까운 일정 장소의 바로 뒤에 담는다', () => {
  assert.deepEqual(seat(at('ramen', 35.631, 139.795)), ['day2', 1]);
  assert.deepEqual(seat(at('cafe', 35.6255, 139.776)), ['day2', 2]);
  const { near } = seatFor(at('ramen', 35.631, 139.795), { itinerary, days });
  assert.equal(near.stop.id, 'bigsight');
  assert.ok(near.metres > 100 && near.metres < 130);
});

test('주변을 찾은 장소가 있으면 더 가까운 곳이 있어도 그 장소 뒤에 담는다', () => {
  assert.deepEqual(seat(at('cafe', 35.6255, 139.776), { base: itinerary.day2[0] }), ['day2', 1]);
});

test('두 날에 있는 곳 근처면 담을 날짜로 고른 날을 따르고, 떠나는 곳 뒤에는 담지 않는다', () => {
  const lounge = at('lounge', 35.5451, 139.7682);
  assert.deepEqual(seat(lounge), ['day1', 1]);
  assert.deepEqual(seat(lounge, { picked: 'day3' }), ['day3', 1]);
});

test('근처에 일정 장소가 없으면 고른 날의 끝, 고르지 않았으면 미지정에 담는다', () => {
  const far = at('osaka', 34.69, 135.5);
  assert.deepEqual(seat(far, { picked: 'day2' }), ['day2', 2]);
  assert.deepEqual(seat(far, { picked: 'day0' }), ['day0', 1]);
  assert.deepEqual(seatFor(far, { itinerary: {}, days: ['day1'] }), { day: 'day1', index: 0, near: null });
});

test('걸어갈 거리는 아니어도 하루의 일정만 그쪽에 있으면 그날에 담는다', () => {
  const trip = { day1: itinerary.day1, day2: [at('numazu port', 35.0838, 138.856), at('aquarium', 35.083, 138.855)], day3: itinerary.day3 };
  const paradise = at('sea paradise', 35.0247, 138.895); // 누마즈항에서 7.5km, 도쿄에서는 90km
  assert.deepEqual(seatFor(paradise, { itinerary: trip, days }).day, 'day2');
  assert.deepEqual(seatFor(paradise, { itinerary: trip, days, picked: 'day3' }).day, 'day3', '고른 날이 먼저다');
  const yokohama = at('yokohama', 35.4437, 139.638); // 1일차와 3일차의 공항에서 같은 거리
  assert.deepEqual(seatFor(yokohama, { itinerary: trip, days }).day, 'day0');
});

test('거리는 걸어갈 만하면 m로 적는다', () => {
  assert.deepEqual([3, 447, 996, 1240].map(distanceText), ['10m', '450m', '1.0km', '1.2km']);
});
