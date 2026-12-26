// 핀 번호를 놓을 자리. 겹치면 서로 조금씩 밀고, 멀리서 볼 때 거의 한 점인 곳은 한 묶음으로 만든다.
// 앞 프레임의 자리에서 이어서 밀기 때문에 줌하는 동안 매 프레임 계산해도 튀지 않는다. 지도 좌표는 바꾸지 않는다.
const PIN = { w: 52, h: 46, up: 23 }; // px. 번호가 차지하는 크기. up은 좌표에서 몸통 가운데까지의 높이
const TRIP_PIN = { ...PIN, w: 40 }; // 휴대폰의 하루 지도는 순서만 적은 작은 번호를 쓴다
const GROUP_HEIGHT = 42;
const NEAR = 20; // px. 이보다 가까우면 한 묶음
const GROUP_BELOW = 14; // 이 배율부터는 가까운 곳도 따로 보인다. 같은 자리의 두 곳도 끝내 나뉘어야 한다
const MAX_SHIFT = 9; // px. 한 번에 미는 거리
const MAX_PER_FRAME = 14; // px. 줌하는 동안 한 프레임에 옮기는 가장 긴 거리. 넓은 묶음이 생겨도 옆 번호가 튀지 않는다
const MOVING_STEPS = 8;
const SETTLED_STEPS = 300;
const CLOSE = .97; // 지도를 민 뒤에는 이보다 많이 겹친 번호만 다시 민다

const mean = (list) => list.reduce((sum, n) => sum + n, 0) / list.length;
const clamp = (n, min, max) => Math.max(min, Math.min(max, n));

function gather(points) {
  const parent = points.map((_, i) => i);
  const root = (i) => { while (parent[i] !== i) i = parent[i]; return i; };
  points.forEach((a, i) => points.forEach((b, j) => {
    if (j > i && Math.hypot(a.x - b.x, a.y - b.y) < NEAR) parent[root(j)] = root(i);
  }));
  const groups = new Map();
  points.forEach((point, i) => groups.set(root(i), [...(groups.get(root(i)) ?? []), point]));
  return [...groups.values()].filter((places) => places.length > 1);
}

function push(nodes, { moving, keep, width, height }) {
  const [steps, most] = moving ? [MOVING_STEPS, MAX_PER_FRAME] : [SETTLED_STEPS, Infinity];
  const homes = nodes.map(({ x, y, up }) => ({ x, y: y - up }));
  const at = homes.map(({ x, y }, i) => ({ x: x + nodes[i].dx, y: y + nodes[i].dy }));
  for (let step = 0; step < steps; step++) {
    const pull = !keep && step < steps * .7 ? .03 : 0; // 제자리로 돌아가려는 힘. 끝에는 빼서 겹침을 다 푼다
    at.forEach((p, i) => { p.x += (homes[i].x - p.x) * pull; p.y += (homes[i].y - p.y) * pull; });
    for (let i = 0; i < nodes.length; i++) {
      for (let j = i + 1; j < nodes.length; j++) {
        const w = (nodes[i].w + nodes[j].w) / 2, h = (nodes[i].h + nodes[j].h) / 2;
        let x = (at[j].x - at[i].x) / w, y = (at[j].y - at[i].y) / h;
        const gap = Math.max(Math.abs(x), Math.abs(y));
        if (gap >= (keep ? CLOSE : 1)) continue;
        if (gap < .1) { x += .1 * Math.cos(i * 2.4 + j * 1.7); y += .1 * Math.sin(i * 2.4 + j * 1.7); } // 같은 자리는 서로 다른 쪽으로
        const force = (1 / Math.max(Math.abs(x), Math.abs(y), .05) - 1) * .25;
        const mx = clamp(x * w * force, -MAX_SHIFT, MAX_SHIFT), my = clamp(y * h * force, -MAX_SHIFT, MAX_SHIFT);
        at[i].x -= mx; at[i].y -= my; at[j].x += mx; at[j].y += my;
      }
    }
    // 밀려서 지도 밖으로 나가지 않게 한다. 원래 가장자리나 밖에 있는 핀은 그대로 둔다.
    // 줌하는 동안에는 가장자리를 넘는 순간 옆 번호까지 밀리므로 멈춘 뒤에 맞춘다.
    at.forEach((p, i) => {
      if (moving || !isOnMap(nodes[i], width, height)) return;
      const { x, y } = homes[i], side = nodes[i].w / 2 + 6, half = nodes[i].h / 2;
      p.x = clamp(p.x, Math.min(x, side), Math.max(x, width - side));
      p.y = clamp(p.y, Math.min(y, half + 4), Math.max(y, height - half - 10));
    });
  }
  return nodes.map((node, i) => {
    let dx = at[i].x - homes[i].x, dy = at[i].y - homes[i].y;
    const moved = Math.hypot(dx - node.dx, dy - node.dy);
    if (moved < .01) return node;
    if (moved > most) { dx = node.dx + (dx - node.dx) * most / moved; dy = node.dy + (dy - node.dy) * most / moved; }
    return Math.hypot(dx, dy) < .5 ? { ...node, dx: 0, dy: 0 } : { ...node, dx, dy };
  });
}

export const isOnMap = ({ x, y }, width, height) => x >= 0 && x <= width && y >= 0 && y <= height + 40;

/**
 * 핀마다 놓을 자리 [{ source | places, x, y, w, h, up, dx, dy }]. places가 있으면 한 묶음이다.
 * points는 { x, y, joins, day, faint, preview }이고 joins가 참인 핀만 묶는다. faint인 핀은 밀지도 밀리지도 않는다.
 * 화면 밖의 핀도 함께 놓으므로, 지도를 밀어 들어오는 번호가 옆 번호를 밀지 않는다.
 * before는 앞 프레임의 결과이고, moving이면 줌하는 중이라 조금만 민다. keep이면 지금 자리에서 겹친 번호만 민다.
 */
export function placePins(points, { zoom, width, height, before, moving, keep }) {
  const groups = zoom < GROUP_BELOW ? gather(points.filter((p) => p.joins && !p.faint && !p.preview)) : [];
  const grouped = new Set(groups.flat());
  const last = new Map(before?.flatMap((node) => (node.places ?? [node.source]).map((point) => [point, node])));
  const from = (places) => {
    const known = places.map((point) => last.get(point)).filter(Boolean);
    return known.length ? { dx: mean(known.map(({ dx }) => dx)), dy: mean(known.map(({ dy }) => dy)) } : { dx: 0, dy: 0 };
  };
  const nodes = [
    ...groups.map((places) => ({
      places, x: mean(places.map(({ x }) => x)), y: mean(places.map(({ y }) => y)),
      w: 78 + 13 * new Set(places.map(({ day }) => day)).size, h: GROUP_HEIGHT, up: 0, ...from(places),
    })),
    ...points.filter((p) => !p.faint && !grouped.has(p)).map((source) => ({ source, x: source.x, y: source.y, ...(source.preview?.trip ? TRIP_PIN : PIN), ...from([source]) })),
  ];
  return [
    ...push(nodes, { moving: before && moving, keep, width, height }),
    ...points.filter((p) => p.faint).map((source) => ({ source, x: source.x, y: source.y, ...PIN, dx: 0, dy: 0 })),
  ];
}
