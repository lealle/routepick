// 단추로 닫을 때 보낸 history.back()은 다음 창이 열린 뒤에 끝날 수 있다.
// 그동안 새 창은 기록을 추가하지 않고, 정리가 끝나면 그때 뒤로 가기를 받는다.
const pending = new WeakMap();

/** 창의 자리에서 한 칸 돌아간다. 다 돌아가기 전에 열린 창은 그때부터 뒤로 가기를 받는다. */
function stepBack(view) {
  const closing = {};
  pending.set(view, closing);
  const finish = () => {
    view.removeEventListener('popstate', finish);
    pending.delete(view);
    closing.resume?.();
  };
  view.addEventListener('popstate', finish);
  view.history.back();
}

/** 창을 연 채 새로고침하면 창은 사라지고 기록만 남는다. 화면을 열 때 그 자리를 거두어, 뒤로 한 번이 헛돌지 않게 한다. */
export function dropLeftover(view) {
  if (view.history.state?.over && !pending.has(view)) stepBack(view);
}

/**
 * 휴대폰의 뒤로 가기로 화면을 나가기 전에 위에 뜬 것부터 닫는다. 뜬 것이 생겼을 때 부르고, 다 사라지면 돌려받은 함수를 부른다.
 * closeTop은 맨 위에 뜬 것을 닫고, 아직 뜬 것이 남았으면 참을 돌려준다.
 * React Router의 순번(idx)을 그대로 적으므로 라우터와 leaveGuard는 화면이 바뀐 것으로 보지 않는다.
 */
export function closeOnBack(view, closeTop) {
  const waiting = pending.get(view);
  if (waiting && view.history.state?.over) {
    let stop;
    waiting.resume = () => { stop = closeOnBack(view, closeTop); };
    return () => { waiting.resume = null; stop?.(); };
  }
  const add = () => view.history.pushState({ ...view.history.state, over: true }, '');
  let added = true;
  if (!view.history.state?.over) add(); // 앞으로 가기로 돌아온 자리는 재사용한다
  const onPop = () => {
    if (view.history.state?.over) return;
    added = closeTop();
    if (added) add();
  };
  view.addEventListener('popstate', onPop);
  return () => {
    view.removeEventListener('popstate', onPop);
    if (!added || !view.history.state?.over) return;
    stepBack(view);
  };
}
