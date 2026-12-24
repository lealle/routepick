import { test } from 'node:test';
import assert from 'node:assert/strict';
import { registerPin, thumbSlots } from '../../src/lib/pinLayout.js';

function scene(t, coords) {
  let frame;
  const old = globalThis.requestAnimationFrame;
  globalThis.requestAnimationFrame = fn => { frame = fn; return 1; };
  t.after(() => { globalThis.requestAnimationFrame = old; });
  const map = { getZoom: () => 16, getDiv: () => ({ clientWidth: 1140, clientHeight: 970 }) };
  const labels = coords.map(([x,y]) => {
    const label = { dx: 0, dy: 0 };
    const slot = registerPin(map, () => {}, layout => Object.assign(label, layout));
    slot.move(x,y);
    return { label, slot };
  });
  frame();
  return { labels, flush: () => frame() };
}

test('니넨자카와 카페의 번호는 3px 거리에서도 따로 누를 수 있고 확대하면 원위치로 돌아온다', t => {
  const { labels, flush } = scene(t, [[713,624],[712,627]]);
  const [a,b] = labels.map(p => p.label);
  assert.ok(Math.abs(1+a.dx-b.dx) >= 50 || Math.abs(3+b.dy-a.dy) >= 44, 'number overlap');
  labels[1].slot.move(820,630);
  flush();
  assert.ok([a,b].every(p => p.dx === 0 && p.dy === 0));
});

test('같은 좌표 여섯 곳도 지도 안에서 각기 다른 위치에 보인다', t => {
  const { labels } = scene(t, Array(6).fill([42,60]));
  const positions = labels.map(p => p.label);
  assert.equal(new Set(positions.map(p => [p.dx,p.dy].join())).size, 6);
  assert.ok(positions.every(p => p.dx >= -10 && p.dy >= -10));
});

test('작성자 이름이 여러 줄인 사진은 아래 번호를 가리지 않도록 접는다', () => {
  const a = { x: 200, y: 300, ready: false };
  const b = { x: 195, y: 465, ready: true, height: 150 };
  assert.equal(thumbSlots([a,b], 16, 1140, 970).size, 0);
});

test('세로로 밀집한 교토 코스에서 미리보기가 마지막 방문 번호를 덮지 않는다', t => {
  const { labels, flush } = scene(t, [[337,435],[489,396],[660,474],[723,557],[713,624],[712,627],[802,730]]);
  labels[4].slot.preview({ w: 228, h: 203 });
  flush();
  const { rect } = labels[4].label.peek;
  for (const [x,y] of [[660,474],[723,557],[713,624],[648,627],[802,730]]) {
    assert.ok(rect.left >= x + 24 || rect.right <= x - 24 || rect.top >= y || rect.bottom <= y - 40, 'preview covers pin');
  }
});
