/**
 * 휴대폰의 뒤로 가기로 화면을 나가기 전에 위에 뜬 것부터 닫는다. 뜬 것이 생겼을 때 부르고, 다 사라지면 돌려받은 함수를 부른다.
 * closeTop은 맨 위에 뜬 것을 닫고, 아직 뜬 것이 남았으면 참을 돌려준다.
 * React Router의 순번(idx)을 그대로 적으므로 라우터와 leaveGuard는 화면이 바뀐 것으로 보지 않는다.
 */
export function closeOnBack(view, closeTop) {
  const add = () => view.history.pushState({ ...view.history.state, over: true }, '');
  let added = true;
  add();
  const onPop = () => {
    if (view.history.state?.over) return;
    added = closeTop();
    if (added) add();
  };
  view.addEventListener('popstate', onPop);
  return () => {
    view.removeEventListener('popstate', onPop);
    if (added && view.history.state?.over) view.history.back(); // 다른 화면으로 옮긴 뒤면 그대로 둔다
  };
}
