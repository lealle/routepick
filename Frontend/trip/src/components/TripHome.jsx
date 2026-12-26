import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { FiArrowRight, FiBriefcase, FiCheck, FiChevronDown, FiChevronRight, FiHome, FiInfo, FiMap, FiMapPin, FiMenu, FiPlus, FiSearch, FiTrendingUp, FiUser, FiX } from 'react-icons/fi';
import api from '../pages/Login/axiosConfig';
import { useAuth } from '../pages/Login/AuthContext';
import { dayTime, clockText, durationText, MODE_NAMES } from '../lib/dayTime';
import { findDemoPlace } from '../lib/demoPlaces';
import { nextStop } from '../lib/today';
import { tripRange } from '../lib/phoneLayout';
import { readShowPhotos } from '../lib/listPhotos';
import { creditOf, loadPlacePhoto, placesPhotoUrl } from '../lib/placePhoto';
import { CONTACT_EMAIL } from '../lib/operator';
import { withReturn } from '../lib/loginReturn';
import GoogleCredit from './GoogleCredit';
import PlacePhoto from './PlacePhoto';
import './TripHome.css';

const key = import.meta.env.VITE_GOOGLE_MAPS_API_KEY;

function useSchedule(active, now) {
  const [route, setRoute] = useState(null);
  const routeKey = active?.routeKey;
  useEffect(() => {
    if (!routeKey) return;
    let live = true;
    api.get('/sts/api/route/' + routeKey, { _skipLoginRedirect: true })
      .then(({ data }) => { if (live && Array.isArray(data?.places)) setRoute(data); })
      .catch(() => {});
    return () => { live = false; };
  }, [routeKey]);
  if (!route) return {};
  const day = active.day;
  const stops = route.places[day - 1] ?? [];
  const info = route.days?.[day - 1];
  const time = dayTime({ places: stops, startTime: info?.startTime, start: route.days?.[day - 2]?.lodging, end: info?.lodging });
  const next = nextStop(time, now);
  const stop = next && !time.stops.some(item => item.isUsual && item.arrive < next.arrive) ? next : null;
  return { stops, stop };
}

function useStopDetails(id, photos) {
  const [details, setDetails] = useState(null);
  useEffect(() => {
    if (!id || findDemoPlace(id) || !key || !/^[\w-]+$/.test(id)) return;
    const controller = new AbortController();
    fetch('https://places.googleapis.com/v1/places/' + id + '?languageCode=ko', {
      signal: controller.signal,
      headers: { 'X-Goog-Api-Key': key, 'X-Goog-FieldMask': photos ? 'displayName,photos' : 'displayName' },
    }).then(res => res.ok ? res.json() : null).then(data => {
      if (data && !controller.signal.aborted) setDetails({ id, data });
    }).catch(() => {});
    return () => controller.abort();
  }, [id, photos]);
  return id && details?.id === id ? details.data : null;
}

// 첫 방문지와 다음 장소가 같으면 이미 받은 사진 정보를 재사용한다.
function useCover(firstId, nextId, photo) {
  const [loaded, setLoaded] = useState(null);
  const id = firstId !== nextId ? firstId : null;
  useEffect(() => {
    if (!id) return;
    let live = true;
    loadPlacePhoto(id, key, undefined, 1170).then(image => {
      if (live) setLoaded({ id, image });
    });
    return () => { live = false; };
  }, [id]);
  if (id && loaded?.id !== id) return null;
  if (id && loaded?.image) return loaded.image;
  return photo?.name ? { url: placesPhotoUrl(photo.name, key, 1170), fromNext: true, ...creditOf(photo) } : null;
}

function CoverPhoto({ image }) {
  const [failed, setFailed] = useState(false);
  if (failed) return null;
  return <>
    <img className="rt-landscape" src={image.url} alt="" onError={() => setFailed(true)} />
    <GoogleCredit credits={image.credits} source={image.source} />
  </>;
}

function HomeSheet({ title, close, children }) {
  const ref = useRef(null);
  useLayoutEffect(() => {
    const sheet = ref.current;
    sheet.showModal();
    (sheet.querySelector('input') ?? sheet.querySelector('h2')).focus({ preventScroll: true });
    return () => sheet.close();
  }, []);
  return <dialog ref={ref} className="rt-sheet" aria-label={title} onCancel={close}
    onClick={e => { if (e.target === e.currentTarget) close(); }}>
    <div>
      <div className="rt-sheet-head"><h2 tabIndex={-1}>{title}</h2><button onClick={close} aria-label="닫기"><FiX /></button></div>
      {children}
    </div>
  </dialog>;
}

function HomeMenu({ loggedIn, close }) {
  const { logout } = useAuth();
  return <HomeSheet title="전체 메뉴" close={close}>
    <div className="rt-options">
      <Link to="/history"><FiBriefcase />내 여행<FiChevronRight /></Link>
      <Link to="/ranking"><FiTrendingUp />랭킹<FiChevronRight /></Link>
      <Link to={loggedIn ? '/mytravel' : withReturn('/login', '/mytravel')}><FiUser />마이페이지<FiChevronRight /></Link>
      <Link to="/?view=intro"><FiInfo />RoutePick 소개<FiChevronRight /></Link>
    </div>
    <div className="rt-links">
      <Link to="/terms">이용약관</Link><Link to="/privacy">개인정보 처리방침</Link>
      <a href={'mailto:' + CONTACT_EMAIL}>문의</a>
      {loggedIn ? <button onClick={() => { close(); logout(); }}>로그아웃</button> : <Link to="/login">로그인</Link>}
    </div>
  </HomeSheet>;
}

function HomeContent({ active, now, open, multiple }) {
  const { stops, stop } = useSchedule(active, now);
  const photos = readShowPhotos();
  const nextId = stop?.place.googlePlaceId;
  const details = useStopDetails(nextId, photos);
  const photo = photos && details?.photos?.[0];
  const firstId = photos && stops?.find(p => p.googlePlaceId && !findDemoPlace(p.googlePlaceId))?.googlePlaceId;
  const cover = useCover(firstId, nextId, photo);
  const name = stop?.place.custom?.name || (nextId && findDemoPlace(nextId)?.name) || details?.displayName?.text;
  const date = active && tripRange(active.trip) + ' · ' + active.day + '일차';
  return <>
    <div className="rt-cover" data-travel={!!active}>
      {cover && <CoverPhoto key={cover.url} image={cover} />}
      <div className="rt-brand">
        <Link to="/"><FiMapPin />RoutePick</Link>
        <button aria-label="장소 검색" onClick={e => open(e, 'search')}><FiSearch /></button>
        <button aria-label="전체 메뉴" aria-haspopup="dialog" onClick={e => open(e, 'menu')}><FiMenu /></button>
      </div>
      <div className="rt-heading">
        {multiple ? <button aria-label={'여행 전환 ' + date} aria-haspopup="dialog" onClick={e => open(e, 'trips')}>
          {date}<span>여행 전환</span><FiChevronDown /></button> : <span>{date || '여행 계획의 시작'}</span>}
        <h1>{active ? active.trip.title || '나의 여행' : '어디로 떠날까요?'}</h1>
      </div>
      <Link className="rt-start" to={active?.to ?? '/history'}>{active ? '오늘 일정 보기' : '여행 계획하기'} <FiArrowRight /></Link>
    </div>
    <div className="rt-next">
      {!active ? <><Link to="/map"><span>장소 찾기</span><strong>가고 싶은 곳부터 담아 보세요</strong></Link><FiSearch /></>
      : stop ? <>
        <Link to={active.to}>
          <span>다음 장소 · {clockText(stop.arrive)}</span>
          <strong>{name || '일정에서 장소 확인'}</strong>
          {stop.leg?.min != null && <small>이전 장소에서 {MODE_NAMES[stop.leg.mode]} {durationText(stop.leg.min)}</small>}
        </Link>
        {photo && !cover?.fromNext && <div><PlacePhoto place={{ photos: [photo], photo_reference: photo.name }} fallback="/noimage.svg" alt="" /></div>}
      </> : <><Link to={active.to}><span>여행 {active.day}일차</span>
        <strong>{stops ? '오늘 일정 · ' + stops.length + '곳' : '오늘 일정 확인하기'}</strong>
        <small>지도와 방문 순서 보기</small></Link><FiArrowRight /></>}
    </div>
  </>;
}

export default function TripHome({ active, now, loggedIn }) {
  const [selected, select] = useState(null);
  const [sheet, setSheet] = useState(null);
  const open = (event, name) => {
    // 터치로 열어도 브라우저가 닫은 뒤 원래 단추로 초점을 돌릴 수 있게 한다.
    event.currentTarget.focus({ preventScroll: true });
    setSheet(name);
  };
  const close = () => setSheet(null);
  const navigate = useNavigate();
  const current = active.find(item => item.routeKey === selected) ?? active[0];
  return <section className="rt-home">
    <HomeContent key={current?.routeKey} active={current} now={now} open={open} multiple={active.length > 1} />
    <div className="rt-create"><strong>새 여행</strong><Link to="/history"><FiPlus />직접 만들기</Link><Link to="/survey/SurveyFirstPage"><FiMap />AI로 짜기</Link></div>
    <nav aria-label="여행 메뉴">
      <Link to="/" aria-current="page"><FiHome />홈</Link><Link to="/history"><FiBriefcase />내 여행</Link>
      <Link to="/map"><FiSearch />장소 찾기</Link><Link to={loggedIn ? '/mytravel' : '/login'}><FiUser />{loggedIn ? '마이' : '로그인'}</Link>
    </nav>
    {sheet === 'menu' && <HomeMenu loggedIn={loggedIn} close={close} />}
    {sheet === 'trips' && <HomeSheet title="여행 전환" close={close}>
      <div className="rt-options">{active.map(({ trip, routeKey, day }) => <button key={routeKey}
        aria-pressed={routeKey === current?.routeKey} onClick={() => { select(routeKey); close(); }}>
        <span>{trip.title || '나의 여행'}<small>{tripRange(trip)} · {day}일차</small></span>
        {routeKey === current?.routeKey && <FiCheck />}
      </button>)}</div>
    </HomeSheet>}
    {sheet === 'search' && <HomeSheet title="장소 검색" close={close}>
      <form onSubmit={e => {
        e.preventDefault();
        const searchKeyword = new FormData(e.currentTarget).get('place').trim();
        if (searchKeyword) navigate('/map', { state: { searchKeyword } });
      }}>
        <input name="place" aria-label="장소명" placeholder="여행지나 맛집 이름" required pattern=".*\S.*" />
        <button aria-label="검색"><FiSearch /></button>
      </form>
    </HomeSheet>}
  </section>;
}
