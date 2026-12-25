// Google 영업시간에서 하루치를 읽는다. 요일별 안내 문장은 언어에 따라 시작 요일이 달라 쓰지 않는다.
const DAY = 24 * 60;
const WEEK = 7 * DAY;
const minuteOf = ({ day, hour, minute }) => day * DAY + hour * 60 + minute;
const pad = (n) => String(n).padStart(2, '0');
const clock = (minutes) => `${pad(Math.floor(minutes / 60))}:${pad(minutes % 60)}`;

// 새로고침하기 전까지 받은 영업시간. 일정 목록이 다시 조회하지 않고 읽는다. 저장하지 않는다.
const known = new Map();
/** 정보가 없는 장소도 받은 것으로 적는다. */
export const rememberHours = (placeId, periods) => { known.set(placeId, periods ?? null); };
export const knownHours = (placeId) => known.get(placeId) ?? null;

/** 요일('일'~'토')의 영업시간 { text } 또는 쉬는 날 { closed: true }. 정보가 없으면 null. */
export function hoursOn(periods, weekday) {
  if (!periods?.length) return null;
  const start = '일월화수목금토'.indexOf(weekday) * DAY;
  const spans = periods.map(({ open, close }) => {
    const from = minuteOf(open);
    if (!close) return [from, Infinity]; // 닫는 시각이 없으면 늘 연다
    const to = minuteOf(close);
    return [from, to > from ? to : to + WEEK];
  });
  const allDay = spans.some(([from, to]) => to === Infinity
    || [start, start + WEEK].some((day) => from <= day && to >= day + DAY));
  if (allDay) return { text: '24시간 영업' };
  const today = spans.filter(([from]) => from >= start && from < start + DAY).sort((a, b) => a[0] - b[0]);
  if (!today.length) return { closed: true };
  return { text: today.map(([from, to]) => {
    const end = to - start;
    return `${clock(from - start)}~${end > DAY ? `다음 날 ${clock(end % DAY)}` : clock(end)}`;
  }).join(', ') };
}

/** 여는 시간 [부터, 까지]를 한 주 앞뒤까지 늘어놓고, 이어지는 것은 합친다. */
function openSpans(periods) {
  const week = periods.map(({ open, close }) => {
    const from = minuteOf(open);
    const to = minuteOf(close);
    return [from, to > from ? to : to + WEEK];
  });
  const spans = [-WEEK, 0, WEEK].flatMap((shift) => week.map(([from, to]) => [from + shift, to + shift])).sort((a, b) => a[0] - b[0]);
  return spans.reduce((merged, [from, to]) => {
    const last = merged.at(-1);
    if (last && from <= last[1]) last[1] = Math.max(last[1], to);
    else merged.push([from, to]);
    return merged;
  }, []);
}

/**
 * 도착해서 떠날 때까지 문을 여는지. 문제가 있으면 안내 문장, 없거나 영업시간을 모르면 null.
 * arrive와 leave는 그날 0시부터 센 분이다. 도착 시각을 모르면 쉬는 날인지만 본다.
 */
export function visitProblem(periods, weekday, arrive, leave) {
  if (!weekday || !periods?.length || periods.some(({ close }) => !close)) return null;
  const isClosedDay = hoursOn(periods, weekday).closed === true;
  if (arrive === null) return isClosedDay ? '쉬는 날이에요' : null;
  const start = '일월화수목금토'.indexOf(weekday) * DAY;
  const at = start + arrive;
  const text = (time) => clock((((time - start) % DAY) + DAY) % DAY);
  const spans = openSpans(periods);
  const open = spans.find(([from, to]) => from <= at && at < to);
  if (open) return open[1] < start + leave ? `${text(open[1])}에 닫아요 · 머무는 시간이 모자라요` : null;
  if (isClosedDay) return '쉬는 날이에요';
  const next = spans.find(([from]) => from > at && from < start + DAY);
  if (next) return `${text(next[0])}에 열어요 · 그 전에 도착해요`;
  return `${text(spans.findLast(([, to]) => to <= at)[1])}에 닫아요 · 그 뒤에 도착해요`;
}
