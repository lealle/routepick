import { useSyncExternalStore } from 'react';
import { clockText, dayTime, durationText, MODE_NAMES } from '../lib/dayTime';
import { dayEnds } from '../lib/lodging';
import { directionsLink } from '../lib/mapLinks';
import { subscribe, timeBetween, timesVersion } from '../lib/routeTimes';
import { nextStop } from '../lib/today';
import MapLink from './MapLink';
import './TodayBar.css';

/**
 * 여행 중에 목록 위에 붙어 있는 줄. 오늘 날짜와 다음에 갈 곳, 길찾기를 보인다.
 * day는 오늘이 며칠째인지(1부터), date는 '12/28 (월)'이다. 도착 시각을 모르면 다음에 갈 곳은 그리지 않는다.
 */
const TodayBar = ({ day, date, now, itinerary, dayInfo, count, color, mapLinks }) => {
  useSyncExternalStore(subscribe, timesVersion, timesVersion); // 경로 선이 이동 시간을 받으면 도착 시각을 알게 된다
  const { startTime } = dayInfo?.[`day${day}`] ?? {};
  const next = nextStop(dayTime({ places: itinerary[`day${day}`] ?? [], ...dayEnds(dayInfo, day, count), startTime }, timeBetween), now);
  const late = Number.isFinite(now) && now >= 1440;
  const name = next?.place.name?.trim() || '장소';
  return (
    <section className="today-bar" aria-label={late ? '진행 중인 일정' : '오늘 일정'} style={{ '--day-color': color }}>
      <p className="today-date">{late ? '진행 중 ·' : '오늘'} {date} · {day}일차</p>
      {next && (
        <div className="today-next">
          <p className="today-clock"><span>다음</span> {clockText(late ? next.arrive - 1440 : next.arrive)}</p>
          <p className="today-place">
            <strong>{name}</strong>
            {next.leg && <span>{MODE_NAMES[next.leg.mode]} {durationText(next.leg.min)}</span>}
          </p>
          {/* 앞 장소가 아니라 지금 있는 곳에서 찾는다 */}
          {mapLinks && <MapLink href={directionsLink({ to: next.place, mode: next.leg?.mode })} label={`지금 있는 곳에서 ${name}까지 길찾기`}>길찾기</MapLink>}
        </div>
      )}
    </section>
  );
};

export default TodayBar;
