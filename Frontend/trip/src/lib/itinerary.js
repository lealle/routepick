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

/** 시작일에서 offset일 뒤의 월일과 요일. 예: '12/31 (목)'. 날짜가 없으면 빈 문자열. 시간대와 무관하게 날짜만 셉니다. */
export function dayLabel(startDate, offset) {
  const [, year, month, day] = /^(\d{4})-(\d{2})-(\d{2})/.exec(startDate ?? '') ?? [];
  if (!year) return '';
  const date = new Date(Date.UTC(year, month - 1, Number(day) + offset));
  return `${date.getUTCMonth() + 1}/${date.getUTCDate()} (${'일월화수목금토'[date.getUTCDay()]})`;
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

/** 한 장소를 { day, index }에서 { day, index }로 옮깁니다. 범위를 벗어나면 그대로 둡니다. */
export function movePlace(itinerary, from, to) {
  const place = itinerary[from.day]?.[from.index];
  if (!place || !itinerary[to.day]) return itinerary;
  const next = { ...itinerary, [from.day]: itinerary[from.day].toSpliced(from.index, 1) };
  next[to.day] = next[to.day].toSpliced(to.index, 0, place);
  return next;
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
const INTERNAL_ID = /^(\d+$|dining_|custom-)/;

/** 장소의 Google 장소 ID. 없으면 null. id에는 내부 번호나 합성 ID도 들어오므로 마지막에 봅니다. */
export function googlePlaceIdOf(place) {
  const found = [place.googlePlaceId, place.place_id, place.placeId, place.id]
    .find((id) => typeof id === 'string' && id && !INTERNAL_ID.test(id));
  return found ?? null;
}

/** 같은 장소가 이미 있는지. 출처마다 id가 달라도 Google 장소 ID가 같으면 같은 장소입니다. */
export function hasPlace(itinerary, place) {
  const keyOf = (item) => googlePlaceIdOf(item) ?? item.id;
  return Object.values(itinerary).some((places) => places.some((other) => keyOf(other) === keyOf(place)));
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
    const { day, visit_order, dist_from_prev_km, duration_min, best_time } = computed;
    return { ...computed, ...original, day, visit_order, dist_from_prev_km, duration_min, best_time };
  }));
}
