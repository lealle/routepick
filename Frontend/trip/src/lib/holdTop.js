const HANDS = ['pointerdown', 'touchstart', 'wheel', 'keydown'];
const SETTLE_MS = 8000; // 사진과 이동 시간이 늦게 들어오는 동안

/**
 * target을 목록 맨 위로 올린다. 위쪽 내용이 늦게 들어와 list 안쪽의 높이가 바뀌면 다시 맞추고, 사용자가 화면을 만지면 멈춘다.
 * 되돌려 주는 함수를 부르면 바로 멈춘다. 스크롤 위치를 스스로 지키지 않는 Safari에서 필요하다.
 */
export function holdTop(list, target) {
  const align = () => target.scrollIntoView({ block: 'start' });
  align();
  if (!globalThis.ResizeObserver) return undefined;
  const observer = new ResizeObserver(align);
  const stop = () => {
    clearTimeout(timer);
    observer.disconnect();
    HANDS.forEach((name) => window.removeEventListener(name, stop, true));
  };
  const timer = setTimeout(stop, SETTLE_MS);
  Array.from(list.children, (child) => observer.observe(child)); // list가 스크롤 상자면 list의 높이는 그대로다
  HANDS.forEach((name) => window.addEventListener(name, stop, true));
  return stop;
}
