// 날짜별 보기, 전체 순서, 저장된 일정의 목록에서 같은 장소를 찾는다.
export function scrollToStop(list, id) {
  list?.querySelector(`[data-stop-id="${encodeURIComponent(id)}"]`)?.scrollIntoView({
    block: 'center', inline: 'nearest',
  });
}
