// 지도마다 핀 배치를 공유한다. 모든 값은 지도 왼쪽 위 기준 CSS 픽셀.
const layouts = new WeakMap();
const box = (x, y, w, h) => ({ left: x, top: y, right: x + w, bottom: y + h });
const overlaps = (a, b) => a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top;
const marker = p => box(p.x - 31, p.y - 44, 62, 48);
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

// 이미 놓인 번호를 피하면서 가까운 빈 자리부터 찾는다. 지도 좌표나 경로는 바꾸지 않는다.
function spread(points, width, height) {
  const placed = [];
  for (const point of points) {
    const { x, y } = point;
    if (x < 0 || x > width || y < 0 || y > height + 40) continue;
    const spot = { x, y };
    const gap = point.preview?.trip ? 40 : 62;
    const free = (a, b) => !placed.some(p => Math.abs(p.x - a) < gap && Math.abs(p.y - b) < 48);
    if (!free(x, y)) {
      const side = x < width / 2 ? 1 : -1;
      search: for (let ring = 1; ring <= 5; ring++) {
        for (let row = 0; row <= ring; row++) {
          const col = ring - row;
          for (const dx of col ? [side * col * (gap + 2), -side * col * (gap + 2)] : [0]) {
            for (const dy of row ? [-row * 50, row * 50] : [0]) {
              const a = x + dx, b = y + dy;
              if (a < 32 || a > width - 32 || b < 50 || b > height - 10 || !free(a, b)) continue;
              spot.x = a;
              spot.y = b;
              break search;
            }
          }
        }
      }
    }
    placed.push({ ...spot, source: point, dx: spot.x - x, dy: spot.y - y });
  }
  return placed;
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
      if (photos.has(q) && overlaps(rect, thumbnail(q))) score++;
    }
    if (!best || score < best.score) best = { side, left: left - p.x, top: top - p.y, rect, score };
  }
  return best;
}

function paint(map, points, slots, width, height) {
  // 사진과 미리보기 크기만 바뀌면 기존 핀 위치를 그대로 쓴다.
  const placed = slots.map(slot => ({ ...slot.source, ...slot }));
  const photos = thumbSlots(placed, map.getZoom() ?? 0, width, height);
  const previews = [];
  // 선택한 장소 사진을 먼저 놓고, 빈 자리에만 주변 이름을 놓는다.
  const withPreview = placed.filter(p => p.preview);
  withPreview.sort((a, b) => Number(!!b.preview.selected) - Number(!!a.preview.selected));
  for (const p of withPreview) {
    p.peek = previewFor(p, placed, photos, width, height, previews);
    if (p.peek) previews.push(p.peek.rect);
  }
  for (const p of placed) {
    const covered = !p.peek && photos.has(p) && previews.some(rect => overlaps(rect, thumbnail(p)));
    // 평행 이동 중에는 보통 핀 사이 간격이 같다. 불필요한 DOM 쓰기를 피한다.
    const prev = p.source.last;
    if (prev?.dx !== p.dx || prev.dy !== p.dy || prev.covered !== covered ||
        prev.peek?.left !== p.peek?.left || prev.peek?.top !== p.peek?.top || prev.peek?.side !== p.peek?.side) {
      p.source.last = { dx: p.dx, dy: p.dy, peek: p.peek, covered };
      p.position(p.source.last);
    }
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
  let zooming = false;
  let slots, width, height;

  function schedule() {
    if (zooming || frame !== null) return;
    frame = requestAnimationFrame(() => {
      frame = null;
      const div = map.getDiv();
      if (!slots || width !== div.clientWidth || height !== div.clientHeight) {
        width = div.clientWidth;
        height = div.clientHeight;
        slots = spread(points, width, height);
      }
      paint(map, points, slots, width, height);
    });
  }

  function cancelFrame() {
    if (frame !== null) cancelAnimationFrame(frame);
    frame = null;
  }

  // 줌 중에도 각 OverlayView는 실제 좌표를 따라간다. 아이콘과 연결선의 상대 위치만 고정한다.
  const zoom = map.addListener('zoom_changed', () => {
    zooming = true;
    slots = null;
    cancelFrame();
  });
  const idle = map.addListener('idle', () => {
    if (!zooming || frame !== null) return;
    // 연속 moveCamera 호출 사이에도 idle이 올 수 있어 다음 프레임까지 줌이 멈췄는지 확인한다.
    frame = requestAnimationFrame(() => {
      frame = null;
      zooming = false;
      schedule();
    });
  });

  return {
    points, schedule,
    reposition() { slots = null; schedule(); },
    dispose() {
      cancelFrame();
      zoom.remove();
      idle.remove();
      layouts.delete(map);
    },
  };
}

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
    ready(value) { point.ready = value; layout.schedule(); },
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
