const MOVED = 6; // px. 이보다 멀리 갔으면 핀을 누른 것이 아니라 지도를 민 것이다

/**
 * 핀을 누른 것은 지도로 넘기지 않고, 핀 위에서 시작한 밀기와 확대는 지도가 받게 한다.
 * 밀기까지 막으면 핀에 손가락이 하나만 닿아도 지도 대신 웹페이지가 커진다.
 */
export function sharePinGestures(host, OverlayView) {
  OverlayView.preventMapHitsFrom(host);
  let start = null;
  host.addEventListener('pointerdown', ({ clientX, clientY }) => { start = { x: clientX, y: clientY }; }, true);
  // 마우스로 지도를 밀면 핀도 따라와서 손을 뗀 자리가 다시 핀이다. 키보드로 누르면 detail이 0이다.
  host.addEventListener('click', (event) => {
    if (event.detail && start && Math.hypot(event.clientX - start.x, event.clientY - start.y) > MOVED) event.stopPropagation();
  }, true);
}
