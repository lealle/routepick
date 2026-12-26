// Google 영업시간에서 하루치를 읽는다. 요일별 안내 문장은 언어에 따라 시작 요일이 달라 쓰지 않는다.
// 시간은 두 가지다. periods는 평소 요일 시간(regularOpeningHours)이고,
// current는 오늘부터 7일의 날짜별 시간(currentOpeningHours)을 datedHours로 바꾼 것이다.
const DAY = 24 * 60;
const WEEK = 7 * DAY;
const MINUTE_MS = 60_000;
const DAY_MS = DAY * MINUTE_MS;
const LATE = 6 * 60; // 전날 연 가게가 이 시각까지 닫으면 전날 영업으로 본다
const minuteOf = ({ day, hour, minute }) => day * DAY + hour * 60 + minute;
const pad = (n) => String(n).padStart(2, '0');
const clock = (minutes) => `${pad(Math.floor(minutes / 60))}:${pad(minutes % 60)}`;

// 새로고침하기 전까지 받은 영업시간. 일정 목록이 다시 조회하지 않고 읽는다. 저장하지 않는다.
const known = new Map();
/** 정보가 없는 장소도 받은 것으로 적는다. */
export const rememberHours = (placeId, periods, current) => { known.set(placeId, { periods: periods ?? null, current: current ?? null }); };
/** { periods, current }. 받은 적이 없으면 null. */
export const knownHours = (placeId) => known.get(placeId) ?? null;

// 날짜는 1970-01-01부터 센 일수로 견준다. 브라우저 시간대가 끼어들지 않는다.
const dayNumber = ({ year, month, day }) => Date.UTC(year, month - 1, day) / DAY_MS;
const weekdayOf = (number) => (number + 4) % 7; // 1970-01-01은 목요일

/** 특별한 날. REST는 { date }로, JS API는 Date로 준다. 어느 시간대의 0시인지 문서에 없어 0시가 되는 시간대로 읽는다. */
function specialDay(day, utcOffsetMinutes) {
  if (day.date) return dayNumber(day.date);
  const inZone = [0, utcOffsetMinutes, -day.getTimezoneOffset()].map((offset) => (day.getTime() + offset * MINUTE_MS) / DAY_MS);
  return inZone.find(Number.isInteger) ?? Math.floor(inZone[1]);
}

/**
 * Google의 currentOpeningHours를 날짜로 읽을 수 있게 바꾼다. 정보나 시차가 없으면 null.
 * 장소의 오늘 0시부터 7일이며, 그 밖으로 이어지는 영업은 0시와 23:59에서 잘려 온다.
 * JS API의 시각에는 date와 truncated가 없다. 7일 안에 같은 요일은 한 번뿐이라 요일로 날짜를 찾는다.
 */
export function datedHours(source, utcOffsetMinutes) {
  if (!source || !Number.isFinite(utcOffsetMinutes)) return null;
  const first = Math.floor((Date.now() + utcOffsetMinutes * MINUTE_MS) / DAY_MS);
  const [start, end] = [first * DAY, first * DAY + WEEK];
  const minute = ({ date, day, hour, minute: rest }) =>
    (date?.year ? dayNumber(date) : first + (day - weekdayOf(first) + 7) % 7) * DAY + hour * 60 + rest;
  // 7일을 모두 쉬면 periods가 비어 있거나 없다
  const spans = (source.periods ?? []).map(({ open, close }) => {
    if (!close) return [start, end];
    const from = minute(open);
    const to = minute(close);
    const until = to > from ? to : to + WEEK;
    return [from, until >= end - 1 ? end : until];
  });
  return { first, spans, special: (source.specialDays ?? []).map((day) => specialDay(day, utcOffsetMinutes)) };
}

/** 방문 날짜(YYYY-MM-DD)가 current의 7일 안이면 그 날짜, 아니면 null. */
function datedDay(current, date) {
  const day = current && date ? Date.parse(date) / DAY_MS : NaN;
  return day >= current?.first && day < current.first + 7 ? day : null;
}
/** 평소 시간 대신 그 날짜의 시간을 보는지. */
export const isDated = (current, date) => datedDay(current, date) !== null;

const merge = (spans) => spans.sort((a, b) => a[0] - b[0]).reduce((merged, [from, to]) => {
  const last = merged.at(-1);
  if (last && from <= last[1]) last[1] = Math.max(last[1], to);
  else merged.push([from, to]);
  return merged;
}, []);

/** 여는 시간 [부터, 까지]. 그날 0시부터 센 분이고, 앞뒤 날도 있으며 이어지는 것은 합친다. 모르면 null. */
function openSpans(periods, weekday, current, date) {
  const today = '일월화수목금토'.indexOf(weekday) * DAY;
  const usual = (periods ?? []).flatMap(({ open, close }) => {
    if (!close) return [[-Infinity, Infinity]]; // 닫는 시각이 없으면 늘 연다
    const from = minuteOf(open) - today;
    const to = minuteOf(close) - today;
    return [-WEEK, 0, WEEK].map((shift) => [from + shift, (to > from ? to : to + WEEK) + shift]);
  });
  const day = datedDay(current, date);
  if (day === null) return usual.length ? merge(usual) : null;
  // 7일 밖은 평소 시간으로 잇는다. 마지막 날 자정 전에 닫으면 자정을 넘기는 평소 영업도 잇지 않는다.
  const start = (current.first - day) * DAY;
  const end = start + WEEK;
  const spans = current.spans.map(([from, to]) => [from - day * DAY, to - day * DAY]);
  const goesOn = spans.some(([, to]) => to === end);
  return merge([
    ...usual.filter(([from]) => from < start).map(([from, to]) => [from, Math.min(to, start)]),
    ...spans,
    ...usual.filter(([from, to]) => to > end && (goesOn || from >= end)).map(([from, to]) => [Math.max(from, end), to]),
  ]);
}

/** 0시부터 24시까지의 영업시간 { text } 또는 { closed: true }. */
function readDay(spans) {
  if (spans.some(([from, to]) => from <= 0 && to >= DAY)) return { text: '24시간 영업' };
  const today = spans.filter(([from, to]) => from < DAY && (from >= 0 || to > LATE));
  if (!today.length) return { closed: true };
  return { text: today.map(([from, to]) => {
    const until = to > DAY && to <= 2 * DAY ? `다음 날 ${clock(to - DAY)}` : clock(Math.min(to, DAY));
    return `${clock(Math.max(from, 0))}~${until}`;
  }).join(', ') };
}

/**
 * 요일('일'~'토')의 영업시간 { text } 또는 쉬는 날 { closed: true }. 정보가 없으면 null.
 * date(YYYY-MM-DD)가 current의 7일 안이면 그날 시간이고 dated가 참이다. 특별한 날이라 평소와 다르면 changed도 참이다.
 */
export function hoursOn(periods, weekday, { current, date } = {}) {
  const spans = openSpans(periods, weekday, current, date);
  if (!spans) return null;
  const hours = readDay(spans);
  const day = datedDay(current, date);
  if (day === null) return hours;
  const usual = current.special.includes(day) && hoursOn(periods, weekday);
  return { ...hours, dated: true, ...(usual && usual.text !== hours.text && { changed: true }) };
}

/** 어느 영업시간을 보고 있는지. hours는 hoursOn의 결과다. */
export const basisText = ({ dated, changed }) => `${dated ? '이날' : '평소'} 영업시간 기준${changed ? ' · 평소와 달라요' : ''}`;

/**
 * 도착해서 떠날 때까지 문을 여는지. 문제가 있으면 안내 문장, 없거나 영업시간을 모르면 null.
 * arrive와 leave는 그날 0시부터 센 분이다. 도착 시각을 모르면 쉬는 날인지만 본다.
 * current와 date는 hoursOn과 같다. 특별한 날이라 생긴 문제면 '평소와 달리'를 붙인다.
 */
export function visitProblem(periods, weekday, arrive, leave, { current, date } = {}) {
  const spans = weekday ? openSpans(periods, weekday, current, date) : null;
  const problem = spans && problemOf(spans, arrive, leave);
  if (!problem || !periods?.length || !current?.special.includes(datedDay(current, date))) return problem;
  return problem === visitProblem(periods, weekday, arrive, leave) ? problem : `평소와 달리 ${problem}`;
}

function problemOf(spans, arrive, leave) {
  const isClosedDay = readDay(spans).closed === true;
  if (arrive === null) return isClosedDay ? '쉬는 날이에요' : null;
  const text = (time) => clock(((time % DAY) + DAY) % DAY);
  const open = spans.find(([from, to]) => from <= arrive && arrive < to);
  if (open) return open[1] < leave ? `${text(open[1])}에 닫아요 · 머무는 시간이 모자라요` : null;
  if (isClosedDay) return '쉬는 날이에요';
  const next = spans.find(([from]) => from > arrive && from < DAY);
  if (next) return `${text(next[0])}에 열어요 · 그 전에 도착해요`;
  return `${text(spans.findLast(([, to]) => to <= arrive)[1])}에 닫아요 · 그 뒤에 도착해요`;
}
