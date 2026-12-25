// 하루의 방문 순서를 브라우저에서 정한다. 직선거리만 쓰고 외부 요청은 하지 않는다.
import { calcDistance } from '../utils/calcDistance.js';

export const EXACT_LIMIT = 12; // 이보다 많으면 모든 순서를 비교하지 않고 조금씩 고쳐 줄인다
const TIE_METERS = 0.01; // 계산 오차만큼 짧은 순서로는 바꾸지 않는다

const meters = (a, b) => calcDistance(a.lat, a.lng, b.lat, b.lng);

/**
 * 방문한 곳의 집합과 마지막 장소마다 가장 짧은 값을 채워, 어떤 부분집합이든 가장 짧은 순서를 바로 찾게 한다.
 * between[i][j], first[i], last[i]는 거리나 시간이다. 돌려주는 함수는 i번째 비트가 i번째 장소인 집합을 받아 { length, order }를 준다.
 */
export function shortestPaths(between, first, last) {
  const n = first.length;
  const full = (1 << n) - 1;
  const best = new Float64Array((full + 1) * n).fill(Infinity);
  const previous = new Int8Array((full + 1) * n).fill(-1);
  first.forEach((distance, i) => { best[(1 << i) * n + i] = distance; });
  for (let visited = 1; visited <= full; visited++) {
    for (let from = 0; from < n; from++) {
      const soFar = best[visited * n + from];
      if (soFar === Infinity) continue;
      for (let to = 0; to < n; to++) {
        if (visited & (1 << to)) continue;
        const slot = (visited | (1 << to)) * n + to;
        const distance = soFar + between[from][to];
        if (distance < best[slot]) { best[slot] = distance; previous[slot] = from; }
      }
    }
  }
  return (chosen = full) => {
    let at = 0;
    for (let i = 1; i < n; i++) {
      if (best[chosen * n + i] + last[i] < best[chosen * n + at] + last[at]) at = i;
    }
    const length = best[chosen * n + at] + last[at];
    const order = [];
    for (let visited = chosen; at >= 0;) {
      order.unshift(at);
      const from = previous[visited * n + at];
      visited &= ~(1 << at);
      at = from;
    }
    return { length, order };
  };
}

/** 구간을 뒤집거나 한 곳을 옮겨 더 짧아지지 않을 때까지 고친다. */
function improved(order, length) {
  let current = order;
  let distance = length(current);
  for (let changed = true; changed;) {
    changed = false;
    for (let i = 0; i < current.length; i++) {
      for (let j = 0; j < current.length; j++) {
        if (i === j) continue;
        const next = i < j
          ? [...current.slice(0, i), ...current.slice(i, j + 1).reverse(), ...current.slice(j + 1)]
          : current;
        const moved = current.toSpliced(i, 1).toSpliced(j, 0, current[i]);
        for (const candidate of [next, moved]) {
          const found = length(candidate);
          if (found < distance - TIE_METERS) { [current, distance, changed] = [candidate, found, true]; }
        }
      }
    }
  }
  return current;
}

function nearestFirst(between, first) {
  const left = first.map((_, i) => i);
  const order = [];
  while (left.length) {
    const row = order.length ? between[order.at(-1)] : first;
    const next = left.reduce((a, b) => (row[b] < row[a] ? b : a));
    order.push(next);
    left.splice(left.indexOf(next), 1);
  }
  return order;
}

/**
 * start에서 출발해 모든 장소를 한 번씩 들르고 end로 가는 가장 짧은 순서. 원본은 바꾸지 않는다.
 * 하나만 주면 그쪽만 고정하고, 둘 다 없거나 더 짧은 순서가 없으면 places를 그대로 돌려준다.
 * 장소와 숙소에는 모두 lat, lng가 있어야 한다. 장소가 12곳을 넘으면 가장 짧은 순서가 아닐 수 있다.
 */
export function orderDay(places, { start = null, end = null } = {}) {
  if (places.length < 2 || (!start && !end)) return places;
  const between = places.map((a) => places.map((b) => meters(a, b)));
  const first = places.map((place) => (start ? meters(start, place) : 0));
  const last = places.map((place) => (end ? meters(place, end) : 0));
  const length = (order) => order.reduce((sum, at, i) => sum + (i ? between[order[i - 1]][at] : first[at]), last[order.at(-1)]);

  const given = places.map((_, i) => i);
  const candidates = places.length <= EXACT_LIMIT
    ? [shortestPaths(between, first, last)().order]
    : [improved(given, length), improved(nearestFirst(between, first), length)];
  const best = candidates.reduce((a, b) => (length(b) < length(a) ? b : a));
  return length(best) < length(given) - TIE_METERS ? best.map((i) => places[i]) : places;
}
