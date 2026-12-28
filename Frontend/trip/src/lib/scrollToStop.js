/** 날짜별 목록에서 그날의 제목으로 간다. 목록이 닫혀 있거나 날짜별로 보지 않으면 그대로 둔다. */
export function scrollToDay(list, day, behavior = 'smooth') {
  list?.querySelector(`[data-day="${day}"]`)?.scrollIntoView({ block: 'start', inline: 'nearest', behavior });
}

// 날짜별 보기, 전체 순서, 저장된 일정의 목록에서 같은 장소를 찾는다.
export function scrollToStop(list, id) {
  list?.querySelector(`[data-stop-id="${encodeURIComponent(id)}"]`)?.scrollIntoView({
    block: 'center', inline: 'nearest',
  });
}
