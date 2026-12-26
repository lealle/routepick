import { test } from 'node:test';
import assert from 'node:assert/strict';
import { startSwipe } from '../../src/lib/daySwipe.js';

const trip = { day: 2, count: 4, width: 390 };
const from = (days = {}, x = 200) => startSwipe({ x, y: 500, at: 0 }, { ...trip, ...days });
// 손가락이 옮긴 거리와 걸린 시간
const go = (track, dx, dy = 0, at = 600) => track({ x: 200 + dx, y: 500 + dy, at });

test('왼쪽으로 밀면 다음 날, 오른쪽으로 밀면 전날이다', () => {
  assert.deepEqual(go(from(), -90), { offset: -90, to: 3, ready: true });
  assert.deepEqual(go(from(), 90), { offset: 90, to: 1, ready: true });
});

test('조금만 천천히 밀면 바꾸지 않고, 짧게 튕기면 바꾼다', () => {
  assert.equal(go(from(), -40).ready, false);
  assert.equal(go(from(), -40, 0, 150).ready, true);
  assert.equal(go(from(), -15, 0, 50).ready, false);
});

test('밀었다가 되돌아오면 바꾸지 않는다', () => {
  const track = from();
  assert.equal(go(track, -120, 0, 300).ready, true);
  assert.equal(go(track, -8, 0, 700).ready, false);
});

test('세로로 움직이기 시작한 손짓은 나중에 옆으로 가도 날짜를 바꾸지 않는다', () => {
  const track = from();
  assert.equal(go(track, 3, -30), null);
  assert.equal(go(track, -150, -30), null);
  assert.equal(go(from(), -30, -28), null, '비스듬하면 스크롤로 본다');
});

test('첫날 앞과 마지막 날 뒤로는 조금만 따라가고 바꾸지 않는다', () => {
  for (const [day, dx] of [[1, 150], [4, -150]]) {
    const { offset, ready } = go(from({ day }), dx);
    assert.equal(ready, false);
    assert.ok(Math.abs(offset) <= 50 && Math.sign(offset) === Math.sign(dx));
  }
});

test('화면 끝에서 시작한 손짓은 휴대폰의 뒤로 가기에 맡긴다', () => {
  assert.equal(from({}, 10), null);
  assert.equal(from({}, 380), null);
  assert.ok(from({}, 40));
});
