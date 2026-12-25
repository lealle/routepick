// Google 영업시간에서 하루치를 읽는다. 요일별 안내 문장은 언어에 따라 시작 요일이 달라 쓰지 않는다.
const DAY = 24 * 60;
const WEEK = 7 * DAY;
const minuteOf = ({ day, hour, minute }) => day * DAY + hour * 60 + minute;
const pad = (n) => String(n).padStart(2, '0');
const clock = (minutes) => `${pad(Math.floor(minutes / 60))}:${pad(minutes % 60)}`;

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
