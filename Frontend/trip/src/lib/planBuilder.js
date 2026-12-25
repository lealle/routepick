// 그날의 필수·선택 장소와 시각으로 안을 만든다. 브라우저에서만 계산하고 외부 요청은 하지 않는다. 원본은 바꾸지 않는다.
// state는 { itinerary, dayInfo, locks }(lib/dayPlans.js), count는 여행 일수, timeBetween은 이미 받은 이동 시간(lib/routeTimes.js)이다.
import { calcDistance } from '../utils/calcDistance.js';
import { emptyDayInfo } from './dayInfo.js';
import { EXACT_LIMIT, shortestPaths } from './dayOrder.js';
import { choose } from './dayPlans.js';
import { dayTime, legOf, stayOf } from './dayTime.js';
import { distinctIds, tripEnds } from './itinerary.js';
import { dayEnds } from './lodging.js';
import { placeKey } from './needs.js';
import { hasPosition } from './placeDetails.js';
import { planNames } from './planNames.js';

const PER_METER = 1e-9; // 분이 같으면 가까운 순서를 고른다. 하루를 모두 더해도 1분이 되지 않는다
const SAME = 1e-7;
const NEVER = 1e6; // 자리를 지킬 장소 말고 다른 곳에서 시작하거나 끝나는 순서에 더하는 분

const infoOf = (dayInfo, day) => ({ ...emptyDayInfo(), ...dayInfo?.[day] });
const numberOf = (day) => Number(day.slice(3));
const endsOf = ({ dayInfo }, day, count) => dayEnds(dayInfo, numberOf(day), count);
const legKey = (from, to) => `${placeKey(from)}>${placeKey(to)}`;
const orderKey = (places) => places.map(placeKey).join('>');
const metersOf = (from, to) => calcDistance(from.lat, from.lng, to.lat, to.lng);

/** 직선거리로 어림한 분. 걷는 길과 일본 전철 구간의 실제 시간에 맞춘 값이다. */
function guess(from, to, mode) {
  const meters = metersOf(from, to);
  if (mode === 'WALK') return Math.round(meters / 60);
  const km = meters / 1000;
  return Math.round(12 + 2.2 * Math.min(km, 20) + 0.4 * Math.max(km - 20, 0));
}

/** 그날의 모든 안. 고른 안이 먼저다. */
function plansOn({ itinerary, dayInfo, locks }, day) {
  const info = infoOf(dayInfo, day);
  const places = itinerary[day] ?? [];
  return [{ plan: info.plan, places, locks: places.map(({ id }) => locks?.get(id)) }, ...info.otherPlans];
}

/** 그날의 안과 남겨 둔 목록에 있는 서로 다른 장소 [{ place, lock }]. 다른 날로 옮긴 장소는 고른 안에 있을 때만 넣는다. */
function poolOf(state, day) {
  const { [day]: chosen = [], ...rest } = state.itinerary;
  const here = new Set(chosen.map(placeKey));
  const elsewhere = new Set(Object.values(rest).flat().map(placeKey));
  const found = new Map();
  const add = (place, lock) => {
    const key = placeKey(place);
    if (!found.has(key) && (here.has(key) || !elsewhere.has(key))) found.set(key, { place, lock });
  };
  plansOn(state, day).forEach(({ places, locks }) => places.forEach((place, i) => add(place, locks?.[i])));
  infoOf(state.dayInfo, day).spare.forEach((place) => add(place));
  return [...found.values()];
}

/** 안의 구간마다 이동 값을 새로 정한다. 그날 첫 장소는 숙소에서 오고, 마지막 장소는 숙소로 간다. */
const mapLegs = (places, { start, end }, change) => places.map((place, i) => {
  const from = i ? places[i - 1] : start;
  const last = i === places.length - 1;
  return { ...place, travel: change(place.travel, from, place), returnTravel: last ? change(place.returnTravel, place, end) : null };
});

/** 구간마다 known의 값을 넣는다. 안마다 따로 고칠 수 있게 값은 새로 만든다. */
const connect = (places, ends, known) => mapLegs(places, ends, (_, from, to) => {
  const travel = from && to && known.get(legKey(from, to));
  return travel ? { ...travel } : null;
}).map((place, i) => {
  const moved = { ...place, visit_order: i + 1 };
  delete moved.dist_from_prev_km; // 앞 장소가 달라졌을 수 있다
  return moved;
});

const isTimed = (travel) => Number.isFinite(travel?.min);
const fills = (travel, known) => isTimed(known) && !isTimed(travel) && (!travel || travel.mode === known.mode);

/** 그날의 안에 적힌 이동 값을 구간마다 모은다. 고른 안의 값이 먼저다. */
function knownTravels(state, day, ends) {
  const known = new Map();
  const add = (travel, from, to) => {
    if (!travel || !from || !to) return;
    const key = legKey(from, to);
    if (!known.has(key) || fills(known.get(key), travel)) known.set(key, travel);
  };
  plansOn(state, day).forEach(({ places }) => mapLegs(places, ends, add));
  return known;
}

/** 두 곳 사이의 { min, isKnown }을 구하는 함수. 모르는 구간은 거꾸로 가는 시간이나 직선거리로 어림한다. */
function minutesIn(state, day, count, timeBetween) {
  const known = knownTravels(state, day, endsOf(state, day, count));
  const leg = (from, to) => legOf(from, to, known.get(legKey(from, to)), timeBetween);
  return (from, to) => {
    const there = leg(from, to);
    if (there.min !== null) return { min: there.min, isKnown: true };
    const back = leg(to, from);
    // 적은 시간이 어림보다 길 때 거꾸로 돌아 그 구간을 피하는 순서가 나오지 않게 한다.
    const isSameWay = !known.has(legKey(from, to)) || back.mode === there.mode;
    return { min: back.min !== null && isSameWay ? back.min : guess(from, to, there.mode), isKnown: false };
  };
}

/**
 * places를 차례로 들르는 시간. lib/dayTime.js의 합계에 모르는 구간을 어림해 더한다.
 * { travelMin, totalMin, leftMin, guessed, parts }. guessed는 어림한 구간 수다. 위치를 모르는 장소가 있으면 null.
 * parts는 이동(move)과 머무는 시간(stay)을 들르는 순서로 늘어놓은 [{ kind, min }]이다.
 */
export function planTime(state, day, places, count, timeBetween) {
  const { startTime, endTime } = infoOf(state.dayInfo, day);
  const time = dayTime({ places, ...endsOf(state, day, count), startTime, endTime }, timeBetween);
  const unknown = [...time.stops.map(({ leg }) => leg), time.back].filter((leg) => leg?.min === null);
  if (unknown.some(({ from, to }) => !hasPosition(from) || !hasPosition(to))) return null;
  const minutes = minutesIn(state, day, count, timeBetween);
  const move = (leg) => (leg ? [{ kind: 'move', min: leg.min ?? minutes(leg.from, leg.to).min }] : []);
  const parts = [...time.stops.flatMap(({ leg, stayMin }) => [...move(leg), { kind: 'stay', min: stayMin }]), ...move(time.back)];
  const totalMin = parts.reduce((sum, { min }) => sum + min, 0);
  const added = totalMin - time.totalMin;
  return { travelMin: time.travelMin + added, totalMin, leftMin: time.leftMin === null ? null : time.leftMin - added, guessed: unknown.length, parts };
}

function problemOf(day, pool, { start, end }, { startTime, endTime }) {
  if (!pool.length) return `${numberOf(day)}일차에 담은 장소가 없어요.`;
  if (!startTime || !endTime) return `${numberOf(day)}일차의 시작 시각과 돌아갈 시각을 먼저 넣어주세요. 그 시간에 맞춰 플랜을 만들어요.`;
  if (pool.length > EXACT_LIMIT) {
    return `플랜은 하루 ${EXACT_LIMIT}곳까지 만들 수 있어요. ${numberOf(day)}일차에는 다른 플랜까지 합쳐 ${pool.length}곳이 있어요. 몇 곳을 빼거나 다른 날로 옮겨주세요.`;
  }
  const unknown = [...pool.map(({ place }) => place), start, end].filter((place) => place && !hasPosition(place)).length;
  return unknown ? `위치를 알 수 없는 장소가 ${unknown}곳 있어 플랜을 만들 수 없어요. 그 장소를 빼거나 일정을 다시 열어주세요.` : null;
}

/** 필수만 / 시간에 들면서 선택이 가장 많은 조합 / 모두. 같은 조합은 하나만 남기고, 빈 안은 만들지 않는다. */
function chooseSets(pool, window, pathOf) {
  const bits = pool.map((_, i) => 1 << i);
  const full = bits.reduce((sum, bit) => sum | bit, 0);
  const must = bits.filter((_, i) => pool[i].place.optional !== true).reduce((sum, bit) => sum | bit, 0);
  const stays = pool.map(({ place }) => stayOf(place));
  let best = null;
  for (let set = 1; set <= full; set++) {
    if ((set & must) !== must || set === must) continue;
    const size = bits.filter((bit) => set & bit).length;
    if (best && size < best.size) continue;
    const { length } = pathOf(set);
    const stay = stays.reduce((sum, min, i) => sum + (set & bits[i] ? min : 0), 0);
    if (Math.round(length) + stay > window) continue;
    if (!best || size > best.size || length < best.length) best = { set, size, length };
  }
  return [...new Set([must, best?.set, full])].filter(Boolean);
}

/**
 * 그날의 안을 새로 만들어 첫 안을 고른다. { state, plans, question } 또는 만들 수 없으면 { problem }.
 * plans는 만든 안의 수, question은 손으로 고친 안이 없어질 때 물을 말이고 없으면 null이다.
 */
export function buildPlans(state, day, count, timeBetween) {
  const info = infoOf(state.dayInfo, day);
  const ends = endsOf(state, day, count);
  // 어느 안을 보고 있든 같은 결과가 나오게 순서를 맞춘다.
  const pool = poolOf(state, day).sort((a, b) => (placeKey(a.place) < placeKey(b.place) ? -1 : 1));
  const problem = problemOf(day, pool, ends, info);
  if (problem) return { problem };

  const minutes = minutesIn(state, day, count, timeBetween);
  const cost = (from, to) => (from && to ? minutes(from, to).min + metersOf(from, to) * PER_METER : 0);
  const places = pool.map(({ place }) => place);
  const between = places.map((from) => places.map((to) => cost(from, to)));
  // 고정한 첫날의 첫 장소와 마지막 날의 끝 장소는 자리를 지킨다. 뺄 수 있는 선택 장소는 지키지 않는다.
  const kept = tripEnds(state.itinerary, count, state.locks);
  const awayFrom = (isEndDay, id) => (isEndDay && places.some((place) => place.id === id && place.optional !== true)
    ? (place) => (place.id === id ? 0 : NEVER) : () => 0);
  const [notFirst, notLast] = [awayFrom(numberOf(day) === 1, kept.first), awayFrom(numberOf(day) === count, kept.last)];
  const first = places.map((place) => cost(ends.start, place) + notFirst(place));
  const last = places.map((place) => cost(place, ends.end) + notLast(place));
  const pathOf = shortestPaths(between, first, last);
  const window = dayTime({ places: [], startTime: info.startTime, endTime: info.endTime }).leftMin;

  const old = plansOn(state, day).filter((plan) => plan.places.length).sort((a, b) => (a.plan < b.plan ? -1 : 1));
  const indexOf = new Map(places.map((place, i) => [placeKey(place), i]));
  const orderOf = (set) => {
    const { length, order } = pathOf(set);
    // 걸리는 시간이 같으면 지금 안의 순서를 지킨다. 같은 숙소로 돌아오는 날은 거꾸로 돌아도 시간이 같다.
    const unchanged = old.map((plan) => plan.places.map((place) => indexOf.get(placeKey(place))).filter((i) => set & (1 << i)))
      .find((now) => now.length === order.length
        && now.reduce((sum, at, i) => sum + (i ? between[now[i - 1]][at] : first[at]), last[now.at(-1)]) < length + SAME);
    return unchanged ?? order;
  };

  const known = knownTravels(state, day, ends);
  const made = chooseSets(pool, window, pathOf).map(orderOf).map((order, i) => ({
    plan: 'ABC'[i],
    places: connect(order.map((at) => places[at]), ends, known),
    locks: order.map((at) => pool[at].lock),
  }));
  const built = made.map((plan) => orderKey(plan.places));
  const lost = old.filter((plan) => { const key = orderKey(plan.places); return !built.includes(key) && !info.built?.includes(key); });
  const next = choose(state, day, made[0], made.slice(1));
  const titles = planNames(state, day);
  const changing = info.otherPlans.length ? lost.map(({ plan }) => `‘${titles[plan]}’`).join(', ') : `${numberOf(day)}일차`;
  return {
    // built는 저장하지 않는다. 이 화면에서 만든 뒤 고쳤는지 볼 때만 쓴다.
    state: { ...next, dayInfo: { ...next.dayInfo, [day]: { ...next.dayInfo[day], spare: [], built } } },
    plans: made.length,
    question: lost.length ? `지금 ${changing}의 장소와 순서가 새로 짠 플랜으로 바뀌어요. 계속할까요?` : null,
  };
}

/** 고른 안에 적은 구간 시간을 그날의 다른 안에서 비어 있는 같은 구간에도 넣는다. 같은 구간을 두 번 묻지 않기 위해서다. dayInfo를 돌려준다. */
export function fillTimes(state, day, count) {
  const info = infoOf(state.dayInfo, day);
  const ends = endsOf(state, day, count);
  const known = knownTravels({ ...state, dayInfo: { ...state.dayInfo, [day]: { ...info, otherPlans: [] } } }, day, ends);
  let filled = false;
  const fill = (travel, from, to) => {
    const found = from && to && known.get(legKey(from, to));
    if (!fills(travel, found)) return travel;
    filled = true;
    return { ...found };
  };
  const otherPlans = info.otherPlans.map((plan) => ({ ...plan, places: mapLegs(plan.places, ends, fill) }));
  return filled ? { ...state.dayInfo, [day]: { ...info, otherPlans } } : state.dayInfo;
}

const isInPlans = (state, day, place) => plansOn(state, day).some(({ places }) => places.some((other) => placeKey(other) === placeKey(place)));

/**
 * 지금 안에서 빠진 선택 장소 [{ place, index, addMin, leftMin, guessed, isKept }].
 * index는 가장 덜 늘어나는 자리, addMin은 이동과 머무는 시간을 더해 늘어나는 분, leftMin은 넣은 뒤 남는 시간(음수면 초과)이다.
 * 위치를 몰라 계산할 수 없으면 addMin과 leftMin이 null이고 마지막 자리에 넣는다. isKept는 어느 안에도 없이 남겨 둔 곳인지다.
 */
export function missedStops(state, day, count, timeBetween) {
  const places = state.itinerary[day] ?? [];
  const here = new Set(places.map(placeKey));
  const left = poolOf(state, day).map(({ place }) => place).filter((place) => place.optional === true && !here.has(placeKey(place)));
  if (!left.length) return [];
  const { start, end } = endsOf(state, day, count);
  const minutes = minutesIn(state, day, count, timeBetween);
  const now = planTime(state, day, places, count, timeBetween);
  const route = [start, ...places, end];
  const isLocated = route.every((stop) => !stop || hasPosition(stop));
  return left.map((place) => {
    const kept = { place, isKept: !isInPlans(state, day, place) };
    if (!isLocated || !hasPosition(place)) return { ...kept, index: places.length, addMin: null, leftMin: null, guessed: false };
    const legs = (from, to) => (from && to ? { ...minutes(from, to), meters: metersOf(from, to) } : { min: 0, meters: 0, isKnown: true });
    const [best] = Array.from({ length: places.length + 1 }, (_, index) => {
      const [before, after, old] = [legs(route[index], place), legs(place, route[index + 1]), legs(route[index], route[index + 1])];
      return { index, min: before.min + after.min - old.min, meters: before.meters + after.meters - old.meters,
        guessed: !(before.isKnown && after.isKnown && old.isKnown) };
    }).sort((a, b) => a.min - b.min || a.meters - b.meters || a.index - b.index);
    const addMin = best.min + stayOf(place);
    return { ...kept, index: best.index, addMin, leftMin: now.leftMin === null ? null : now.leftMin - addMin, guessed: best.guessed || now.guessed > 0 };
  });
}

/** 빠진 선택 장소를 가장 덜 늘어나는 자리에 넣고 남겨 둔 목록에서 뺀다. { itinerary, dayInfo }를 돌려준다. */
export function insertStop(state, day, place, count, timeBetween) {
  const { itinerary } = state;
  const { index } = missedStops(state, day, count, timeBetween).find((stop) => placeKey(stop.place) === placeKey(place));
  const ends = endsOf(state, day, count);
  const [added] = distinctIds(Object.values(itinerary).flat(), [place]);
  const places = connect((itinerary[day] ?? []).toSpliced(index, 0, added), ends, knownTravels(state, day, ends));
  return { itinerary: { ...itinerary, [day]: places }, dayInfo: forgetSpare(state.dayInfo, day, place) };
}

/** 남겨 둔 목록에서 장소를 지운다. */
export function forgetSpare(dayInfo, day, place) {
  const info = infoOf(dayInfo, day);
  return { ...dayInfo, [day]: { ...info, spare: info.spare.filter((other) => placeKey(other) !== placeKey(place)) } };
}

/** before에서 장소나 안을 지워 after가 됐을 때, 어느 안에도 없게 된 선택 장소를 after의 남겨 둔 목록에 넣는다. */
export function keepRemoved(before, after, day) {
  const info = infoOf(after.dayInfo, day);
  const spare = new Set(info.spare.map(placeKey));
  const removed = poolOf(before, day).map(({ place }) => place)
    .filter((place) => place.optional === true && !spare.has(placeKey(place)) && !isInPlans(after, day, place))
    .map((place) => ({ ...place, travel: null, returnTravel: null }));
  return removed.length ? { ...after, dayInfo: { ...after.dayInfo, [day]: { ...info, spare: [...info.spare, ...removed] } } } : after;
}
