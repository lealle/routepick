// 최적화 결과에서 쉬는 날에 들어간 곳과 하루 한도를 넘긴 날의 곳을 다른 날로 옮긴다. 서버는 휴무와 하루 한도를 모른다.
// 브라우저에서만 계산하고 외부 요청은 하지 않는다. 원본은 바꾸지 않는다. 직선거리는 어느 날이 나은지 견줄 때만 쓴다.
import { calcDistance } from '../utils/calcDistance.js';
import { hoursAt, readDay } from './courseCheck.js';
import { dropStaleTravel } from './dayInfo.js';
import { dayEnds, orderByLodging } from './lodging.js';
import { placeKey } from './needs.js';
import { hasPosition } from './placeDetails.js';

const LONG_DAY = 720; // 시각을 정하지 않은 날에 이보다 길게 채우지 않는다(분)
const TOO_FAR = 50_000; // 이보다 더 돌아가야 하면 옮기지 않는다(m)
const MAX_WORK = 12_000; // 옮겨 보며 다시 재는 장소 수의 합. 장소가 많아도 화면이 멈추지 않는다
const MAX_ORDERS = 5; // 한 번 옮길 때 순서까지 다시 정해 보는 횟수

const metersOf = (stops) => stops.filter((stop) => stop && hasPosition(stop))
  .reduce((sum, stop, i, route) => sum + (i ? calcDistance(route[i - 1].lat, route[i - 1].lng, stop.lat, stop.lng) : 0), 0);
const compare = (a, b) => a.map((value, i) => value - b[i]).find((gap) => gap !== 0) ?? 0;

/**
 * 새 문제가 생기지 않는 날로만 옮기고, 못 옮긴 문제는 그대로 둔다. { itinerary, moved: [{ id, from, to }] }를 돌려준다.
 * itinerary는 숙소에 맞춰 순서를 정한 결과이고, 옮긴 것이 없으면 받은 객체를 그대로 준다. before는 최적화하기 전의 일정이다.
 * 날짜를 고정한 locks의 장소와 ends(lib/itinerary.js의 tripEnds)의 자리는 지킨다. calendar는 날짜별 calendarDay다.
 * today는 여행 중일 때 오늘이 며칠째인지(lib/today.js의 tripDayOn)이고, 이미 지난 날로는 옮기지 않는다.
 */
export function easeConflicts({ before, itinerary, dayInfo, calendar, count, locks, ends, today }, timeBetween) {
  const days = Array.from({ length: count }, (_, i) => i + 1);
  const keyOf = (day) => `day${day}`;
  /** known은 전에 알던 이동 시간이다(readDay). */
  const read = (day, places, known) => {
    const { [keyOf(day)]: kept } = dropStaleTravel(before, { [keyOf(day)]: places }); // 앞 장소가 달라진 이동 시간은 세지 않는다
    return { ...readDay({ dayInfo, calendar, count }, day, kept, timeBetween, known), places };
  };
  const now = new Map(days.map((day) => [day, read(day, itinerary[keyOf(day)] ?? [])]));

  const isFree = ({ id }) => !locks.has(id);
  const isClosedOn = (place, day) => hoursAt(place, calendar[day - 1])?.closed === true;
  const isUnknownOn = (place, day) => !hoursAt(place, calendar[day - 1]);
  const [isArrival, isDeparture] = [(day) => day === 1 && ends.first !== null, (day) => day === count && ends.last !== null];
  const limitOf = ({ time: { leftMin, totalMin } }) => (leftMin === null ? LONG_DAY : leftMin + totalMin);
  const lengthOf = (day, places) => { const { start, end } = dayEnds(dayInfo, day, count); return metersOf([start, ...places, end]); };
  const ordered = (day, places) => orderByLodging({ [keyOf(day)]: places }, dayInfo, count, ends)[keyOf(day)];
  /** 가장 덜 돌아가는 자리에 넣는다. 도착한 곳 앞과 떠나는 곳 뒤에는 넣지 않는다. */
  const insert = (day, places, place) => {
    const from = isArrival(day) && places[0]?.id === ends.first ? 1 : 0;
    const to = places.length - (isDeparture(day) && places.at(-1)?.id === ends.last ? 1 : 0);
    return Array.from({ length: to - from + 1 }, (_, i) => places.toSpliced(from + i, 0, place))
      .map((route) => ({ route, meters: lengthOf(day, route) }))
      .reduce((a, b) => (b.meters <= a.meters ? b : a)).route;
  };

  // 쉬는 곳은 여는 날인 것을 알 때만 옮긴다
  const canGo = ({ place, from, to }) => !(to < today) && !isClosedOn(place, to) && !(isClosedOn(place, from) && isUnknownOn(place, to))
    && !now.get(to).places.some((other) => placeKey(other) === placeKey(place));

  /** moves [{ place, from, to }]대로 옮긴 날 next와 순위 rank. 나아지지 않거나 어느 날이든 휴무나 초과가 늘면 null. */
  const attempt = (moves, arrange = (_, places) => places) => {
    const changed = new Map(moves.flatMap(({ from, to }) => [from, to]).map((day) => [day, now.get(day).places]));
    for (const { place, from } of moves) changed.set(from, changed.get(from).filter(({ id }) => id !== place.id));
    for (const { place, to } of moves) changed.set(to, insert(to, changed.get(to), place));
    // 한 곳을 더 들르는 날은 이미 알던 이동이 줄지 않는다
    const known = new Map(moves.map(({ to }) => [to, now.get(to).travel]));
    const next = new Map([...changed].map(([day, places]) => [day, read(day, arrange(day, places), known.get(day))]));
    const gains = ['closed', 'over', 'late'].map((key) => [...next].reduce((sum, [day, after]) => sum + after[key] - now.get(day)[key], 0));
    const grew = (key, day) => next.get(day)[key] > now.get(day)[key];
    if (compare(gains.slice(0, 2), [0, 0]) >= 0 || [...next.keys()].some((day) => grew('closed', day) || grew('over', day))) return null;

    let detour = 0;
    for (const { to } of moves) {
      const [old, after] = [now.get(to), next.get(to)];
      const meters = lengthOf(to, after.places) - lengthOf(to, old.places);
      if (grew('late', to) || after.total > Math.max(limitOf(old), old.total) || meters > TOO_FAR) return null;
      detour += meters / Math.max(1 - after.total / limitOf(old), 0.01); // 가까워도 빠듯한 날은 뒤로 미룬다
    }
    // 비행 시각을 앱이 모르는 날은 마지막에 고르고, 여는지 아는 곳을 먼저 옮긴다
    const risky = moves.filter(({ to }) => (isArrival(to) || isDeparture(to)) && now.get(to).time.leftMin === null).length;
    const unknown = moves.filter(({ place, to }) => isUnknownOn(place, to)).length;
    return { next, rank: [...gains, risky, unknown, detour] };
  };

  let work = 0;
  const tried = new Map(); // 앞서 잰 순위. 두 날이 그대로면 다시 재지 않는다
  const bestOf = (candidates) => {
    const found = [];
    for (const moves of candidates) {
      if (!moves.every(canGo)) continue;
      const [from, to] = [now.get(moves[0].from), now.get(moves[0].to)];
      const key = moves.map((move) => `${move.place.id} ${move.to}`).join();
      let last = tried.get(key);
      if (last?.from !== from || last.to !== to) {
        work += from.places.length + to.places.length;
        if (work > MAX_WORK) break;
        last = { from, to, rank: attempt(moves)?.rank };
        tried.set(key, last);
      }
      if (last.rank) found.push({ moves, rank: last.rank });
    }
    // 숙소에서 가까운 순서로 다시 정하면 도착 시각이 달라질 수 있어, 고른 것만 순서까지 정해 다시 확인한다
    for (const { moves } of found.sort((a, b) => compare(a.rank, b.rank)).slice(0, MAX_ORDERS)) {
      const result = attempt(moves, ordered);
      if (result) return result;
    }
    return null;
  };

  for (;;) {
    const singles = days.flatMap((from) => {
      const { places, over } = now.get(from);
      return places.filter((place) => isFree(place) && (over > 0 || isClosedOn(place, from)))
        .flatMap((place) => days.filter((to) => to !== from).map((to) => ({ place, from, to })));
    });
    const best = bestOf(singles.map((move) => [move]))
      // 한 곳만 옮길 자리가 없으면 다른 날의 한 곳과 맞바꾼다
      ?? bestOf(singles.flatMap((move) => now.get(move.to).places.filter(isFree).map((place) => [move, { place, from: move.to, to: move.from }])));
    if (!best) break;
    best.next.forEach((value, day) => now.set(day, value));
  }

  const dayOf = new Map(days.flatMap((day) => (itinerary[keyOf(day)] ?? []).map(({ id }) => [id, day])));
  const moved = days.flatMap((to) => now.get(to).places.map(({ id }) => ({ id, from: dayOf.get(id), to }))).filter(({ from, to }) => from !== to);
  if (!moved.length) return { itinerary, moved };
  const result = { ...itinerary };
  for (const day of new Set(moved.flatMap(({ from, to }) => [from, to]))) {
    result[keyOf(day)] = now.get(day).places.map((place, i) => {
      const next = { ...place, day, visit_order: i + 1 };
      delete next.dist_from_prev_km; // 앞 장소가 달라졌을 수 있다
      return next;
    });
  }
  return { itinerary: result, moved };
}
