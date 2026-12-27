import { isOnMap, placePins } from './pinPlaces.js';

// 지도마다 핀 배치를 공유한다. 모든 값은 지도 왼쪽 위 기준 CSS 픽셀.
const layouts = new WeakMap();
const box = (x, y, w, h) => ({ left: x, top: y, right: x + w, bottom: y + h });
const overlaps = (a, b) => a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top;
const marker = p => (p.faint ? box(p.x - 8, p.y - 8, 16, 16) : box(p.x - 31, p.y - 44, 62, 48));
// 편집기에서는 위쪽에 여행 제목이 있어 핀 바깥쪽에 사진과 출처를 함께 놓는다.
const sideOf = (p, width) => p.x < width / 2 ? 'left' : 'right';
const thumbnail = (p, width) => p.editorPhoto
  ? box(p.x + (sideOf(p, width) === 'left' ? -139 : 31), p.y - 23 - p.height / 2, 108, p.height)
  : box(p.x - 64, p.y - 48 - p.height, 128, p.height + 8);
const clamp = (n, min, max) => Math.max(min, Math.min(max, n));

export function thumbSlots(points, zoom, width, height) {
  const visible = new Set();
  if (zoom < 15 && !points.some(p => p.editorPhoto)) return visible;
  const occupied = points.map(marker);
  const search = box(width / 2 - 210, 0, 420, 100);
  for (const p of points) {
    if (!p.ready || p.y > height) continue;
    const rect = thumbnail({ ...p, height: p.height || 116 }, width);
    if (p.editorPhoto ? rect.top < 60 || rect.bottom > height - 32 : zoom < 15 || overlaps(search, rect)) continue;
    if (rect.left < 6 || rect.right > width - 6 || rect.top < 6) continue;
    if (occupied.some((r, i) => points[i] !== p && overlaps(rect, r))) continue;
    visible.add(p);
    occupied.push(rect);
  }
  return visible;
}

function previewFor(p, placed, photos, width, height, previews) {
  const { w, h } = p.preview;
  const x = clamp(p.x - w / 2, 8, width - w - 8);
  const y = clamp(p.y - 23 - h / 2, 8, height - h - 30);
  const candidates = [
    ['above', x, p.y - 52 - h], ['below', x, p.y + 10],
    ['left', p.x - 48 - w, y], ['right', p.x + 48, y],
    ['right', p.x + 48, p.y - h], ['left', p.x - 48 - w, p.y - h],
    ['right', p.x + 48, p.y - 45], ['left', p.x - 48 - w, p.y - 45],
  ];
  if (p.preview.trip) {
    const scaledY = clamp(p.y - 20 - h / 2, 6, height - h - 26);
    candidates.unshift(['right', p.x + 21, scaledY], ['left', p.x - 21 - w, scaledY]);
    // 번호 사이가 좁으면 사진만 옆으로 더 옮긴다. 하단 지도 출처와 상단 확대 버튼은 비운다.
    if (p.preview.selected) {
      for (let distance = 32; distance <= 136; distance += 12) {
        candidates.push(['left', p.x - distance - w, scaledY], ['right', p.x + distance, scaledY]);
      }
    }
  }
  let best;
  for (const [side, left, top] of candidates) {
    const rect = box(left, top, w, h);
    if (p.preview.trip) {
      if (left < 5 || top < 4 || rect.right > width - 5 || rect.bottom > height - 22) continue;
      if (overlaps(rect, box(0, 0, 56, 56)) || previews.some(other => overlaps(other, rect))) continue;
      if (overlaps(rect, box(p.x - 17, p.y - 37, 34, 39))) continue;
      if (placed.some(q => q !== p && overlaps(rect, marker(q)))) continue;
      return { side, left: left - p.x, top: top - p.y, rect };
    }
    let score = 0;
    if (left < 0 || top < 0 || rect.right > width || rect.bottom > height - 20) score += 1000;
    if (overlaps(rect, box(width / 2 - 210, 0, 420, 100))) score += 10;
    for (const q of placed) {
      if (q === p) continue;
      if (overlaps(rect, marker(q))) score += 20;
      if (photos.has(q) && overlaps(rect, thumbnail(q, width))) score++;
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

/** 묶음은 첫 핀이 대신 그리고 나머지는 숨긴다. 아직 자리를 모르는 핀은 그대로 둔다. */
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
  const placed = nodes.filter((node) => isOnMap(node, width, height)).map((node) => ({ ...node.source, ...node, x: node.x + node.dx, y: node.y + node.dy + (node.places ? 23 : 0) }));
  const photos = thumbSlots(placed, zoom, width, height);
  const previews = [];
  // 선택한 장소 사진을 먼저 놓고, 빈 자리에만 주변 이름을 놓는다.
  const withPreview = placed.filter(p => p.preview);
  withPreview.sort((a, b) => Number(!!b.preview.selected) - Number(!!a.preview.selected));
  for (const p of withPreview) {
    p.peek = previewFor(p, placed, photos, width, height, previews);
    if (p.peek) previews.push(p.peek.rect);
  }
  for (const p of placed) {
    if (p.source) apply(p.source, { peek: p.peek, covered: !p.peek && photos.has(p) && previews.some(rect => overlaps(rect, thumbnail(p, width))) });
  }
  for (const { source, ...node } of nodes) {
    if (source && !isOnMap(node, width, height)) apply(source, { peek: undefined, covered: false });
  }
  const next = new Map(Array.from(photos, p => [p.source, p.editorPhoto ? sideOf(p, width) : true]));
  for (const p of points) {
    const visible = next.get(p) ?? false;
    if (p.visible !== visible) p.show(visible);
    p.visible = visible;
  }
}

function createLayout(map) {
  const points = new Set();
  let frame = null;
  let zooming = false, stopping = false;
  let settling = false; // 줌하던 자리에서 마지막 자리로 옮기는 배치인지
  let panning = false, moved = false, rested = false; // 마지막 배치 뒤에 지도를 밀었는지, 앞 프레임 뒤에도 밀었는지, 그 뒤 idle이 왔는지
  let nodes, stale = true, width, height;

  function schedule() {
    if (frame === null) frame = requestAnimationFrame(draw);
  }

  function place({ moving, keep }) {
    const known = [...points].filter((point) => point.known);
    nodes = placePins(known, { zoom: map.getZoom() ?? 0, width, height, before: nodes, moving, keep });
    move(points, nodes, settling || keep);
    known.forEach((point) => { point.from = { x: point.x, y: point.y }; });
    stale = panning = rested = false;
  }

  /** 마지막 배치 뒤로 모든 핀이 똑같이 움직였는지. 화면을 돌리거나 핀 하나만 옮겼으면 아니다. */
  function slid() {
    const by = [...points].filter(({ from }) => from).map(({ x, y, from }) => ({ x: x - from.x, y: y - from.y }));
    return by.every(({ x, y }) => Math.abs(x - by[0].x) < 1 && Math.abs(y - by[0].y) < 1);
  }

  function draw() {
    frame = null;
    if (zooming) {
      // 줌하는 동안에는 번호만 옮긴다. 사진과 이름표, 지도 크기는 멈춘 뒤에 한 번 계산한다.
      if (stale && width) place({ moving: true });
      if (!stopping) return;
      [zooming, stopping, stale, settling] = [false, false, true, true];
      schedule(); // 연속 moveCamera 호출 사이에도 idle이 올 수 있어 다음 프레임까지 줌이 멈췄는지 확인한다
      return;
    }
    const { clientWidth, clientHeight } = map.getDiv();
    const resized = width !== clientWidth || height !== clientHeight;
    const keep = panning && !stale && !resized && slid();
    if (keep && (moved || !rested)) {
      // 지도를 미는 동안에는 번호와 이름표를 지도에 붙여 둔다. 손을 떼면 겹치거나 가장자리에 걸린 것만 옮긴다.
      moved = false;
      if (rested) schedule(); // 연속 moveCamera 호출 사이에도 idle이 올 수 있다
      return;
    }
    if (stale || resized || panning) {
      [width, height] = [clientWidth, clientHeight];
      place({ keep });
    }
    settling = false;
    paint(points, nodes, map.getZoom() ?? 0, width, height);
  }

  const zoom = map.addListener('zoom_changed', () => {
    [zooming, stopping, stale, settling] = [true, false, true, false];
    schedule();
  });
  const idle = map.addListener('idle', () => {
    if (zooming) stopping = true;
    else if (panning) rested = true;
    else return;
    schedule();
  });

  return {
    points, schedule,
    reposition() { stale = true; schedule(); },
    pan() {
      if (zooming) stale = true;
      panning = moved = true;
      schedule();
    },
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
  const point = { show, position, known: false, ready: false, height: 116 };
  layout.points.add(point);
  return {
    move(x, y) {
      const moved = point.x !== x || point.y !== y;
      point.x = x;
      point.y = y;
      if (!point.known) layout.reposition();
      else if (moved) layout.pan();
      else layout.schedule();
      point.known = true;
    },
    describe({ joins, faint, day, about }) {
      Object.assign(point, { joins, faint, day, about });
      layout.reposition();
    },
    ready(value, editorPhoto = false) {
      // 편집기의 작은 사진은 최초 측정 전에도 출처 두 줄을 포함한 높이만 확보한다.
      if (editorPhoto !== point.editorPhoto) point.height = editorPhoto ? 90 : 116;
      point.editorPhoto = editorPhoto;
      point.ready = value;
      layout.schedule();
    },
    measure(height) { point.height = height; layout.schedule(); },
    preview(size) {
      const changed = !!point.preview?.trip !== !!size?.trip;
      point.preview = size;
      if (changed) layout.reposition();
      else layout.schedule();
    },
    remove() {
      layout.points.delete(point);
      if (layout.points.size) layout.reposition();
      else layout.dispose();
    },
  };
}
