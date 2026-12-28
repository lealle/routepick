// 코스 최적화 결과를 앱이 이미 아는 영업시간과 하루 한도로 다시 본다. 모르는 영업시간과 이동 시간은 채우지 않는다.
import { dayTime, leftText } from './dayTime.js';
import { googlePlaceIdOf, tripEnds } from './itinerary.js';
import { dayEnds } from './lodging.js';
import { hoursOn, knownHours, visitProblem } from './openingHours.js';
import { placeName } from './planNames.js';

/** 그날 이 장소의 영업시간(lib/openingHours.js의 hoursOn). date는 calendarDay의 결과다. 날짜나 영업시간을 모르면 null. */
export const hoursAt = (place, date) => {
  const hours = date && knownHours(googlePlaceIdOf(place));
  return hours ? hoursOn(hours.periods, date.weekday, { current: hours.current, date: date.iso }) : null;
};

/** 도착해서 떠날 때까지 문을 여는지(lib/openingHours.js의 visitProblem). */
const problemAt = (place, date, arrive, leave) => {
  const { periods, current } = knownHours(googlePlaceIdOf(place)) ?? {};
  return visitProblem(periods, date?.weekday, arrive, leave, { current, date: date?.iso });
};

/** 모르는 이동을 0분으로 쳐도 닫는 시각을 넘기는 곳의 수. 도착 시각을 아는 곳은 세지 않는다. */
function countTooLate(stops, date, startTime) {
  if (!startTime) return 0;
  const [hour, minute] = startTime.split(':').map(Number);
  let clock = hour * 60 + minute;
  return stops.filter(({ place, leg, stayMin, arrive }) => {
    const soonest = clock + (leg?.min ?? 0);
    clock = soonest + stayMin;
    return arrive === null && problemAt(place, date, soonest, clock)?.includes('닫아요');
  }).length;
}

/**
 * 하루의 시간 time(lib/dayTime.js)과 영업시간에 맞지 않는 곳 problems [{ place, text, isClosed }].
 * closed는 쉬는 곳의 수, over는 하루 한도를 넘긴 분, late는 그 밖에 영업시간과 맞지 않는 곳의 수다.
 * known은 전에 알던 이동 시간이다. 구간이 바뀌어 모르게 된 이동은 그보다 줄었다고 보지 않는다. travel과 total에도 그렇게 센다.
 */
export function readDay({ dayInfo, calendar, count }, day, places, timeBetween, known = 0) {
  const date = calendar[day - 1];
  const { startTime, endTime } = dayInfo?.[`day${day}`] ?? {};
  const time = dayTime({ places, ...dayEnds(dayInfo, day, count), startTime, endTime }, timeBetween);
  const problems = time.stops.map(({ place, arrive, leave }) => ({
    place, text: problemAt(place, date, arrive, leave), isClosed: hoursAt(place, date)?.closed === true })).filter(({ text }) => text);
  const closed = problems.filter(({ isClosed }) => isClosed).length;
  const lost = time.missing ? Math.max(known - time.travelMin, 0) : 0;
  const left = (time.leftMin ?? Infinity) - lost;
  return {
    time, problems, closed, travel: time.travelMin + lost, total: time.totalMin + lost,
    // 시간을 모르는 구간은 서로 떨어진 두 곳 사이라 0분일 수 없다. 남는 시간이 없으면 이미 넘긴 것이다.
    over: left === 0 && time.missing > 0 ? 1 : Math.max(0, -left),
    late: problems.length - closed + countTooLate(time.stops, date, startTime),
  };
}

const FIXED = '날짜를 고정해 두었어요';
const linesOf = (...parts) => parts.filter(Boolean).join(' · ');

/**
 * 결과에 남은 문제와 확인하지 못한 것 [{ days, name, text }]. 확실한 문제가 먼저이고, 하루 전체의 일이면 name이 null이다.
 * moved는 lib/easeCourse.js가 옮긴 장소다. 그 뒤에 다시 옮긴 장소는 말하지 않는다.
 */
export function courseWarnings({ itinerary, dayInfo, calendar, count, locks, moved = [] }, timeBetween) {
  const days = Array.from({ length: count }, (_, i) => i + 1);
  const ends = tripEnds(itinerary, count, locks);
  const [problems, unsure, untimed] = [[], [], { days: [], legs: 0 }];
  const openText = (place) => {
    const hours = days.map((day) => hoursAt(place, calendar[day - 1]));
    const open = days.filter((_, i) => hours[i] && !hours[i].closed);
    if (open.length) return `${open.join(', ')}일차에 열어요`;
    return hours.every(Boolean) && '여행 기간에 여는 날이 없어요';
  };

  for (const day of days) {
    const places = itinerary[`day${day}`] ?? [];
    const { time: { leftMin, missing }, problems: found, over } = readDay({ dayInfo, calendar, count }, day, places, timeBetween);
    for (const { place, text, isClosed } of found) {
      problems.push({ days: [day], name: placeName(place), text: isClosed ? linesOf(text, locks.has(place.id) && FIXED, openText(place)) : text });
    }
    if (over) {
      const legs = missing > 0 && `이동 ${missing}구간`;
      problems.push({ days: [day], name: null, text: linesOf(
        ...(leftMin < 0 ? [`${legs ? '최소 ' : ''}${leftText(leftMin)}`, legs && `${legs} 미입력`] : [`${legs}에 쓸 시간이 없어요`]),
        places.every(({ id }) => locks.has(id)) && `모두 ${FIXED}`) });
    } else if (leftMin !== null && missing) {
      untimed.days.push(day);
      untimed.legs += missing;
    }
    const isTripEnd = leftMin === null && ((day === 1 && ends.first !== null && '도착하는') || (day === count && ends.last !== null && '떠나는'));
    for (const { id, from, to } of moved) {
      const place = to === day && places.find((item) => item.id === id);
      if (!place) continue;
      const doubt = linesOf(!hoursAt(place, calendar[day - 1]) && '이날 여는지 몰라요', isTripEnd && `${isTripEnd} 날 시각에 맞는지 몰라요`);
      if (doubt) unsure.push({ days: [day], name: placeName(place), text: linesOf(doubt, `${from}일차에서 옮겼어요`) });
    }
  }
  if (untimed.legs) unsure.push({ days: untimed.days, name: null, text: `이동 ${untimed.legs}구간 미입력 · 시간 안에 끝나는지 아직 몰라요` });
  return [...problems, ...unsure];
}

/** 저장하기 전에 묻는 글. 한 줄에 하나씩이고, 없으면 빈 글자다. */
export const warningsText = (warnings) => warnings
  .map(({ days, name, text }) => [`${days.join(', ')}일차`, name, text].filter(Boolean).join(' ')).join('\n');
