// 지도에 경로 선을 그리며 Google에서 받은 이동 시간. 화면을 새로 열면 사라지고, 저장하지 않는다.
const times = new Map();
const listeners = new Set();
let version = 0;

const keyOf = (from, to) => [from.lat, from.lng, to.lat, to.lng].join();
const changed = () => { version++; listeners.forEach((listener) => listener()); };

/** from에서 to로 가는 시간을 기억한다. 시간을 받지 못한 경로는 기억하지 않는다. */
export function rememberTime(from, to, { mode, durationMin }) {
  if (!mode || !Number.isFinite(durationMin)) return;
  times.set(keyOf(from, to), { mode, min: durationMin });
  changed();
}

/** 받은 이동 시간 { mode, min }. 아직 받지 않았으면 null. */
export const timeBetween = (from, to) => times.get(keyOf(from, to)) ?? null;

export const forgetTimes = () => { times.clear(); changed(); };

/** useSyncExternalStore에 넘기는 함수. */
export const subscribe = (listener) => { listeners.add(listener); return () => { listeners.delete(listener); }; };
export const timesVersion = () => version;
