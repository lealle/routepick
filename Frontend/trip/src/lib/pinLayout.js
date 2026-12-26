import { placePins } from './pinPlaces.js';

// 지도마다 핀 배치를 공유한다. 모든 값은 지도 왼쪽 위 기준 CSS 픽셀.
const layouts = new WeakMap();
const box = (x, y, w, h) => ({ left: x, top: y, right: x + w, bottom: y + h });
const overlaps = (a, b) => a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top;
const marker = p => (p.faint ? box(p.x - 8, p.y - 8, 16, 16) : box(p.x - 31, p.y - 44, 62, 48));
const thumbnail = p => box(p.x - 64, p.y - 48 - p.height, 128, p.height + 8);
const clamp = (n, min, max) => Math.max(min, Math.min(max, n));

export function thumbSlots(points, zoom, width, height) {
  const visible = new Set();
  if (zoom < 15) return visible;
  const occupied = points.map(marker);
  occupied.push(box(width / 2 - 210, 0, 420, 100)); // 상단 검색창
  for (const p of points) {
    if (!p.ready || p.y > height) continue;
    const rect = thumbnail({ ...p, height: p.height || 116 });
    if (rect.left < 6 || rect.right > width - 6 || rect.top < 6) continue;
    if (occupied.some((r, i) => points[i] !== p && overlaps(rect, r))) continue;
    visible.add(p);
    occupied.push(rect);
  }
  return visible;
}

function previewFor(p, placed, photos, width, height) {
  const { w, h } = p.preview;
  const x = clamp(p.x - w / 2, 8, width - w - 8);
  const y = clamp(p.y - 23 - h / 2, 8, height - h - 30);
  const candidates = [
    ['above', x, p.y - 52 - h], ['below', x, p.y + 10],
    ['left', p.x - 48 - w, y], ['right', p.x + 48, y],
    ['right', p.x + 48, p.y - h], ['left', p.x - 48 - w, p.y - h],
    ['right', p.x + 48, p.y - 45], ['left', p.x - 48 - w, p.y - 45],
  ];
  let best;
  for (const [side, left, top] of candidates) {
    const rect = box(left, top, w, h);
    let score = 0;
    if (left < 0 || top < 0 || rect.right > width || rect.bottom > height - 20) score += 1000;
    if (overlaps(rect, box(width / 2 - 210, 0, 420, 100))) score += 10;
    for (const q of placed) {
      if (q === p) continue;
      if (overlaps(rect, marker(q))) score += 20;
      if (photos.has(q) && overlaps(rect, thumbnail(q))) score++;
    }
    if (!best || score < best.score) best = { side, left: left - p.x, top: top - p.y, rect, score };
  }
  return best;
}

// 달라진 핀만 다시 그린다. 평행 이동 중에는 보통 핀 사이 간격이 같아 DOM을 쓰지 않는다.
function apply(point, change) {
  const last = point.last;
  const next = { ...last, ...change };
  if (last && last.x === next.x && last.y === next.y && last.dx === next.dx && last.dy === next.dy && last.group === next.group && last.hidden === next.hidden && last.covered === next.covered &&
      last.peek?.left === next.peek?.left && last.peek?.top === next.peek?.top && last.peek?.side === next.peek?.side) return;
  point.last = next;
  point.position(next);
}

const HOME = { x: 0, y: 0, dx: 0, dy: 0, group: null };
const sameMembers = (a, b) => a?.length === b.length && a.every((about, i) => about === b[i]);

/** 묶음은 첫 핀이 대신 그리고 나머지는 숨긴다. 화면 밖이라 놓지 않은 핀은 제자리에 둔다. */
function move(points, nodes, ease) {
  const left = new Set(points);
  for (const node of nodes) {
    const [first, ...others] = node.places ?? [node.source];
    let group = null;
    if (node.places) {
      group = node.places.map((point) => point.about);
      if (sameMembers(first.last?.group, group)) group = first.last.group;
    }
    apply(first, { x: node.x - first.x, y: node.y - first.y, dx: node.dx, dy: node.dy, group, hidden: false, ease });
    left.delete(first);
    for (const point of others) {
      apply(point, { ...HOME, hidden: true, ease });
      left.delete(point);
    }
  }
  left.forEach((point) => apply(point, { ...HOME, hidden: false, ease }));
}

/** 핀 자리가 정해진 뒤 사진과 이름표를 놓는다. */
function paint(points, nodes, zoom, width, height) {
  const placed = nodes.map((node) => ({ ...node.source, ...node, x: node.x + node.dx, y: node.y + node.dy + (node.places ? 23 : 0) }));
  const photos = thumbSlots(placed, zoom, width, height);
  const previews = [];
  for (const p of placed) {
    if (p.preview) {
      p.peek = previewFor(p, placed, photos, width, height);
      previews.push(p.peek.rect);
    }
  }
  for (const p of placed) {
    if (p.source) apply(p.source, { peek: p.peek, covered: !p.peek && photos.has(p) && previews.some(rect => overlaps(rect, thumbnail(p))) });
  }
  const next = new Set(Array.from(photos, p => p.source));
  for (const p of points) {
    const visible = next.has(p);
    if (p.visible !== visible) p.show(visible);
    p.visible = visible;
  }
}

function createLayout(map) {
  const points = new Set();
  let frame = null;
  let zooming = false, stopping = false;
  let settling = false; // 줌하던 자리에서 마지막 자리로 옮기는 배치인지
  let nodes, stale = true, width, height;

  function schedule() {
    if (frame === null) frame = requestAnimationFrame(draw);
  }

  function place(moving) {
    nodes = placePins([...points], { zoom: map.getZoom() ?? 0, width, height, before: nodes, moving });
    move(points, nodes, settling);
    stale = false;
  }

  function draw() {
    frame = null;
    if (zooming) {
      // 줌하는 동안에는 번호만 옮긴다. 사진과 이름표, 지도 크기는 멈춘 뒤에 한 번 계산한다.
      if (stale && width) place(true);
      if (!stopping) return;
      [zooming, stopping, stale, settling] = [false, false, true, true];
      schedule(); // 연속 moveCamera 호출 사이에도 idle이 올 수 있어 다음 프레임까지 줌이 멈췄는지 확인한다
      return;
    }
    const { clientWidth, clientHeight } = map.getDiv();
    if (stale || width !== clientWidth || height !== clientHeight) {
      [width, height] = [clientWidth, clientHeight];
      place(false);
    }
    settling = false;
    paint(points, nodes, map.getZoom() ?? 0, width, height);
  }

  const zoom = map.addListener('zoom_changed', () => {
    [zooming, stopping, stale, settling] = [true, false, true, false];
    schedule();
  });
  const idle = map.addListener('idle', () => {
    if (!zooming) return;
    stopping = true;
    schedule();
  });

  return {
    points, schedule,
    reposition() { stale = true; schedule(); },
    dispose() {
      if (frame !== null) cancelAnimationFrame(frame);
      frame = null;
      zoom.remove();
      idle.remove();
      layouts.delete(map);
    },
  };
}

/**
 * 핀 하나를 지도의 배치에 넣는다. position은 { x, y, dx, dy, group, hidden, ease, peek, covered }를 받는다.
 * x, y는 이 핀의 좌표에서 본 제자리(묶음이면 든 장소의 가운데)이고 dx, dy는 거기서 밀린 거리다.
 * group이 있으면 이 핀이 묶음을 대신 그리고, 값은 describe로 알린 about의 목록이다. hidden이면 다른 핀이 그린 묶음에 들어 있다.
 */
export function registerPin(map, show, position) {
  if (!layouts.has(map)) layouts.set(map, createLayout(map));
  const layout = layouts.get(map);
  const point = { show, position, x: -1, y: -1, ready: false, height: 116 };
  layout.points.add(point);
  return {
    move(x, y) {
      const moved = point.x !== x || point.y !== y;
      point.x = x;
      point.y = y;
      if (moved) layout.reposition();
      else layout.schedule();
    },
    describe({ joins, faint, day, about }) {
      Object.assign(point, { joins, faint, day, about });
      layout.reposition();
    },
    ready(value) { point.ready = value; layout.schedule(); },
    measure(height) { point.height = height; layout.schedule(); },
    preview(size) { point.preview = size; layout.schedule(); },
    remove() {
      layout.points.delete(point);
      if (layout.points.size) layout.reposition();
      else layout.dispose();
    },
  };
}
