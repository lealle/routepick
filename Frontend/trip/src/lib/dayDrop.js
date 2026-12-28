// 장소를 끌어 날짜 탭에 놓을 때 쓴다. 끌려오는 행은 탭보다 훨씬 넓어 행의 자리로는 날짜를 고를 수 없으므로 손가락이나 마우스 자리로 고른다.
import { scrollToStop } from './scrollToStop.js';

/** 끌기 라이브러리의 자동 스크롤 설정. 라이브러리가 스크롤할 때마다 다시 읽는다. 날짜 탭 위에서는 꺼서 날짜 줄이 손가락 밑에서 미끄러지지 않게 한다. */
export const autoScroll = { disabled: false };

/**
 * 끄는 동안 손가락이나 마우스 아래의 날짜를 따라간다. 날짜가 바뀔 때마다 onDay('day4' | null)를 부른다.
 * 되돌려 주는 함수는 따라가기를 끝내고, 놓은 순간의 날짜를 준다. 놓은 뒤에 움직인 것은 보지 않는다.
 */
export function followDay(view, page, onDay) {
  let day = null;
  const look = ({ clientX, clientY }) => {
    const next = page.elementFromPoint(clientX, clientY)?.closest('[data-drop-day]')?.dataset.dropDay ?? null;
    if (next === day) return;
    day = next;
    autoScroll.disabled = day !== null;
    onDay(day);
  };
  const onTouch = (event) => look(event.touches[0]);
  const onMouse = (event) => { if (event.buttons === 1) look(event); };
  const onRelease = (event) => { look(event.changedTouches?.[0] ?? event); stop(); };
  const listeners = { touchmove: onTouch, mousemove: onMouse, touchend: onRelease, mouseup: onRelease };
  const stop = () => {
    autoScroll.disabled = false;
    for (const [type, run] of Object.entries(listeners)) view.removeEventListener(type, run, true);
    return day;
  };
  for (const [type, run] of Object.entries(listeners)) view.addEventListener(type, run, true);
  return stop;
}

/** 끌어온 장소가 지금 있는 { day, index }. 전체 순서로 볼 때도 날짜별 자리를 준다. 없으면 null. */
export function spotOf(itinerary, id) {
  for (const [day, places] of Object.entries(itinerary)) {
    const index = places.findIndex((place) => String(place.id) === String(id));
    if (index >= 0) return { day, index };
  }
  return null;
}

/** 장소를 어느 날로 옮길지 묻는 질문(lib/ask.js). 지금 있는 날은 고르는 것에서 뺀다. */
export const moveQuestion = ({ place, from, days, itinerary, calendar }) => ({
  title: from === 'day0' ? '어느 날에 넣을까요?' : '어느 날로 옮길까요?',
  text: `${place.name?.trim() || '이름 없는 장소'} · 지금 ${from === 'day0' ? '날짜 미지정' : `${from.slice(3)}일차`}`,
  choices: days.filter((day) => day !== from).map((day) => ({
    value: day, label: `${day.slice(3)}일차`,
    note: [calendar?.[Number(day.slice(3)) - 1]?.label, `${itinerary[day]?.length ?? 0}곳`].filter(Boolean).join(' · '),
  })),
});

/** 끌기 시작한 때의 스크롤을 적어 둔다. 돌려준 함수를 부르면 그 자리로 되돌린다. 옮기지 않았는데 다른 날이 보이지 않게 한다. */
export function keepScroll(list) {
  const boxes = Array.from(list?.children ?? [], (box) => [box, box.scrollTop]);
  return () => boxes.forEach(([box, top]) => { box.scrollTop = top; });
}

/** 옮긴 장소가 보이게 한다. 행이 다시 그려져 누르던 단추가 사라졌으면 초점도 그 장소의 ⋯ 단추로 옮긴다. */
export function showMoved(list, id, page) {
  scrollToStop(list, id);
  if (page.activeElement !== page.body) return;
  list?.querySelector(`[data-stop-id="${encodeURIComponent(id)}"]`)?.querySelector('.rp-stop-more')?.focus({ preventScroll: true });
}
