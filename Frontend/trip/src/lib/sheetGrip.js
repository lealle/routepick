// 손잡이 외부에서는 지도의 이동과 사진 가로 넘기기, 목록 스크롤을 그대로 둔다.
export function sheetGrip(start, { up, down, tap }) {
  const reset = () => {
    if (start.current?.panel) start.current.panel.style.translate = '';
    start.current = null;
  };
  return {
    onPointerDown(event) {
      if (event.isPrimary === false || event.button > 0) return;
      const panel = event.currentTarget.closest?.('.rp-info-sheet, .rp-trip-dock, .rp-found, .sidebar-container');
      start.current = { id: event.pointerId, y: event.clientY, panel };
      event.currentTarget.setPointerCapture?.(event.pointerId);
    },
    onPointerMove(event) {
      const origin = start.current;
      if (!origin?.panel || origin.id !== event.pointerId) return;
      // 지도 크기는 손을 뗄 때만 바꾸고, 그 전에는 패널만 살짝 움직인다.
      const offset = Math.max(-48, Math.min(48, event.clientY - origin.y));
      origin.panel.style.translate = `0 ${offset}px`;
    },
    onPointerCancel: reset,
    onPointerUp(event) {
      const origin = start.current;
      if (origin?.id !== event.pointerId) return;
      const distance = event.clientY - origin.y;
      reset();
      if (Math.abs(distance) < 32) return;
      // 같은 손짓 뒤에 브라우저가 만드는 click은 두 번째 동작이 아니다.
      start.current = { moved: true };
      if (distance < 0) up();
      else down();
    },
    onClick(event) {
      if (event?.detail && start.current?.moved) return;
      tap();
    },
  };
}
