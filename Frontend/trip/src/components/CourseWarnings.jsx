import { useEffect, useRef, useSyncExternalStore } from 'react';
import { subscribe, timesVersion } from '../lib/routeTimes';
import './CourseWarnings.css';

/**
 * 최적화한 결과에 남은 문제. 일정 목록의 맨 위에 둔다. read()는 lib/courseCheck.js의 courseWarnings 결과를 준다.
 * 지도에서 이동 시간을 새로 받으면 다시 읽고, 새 결과가 나오면(result가 바뀌면) 보이는 자리로 올린다.
 */
export default function CourseWarnings({ read, result }) {
  useSyncExternalStore(subscribe, timesVersion, timesVersion);
  const box = useRef(null);
  useEffect(() => { box.current?.scrollIntoView({ block: 'nearest' }); }, [result]);
  const warnings = read();
  if (!warnings.length) return null;
  return (
    <div ref={box} className="rp-course-check" role="status">
      <strong>확인이 필요한 날이 있어요</strong>
      <ul>
        {warnings.map(({ days, name, text }) => (
          <li key={`${days} ${name} ${text}`}><b>{days.join(', ')}일차</b> {name && <span>{name}</span>} {text}</li>
        ))}
      </ul>
    </div>
  );
}
