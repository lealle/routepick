import { useEffect, useRef, useSyncExternalStore } from 'react';
import { createPortal } from 'react-dom';
import { carryNotices, dismiss, getNotices, hold, restoreNotices, subscribe } from '../lib/notify';
import './Feedback.css';

const TONES = {
  info: { label: '안내', path: 'M12 11v6M12 7h.01' },
  success: { label: '완료', path: 'm8 12.5 2.8 2.8L16.5 9.5' },
  warning: { label: '주의', path: 'M12 7v6M12 17h.01' },
  error: { label: '오류', path: 'm9 9 6 6M15 9l-6 6' },
};

const LINE = { fill: 'none', stroke: 'currentColor', strokeWidth: 2, strokeLinecap: 'round', strokeLinejoin: 'round' };

/** lib/notify.js의 알림을 보여 줍니다. App에 하나만 두고, 화면을 옮겨도 떼지 않습니다. */
function Feedback() {
  const notices = useSyncExternalStore(subscribe, getNotices);
  const cameFrom = useRef(null); // 알림으로 초점이 오기 전의 요소

  useEffect(() => {
    // 영역이 먼저 그려진 뒤에 넣어야 화면 낭독기가 읽는다
    const storage = () => { try { return window.sessionStorage; } catch { return null; } };
    restoreNotices(storage());
    const onLeave = () => carryNotices(storage());
    const onVisibility = () => hold('hidden', document.hidden);
    onVisibility();
    window.addEventListener('pagehide', onLeave);
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      window.removeEventListener('pagehide', onLeave);
      document.removeEventListener('visibilitychange', onVisibility);
      ['hidden', 'hover', 'focus'].forEach((reason) => hold(reason, false));
    };
  }, []);

  const close = (id) => {
    // 지워진 단추에서는 pointerleave와 blur가 오지 않으므로 직접 푼다. 다른 알림 위에 있으면 pointerover가 다시 멈춘다
    hold('hover', false);
    hold('focus', false);
    dismiss(id);
    if (cameFrom.current?.isConnected) cameFrom.current.focus({ preventScroll: true });
    cameFrom.current = null;
  };

  // 모달이 열리면 react-modal이 #root를 낭독기에서 숨기므로 body에 바로 그린다
  return createPortal(
    <div
      className="rp-notices" role="region" aria-label="알림" aria-live="polite"
      onPointerOver={() => hold('hover', true)}
      onPointerLeave={() => hold('hover', false)}
      onFocus={({ currentTarget, relatedTarget }) => {
        if (!currentTarget.contains(relatedTarget)) cameFrom.current = relatedTarget;
        hold('focus', true);
      }}
      onBlur={({ currentTarget, relatedTarget }) => { if (!currentTarget.contains(relatedTarget)) hold('focus', false); }}
    >
      {notices.map(({ id, count, message, tone }) => (
        <div key={id} className="rp-notice" data-tone={tone}>
          <span className="rp-notice-icon">
            <svg viewBox="0 0 24 24" width="20" height="20" role="img" aria-label={TONES[tone].label} {...LINE}>
              <circle cx="12" cy="12" r="9" /><path d={TONES[tone].path} />
            </svg>
          </span>
          {/* 같은 알림이 다시 오면 key가 바뀌어 낭독기도 다시 읽는다 */}
          <span key={count} className="rp-notice-text" role={tone === 'error' ? 'alert' : undefined}>{message}</span>
          <button type="button" className="rp-notice-close" aria-label="알림 닫기" onClick={() => close(id)}>
            <svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true" {...LINE}><path d="M6 6l12 12M18 6 6 18" /></svg>
          </button>
        </div>
      ))}
    </div>,
    document.body,
  );
}

export default Feedback;
