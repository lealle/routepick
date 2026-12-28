// 최적화 전후 비교 창(components/PlanComparison.jsx)에 보일 내용. 지도와 사진은 다시 요청하지 않고, 원본은 바꾸지 않는다.
import { plansOf } from './dayPlans.js';
import { placeName, planNames } from './planNames.js';

const dayOf = (key) => Number(key.slice(3)); // day0은 날짜를 정하지 않은 장소다
const titleOf = (key) => (dayOf(key) ? `${dayOf(key)}일차` : '미지정');

/**
 * 날짜별 목록 { result, original }과 바뀐 곳의 수 counts.
 * result의 장소에는 옮긴 곳만 from과 to가 있다. 날짜가 바뀌면 일차까지, 같은 날이면 순서만 적는다.
 */
export function comparePlans({ before, after, dayInfo, calendar }) {
  const daysOf = (keys, itinerary) => keys.map((key) => {
    const date = calendar[dayOf(key) - 1];
    return {
      key, title: titleOf(key), date: date ? `${date.stamp} ${date.weekday}` : '',
      places: (itinerary[key] ?? []).map((place) => ({ id: place.id, name: placeName(place), fixed: before.lockedIds.has(place.id) })),
    };
  });

  const spots = new Map(Object.entries(before.itinerary)
    .flatMap(([key, places]) => places.map(({ id }, index) => [id, { key, index }])));
  const counts = { total: spots.size, assigned: 0, moved: 0, reordered: 0, fixed: 0 };
  const moveOf = ({ id }, key, index) => {
    const old = spots.get(id);
    if (!old || (old.key === key && old.index === index)) return { from: null, to: null };
    const [from, to] = [`${old.index + 1}번째`, `${index + 1}번째`];
    if (old.key === key) { counts.reordered++; return { from, to }; }
    const isNew = old.key === 'day0';
    counts[isNew ? 'assigned' : 'moved']++;
    return { from: isNew ? titleOf(old.key) : `${titleOf(old.key)} ${from}`, to: `${titleOf(key)} ${to}` };
  };

  const keys = calendar.map((_, i) => `day${i + 1}`);
  const result = daysOf(keys, after).map((day) => ({
    ...day,
    ...(plansOf(dayInfo, day.key).length > 1 && { plan: planNames({ itinerary: after, dayInfo }, day.key)[dayInfo[day.key].plan] }),
    places: day.places.map((place, index) => ({ ...place, ...moveOf(place, day.key, index) })),
  }));
  counts.fixed = result.flatMap(({ places }) => places).filter(({ fixed }) => fixed).length;
  return { result, original: daysOf(before.itinerary.day0?.length ? ['day0', ...keys] : keys, before.itinerary), counts };
}
