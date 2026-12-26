// 여행 중인 날에 쓰는 계산. now는 기기의 현재 시각이다.
import { daySpan, localDate } from './itinerary.js';

/** 오늘이 여행 며칠째인지(1부터). 여행 기간이 아니거나 날짜를 모르면 null. */
export function tripDayOn(startDate, endDate, now) {
  const today = localDate(now);
  return (daySpan(startDate, endDate) && daySpan(today, endDate) && daySpan(startDate, today)) || null;
}

// 자정을 넘긴 마지막 날을 볼 때는 Date 대신 lateMinute의 값을 받는다.
const minuteOf = (now) => (typeof now === 'number' ? now : now.getHours() * 60 + now.getMinutes());

/**
 * 어제가 마지막 날이었고 그 일정이 아직 끝나지 않았으면 마지막 날 0시부터 센 지금(분), 아니면 null. 홈과 상세가 함께 쓴다.
 * end는 마지막 날 0시부터 센 끝이다. 홈은 목록의 lastDayEndMinute, 상세는 lib/dayTime.js의 writtenEnd를 넣는다. 모르면 이어진다고 하지 않는다.
 */
export function lateMinute(startDate, endDate, now, end) {
  const yesterday = localDate(new Date(now.getFullYear(), now.getMonth(), now.getDate() - 1));
  if (!Number.isInteger(end) || endDate !== yesterday || !daySpan(startDate, endDate)) return null;
  const minute = 24 * 60 + minuteOf(now);
  return minute < end ? minute : null;
}

/**
 * 다음에 갈 곳 { place, leg, arrive }. time은 lib/dayTime.js의 dayTime 결과이고 arrive는 그날 0시부터 센 분이다.
 * 장소를 다 돌면 돌아갈 숙소다. 도착 시각을 모르거나 하루가 끝났으면 null.
 */
export function nextStop({ stops, back, finish }, now) {
  const isAhead = (arrive) => arrive !== null && arrive > minuteOf(now);
  const stop = stops.find(({ arrive }) => isAhead(arrive));
  if (stop) return { place: stop.place, leg: stop.leg, arrive: stop.arrive };
  return back && isAhead(finish) ? { place: back.to, leg: back, arrive: finish } : null;
}

/** 오늘 일정이 끝났는지. 끝나는 시각을 모르면 끝났다고 하지 않는다. */
export const isDayOver = ({ finish }, now) => finish !== null && finish <= minuteOf(now);

/** 마지막으로 도착한 곳. 모양은 nextStop과 같다. 하루가 끝났으면 돌아온 숙소이고, 아직 도착한 곳이 없으면 null. */
export function lastStop(time, now) {
  if (time.back && isDayOver(time, now)) return { place: time.back.to, leg: time.back, arrive: time.finish };
  const stop = time.stops.findLast(({ arrive }) => arrive !== null && arrive <= minuteOf(now));
  return stop ? { place: stop.place, leg: stop.leg, arrive: stop.arrive } : null;
}
