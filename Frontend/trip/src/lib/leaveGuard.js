const QUESTION = '저장하지 않은 내용이 있습니다. 이 화면을 나가면 사라집니다. 나갈까요?';

/**
 * 새로고침·탭 닫기와 브라우저 뒤로·앞으로 가기를 되묻습니다. 돌려받은 함수를 부르면 그만둡니다.
 * useBlocker는 데이터 라우터에서만 되므로, BrowserRouter보다 먼저 popstate를 받아 취소한 이동을 되돌립니다.
 * 화면 안의 링크(navigate, Link)는 막지 않습니다. 편집 화면에는 같은 탭으로 나가는 링크가 없습니다.
 */
export function warnBeforeLeave(view) {
  const onUnload = (event) => {
    event.preventDefault();
    event.returnValue = true; // preventDefault만으로는 묻지 않는 이전 브라우저용
  };

  // React Router가 방문 기록마다 적어 두는 순번. 몇 칸을 되돌릴지 여기서 안다.
  const position = () => view.history.state?.idx;
  let here = position();
  let undoing = false;
  const onPop = (event) => {
    if (undoing) {
      undoing = false;
      event.stopImmediatePropagation();
      return;
    }
    const moved = position() - here;
    if (!moved) return; // 순번을 모르면 되돌릴 수 없으므로 막지 않는다
    if (view.confirm(QUESTION)) {
      here += moved;
      return;
    }
    undoing = true;
    event.stopImmediatePropagation();
    view.history.go(-moved);
  };

  view.addEventListener('beforeunload', onUnload);
  view.addEventListener('popstate', onPop, true);
  return () => {
    view.removeEventListener('beforeunload', onUnload);
    view.removeEventListener('popstate', onPop, true);
  };
}
