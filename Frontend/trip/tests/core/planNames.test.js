// 안의 이름: A, B, C 대신 그 안만의 장소로 부릅니다. 저장하지 않고 화면에 그릴 때마다 정합니다.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { planNames } from '../../src/lib/planNames.js';

const at = (name, stayMin = 30, more = {}) => ({ id: `${name}-${Math.random()}`, googlePlaceId: name, name, stayMin, ...more });
const maybe = (name, stayMin) => at(name, stayMin, { optional: true });
const named = (...plans) => {
  const [first, ...rest] = plans.map((places, i) => ({ plan: 'ABC'[i], places }));
  const state = { itinerary: { day1: first.places }, dayInfo: { day1: { plan: 'A', otherPlans: rest } } };
  return Object.values(planNames(state, 'day1'));
};

test('그 안에만 있는 장소 가운데 가장 오래 머무는 곳을 이름으로 쓰고, 필수 장소가 먼저다', () => {
  assert.deepEqual(named([at('식당'), at('수족관', 90), at('수문', 20)], [at('식당'), at('시파라다이스', 120)]), ['수족관', '시파라다이스']);
  assert.deepEqual(named([at('식당'), maybe('산책로', 200), at('수족관', 90)], [at('식당'), at('시장')]), ['수족관', '시장']);
});

test('모든 장소를 담은 안은 모두 들르기이고, 나머지 안끼리만 다른 점을 찾는다', () => {
  assert.deepEqual(named([at('식당'), at('수족관')], [at('식당'), at('시파라다이스')], [at('식당'), at('수족관'), at('시파라다이스')]),
    ['수족관', '시파라다이스', '모두 들르기']);
});

test('선택 장소가 없는 안은 필수만이다', () => {
  assert.deepEqual(named([at('식당')], [at('식당'), maybe('수문')], [at('식당'), maybe('수문'), maybe('서점')]), ['필수만', '수문', '모두 들르기']);
});

test('한 곳이 빠진 안은 그곳을 빼고라고 부르고, 여러 곳이면 수를 적는다', () => {
  assert.deepEqual(named([at('식당'), at('수족관')], [at('식당')]), ['모두 들르기', '수족관 빼고']);
  assert.deepEqual(named([at('식당')], [at('식당'), at('수족관', 90), at('시장')]), ['수족관 외 1곳 빼고', '모두 들르기']);
});

test('장소가 같으면 처음 가는 곳으로, 그것도 같으면 복사한 안으로 부른다', () => {
  assert.deepEqual(named([at('식당'), at('수족관')], [at('수족관'), at('식당')]), ['식당부터', '수족관부터']);
  assert.deepEqual(named([at('식당'), at('수족관')], [at('식당'), at('수족관')]), ['처음 플랜', '복사한 플랜']);
});

test('빈 안과 이름 없는 장소가 있어도 이름이 겹치지 않는다', () => {
  assert.deepEqual(named([at('식당')], [], []), ['식당', '빈 플랜', '빈 플랜 2']);
  assert.deepEqual(named([at('')], [at(' ')]).length, 2);
  const [one, two] = named([{ ...at('x'), name: '' }], [{ ...at('y'), name: undefined }]);
  assert.deepEqual([one, two], ['이름 없는 장소', '이름 없는 장소 2']);
});

test('어느 안을 보고 있든 이름은 같다', () => {
  const [a, b] = [[at('식당'), at('수족관')], [at('식당'), at('시장')]];
  const seeing = (plan, places, other) => planNames({ itinerary: { day1: places }, dayInfo: { day1: { plan, otherPlans: [other] } } }, 'day1');
  assert.deepEqual(seeing('A', a, { plan: 'B', places: b }), seeing('B', b, { plan: 'A', places: a }));
  assert.deepEqual(planNames({ itinerary: {}, dayInfo: {} }, 'day1'), { A: '빈 플랜' });
});
