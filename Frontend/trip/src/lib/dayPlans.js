// 하루에 여러 안(A, B, C). 고른 안의 장소는 일정(itinerary)에, 나머지는 dayInfo[day].otherPlans에 둔다.
// 바꾸는 함수는 { itinerary, dayInfo, locks }를 받아 같은 모양을 돌려준다. 원본은 바꾸지 않고, 바꿀 것이 없으면 그대로 돌려준다.
import { dropStaleTravel, emptyDayInfo } from './dayInfo.js';
import { distinctIds, findPlace } from './itinerary.js';

const PLANS = ['A', 'B', 'C'];

const infoOf = (dayInfo, day) => ({ ...emptyDayInfo(), ...dayInfo?.[day] });
const byName = (a, b) => (a.plan < b.plan ? -1 : 1);

/** 그날에 있는 안의 글자. 고른 안도 포함한다. */
export const plansOf = (dayInfo, day) => {
  const { plan, otherPlans } = infoOf(dayInfo, day);
  return [plan, ...otherPlans.map((other) => other.plan)].sort();
};

export const canAddPlan = (dayInfo, day) => plansOf(dayInfo, day).length < PLANS.length;

/** 날짜마다 고른 안. 같은 안을 보고 있는지 비교할 때 쓴다. */
export const chosenPlans = (dayInfo) => Object.keys(dayInfo ?? {}).sort()
  .map((day) => day + infoOf(dayInfo, day).plan).filter((name) => !name.endsWith('A')).join();

/** 고르지 않은 안과 남겨 둔 목록에 있는 장소 수. */
export const otherPlanCount = (dayInfo) => Object.keys(dayInfo ?? {}).map((day) => infoOf(dayInfo, day))
  .reduce((sum, { otherPlans, spare }) => sum + spare.length + otherPlans.reduce((count, { places }) => count + places.length, 0), 0);

/** 날짜마다 장소 목록이 그대로인지. 안을 바꿨다가 되돌아오면 일정 객체는 달라도 목록은 같다. */
export const sameItinerary = (a, b) => a === b || (Boolean(a && b)
  && Object.keys(a).length === Object.keys(b).length && Object.keys(a).every((day) => a[day] === b[day]));

// 날짜 고정은 안마다 따로다. 저장하지 않는 값이라 이 화면에서만 안과 함께 보관한다.
const shelve = ({ itinerary, locks }, day, plan) => {
  const places = itinerary[day] ?? [];
  return { plan, places, locks: places.map(({ id }) => locks.get(id)) };
};

/** target을 고른 안으로, otherPlans를 나머지 안으로 둔다. 안은 { plan, places, locks }이다. */
export function choose(state, day, target, otherPlans) {
  const { [day]: leaving = [], ...rest } = state.itinerary;
  // 다른 안에서 다른 날로 옮긴 장소가 이 안에는 그대로 있을 수 있다.
  const places = distinctIds(Object.values(rest).flat(), target.places);
  const locks = new Map(state.locks);
  leaving.forEach(({ id }) => locks.delete(id));
  // 저장했던 안에는 locks가 없다. 저장한 날짜는 지킨다(lib/itinerary.js의 lockAssigned).
  places.forEach(({ id }, i) => { const lock = target.locks ? target.locks[i] : 'chosen'; if (lock) locks.set(id, lock); });
  return {
    itinerary: { ...state.itinerary, [day]: places },
    dayInfo: { ...state.dayInfo, [day]: { ...infoOf(state.dayInfo, day), plan: target.plan, otherPlans } },
    locks,
  };
}

/** 지금 안을 복사한 새 안을 만들어 고른다. */
export function addPlan(state, day) {
  const info = infoOf(state.dayInfo, day);
  const used = plansOf(state.dayInfo, day);
  const plan = PLANS.find((name) => !used.includes(name));
  if (!plan) return state;
  const otherPlans = [...info.otherPlans, shelve(state, day, info.plan)].sort(byName);
  return { ...state, dayInfo: { ...state.dayInfo, [day]: { ...info, plan, otherPlans } } };
}

/** 지금 안과 plan을 맞바꾼다. */
export function switchPlan(state, day, plan) {
  const info = infoOf(state.dayInfo, day);
  const target = info.otherPlans.find((other) => other.plan === plan);
  if (!target) return state;
  const others = info.otherPlans.filter((other) => other !== target);
  return choose(state, day, target, [...others, shelve(state, day, info.plan)].sort(byName));
}

/** 안을 지운다. 보고 있던 안이면 앞의 안을, 없으면 다음 안을 고른다. 마지막 하나는 지우지 않는다. */
export function removePlan(state, day, plan) {
  const info = infoOf(state.dayInfo, day);
  const names = plansOf(state.dayInfo, day);
  const at = names.indexOf(plan);
  if (at < 0 || names.length === 1) return state;
  const next = plan === info.plan ? names[at - 1] ?? names[at + 1] : plan;
  const target = info.otherPlans.find((other) => other.plan === next);
  const others = info.otherPlans.filter((other) => other !== target);
  if (plan === info.plan) return choose(state, day, target, others);
  return { ...state, dayInfo: { ...state.dayInfo, [day]: { ...info, otherPlans: others } } };
}

/** days의 from번째 날을 to번째로 옮긴다. 모든 안과 남겨 둔 장소는 장소와 함께 가고, 시각과 숙소는 날짜에 남는다. */
export function moveDay(state, days, from, to) {
  const order = [...days];
  order.splice(to, 0, ...order.splice(from, 1));
  const itinerary = { ...state.itinerary };
  const dayInfo = { ...state.dayInfo };
  order.forEach((source, i) => {
    const day = days[i];
    if (source === day) return;
    itinerary[day] = state.itinerary[source];
    const { plan, otherPlans, spare } = infoOf(state.dayInfo, source);
    dayInfo[day] = { ...infoOf(state.dayInfo, day), plan, spare, otherPlans: otherPlans.map((other) => ({
      ...other, places: dropStaleTravel({ [source]: other.places }, { [day]: other.places })[day],
    })) };
  });
  return { ...state, itinerary, dayInfo };
}

/** 그날의 장소 중 다른 날에도 있는 것의 이름. */
export const alsoOnOtherDays = (itinerary, day) => {
  const { [day]: places = [], ...rest } = itinerary;
  return places.filter((place) => findPlace(rest, place)).map((place) => place.name || place.placeName || '이름 없는 장소');
};

/** 기간을 count일로 줄이면 없어지는 날에 보이지 않는 장소가 있는지 묻는 말. 없으면 null. */
export function droppedDaysQuestion(dayInfo, count) {
  const dropped = Object.keys(dayInfo ?? {}).filter((day) => Number(day.slice(3)) > count).map((day) => {
    const { otherPlans, spare } = infoOf(dayInfo, day);
    return { day: Number(day.slice(3)), places: spare.length + otherPlans.reduce((sum, { places }) => sum + places.length, 0) };
  }).filter(({ places }) => places > 0).sort((a, b) => a.day - b.day);
  if (!dropped.length) return null;
  const places = dropped.reduce((sum, item) => sum + item.places, 0);
  return `${dropped.map(({ day }) => `${day}일차`).join(', ')}의 다른 플랜이나 남겨 둔 목록에 장소 ${places}곳이 있어요. 기간을 줄이면 함께 지워져요. 줄일까요?`;
}

/** count일까지의 날짜별 값만 남긴다. */
export const keepDays = (dayInfo, count) => Object.fromEntries(
  Object.entries(dayInfo).filter(([day]) => Number(day.slice(3)) <= count));
