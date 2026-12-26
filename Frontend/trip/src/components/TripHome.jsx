import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { FiArrowRight, FiBriefcase, FiHome, FiMenu, FiPlus, FiSearch, FiUser, FiMap, FiMapPin } from 'react-icons/fi';
import api from '../pages/Login/axiosConfig';
import { dayTime, clockText, durationText, MODE_NAMES } from '../lib/dayTime';
import { findDemoPlace } from '../lib/demoPlaces';
import { nextStop } from '../lib/today';
import { tripRange } from '../lib/phoneLayout';
import { readShowPhotos } from '../lib/listPhotos';
import PlacePhoto from './PlacePhoto';
import './TripHome.css';

// 홈에서는 일정 전체에 대한 Places 요청을 하지 않고, 보여 줄 한 곳만 조회한다.
function HomeStop({ stop, to }) {
  const [details, setDetails] = useState(null);
  const id = stop.place.googlePlaceId;
  const demo = id && findDemoPlace(id);
  const key = import.meta.env.VITE_GOOGLE_MAPS_API_KEY;
  const photos = readShowPhotos();
  useEffect(() => {
    if (!id || demo || !key || !/^[\w-]+$/.test(id)) return;
    const controller = new AbortController();
    fetch('https://places.googleapis.com/v1/places/' + id + '?languageCode=ko', {
      signal: controller.signal,
      headers: { 'X-Goog-Api-Key': key, 'X-Goog-FieldMask': photos ? 'displayName,photos' : 'displayName' },
    }).then(res => res.ok ? res.json() : null).then(data => {
      if (data && !controller.signal.aborted) setDetails(data);
    }).catch(() => {}); // 이름을 받지 못해도 상세 화면은 열 수 있다.
    return () => controller.abort();
  }, [demo, id, key, photos]);
  const name = stop.place.custom?.name || demo?.name || details?.displayName?.text;
  const photo = details?.photos?.[0];
  return <div className="rt-next">
    <Link to={to}>
      <span>다음 장소 · {clockText(stop.arrive)}</span>
      <strong>{name || '일정에서 장소 확인'}</strong>
      {stop.leg?.min != null && <small>이전 장소에서 {MODE_NAMES[stop.leg.mode]} {durationText(stop.leg.min)}</small>}
    </Link>
    {photos && photo && <div><PlacePhoto place={{ photos: [photo], photo_reference: photo.name }} fallback="/noimage.svg" alt="" /></div>}
  </div>;
}

function TripSummary({ day, routeKey, to, now }) {
  const [route, setRoute] = useState(null);
  useEffect(() => {
    let live = true;
    api.get('/sts/api/route/' + routeKey, { _skipLoginRedirect: true })
      .then(({ data }) => { if (live && Array.isArray(data?.places)) setRoute(data); })
      .catch(() => {});
    return () => { live = false; };
  }, [routeKey]);
  const stops = route?.places[day - 1] ?? [];
  const info = route?.days?.[day - 1];
  const time = dayTime({ places: stops, startTime: info?.startTime, start: route?.days?.[day - 2]?.lodging, end: info?.lodging });
  const stop = nextStop(time, now);
  if (stop && !time.stops.some(item => item.isUsual && item.arrive < stop.arrive)) return <HomeStop key={stop.place.googlePlaceId || stop.arrive} stop={stop} to={to} />;
  return <div className="rt-next"><Link to={to}><span>여행 {day}일차</span>
    <strong>{route ? '오늘 일정 · ' + stops.length + '곳' : '오늘 일정 확인하기'}</strong>
    <small>지도와 방문 순서 보기</small></Link><FiArrowRight /></div>;
}

export default function TripHome({ active, now, loggedIn }) {
  const first = active[0];
  return <section className="rt-home">
    <div className="rt-cover">
      <div className="rt-brand"><Link to="/"><FiMapPin />RoutePick</Link>
        <Link to="/map" aria-label="장소 찾기"><FiSearch /></Link>
        <a href="#intro-menu" aria-label="전체 메뉴"><FiMenu /></a>
      </div>
      <div className="rt-heading">
        <span>{first ? tripRange(first.trip) + ' · ' + first.day + '일차' : 'RoutePick'}</span>
        <h1>{first ? first.trip.title || '나의 여행' : '어디로 떠날까요?'}</h1>
      </div>
      <Link className="rt-start" to={first?.to ?? '/history'}>{first ? '오늘 일정 보기' : '여행 계획하기'} <FiArrowRight /></Link>
    </div>
    {first ? <TripSummary key={first.to} {...first} now={now} /> :
      <div className="rt-next"><Link to="/map"><span>장소 찾기</span><strong>가고 싶은 곳부터 담아 보세요</strong></Link><FiSearch /></div>}
    {active.slice(1).map(({ trip, to }) => <Link className="rt-other" key={to} to={to}>{trip.title} <FiArrowRight /></Link>)}
    <div className="rt-create"><strong>새 여행</strong><Link to="/history"><FiPlus />직접 만들기</Link><Link to="/survey/SurveyFirstPage"><FiMap />AI로 짜기</Link></div>
    <nav aria-label="여행 메뉴">
      <Link to="/" aria-current="page"><FiHome />홈</Link><Link to="/history"><FiBriefcase />내 여행</Link>
      <Link to="/map"><FiSearch />장소 찾기</Link><Link to={loggedIn ? '/mytravel' : '/login'}><FiUser />{loggedIn ? '마이' : '로그인'}</Link>
    </nav>
  </section>;
}
