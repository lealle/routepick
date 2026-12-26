// 일정 편집에서 쓰는 순수 함수. 화면·지도·네트워크와 무관하며 원본을 바꾸지 않습니다.
// itinerary는 { day1: [장소], day2: [] ... }, days는 [[장소], [] ...] 형태입니다.

const DAY_MS = 24 * 60 * 60 * 1000;
const dayNumber = (key) => Number(key.slice(3));

/** 시작일과 종료일을 모두 포함한 일수. 날짜가 없거나 거꾸로면 0. */
export function daySpan(startDate, endDate) {
  const days = Math.round((new Date(endDate) - new Date(startDate)) / DAY_MS) + 1;
  return startDate && endDate && days > 0 ? days : 0;
}

/** 사용자 달력 기준 날짜(YYYY-MM-DD). toISOString은 UTC라 한국의 오전 9시 전에는 전날이 됩니다. */
export function localDate(date) {
  const pad = (n) => String(n).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

/** 달력의 날짜만 사용한다. UTC로 일수를 더해 시차와 일광 절약 시간의 영향을 피한다. */
export function calendarDay(startDate, offset = 0) {
  const [, year, month, day] = /^(\d{4})-(\d{2})-(\d{2})/.exec(startDate ?? '') ?? [];
  if (!year) return null;
  const date = new Date(Date.UTC(year, month - 1, Number(day) + offset));
  const m = date.getUTCMonth() + 1;
  const number = date.getUTCDate();
  const weekday = '일월화수목금토'[date.getUTCDay()];
  const iso = date.toISOString().slice(0, 10);
  const stamp = iso.slice(5).replace('-', '.');
  return { iso, number, weekday, stamp, label: `${m}/${number} (${weekday})`, day: `${m}/${number}`, short: `${m}/${number} ${weekday}` };
}

/** 일수를 count에 맞춥니다. 모자라면 빈 날을 붙이고, 남으면 뒤쪽의 빈 날만 뺍니다. */
export function fitDays(days, count) {
  let length = Math.max(days.length, count);
  while (length > count && !days[length - 1]?.length) length--;
  if (length === days.length) return days;
  return Array.from({ length }, (_, i) => days[i] ?? []);
}

/** 화면에 보여 줄 일수. 계획한 기간보다 뒤에 있는 날도 빠뜨리지 않습니다. */
export function dayCountOf(itinerary, planned = 0) {
  return Math.max(planned, ...Object.keys(itinerary).map(dayNumber));
}

export function sortedDayKeys(itinerary) {
  return Object.keys(itinerary).sort((a, b) => dayNumber(a) - dayNumber(b));
}

export function toDays(itinerary, count = dayCountOf(itinerary)) {
  return Array.from({ length: count }, (_, i) => itinerary[`day${i + 1}`] ?? []);
}

export function fromDays(days) {
  return Object.fromEntries(days.map((places, i) => [`day${i + 1}`, places]));
}

/** 날짜마다 같은 장소가 같은 순서로 있는지. 시간이나 표시가 달라도 순서만 본다. */
export const sameOrder = (a, b) => [...new Set([...Object.keys(a), ...Object.keys(b)])].every((day) => {
  const [before = [], after = []] = [a[day], b[day]];
  return before.length === after.length && before.every(({ id }, i) => id === after[i].id);
});

/** 한 장소를 { day, index }에서 { day, index }로 옮깁니다. 범위를 벗어나면 그대로 둡니다. */
export function movePlace(itinerary, from, to) {
  const place = itinerary[from.day]?.[from.index];
  if (!place || !itinerary[to.day]) return itinerary;
  const next = { ...itinerary, [from.day]: itinerary[from.day].toSpliced(from.index, 1) };
  next[to.day] = next[to.day].toSpliced(to.index, 0, place);
  if (!next.day0?.length) delete next.day0;
  return next;
}

/**
 * 날짜를 고정한 장소 { 장소 ID → 'pinned' | 'chosen' }. 최적화할 때는 둘 다 날짜를 지킵니다.
 * pinned는 핀을 누른 것이라 끌어 옮기지도 못하고, chosen은 날짜를 직접 골라 담거나 옮긴 것이라 다시 옮기면 그 날짜를 따릅니다.
 */
export function lockDay(locks, id, kind) {
  return locks.has(id) ? locks : new Map(locks).set(id, kind);
}

export function unlockDay(locks, id) {
  if (!locks.has(id)) return locks;
  const next = new Map(locks);
  next.delete(id);
  return next;
}

/** 날짜가 정해진 장소를 모두 고정한다. 고정 여부는 저장하지 않으므로, 저장하거나 보관한 일정을 다시 열면 그 날짜를 지킨다. */
export const lockAssigned = (itinerary) => new Map(Object.entries(itinerary)
  .filter(([day]) => day !== 'day0').flatMap(([, places]) => places.map(({ id }) => [id, 'chosen'])));

/**
 * 순서를 다시 정해도 자리를 지킬 장소의 id { first, last }. 없으면 null.
 * 날짜를 고정한 첫날의 첫 장소와 마지막 날의 끝 장소다. 도착하고 떠나는 공항이 하루 가운데로 들어가지 않게 한다.
 */
export function tripEnds(itinerary, count, locks) {
  const keep = (place) => (count > 1 && place && locks?.has(place.id) ? place.id : null);
  return { first: keep(itinerary.day1?.[0]), last: keep(itinerary[`day${count}`]?.at(-1)) };
}

// 서버가 반환한 순서를 최대한 유지한다. 고정 장소가 빠진 날에 자리가 없으면
// 그날의 마지막 자유 장소를 빈자리로 보내고, 모두 고정이면 날짜별 개수를 조정한다.
export function applyDateLocks(days, before, locks) {
  if (!locks.size) return days;
  const result = days.map(day => [...day]);
  const desired = new Map();
  toDays(before).forEach((places, day) => {
    for (const p of places) if (locks.has(p.id)) desired.set(p.id, day);
  });
  for (const [id, target] of desired) {
    const from = result.findIndex(day => day.some(p => p.id === id));
    if (from === target) continue;
    if (from < 0 || !result[target]) throw new Error('고정한 장소의 날짜를 확인해주세요.');
    const index = result[from].findIndex(p => p.id === id);
    const [place] = result[from].splice(index, 1);
    const slot = result[target].findLastIndex(p => !desired.has(p.id));
    if (slot >= 0) {
      const [other] = result[target].splice(slot, 1, place);
      result[from].splice(index, 0, other);
    } else {
      result[target].push(place);
    }
  }
  // 후처리로 순서가 달라졌다면 이전 구간의 이동 거리를 다시 사용하지 않는다.
  return result.map((places, d) => places.map((p, i) => {
    if (days[d][i] === p && days[d][i - 1] === places[i - 1]) return p;
    const updated = { ...p, day: d + 1, visit_order: i + 1 };
    delete updated.dist_from_prev_km;
    return updated;
  }));
}

/** 모든 날을 이어 붙인 목록에서 from번째를 to번째로 옮깁니다. 놓은 자리에 있던 장소의 날짜로 들어갑니다. */
export function moveInMergedList(itinerary, from, to) {
  const slots = sortedDayKeys(itinerary).flatMap((day) => itinerary[day].map((_, index) => ({ day, index })));
  const source = slots[from];
  const target = slots[to];
  if (!source || !target || from === to) return itinerary;
  // 다른 날로 내릴 때는 놓은 자리의 장소 뒤에 들어가야 화면에서 본 순서와 같습니다.
  const after = from < to && source.day !== target.day ? 1 : 0;
  return movePlace(itinerary, source, { day: target.day, index: target.index + after });
}

// DB 번호·시각으로 만든 번호, AI 식당(dining_), 지도에서 직접 찍은 장소(custom-)는 Google 장소 ID가 아닙니다.
const INTERNAL_ID = /^(\d+~*$|dining_|custom-)/;

/** 장소의 Google 장소 ID. 없으면 null. id에는 내부 번호나 합성 ID도 들어오므로 마지막에 봅니다. */
export function googlePlaceIdOf(place) {
  const found = [place.googlePlaceId, place.place_id, place.placeId, place.id]
    .find((id) => typeof id === 'string' && id && !INTERNAL_ID.test(id));
  return found ?? null;
}

/**
 * places 중 id가 used의 장소와 겹치는 것에 새 id를 붙입니다. 같은 장소가 두 날에 있어도 하나씩 옮기고 지우기 위해서입니다.
 * Google 장소 ID는 place_id에 남깁니다. 겹치는 것이 없으면 places를 그대로 돌려줍니다.
 * dropStaleTravel은 이동 값 객체로 구간을 알아보므로, 다른 날의 것과 섞이지 않게 이동 값도 새로 만듭니다.
 */
export function distinctIds(used, places) {
  const taken = new Set(used.map(({ id }) => id));
  if (!places.some(({ id }) => taken.has(id))) return places;
  places.forEach(({ id }) => taken.add(id));
  return places.map((place) => {
    if (!used.some(({ id }) => id === place.id)) return place;
    let id = place.id;
    while (taken.has(id)) id = `${id}~`;
    taken.add(id);
    const googleId = googlePlaceIdOf(place);
    const { travel, returnTravel } = place;
    return { ...place, ...(googleId && { place_id: googleId }), id,
      ...(travel && { travel: { ...travel } }), ...(returnTravel && { returnTravel: { ...returnTravel } }) };
  });
}

/** 날짜별 장소 목록에서 여러 날에 있는 장소의 id를 서로 다르게 합니다. */
export const distinctDays = (days) => days.reduce((done, places) => [...done, distinctIds(done.flat(), places)], []);

/** 같은 장소가 이미 있는지. 출처마다 id가 달라도 Google 장소 ID가 같으면 같은 장소입니다. */
export function hasPlace(itinerary, place) {
  return findPlace(itinerary, place) !== null;
}

/** 일정에서 같은 장소를 찾아 { place, dayKey, index }로 돌려줍니다. 없으면 null. */
export function findPlace(itinerary, place) {
  const keyOf = (item) => googlePlaceIdOf(item) ?? item.id;
  for (const [dayKey, places] of Object.entries(itinerary)) {
    const index = places.findIndex((other) => keyOf(other) === keyOf(place));
    if (index >= 0) return { place: places[index], dayKey, index };
  }
  return null;
}

/**
 * 최적화 결과의 날짜와 순서만 받아들이고 장소 정보는 보낸 값을 유지합니다.
 * 오류 본문이거나 보낸 장소와 하나라도 다르면 일정이 유실되지 않도록 예외를 던집니다.
 */
export function mergeOptimized(sent, days) {
  const left = new Map();
  for (const place of sent) left.set(place.id, [...(left.get(place.id) ?? []), place]);
  if (!Array.isArray(days) || days.flat().length !== sent.length) throw new Error('최적화 결과의 장소 수가 다릅니다.');
  return days.map((places) => places.map((computed) => {
    const original = left.get(computed.id)?.shift();
    if (!original) throw new Error('최적화 결과에 보내지 않은 장소가 있습니다.');
    const result = { ...computed };
    delete result.fixed_day; // 요청에만 쓰는 값은 일정에 남기지 않는다
    const { day, visit_order, dist_from_prev_km, duration_min, best_time } = result;
    return { ...result, ...original, day, visit_order, dist_from_prev_km, duration_min, best_time };
  }));
}
