import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { calendarDay, daySpan, localDate } from '../lib/itinerary';
import { listFailure } from '../lib/routeError';
import { lateMinute, tripDayOn } from '../lib/today';
import api from '../pages/Login/axiosConfig';
import { useAuth } from '../pages/Login/AuthContext';
import useRouteLogic from '../pages/Route/useRouteLogic';
import TripHome from './TripHome';
import './TodayTrip.css';

/** 첫 화면 맨 위에서 오늘이 들어 있는 내 일정을 바로 여는 줄. 그런 일정이 없거나 목록을 받지 못하면 그리지 않는다. 마지막 날 일정이 자정을 넘기면 끝날 때까지 오늘 여행 다음에 둔다. 휴대폰 홈은 받는 중과 실패를 따로 보이고, 여행 중이 아니면 가장 먼저 떠나는 여행을 보인다. */
const TodayTrip = ({ phone = false } = {}) => {
  const { user } = useAuth();
  const { encodeId } = useRouteLogic();
  const memberId = user?.memberId;
  const [answer, setAnswer] = useState(null); // { memberId, trips, homeDate(물은 날) } 또는 { memberId, failure }
  const [attempt, setAttempt] = useState(0);
  const load = answer?.memberId === memberId ? answer : null; // 계정이 바뀌면 이전 계정의 답은 쓰지 않는다
  const trips = load?.trips ?? [];

  // 서버는 homeDate나 그 전날에 끝나는 여행에만 lastDayEndMinute를 준다.
  // 첫 화면은 로그인 없이도 보는 곳이라 로그인이 끝났어도 로그인 화면으로 보내지 않는다.
  const askTrips = (options) => {
    const homeDate = localDate(new Date());
    return api.get(`/sts/api/route/member/${encodeId(memberId)}`, { params: { homeDate }, _skipLoginRedirect: true, ...options })
      .then(({ data }) => {
        if (!Array.isArray(data)) throw new Error('일정 목록 응답이 올바르지 않습니다.');
        return { memberId, trips: data, homeDate };
      });
  };
  useEffect(() => {
    if (!memberId) return undefined;
    let active = true;
    askTrips()
      .then((next) => { if (active) setAnswer(next); })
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
  // 마지막 날 전에 받은 목록에는 그 여행이 끝나는 시각이 없다. 켜 둔 채 마지막 날이 되면 다시 받고, 받지 못하면 보던 목록을 두고 다음 시각에 또 묻는다.
  // 마지막 날에 받은 목록이면 자정을 넘겨도 다시 묻지 않는다.
  const isStale = trips.some(({ endDate }) => load.homeDate < endDate && [1, 2].includes(daySpan(endDate, localDate(now))));
  useEffect(() => {
    if (!isStale) return undefined;
    const request = new AbortController();
    askTrips({ signal: request.signal })
      .then((next) => { if (!request.signal.aborted) setAnswer(next); })
      .catch(() => {});
    return () => request.abort();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isStale, now]);
  const all = trips.map(trip => {
    const { startDate, endDate } = trip;
    const routeKey = encodeId(trip.routeId);
    const late = lateMinute(startDate, endDate, now, trip.lastDayEndMinute); // 어젯밤부터 이어지는 여행이면 숫자다
    return { trip, late, day: late === null ? tripDayOn(startDate, endDate, now) : daySpan(startDate, endDate), routeKey, to: '/mapdetail/' + routeKey };
  });
  const todays = all.filter(({ day, late }) => day && late === null);
  const active = [...todays, ...all.filter(({ late }) => late !== null)];
  if (phone) {
    // 떠나기 전에는 첫날을 미리 보인다. until은 떠날 때까지 남은 날수다.
    const coming = all.map(item => ({ ...item, day: 1, until: daySpan(localDate(now), item.trip.startDate) - 1 }))
      .filter(({ trip, until }) => until > 0 && daySpan(trip.startDate, trip.endDate))
      .sort((a, b) => a.until - b.until);
    // 오늘 여행이 없으면 어젯밤 일정이 이어져도 다음 여행을 함께 둔다. 직접 고른 다음 여행이 지워지지 않는다.
    return <TripHome active={todays.length ? active : [...active, ...coming]} memberId={memberId} loggedIn={!!memberId} now={now} loading={!!memberId && !load}
      failure={load?.failure} retry={() => { setAnswer(null); setAttempt(attempt + 1); }} />;
  }
  return active.map(({ trip: { title, startDate }, day, late, routeKey, to }) => (
    <Link key={routeKey} className="today-trip" to={to}>
      <span><strong>{title}</strong> {late == null ? '오늘' : '진행 중 ·'} {calendarDay(startDate, day - 1).label} · {day}일차</span>
      <b>{late == null ? '오늘 일정 보기' : '이어서 보기'}</b>
    </Link>
  ));
};

export default TodayTrip;
