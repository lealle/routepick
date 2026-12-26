// 핀 위에서 시작한 밀기와 확대는 지도가 받고, 누르기만 핀이 받습니다.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { sharePinGestures } from '../../src/lib/pinGestures.js';

function pin() {
  const listeners = {};
  const blocked = [];
  const host = { addEventListener: (type, run, capture) => { listeners[type] = { run, capture }; } };
  sharePinGestures(host, {
    preventMapHitsFrom: (element) => { assert.equal(element, host); blocked.push('누르기'); },
    preventMapHitsAndGesturesFrom: () => { blocked.push('누르기', '밀기와 확대'); },
  });
  const fire = (type, x, y, detail = 1) => {
    let stopped = false;
    listeners[type]?.run({ clientX: x, clientY: y, detail, stopPropagation: () => { stopped = true; } });
    return stopped;
  };
  return { blocked, listeners, fire };
}

test('지도로 넘기지 않는 것은 누르기뿐이다', () => {
  assert.deepEqual(pin().blocked, ['누르기']);
});

test('핀을 잡고 지도를 민 뒤 손을 떼도 핀을 누른 것으로 치지 않는다', () => {
  const { fire, listeners } = pin();
  fire('pointerdown', 100, 100);
  assert.equal(fire('click', 160, 100), true);
  assert.equal(listeners.click.capture, true, '핀의 단추보다 먼저 받아야 막을 수 있다');
});

test('제자리에서 누르거나 조금 흔들린 것은 누른 것이다', () => {
  const { fire } = pin();
  fire('pointerdown', 100, 100);
  assert.equal(fire('click', 103, 102), false);
});

test('지도를 민 뒤에도 키보드로 핀을 열 수 있다', () => {
  const { fire } = pin();
  fire('pointerdown', 100, 100);
  assert.equal(fire('click', 0, 0, 0), false);
});
