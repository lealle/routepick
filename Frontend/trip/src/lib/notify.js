// 화면을 막지 않는 앱 알림. 보관과 시간만 맡고, 그리는 일은 components/Feedback.jsx가 합니다.
// 라우터 밖에 있어 화면을 옮겨도 남습니다. 문구에는 장소 이름이 들어갈 수 있으므로 로그에 남기지 않습니다.

const MAX_NOTICES = 3;
const MAX_LENGTH = 300; // 서버가 보낸 문구가 화면을 덮지 않게 한다
const BASE_MS = { info: 4_000, success: 4_000, warning: 6_000, error: 10_000 };
const READ_MS_PER_LETTER = 100;

const CARRY_KEY = 'app_notices';
const CARRY_MS = 30_000;

let notices = []; // [{ id, count, message, tone, carry }]. 바뀔 때마다 새 배열이다
let serial = 0;
const left = new Map(); // id별로 남은 표시 시간(ms)
const listeners = new Set();
const held = new Set(); // 시간을 멈춘 이유
let timer = null;
let since = null; // 시간을 재기 시작한 때. 멈춰 있으면 null

function publish(next) {
  notices = next;
  for (const id of left.keys()) if (!next.some((notice) => notice.id === id)) left.delete(id);
  listeners.forEach((listener) => listener());
}

/** 지금까지 흐른 시간을 빼고 멈춥니다. */
function pauseClock() {
  clearTimeout(timer);
  if (since === null) return;
  const elapsed = Math.max(0, Date.now() - since);
  since = null;
  for (const [id, ms] of left) left.set(id, ms - elapsed);
}

function startClock() {
  if (!left.size || !listeners.size || held.size) return;
  since = Date.now();
  timer = setTimeout(() => {
    pauseClock();
    publish(notices.filter(({ id }) => left.get(id) > 0));
    startClock();
  }, Math.min(...left.values()));
}

/**
 * 알림을 띄우고 바로 돌아옵니다. tone: info | success | warning | error
 * carry는 곧 페이지를 통째로 다시 여는 곳에서만 씁니다. 잠시 sessionStorage에 남으므로 이름이나 이메일이 든 문구에는 쓰지 않습니다.
 */
export function notify(message, tone = 'info', { carry = false } = {}) {
  let text = String(message ?? '').trim();
  if (!text) return;
  if (text.length > MAX_LENGTH) text = `${text.slice(0, MAX_LENGTH - 1)}…`;
  const kind = Object.hasOwn(BASE_MS, tone) ? tone : 'info';

  pauseClock();
  const same = notices.find((notice) => notice.message === text && notice.tone === kind);
  const notice = { id: same?.id ?? ++serial, count: (same?.count ?? 0) + 1, message: text, tone: kind, carry };
  let next = same ? notices.map((old) => (old === same ? notice : old)) : [...notices, notice];
  if (next.length > MAX_NOTICES) {
    const older = next.slice(0, -1);
    const dropped = older.find((old) => old.tone !== 'error') ?? older[0];
    next = next.filter((old) => old !== dropped);
  }
  left.set(notice.id, BASE_MS[kind] + text.length * READ_MS_PER_LETTER);
  publish(next);
  startClock();
}

export function dismiss(id) {
  pauseClock();
  publish(notices.filter((notice) => notice.id !== id));
  startClock();
}

/** reason('hover', 'focus', 'hidden')이 하나라도 켜져 있으면 알림이 스스로 사라지지 않습니다. */
export function hold(reason, on) {
  if (held.has(reason) === on) return;
  pauseClock();
  if (on) held.add(reason);
  else held.delete(reason);
  startClock();
}

export const getNotices = () => notices;

/** 보는 화면이 없으면 시간을 재지 않으므로, 화면보다 먼저 온 알림도 놓치지 않습니다. */
export function subscribe(listener) {
  pauseClock();
  listeners.add(listener);
  startClock();
  return () => {
    pauseClock();
    listeners.delete(listener);
    startClock();
  };
}

/** 페이지를 떠날 때 carry로 표시한 알림만 남깁니다. */
export function carryNotices(storage) {
  const kept = notices.filter((notice) => notice.carry).map(({ message, tone }) => ({ message, tone }));
  if (!kept.length) return;
  try {
    storage.setItem(CARRY_KEY, JSON.stringify({ at: Date.now(), notices: kept }));
  } catch { /* 저장소가 막혀 있으면 이어 보여 주지 않는다 */ }
}

/** 새 페이지에서 남긴 알림을 한 번만 다시 띄웁니다. */
export function restoreNotices(storage) {
  try {
    const saved = JSON.parse(storage.getItem(CARRY_KEY));
    storage.removeItem(CARRY_KEY);
    if (!saved || Date.now() - saved.at > CARRY_MS) return;
    saved.notices.forEach(({ message, tone }) => notify(message, tone));
  } catch { /* 막혔거나 깨진 저장소 */ }
}
