import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { FiArrowRight, FiBriefcase, FiCheck, FiChevronDown, FiChevronRight, FiHome, FiInfo, FiMap, FiMapPin, FiMenu, FiPlus, FiSearch, FiTrendingUp, FiUser, FiX } from 'react-icons/fi';
import api from '../pages/Login/axiosConfig';
import { useAuth } from '../pages/Login/AuthContext';
import { dayTime, clockText, durationText, MODE_NAMES } from '../lib/dayTime';
import { findDemoPlace } from '../lib/demoPlaces';
import { loadPlaceTypes } from '../lib/placeDetails';
import { lastStop, nextStop } from '../lib/today';
import { tripRange } from '../lib/phoneLayout';
import { readShowPhotos } from '../lib/listPhotos';
import { creditOf, loadPlacePhoto, placesPhotoUrl } from '../lib/placePhoto';
import { CONTACT_EMAIL } from '../lib/operator';
import { loginPath, withReturn } from '../lib/loginReturn';
import GoogleCredit from './GoogleCredit';
import PlacePhoto from './PlacePhoto';
import './TripHome.css';

const key = import.meta.env.VITE_GOOGLE_MAPS_API_KEY;

// 같은 탭에서 고른 여행. 저장소를 못 쓰는 브라우저에서는 화면 안에서만 유지한다.
const SELECTED = 'rt-home-trip';
function readSelected() {
  try { return JSON.parse(sessionStorage.getItem(SELECTED)); } catch { return null; }
}
function writeSelected(value) {
  try {
    if (value) sessionStorage.setItem(SELECTED, JSON.stringify(value));
    else sessionStorage.removeItem(SELECTED);
  } catch { /* 저장하지 못해도 화면은 그대로 쓴다 */ }
}

// 다음에 갈 곳 { stop, waiting }. 머무는 시간을 적지 않은 곳은 종류마다 기본값이 다른데 일정 응답에는 종류가 없다.
// 하루 목록과 같은 시각이 나오도록 이미 도착한 곳의 종류만 묻고, 받지 못하면 틀릴 수 있는 시각은 보이지 않는다.
// late는 어젯밤부터 이어지는 여행인지다. 그런 여행으로는 Google에 새로 묻지 않고 자정 전에 받은 것만 쓴다(아래 두 훅도 같다).
function useNextStop(places, day, now, late) {
  const [types, setTypes] = useState({}); // { 장소 ID: 종류 목록 }. 받지 못했으면 null
  const time = dayTime({ ...day, places: places.map(place => ({ ...place, types: types[place.googlePlaceId] })) });
  const reached = lastStop(time, now)?.arrive ?? -1;
  const guessed = time.stops.filter(({ place, isUsual, arrive }) => isUsual && place.googlePlaceId && arrive !== null && arrive <= reached)
    .map(({ place }) => place.googlePlaceId);
  const wanted = late ? '' : guessed.filter(id => !(id in types)).join();
  useEffect(() => {
    if (!wanted) return;
    let live = true;
    Promise.all(wanted.split(',').map(async id => [id, await loadPlaceTypes(id, key)]))
      .then(found => { if (live) setTypes(prev => ({ ...prev, ...Object.fromEntries(found) })); });
    return () => { live = false; };
  }, [wanted]);
  if (wanted) return { waiting: true };
  return { stop: guessed.some(id => !types[id]) ? null : nextStop(time, now) };
}

function useSchedule(active, now) {
  const [route, setRoute] = useState(null);
  const [failed, setFailed] = useState(null);
  const [attempt, setAttempt] = useState(0);
  const routeKey = active?.routeKey;
  useEffect(() => {
    if (!routeKey) return;
    let live = true;
    api.get('/sts/api/route/' + routeKey, { _skipLoginRedirect: true })
      .then(({ data }) => {
        if (!live) return;
        if (Array.isArray(data?.places)) setRoute(data);
        else setFailed('error');
      })
      .catch(error => {
        if (live) setFailed([401, 403].includes(error.response?.status) ? 'auth' : 'error');
      });
    return () => { live = false; };
  }, [routeKey, attempt]);
  const day = active?.day;
  const stops = route?.places[day - 1] ?? [];
  const info = route?.days?.[day - 1];
  const start = route?.days?.[day - 2]?.lodging;
  const { stop, waiting } = useNextStop(stops, { startTime: info?.startTime, start, end: info?.lodging }, active?.late ?? now, active?.late != null);
  if (failed) return { failed, retry: () => { setFailed(null); setAttempt(attempt + 1); } };
  if (!route || waiting) return { loading: !!routeKey };
  return { stops, stop, from: start && stop?.leg?.from === start ? '숙소에서' : '이전 장소에서' };
}

function useStopDetails(id, photos, late) {
  const [details, setDetails] = useState(null);
  useEffect(() => {
    if (late || !id || findDemoPlace(id) || !key || !/^[\w-]+$/.test(id)) return;
    const controller = new AbortController();
    fetch('https://places.googleapis.com/v1/places/' + id + '?languageCode=ko', {
      signal: controller.signal,
      headers: { 'X-Goog-Api-Key': key, 'X-Goog-FieldMask': photos ? 'displayName,photos' : 'displayName' },
    }).then(res => res.ok ? res.json() : null).then(data => {
      if (data && !controller.signal.aborted) setDetails({ id, data });
    }).catch(() => {});
    return () => controller.abort();
  }, [id, photos, late]);
  return id && details?.id === id ? details.data : null;
}

// 첫 방문지와 다음 장소가 같으면 이미 받은 사진 정보를 재사용한다.
function useCover(firstId, nextId, photo, late) {
  const [loaded, setLoaded] = useState(null);
  const id = firstId !== nextId ? firstId : null;
  useEffect(() => {
    if (late || !id) return;
    let live = true;
    loadPlacePhoto(id, key, undefined, 1170).then(image => {
      if (live) setLoaded({ id, image });
    });
    return () => { live = false; };
  }, [id, late]);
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

// 받지 못한 사진은 칸까지 없앤다. 깨진 그림이나 출처만 남기지 않는다.
function NextPhoto({ photo }) {
  const [failed, setFailed] = useState(false);
  if (failed) return null;
  return <div><PlacePhoto place={{ photos: [photo], photo_reference: photo.name }} fallback="/noimage.svg" alt=""
    onError={() => setFailed(true)} /></div>;
}

// until은 떠날 때까지 남은 날수다. 여행 중이면 없다.
const dayLabel = ({ day, until }) => !until ? day + '일차' : until === 1 ? '내일 출발' : until + '일 뒤 출발';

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

export function HomeMenu({ loggedIn, close }) {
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

function HomeContent({ active, now, open, multiple, loading, failure, retry }) {
  const { stops, stop, from, loading: detailLoading, failed, retry: retrySchedule } = useSchedule(active, now);
  const photos = readShowPhotos();
  const late = active?.late != null;
  const until = active?.until; // 아직 떠나지 않았으면 지금 시각으로 다음 장소를 고르지 않는다
  const when = until ? '첫날' : '오늘';
  const nextId = until ? null : stop?.place.googlePlaceId;
  const details = useStopDetails(nextId, photos, late);
  const photo = photos && details?.photos?.[0];
  const firstId = photos && stops?.find(p => p.googlePlaceId && !findDemoPlace(p.googlePlaceId))?.googlePlaceId;
  const cover = useCover(firstId, nextId, photo, late);
  const name = stop?.place.custom?.name || (nextId && findDemoPlace(nextId)?.name) || details?.displayName?.text;
  const date = active && tripRange(active.trip) + ' · ' + dayLabel(active) + (late ? ' 진행 중' : '');
  const heading = active ? active.trip.title || '나의 여행' : loading ? '여행을 불러오는 중'
    : failure ? '여행을 불러오지 못했어요' : '어디로 떠날까요?';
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
          {date}<span>여행 전환</span><FiChevronDown /></button> : <span>{date || (loading || failure ? '내 여행' : '여행 계획의 시작')}</span>}
        <h1>{heading}</h1>
      </div>
      <Link className="rt-start" to={active?.to ?? '/history'}>{active ? until ? '일정 보기' : late ? '이어서 보기' : '오늘 일정 보기' : loading || failure ? '내 여행 보기' : '여행 계획하기'} <FiArrowRight /></Link>
    </div>
    <div className="rt-next">
      {loading ? <p role="status">오늘 일정을 확인하고 있어요</p>
      : failure ? <>
        <p role="alert">{failure.message}</p>
        {failure.kind === 'login' && <Link className="rt-again" to="/login">다시 로그인</Link>}
        {failure.canRetry && <button className="rt-again" onClick={retry}>다시 시도</button>}
      </>
      : failed === 'auth' ? <>
        <p role="alert">계정 확인이 필요해요</p>
        <Link className="rt-again" to="/login">다시 로그인</Link>
      </>
      : failed ? <>
        <p role="alert">{when} 일정을 불러오지 못했어요</p>
        <button className="rt-again" onClick={retrySchedule}>다시 시도</button>
      </>
      : detailLoading ? <p role="status">{when} 일정을 불러오는 중</p>
      : !active ? <><Link to="/map"><span>장소 찾기</span><strong>가고 싶은 곳부터 담아 보세요</strong></Link><FiSearch /></>
      : stop && !until ? <>
        <Link to={active.to}>
          <span>다음 장소 · {clockText(late ? stop.arrive - 1440 : stop.arrive)}</span>
          <strong>{name || '일정에서 장소 확인'}</strong>
          {stop.leg?.min != null && <small>{from} {MODE_NAMES[stop.leg.mode]} {durationText(stop.leg.min)}</small>}
        </Link>
        {photo && !cover?.fromNext && <NextPhoto key={photo.name} photo={photo} />}
      </> : <><Link to={active.to}><span>여행 {active.day}일차</span>
        <strong>{stops ? when + ' 일정 · ' + stops.length + '곳' : when + ' 일정 확인하기'}</strong>
        <small>지도와 방문 순서 보기</small></Link><FiArrowRight /></>}
    </div>
  </>;
}

export default function TripHome({ active, now, loggedIn, memberId, loading, failure, retry }) {
  const [selected, select] = useState(readSelected);
  const [sheet, setSheet] = useState(null);
  const open = (event, name) => {
    // 터치로 열어도 브라우저가 닫은 뒤 원래 단추로 초점을 돌릴 수 있게 한다.
    event.currentTarget.focus({ preventScroll: true });
    setSheet(name);
  };
  const close = () => setSheet(null);
  const navigate = useNavigate();
  const chosen = selected && selected.memberId === memberId
    ? active.find(item => item.routeKey === selected.routeKey) : null;
  const current = chosen ?? active[0];
  // 목록을 받은 뒤에도 쓸 수 없는 선택(다른 계정, 끝난 여행)은 지운다.
  const stale = !loading && !failure && !!selected && !chosen;
  useEffect(() => { if (stale) writeSelected(null); }, [stale]);
  return <section className="rt-home">
    <HomeContent key={current?.routeKey} active={current} now={now} open={open} multiple={active.length > 1}
      loading={loading} failure={failure} retry={retry} />
    <div className="rt-create"><strong>새 여행</strong><Link to="/history"><FiPlus />직접 만들기</Link><Link to="/survey/SurveyFirstPage"><FiMap />AI로 짜기</Link></div>
    <TravelNav page="home" loggedIn={loggedIn} />
    {sheet === 'menu' && <HomeMenu loggedIn={loggedIn} close={close} />}
    {sheet === 'trips' && <HomeSheet title="여행 전환" close={close}>
      <div className="rt-options">{active.map(({ trip, routeKey, day, until }) => <button key={routeKey}
        aria-pressed={routeKey === current?.routeKey} onClick={() => {
          const value = { memberId, routeKey };
          select(value);
          writeSelected(value);
          close();
        }}>
        <span>{trip.title || '나의 여행'}<small>{tripRange(trip)} · {dayLabel({ day, until })}</small></span>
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

export function TravelNav({ page, loggedIn }) {
  const location = useLocation();
  const current = name => page === name ? 'page' : undefined;
  return <nav className="rt-dock" aria-label="여행 메뉴">
    <Link to="/" aria-current={current('home')}><FiHome />홈</Link>
    <Link to="/history" aria-current={current('history')}><FiBriefcase />내 여행</Link>
    <Link to="/map"><FiSearch />장소 찾기</Link>
    <Link to={loggedIn ? '/mytravel' : loginPath(location)} aria-current={current('mytravel')}><FiUser />{loggedIn ? '마이' : '로그인'}</Link>
  </nav>;
}
