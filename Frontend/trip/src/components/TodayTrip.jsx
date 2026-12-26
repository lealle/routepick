import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { calendarDay, daySpan, localDate } from '../lib/itinerary';
import { listFailure } from '../lib/routeError';
import { tripDayOn } from '../lib/today';
import api from '../pages/Login/axiosConfig';
import { useAuth } from '../pages/Login/AuthContext';
import useRouteLogic from '../pages/Route/useRouteLogic';
import TripHome from './TripHome';
import './TodayTrip.css';

/** 첫 화면 맨 위에서 오늘이 들어 있는 내 일정을 바로 여는 줄. 그런 일정이 없거나 목록을 받지 못하면 그리지 않는다. 휴대폰 홈은 받는 중과 실패를 따로 보이고, 여행 중이 아니면 가장 먼저 떠나는 여행을 보인다. */
const TodayTrip = ({ phone = false } = {}) => {
  const { user } = useAuth();
  const { encodeId } = useRouteLogic();
  const memberId = user?.memberId;
  const [answer, setAnswer] = useState(null); // { memberId, trips } 또는 { memberId, failure }
  const [attempt, setAttempt] = useState(0);
  const load = answer?.memberId === memberId ? answer : null; // 계정이 바뀌면 이전 계정의 답은 쓰지 않는다
  const trips = load?.trips ?? [];

  useEffect(() => {
    if (!memberId) return undefined;
    let active = true;
    // 첫 화면은 로그인 없이도 보는 곳이라 로그인이 끝났어도 로그인 화면으로 보내지 않는다.
    api.get(`/sts/api/route/member/${encodeId(memberId)}`, { _skipLoginRedirect: true })
      .then(({ data }) => {
        if (!Array.isArray(data)) throw new Error('일정 목록 응답이 올바르지 않습니다.');
        if (active) setAnswer({ memberId, trips: data });
      })
      .catch((error) => { if (active) setAnswer({ memberId, failure: listFailure(error) }); });
    return () => { active = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [memberId, attempt]);

  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    if (!phone) return;
    const tick = () => setNow(new Date());
    const timer = setInterval(tick, 30000);
    window.addEventListener('pageshow', tick);
    return () => { clearInterval(timer); window.removeEventListener('pageshow', tick); };
  }, [phone]);
  if (phone) {
    const all = trips.map(trip => {
      const routeKey = encodeId(trip.routeId);
      return { trip, day: tripDayOn(trip.startDate, trip.endDate, now), routeKey, to: '/mapdetail/' + routeKey };
    });
    const active = all.filter(({ day }) => day);
    // 떠나기 전에는 첫날을 미리 보인다. until은 떠날 때까지 남은 날수다.
    const coming = all.map(item => ({ ...item, day: 1, until: daySpan(localDate(now), item.trip.startDate) - 1 }))
      .filter(({ trip, until }) => until > 0 && daySpan(trip.startDate, trip.endDate))
      .sort((a, b) => a.until - b.until);
    return <TripHome active={active.length ? active : coming} memberId={memberId} loggedIn={!!memberId} now={now} loading={!!memberId && !load}
      failure={load?.failure} retry={() => { setAnswer(null); setAttempt(attempt + 1); }} />;
  }
  return trips.map(({ routeId, title, startDate, endDate }) => {
    const day = tripDayOn(startDate, endDate, now);
    return day && (
      <Link key={routeId} className="today-trip" to={`/mapdetail/${encodeId(routeId)}`}>
        <span><strong>{title}</strong> 오늘 {calendarDay(startDate, day - 1).label} · {day}일차</span>
        <b>오늘 일정 보기</b>
      </Link>
    );
  });
};

export default TodayTrip;
