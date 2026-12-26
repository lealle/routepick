import { test } from 'node:test';
import assert from 'node:assert/strict';
import { registerPin, thumbSlots } from '../../src/lib/pinLayout.js';

function scene(t, coords, clientWidth = 1140, clientHeight = 970, about = () => undefined) {
  const zoom = { now: 16 };
  const frames = new Map();
  const listeners = new Map();
  let serial = 0, paints = 0;
  const raf = globalThis.requestAnimationFrame;
  const cancel = globalThis.cancelAnimationFrame;
  globalThis.requestAnimationFrame = fn => { frames.set(++serial, fn); return serial; };
  globalThis.cancelAnimationFrame = id => frames.delete(id);
  t.after(() => {
    globalThis.requestAnimationFrame = raf;
    globalThis.cancelAnimationFrame = cancel;
  });
  const flush = () => {
    for (const [id, run] of [...frames]) if (frames.delete(id)) run();
  };
  const map = {
    getZoom: () => zoom.now,
    getDiv: () => { paints++; return { clientWidth, clientHeight }; }, // 멈춘 뒤의 배치만 지도 크기를 잰다
    addListener(name, run) {
      assert.equal(listeners.has(name), false, '지도 하나에 이벤트마다 한 번만 등록');
      listeners.set(name, run);
      return { remove: () => listeners.delete(name) };
    },
  };
  const labels = [];
  coords.forEach(([x,y]) => {
    const label = { dx: 0, dy: 0 };
    const slot = registerPin(map, () => {}, layout => Object.assign(label, layout));
    if (about(labels.length)) slot.describe(about(labels.length));
    slot.move(x,y);
    labels.push({ label, slot });
  });
  flush();
  return { labels, zoom, flush, emit: name => listeners.get(name)(), frames, listeners, paints: () => paints };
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
  const pins = [[337,435],[489,396],[660,474],[723,557],[713,624],[712,627],[802,730]];
  const { labels, flush } = scene(t, pins);
  labels[4].slot.preview({ w: 228, h: 203 });
  flush();
  const { rect } = labels[4].label.peek;
  // 밀려난 번호까지 지금 보이는 자리로 확인한다
  for (const [x,y] of [[713,624], ...pins.map(([px,py], i) => [px + labels[i].label.dx, py + labels[i].label.dy])]) {
    assert.ok(rect.left >= x + 24 || rect.right <= x - 24 || rect.top >= y || rect.bottom <= y - 40, 'preview covers pin');
  }
});

test('줌하는 동안 번호는 매 프레임 조금씩 따라오고, 사진과 이름표는 마지막 idle 뒤 한 번만 배치한다', t => {
  const { labels, flush, emit, paints, frames } = scene(t, [[400,400],[401,402]]);
  const { slot, label } = labels[1];
  const offset = label.dx;
  assert.notEqual(offset, 0);
  slot.move(500, 400); // 줌 시작 전에 예약된 배치도 줌하는 동안의 배치로 바꾼다
  for (let i = 1; i <= 60; i++) {
    const before = label.dx;
    emit('zoom_changed');
    slot.move(500 + i, 400);
    if (i === 20) slot.preview({ w: 228, h: 203 });
    if (i === 40) slot.ready(true);
    flush();
    assert.ok(Math.abs(label.dx) <= Math.abs(before) && Math.abs(label.dx - before) < 12, '한 프레임에 크게 옮기지 않는다');
    assert.equal(label.peek, undefined);
    assert.equal(paints(), 1);
  }
  assert.equal(label.dx, 0, '겹치지 않으면 줌하는 동안에 제자리로 돌아온다');
  emit('idle');
  emit('idle');
  slot.move(600, 400);
  flush();
  flush();
  assert.equal(paints(), 2);
  assert.equal(label.dx, 0);
  assert.ok(label.peek);
  emit('idle');
  assert.equal(frames.size, 0);
  slot.move(401, 402);
  flush();
  assert.equal(label.dx, offset, '줌이 아닌 좌표 변경은 다음 프레임에 반영');
});

test('멀리서 볼 때 묶은 핀은 첫 핀이 대신 그리고, 확대하면 줌하는 중에 바로 나뉜다', t => {
  const places = ['센소지', '덴보인', '스카이트리'];
  const { labels, flush, emit, zoom } = scene(t, [[400,400],[404,402],[600,400]], 1140, 970, i => ({ joins: true, day: 4, about: places[i] }));
  const [first, second, other] = labels.map(p => p.label);
  assert.equal(first.group, null);
  zoom.now = 10;
  emit('zoom_changed');
  flush();
  assert.deepEqual([first.group, first.hidden, first.x, first.y, first.dx, first.dy], [places.slice(0, 2), false, 2, 1, 0, 0], '묶음은 두 곳의 가운데에 선다');
  assert.deepEqual([second.group, second.hidden], [null, true]);
  assert.deepEqual([other.group, other.hidden], [null, false]);
  const { group } = first;
  zoom.now = 9.9;
  emit('zoom_changed');
  labels[1].slot.move(405, 402);
  flush();
  assert.equal(first.group, group, '든 장소가 같으면 다시 그리지 않는다');
  zoom.now = 15;
  emit('zoom_changed');
  labels[1].slot.move(450, 420);
  flush();
  assert.deepEqual([first.group, second.hidden], [null, false]);
});

test('자동 이동 도중 프레임 사이에 idle이 발생해도 중간 배치를 건너뛴다', t => {
  const { labels, flush, emit, paints } = scene(t, [[400,400],[550,400]]);
  for (let i = 0; i < 30; i++) {
    emit('zoom_changed');
    labels[1].slot.move(430 - i, 400);
    emit('idle');
    flush();
    assert.equal(paints(), 1);
  }
  flush();
  assert.equal(paints(), 2);
  assert.notEqual(labels[1].label.dx, 0);
});

test('줌 중 마지막 핀이 사라지면 대기 중인 배치와 지도 리스너를 모두 정리한다', t => {
  const { labels, emit, frames, listeners } = scene(t, [[400,400],[401,402]]);
  emit('zoom_changed');
  labels[0].slot.remove();
  assert.equal(listeners.size, 2);
  emit('idle');
  assert.equal(frames.size, 1);
  labels[1].slot.remove();
  assert.equal(frames.size, 0);
  assert.equal(listeners.size, 0);
});

test('휴대폰 지도에서는 선택한 사진을 우선하고 사진과 다른 장소 이름을 겹치지 않는다', t => {
  const { labels, flush } = scene(t, [[155,185],[232,185]]);
  labels[0].slot.preview({ w: 104, h: 50, trip: true });
  labels[1].slot.preview({ w: 110, h: 70, trip: true, selected: true });
  flush();
  const [a,b] = labels.map(({label})=>label.peek?.rect);
  assert.ok(b, 'selected photo should fit');
  assert.ok(!a || a.right <= b.left || b.right <= a.left || a.top >= b.bottom || b.top >= a.bottom, 'separate labels');
});

test('들어갈 수 없는 큰 사진은 지도 바깥으로 잘라서 표시하지 않는다', t => {
  const { labels, flush } = scene(t, [[80,110]]);
  labels[0].slot.preview({ w: 1300, h: 120, trip: true, selected: true });
  flush();
  assert.ok(!labels[0].label.peek, 'hide oversized label');
});

test('390px 누마즈항 지도에서 가까운 세 곳의 번호와 수족관 사진을 함께 볼 수 있다', t => {
  const { labels, flush } = scene(t, [[227,110],[280,76],[260,147],[109,223]], 390,259);
  labels.forEach(({slot}, j) => slot.preview({ w: j===1 ? 96 : 62, h: j===1 ? 108 : 22, trip:true, selected:j===1 }));
  flush();
  const rect = labels[1].label.peek?.rect;
  assert.ok(rect, 'aquarium photo visible');
  assert.ok(rect.left >= 0 && rect.right <= 390 && rect.top >= 0 && rect.bottom < 239);
  for (const [j,[x,y]] of [[227,110],[280,76],[260,147],[109,223]].entries()) {
    const {dx,dy}=labels[j].label;
    assert.ok(rect.right < x+dx-14 || rect.left > x+dx+14 || rect.top > y+dy || rect.bottom < y+dy-35);
  }
});
