import { useLayoutEffect, useRef } from 'react';
import { useLocation, useNavigationType } from 'react-router-dom';

/** 다른 화면으로 옮기면 맨 위부터 보여준다. 뒤로·앞으로 간 화면의 위치는 브라우저가 되돌리므로 건드리지 않는다. */
export default function ScreenTop() {
  const { pathname } = useLocation();
  const move = useNavigationType();
  const shown = useRef(pathname);

  useLayoutEffect(() => {
    if (shown.current === pathname) return;
    shown.current = pathname;
    if (move !== 'POP') window.scrollTo(0, 0);
  }, [pathname, move]);

  return null;
}
