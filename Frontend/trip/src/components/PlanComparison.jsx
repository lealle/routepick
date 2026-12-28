import { useLayoutEffect, useRef, useState } from 'react';
import { FiArrowRight, FiX } from 'react-icons/fi';
import { comparePlans } from '../lib/planCompare';
import { DAY_COLORS, UNASSIGNED_COLOR } from '../lib/routePalette';
import './PlanComparison.css';

const PinIcon = () => (
  <svg viewBox="0 0 24 24" width="14" height="14" aria-hidden="true" fill="currentColor"><path d="M9 3h6l-1 6 4 4v2h-5v6l-1 1-1-1v-6H6v-2l4-4z" /></svg>
);

// 직전 편집본과 현재 결과를 읽기 전용으로 비교한다. 지도와 사진은 다시 요청하지 않는다.
// 넓은 화면은 두 일정을 나란히 놓고, 좁은 화면은 결과를 먼저 보이며 단추로 이전 일정과 바꿔 본다(PlanComparison.css).
export default function PlanComparison({ before, after, dayInfo, calendar, period, demo, onRestore, onClose }) {
  const dialog = useRef(null);
  const body = useRef(null);
  const [view, setView] = useState('result');
  useLayoutEffect(() => {
    const element = dialog.current;
    if (element.showModal) element.showModal();
    else element.open = true; // <dialog>를 모르는 이전 브라우저
    element.querySelector('h2')?.focus({ preventScroll: true });
    return () => element.close?.(); // 비교를 연 단추로 초점이 돌아간다
  }, []);

  const { result, original, counts } = comparePlans({ before, after, dayInfo, calendar });
  const plans = [
    { name: 'original', label: '이전 일정', days: original },
    { name: 'result', label: demo ? '예제 배치 결과' : '최적화 결과', days: result },
  ];
  const show = (name) => {
    setView(name);
    if (body.current) body.current.scrollTop = 0;
  };
  const changes = [[counts.assigned, '새 배치'], [counts.moved, '날짜 변경'], [counts.reordered, '순서 변경']].filter(([count]) => count);
  const summary = [...changes, ...(counts.fixed ? [[counts.fixed, '날짜 고정']] : [])]
    .map(([count, label]) => `${label} ${count}곳`.replaceAll(' ', '\u00a0')).join(' · '); // 좁아도 말과 수가 갈라지지 않는다

  return (
    <dialog className="rp-comparison" ref={dialog} aria-labelledby="rp-comparison-title" onCancel={onClose}
      onClick={(event) => { if (event.target === event.currentTarget) onClose(); }}>
      <div className="rp-compare-head">
        <h2 id="rp-comparison-title" tabIndex={-1}>{demo ? '예제 배치' : '최적화'} 전후 비교</h2>
        <button type="button" className="rp-compare-close" aria-label="비교 닫기" onClick={onClose}><FiX aria-hidden="true" /></button>
        <p>{[period, `${counts.total}곳`].filter(Boolean).join(' · ')}</p>
        <p className="rp-compare-summary">{changes.length ? summary : '날짜와 방문 순서가 그대로예요.'}</p>
        <div className="rp-compare-views" role="group" aria-label="비교할 일정">
          {plans.toReversed().map(({ name, label }) => (
            <button key={name} type="button" aria-pressed={view === name} onClick={() => show(name)}>{label}</button>
          ))}
        </div>
      </div>
      <div className="rp-compare-body" ref={body} data-view={view} role="group" aria-label="날짜별 비교" tabIndex={0}>
        {plans.map(({ name, label, days }) => (
          <section key={name} data-plan={name} aria-label={label}>
            <h3>{label}</h3>
            {days.map(({ key, title, date, plan, places }) => (
              <div key={key} className="rp-compare-day"
                style={{ '--day': key === 'day0' ? UNASSIGNED_COLOR : DAY_COLORS[(Number(key.slice(3)) - 1) % DAY_COLORS.length] }}>
                <h4><b>{title}</b>{plan && <em>{plan}</em>}{date && <span>{date}</span>}<small>{places.length ? `${places.length}곳` : '비어 있음'}</small></h4>
                {places.length > 0 && (
                  <ol>{places.map((place, index) => (
                    <li key={place.id}>
                      <i>{index + 1}</i>{' '}
                      <div>
                        <strong>{place.name}</strong>{' '}
                        {(name === 'result' || place.fixed) && (
                          <span className="rp-compare-move">
                            {place.fixed && <span className="rp-fixed"><PinIcon />날짜 고정</span>}{' '}
                            {name === 'result' && (place.to
                              ? <span>{place.from}<span className="rp-compare-word">에서 </span><FiArrowRight aria-hidden="true" /><b>{place.to}</b><span className="rp-compare-word">로</span></span>
                              : <span>자리 그대로</span>)}
                          </span>
                        )}
                      </div>
                    </li>
                  ))}</ol>
                )}
              </div>
            ))}
          </section>
        ))}
      </div>
      <div className="rp-compare-footer">
        <button type="button" onClick={onRestore}>이전 일정으로 복원</button>
        <button type="button" className="rp-compare-keep" onClick={onClose}>결과 유지</button>
      </div>
    </dialog>
  );
}
