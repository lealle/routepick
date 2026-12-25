// 하루의 여러 안에 붙이는 이름. A, B, C 대신 그 안이 다른 안과 다른 점으로 부른다.
// 저장하지 않고 그릴 때마다 정한다. 그래서 장소를 고치면 이름도 바뀐다.
import { emptyDayInfo } from './dayInfo.js';
import { stayOf } from './dayTime.js';
import { placeKey } from './needs.js';

export const placeName = (place) => place.name?.trim() || place.placeName || '이름 없는 장소';

/** 그날의 안 [{ plan, places }]. 고른 안도 포함해 A, B, C 순서로 놓는다. */
export function plansIn({ itinerary, dayInfo }, day) {
  const { plan, otherPlans } = { ...emptyDayInfo(), ...dayInfo?.[day] };
  return [{ plan, places: itinerary?.[day] ?? [] }, ...otherPlans].sort((a, b) => (a.plan < b.plan ? -1 : 1));
}

/** 이름으로 쓸 만한 순서. 필수가 먼저고, 같으면 오래 머무는 곳이 먼저다. */
const byWeight = (a, b) => (a.optional === true) - (b.optional === true) || stayOf(b) - stayOf(a);

/** 그날의 안마다 붙이는 이름 { A: '심해 수족관', B: '모두 들르기' }. state는 { itinerary, dayInfo }이다. */
export function planNames(state, day) {
  const plans = plansIn(state, day).map(({ plan, places }) => ({ plan, places, keys: new Set(places.map(placeKey)) }));
  const filled = plans.filter(({ places }) => places.length);
  const all = new Map(filled.flatMap(({ places }) => places).map((place) => [placeKey(place), place]));
  const hasAll = ({ keys }) => keys.size === all.size;
  const isSame = (a, b) => a.keys.size === b.keys.size && [...a.keys].every((key) => b.keys.has(key));

  const nameOf = (plan) => {
    const { places, keys } = plan;
    if (!places.length) return '빈 플랜';
    if (filled.length === 1) return placeName(places.toSorted(byWeight)[0]);
    if (filled.every(hasAll)) { // 장소가 모두 같다
      const starts = filled.map((other) => placeKey(other.places[0]));
      if (new Set(starts).size > 1) return `${placeName(places[0])}부터`;
      return plan === filled[0] ? '처음 플랜' : '복사한 플랜';
    }
    if (hasAll(plan)) return '모두 들르기';
    const rivals = filled.filter((other) => !hasAll(other) && !isSame(other, plan));
    const [own] = rivals.length ? places.filter((place) => !rivals.some((other) => other.keys.has(placeKey(place)))).sort(byWeight) : [];
    if (own) return placeName(own);
    const missing = [...all].filter(([key]) => !keys.has(key)).map(([, place]) => place).sort(byWeight);
    if (missing.every((place) => place.optional === true) && !places.some((place) => place.optional === true)) return '필수만';
    return `${placeName(missing[0])}${missing.length > 1 ? ` 외 ${missing.length - 1}곳` : ''} 빼고`;
  };

  const used = new Map();
  return Object.fromEntries(plans.map((plan) => {
    const name = nameOf(plan);
    const count = (used.get(name) ?? 0) + 1;
    used.set(name, count);
    return [plan.plan, count > 1 ? `${name} ${count}` : name];
  }));
}
