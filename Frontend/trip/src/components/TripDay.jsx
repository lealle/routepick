import { Fragment, useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { Link } from 'react-router-dom';
import { Map } from '@vis.gl/react-google-maps';
import { FiChevronLeft, FiChevronRight, FiEdit2, FiChevronDown, FiChevronUp, FiCrosshair, FiMap, FiHome, FiMaximize2, FiMinimize2, FiNavigation, FiMoreHorizontal, FiPlus } from 'react-icons/fi';
import { dayTime, durationText, clockText, leftText, MODE_NAMES } from '../lib/dayTime';
import { dayEnds } from '../lib/lodging';
import { subscribe, timeBetween, timesVersion } from '../lib/routeTimes';
import { tripRange } from '../lib/phoneLayout';
import { isDayOver, lastStop, nextStop } from '../lib/today';
import { directionsLink } from '../lib/mapLinks';
import { hasPosition } from '../lib/placeDetails';
import { holdTop } from '../lib/holdTop';
import { keepShowPhotos, readShowPhotos } from '../lib/listPhotos';
import { startSwipe } from '../lib/daySwipe';
import NearbyStops from './NearbyStops';
import MapLink from './MapLink';
import MapRecenter from './MapRecenter';
import PlacePin from './PlacePin';
import PlacePhoto from './PlacePhoto';
import DirectionsPolyline from './DirectionsPolyline';
import { DemoMap } from './DemoPlaces';
import './TripDay.css';

const BLUE = '#145bd5';
const FIT_DAYS = 4; // 좁은 휴대폰에서도 넘치지 않는 날짜 수. 이보다 많으면 날짜 줄은 스크롤된다
const styles = [{ featureType: 'poi', elementType: 'labels', stylers: [{ visibility: 'off' }] }];
const travel = leg => leg?.min == null ? '이동 시간 미정' : MODE_NAMES[leg.mode] + ' ' + durationText(leg.min);
const nameOf = place => place?.name?.trim() || '이름 정보 없음';

// 예전 기본 제목은 표시할 때만 바꾼다. 주소가 불명확하거나 여러 지역이면 특정 도시로 단정하지 않는다.
function displayTitle(schedule, itinerary) {
  const title = schedule?.title?.trim();
  if (title && title !== '나의 멋진 여행') return title;
  const regions = new Set(Object.values(itinerary).flat().map(place =>
    place?.address?.match(/^(?:대한민국\s+)?(서울|부산|대구|인천|광주|대전|울산|세종|제주)(?:특별자치도|특별자치시|특별시|광역시|시)?(?:\s|$)/)?.[1]));
  const [region] = regions;
  const month = Number(schedule?.startDate?.slice(5, 7));
  if (regions.size === 1 && region) return region + ' 여행';
  return month ? month + '월 여행' : '여행 일정';
}

// 목록 자체가 짧아 스크롤이 생기지 않아도 한 번에 펼치고 접는다.
function useDrawer(list, onMap, switchView) {
  const start = useRef(null);
  return {
    onTouchStart(e) {
      const touch = e.touches[0];
      start.current = e.touches.length === 1 && (onMap || !(list.current?.scrollTop > 0))
        ? { x: touch.clientX, y: touch.clientY } : null;
    },
    onTouchCancel() { start.current = null; },
    onTouchEnd(e) {
      const first = start.current;
      start.current = null;
      if (!first) return;
      const touch = e.changedTouches[0];
      const dy = touch.clientY - first.y;
      if (Math.abs(dy) < 44 || Math.abs(dy) < Math.abs(touch.clientX - first.x) * 1.5) return;
      if (onMap && dy < 0) switchView('list');
      if (!onMap && dy > 0) switchView('map');
    },
  };
}

// 일본에서는 앱이 전철과 버스 노선을 받지 못한다(Google Routes가 일본 대중교통을 주지 않음). 노선과 시각은 Google 지도에서 본다.
function Leg({ leg, demo }) {
  const ride = !demo && ['TRANSIT', 'BUS'].includes(leg.mode) && directionsLink(leg);
  return <div className="rt-leg">{travel(leg)}
    {ride && <a className="rt-ride" href={ride} target="_blank" rel="noopener noreferrer"
      aria-label={`${nameOf(leg.from)}에서 ${nameOf(leg.to)}까지 타는 법`}>전철·버스 타는 법</a>}
  </div>;
}

// 하루 화면을 손가락으로 옆으로 밀면 날짜가 바뀐다. page는 손가락을 따라 움직이는 화면이다.
function useDaySwipe({ day, count, onDay }) {
  const page = useRef(null);
  const swipe = useRef(null);
  const moved = useRef(0);
  const from = useRef(0); // 날짜가 바뀐 화면이 들어오기 시작하는 자리
  const [peek, setPeek] = useState(null); // 미는 동안 뒤로 보이는 날 { to, ready }

  const glide = (offset) => {
    page.current.style.transform = '';
    if (!offset || globalThis.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return;
    page.current.animate?.([{ transform: `translateX(${offset}px)` }, { transform: 'none' }], { duration: 220, easing: 'cubic-bezier(.2,.8,.3,1)' });
  };
  useLayoutEffect(() => {
    glide(from.current);
    from.current = 0;
  }, [day]);

  const go = (to, offset = Math.sign(to - day) * 48) => {
    if (to !== day) from.current = offset;
    onDay(to);
  };
  const follow = (e) => swipe.current?.({ x: e.clientX, y: e.clientY, at: e.timeStamp });
  const letGo = () => {
    const offset = moved.current;
    moved.current = 0;
    swipe.current = null;
    setPeek(null);
    return offset;
  };
  const hands = {
    onPointerDown: (e) => {
      if (!e.isPrimary) { glide(letGo()); return; } // 두 손가락은 날짜를 넘기는 손짓이 아니다
      swipe.current = e.pointerType === 'mouse' ? null
        : startSwipe({ x: e.clientX, y: e.clientY, at: e.timeStamp }, { day, count, width: window.innerWidth });
    },
    onPointerMove: (e) => {
      const now = follow(e);
      if (!now) return;
      moved.current = now.offset;
      page.current.style.transform = `translateX(${now.offset}px)`;
      setPeek((last) => (last?.to === now.to && last.ready === now.ready ? last : { to: now.to, ready: now.ready }));
    },
    onPointerUp: (e) => {
      const now = follow(e);
      const offset = letGo();
      if (now?.ready) go(now.to, offset + (now.to - day) * window.innerWidth);
      else glide(offset);
    },
    onPointerCancel: () => glide(letGo()),
  };
  return { page, peek, hands, go };
}

// 선택 핀의 사진이 지도 안에 온전히 그려졌는지 본다. 이름표를 놓지 못하면 data-side가 없어 숨겨진다.
function pinPhotoShown(map) {
  const photo = map?.querySelector('.rt-label[data-active] canvas');
  if (!photo?.closest('[data-side]')) return false;
  const a = photo.getBoundingClientRect(), b = map.getBoundingClientRect();
  return a.width > 0 && a.height > 0 && a.left >= b.left && a.right <= b.right && a.top >= b.top && a.bottom <= b.bottom;
}

// 지도를 옮기거나 핀 배치가 바뀔 때마다 다시 확인한다.
function usePinPhoto(ref, active) {
  const [shown, setShown] = useState(false);
  useEffect(() => {
    const map = ref.current;
    if (!active || !map || typeof MutationObserver === 'undefined') return undefined;
    let frame = null;
    const check = () => {
      frame ??= requestAnimationFrame(() => {
        frame = null;
        setShown(pinPhotoShown(map));
      });
    };
    const changes = new MutationObserver(check);
    changes.observe(map, { subtree: true, childList: true, attributes: true });
    const size = new ResizeObserver(check);
    size.observe(map);
    check();
    return () => {
      changes.disconnect();
      size.disconnect();
      if (frame !== null) cancelAnimationFrame(frame);
    };
  }, [ref, active]);
  return active && shown;
}

function DayMap({ center, stops, start, end, selected, choose, day, expanded, photos, focus }) {
  // 크기나 날짜가 바뀔 때만 범위를 다시 맞춘다. 사진 선택은 경로를 다시 요청하지 않는다.
  const bounds = useMemo(() => ({ [day]: [start, ...stops, end].filter(Boolean) }), [start, stops, end, day]);
  const legs = [start, ...stops, end];
  return <Map defaultCenter={center} defaultZoom={15} gestureHandling="greedy" disableDefaultUI
    clickableIcons={false} styles={styles} isFractionalZoomEnabled>
    <MapRecenter key={expanded ? 'large' : 'small'} center={center} itinerary={bounds} focus={focus} />
    {start && <PlacePin place={start} kind="lodging" />}
    {end && (!start || start.lat !== end.lat || start.lng !== end.lng) && <PlacePin place={end} kind="lodging" />}
    {stops.map((place, index) => <PlacePin key={place.id} trip place={place} kind="stop" day={day}
      order={index+1} color={BLUE} selected={selected === place} showPhotos={expanded && photos}
      optional={place.optional ? true : undefined} onClick={() => choose(place)} action="장소 선택" />)}
    {stops.length > 0 && legs.slice(1).map((to, index) => hasPosition(to) && hasPosition(legs[index]) &&
      <DirectionsPolyline key={index} origin={legs[index]} destination={to} color={BLUE} />)}
  </Map>;
}

function TripDay({ schedule, calendar, itinerary, dayInfo, now, today, center, demo, editTo, children }) {
  const [day, setDay] = useState(today ?? 1);
  const [view, setView] = useState('map');
  const [choice, choose] = useState(null);
  const [photos, setPhotos] = useState(readShowPhotos);
  const list = useRef(null);
  const details = useRef(null);
  const expanded = view === 'large';
  const onMap = view === 'map' || expanded;
  const [datesOpen, setDatesOpen] = useState(false);
  const [focus, setFocus] = useState(null);
  const title = useMemo(() => displayTitle(schedule, itinerary), [schedule, itinerary]);
  const heading = <div className="rt-day-heading"><b title={title}>{title}</b><small>{tripRange(schedule)}</small></div>;

  const map = useRef(null);
  const pinPhoto = usePinPhoto(map, expanded && photos && !demo);
  const key = 'day' + day;
  const stops = itinerary[key] ?? [];
  const { start, end } = dayEnds(dayInfo, day, calendar.length);
  useSyncExternalStore(subscribe, timesVersion, timesVersion);
  const { startTime, endTime } = dayInfo[key] ?? {};
  const time = dayTime({ places: stops, start, end, startTime, endTime }, timeBetween);
  const next = today === day ? nextStop(time, now) : null;
  const chosen = choice && (choice === end || stops.includes(choice)) ? choice : null;
  const over = today === day && !chosen && isDayOver(time, now);
  const tomorrow = over && itinerary['day' + (day + 1)]?.[0];
  // 다음에 갈 곳을 모르거나 하루가 끝났으면 첫 장소로 되돌아가지 않고 마지막으로 도착한 곳을 보인다.
  const selected = chosen ?? (next ?? (today === day ? lastStop(time, now) : null))?.place ?? stops[0];
  const current = time.stops.find(s => s.place === selected) ?? (time.back && { leg: time.back, arrive: time.finish });
  // 모르는 구간이 있으면 남는 시간도 맞지 않는다
  const left = time.leftMin !== null && !time.missing ? leftText(time.leftMin) : null;
  const index = stops.indexOf(selected);
  const { page, peek, hands, go: pickDay } = useDaySwipe({ day, count: calendar.length, onDay: number => {
    setDatesOpen(false);
    setFocus(null);
    if (datesOpen) picker.current?.focus();
    setDay(number);
    choose(null);
  } });
  const menu = useRef(null);
  const picker = useRef(null);
  const dates = useRef(null);
  const currentLabel = Number.isFinite(now) && now >= 1440 ? '진행 중' : '오늘';
  const dateOf = number => [calendar[number-1]?.number, calendar[number-1]?.weekday].filter(Boolean).join(' ');
  const countOf = number => (itinerary['day' + number]?.length ?? 0) + '곳';

  useEffect(() => {
    if (list.current) list.current.scrollTop = 0;
    if (details.current) details.current.scrollTop = 0;
  }, [view, day]);
  // 전체 일정에서는 누른 줄이 이미 보이므로 옮기지 않는다. 지도 아래 목록은 사진이 늦게 들어와 밀려도 고른 곳을 보인다.
  useEffect(() => {
    const item = view === 'list' ? null : list.current?.querySelector('[data-selected="true"]');
    return item ? holdTop(list.current, item) : undefined;
  }, [selected, view, day]);

  const switchView = target => {
    setDatesOpen(false);
    if (target === 'map' && chosen && hasPosition(chosen)) setFocus({ place: chosen });
    setView(target);
  };
  const drawer = useDrawer(view === 'detail' ? details : list, onMap, switchView);
  const single = view === 'list' && stops.length === 1 && !start && !end && !over && !left;
  const direction = !demo && selected && directionsLink({ to: selected, mode: current?.leg?.mode });
  return <div className="rt-day" data-view={view} data-on-map={onMap || undefined} data-pin-photo={pinPhoto || undefined}
    onKeyDown={e => { if (e.key === 'Escape' && datesOpen) { setDatesOpen(false); picker.current?.focus(); } }}
    onPointerDownCapture={e => {
      if (menu.current?.open && !menu.current.contains(e.target)) menu.current.open = false;
      if (datesOpen && !picker.current?.contains(e.target) && !dates.current?.contains(e.target)) setDatesOpen(false);
    }}>
    <div className="rt-top">
      <Link to="/" aria-label="홈으로"><FiChevronLeft /></Link>
      {onMap ? <div className="rt-picker">
        <button aria-label="이전 날" disabled={day === 1} onClick={() => pickDay(day-1)}><FiChevronLeft /></button>
        <button ref={picker} aria-label="여행 날짜 선택" aria-describedby="rt-current" aria-expanded={datesOpen} aria-controls="rt-calendar"
          onClick={() => setDatesOpen(open => !open)}>
          <span id="rt-current"><b>{day}일차</b> {dateOf(day)}{today === day && <em> {currentLabel}</em>}</span>
          {datesOpen ? <FiChevronUp /> : <FiChevronDown />}
        </button>
        <button aria-label="다음 날" disabled={day === calendar.length} onClick={() => pickDay(day+1)}><FiChevronRight /></button>
      </div> : heading}
      {editTo && <Link to={editTo} aria-label="여행 편집"><FiEdit2 /></Link>}
    </div>
    <nav className="rt-dates" id="rt-calendar" ref={dates} hidden={onMap && !datesOpen}
      aria-label="날짜 바로가기" {...(calendar.length <= FIT_DAYS && { ...hands, 'data-swipe': true })}>
      {calendar.map((date, j) => <button key={j} onClick={() => pickDay(j+1)}
        aria-label={`${j+1}일차 ${date?.label ?? ''}${today === j+1 ? ' ' + currentLabel : ''}`}
        aria-current={day === j+1 ? 'date' : undefined}
        ref={el => { if (el && day === j+1 && el.parentElement.scrollWidth > el.parentElement.clientWidth) el.scrollIntoView({ block: 'nearest', inline: 'nearest' }); }}>
        <b>{j+1}일차</b><span>{dateOf(j+1)}{today === j+1 && <em> {currentLabel}</em>}</span></button>)}
    </nav>
    <div className="rt-map" ref={map}>
      {demo ? <DemoMap /> : <DayMap center={center} stops={stops} start={start} end={end}
        selected={selected} choose={choose} day={day} expanded={expanded} photos={photos} focus={focus?.place === selected ? focus : null} />}
      {!demo && hasPosition(selected) && <button className="rt-locate" aria-label="선택한 장소로 이동"
        onClick={() => setFocus({ place: selected })}><FiCrosshair /></button>}
      <button className="rt-zoom" aria-label={expanded ? '지도 축소' : '지도 확대'} onClick={() => setView(expanded ? 'map' : 'large')}>
        {expanded ? <FiMinimize2 /> : <FiMaximize2 />}</button>
    </div>
    <div className="rt-drawer" data-single={single || undefined} data-ended={over || undefined} data-empty={!stops.length || undefined} {...drawer}
      onWheel={e => { if (onMap && e.deltaY > 4 && !menu.current?.open) switchView('list'); }}>
      <div className="rt-strip" data-swipe {...hands}>
        {onMap && heading}
        <strong>{day}일차{!onMap && ' 일정'}</strong><span>{countOf(day)}{time.finish !== null && stops.length > 0 && <em> · {clockText(time.finish)} 끝</em>}</span>
        <button onClick={() => switchView(onMap ? 'list' : 'map')}>
          {onMap ? <>목록 보기<FiChevronUp /></> : <><FiMap />지도 보기</>}</button>
        <details ref={menu}><summary aria-label="일정 메뉴"><FiMoreHorizontal /></summary>
          <div onClick={e => { e.currentTarget.parentElement.open = false; }}>
            <button onClick={() => switchView(view === 'detail' ? 'list' : 'detail')}>{view === 'detail' ? '간단히 보기' : '일정 상세 · 플랜'}</button>
            <button onClick={() => { keepShowPhotos(!photos); setPhotos(!photos); }}>사진 {photos ? '끄기' : '켜기'}</button>
            {day < calendar.length && <button className="rt-day-next" onClick={() => pickDay(day + 1)}>
              <span>다음 날</span><b>{day+1}일차</b><span>{dateOf(day+1)} · {countOf(day+1)}</span><FiChevronRight aria-hidden="true" /></button>}
            {editTo && <Link to="/history">내 일정 목록</Link>}
          </div>
        </details>
      </div>
      <div className="rt-pane" data-swipe {...hands}>
        {peek && calendar[peek.to-1] && <div className="rt-peek" data-side={peek.to > day ? 'next' : 'last'} data-ready={peek.ready || undefined} aria-hidden="true">
        <b>{peek.to}일차</b><span>{dateOf(peek.to)}</span></div>}
        <div className="rt-page" ref={page}>
          {view === 'detail' && <div ref={details} className={photos ? 'rt-details' : 'rt-details rp-compact'}>{children(key, photos)}</div>}
          <div className="rt-stops" ref={list} hidden={view === 'detail'}>
            {start && stops.length > 0 && <div className="rt-row"><div>
              <time>{startTime ?? '미정'}</time><i><FiHome aria-hidden="true" /></i>
              <span><b>{nameOf(start)}</b><small>출발 숙소</small></span>
            </div></div>}
            {time.stops.map(({place, arrive, stayMin, leg}, j) => <Fragment key={place.id}>
              {leg && <Leg leg={leg} demo={demo} />}
              <div className="rt-row" data-selected={selected === place || undefined}>
                <button aria-pressed={selected === place} onClick={() => choose(place)}>
                  <time>{clockText(arrive) ?? '미정'}</time><i>{j+1}</i>
                  <span><b>{nameOf(place)}</b><small data-arrival={onMap ? (clockText(arrive) ?? '시간 미정') : undefined}>{durationText(stayMin)} 머무름{place.optional ? ' · 선택' : ''}</small></span>
                </button>
                {photos && <div className="rt-photo"><PlacePhoto place={place} fallback="/noimage.svg" alt="" /></div>}
              </div>
            </Fragment>)}
            {time.back && <>
              <Leg leg={time.back} demo={demo} />
              <div className="rt-row" data-selected={selected === end || undefined}>
                <button aria-pressed={selected === end} onClick={() => choose(end)}>
                  <time>{clockText(time.finish) ?? '미정'}</time><i><FiHome aria-hidden="true" /></i>
                  <span><b>{nameOf(end)}</b><small>돌아갈 숙소{left && ' · ' + left}</small></span>
                </button>
              </div>
            </>}
            {!time.back && left && <p className="rt-left">돌아갈 시각 {endTime} · {left}</p>}
            {!stops.length && <div className="rt-empty"><p>이날은 담은 장소가 없어요.</p>
              {editTo && <Link className="rt-add" to={editTo}><FiPlus />장소 담으러 가기</Link>}</div>}
          </div>
        </div>
      </div>
      {over ? <div className="rt-foot" data-swipe {...hands}>
        <div>{tomorrow && <small>내일 첫 장소 · {nameOf(tomorrow)}</small>}<b>오늘 일정이 끝났어요</b></div>
        {tomorrow && <button onClick={() => pickDay(day + 1)}>내일 일정</button>}
      </div> : selected && <div className="rt-foot" data-swipe {...hands}>
        <div><small>{next?.place === selected ? '다음 장소' : index >= 0 ? (index+1)+'번째 장소' : '숙소'} · {current?.leg ? travel(current.leg) : clockText(current?.arrive ?? null) || '첫 장소'}</small>
          <b>{nameOf(selected)}</b></div>
        {single && <button className="rt-plan" onClick={() => switchView('detail')}><FiMap />상세 플랜</button>}
        {direction && <MapLink href={direction} label={nameOf(selected)+'까지 길찾기'}><FiNavigation />길찾기</MapLink>}
      </div>}
      {!demo && !over && hasPosition(selected) &&
        <NearbyStops key={day + ':' + selected.id} place={selected} />}
    </div>
  </div>;
}
TripDay.pinPhotoShown = pinPhotoShown; // 테스트용. 화면 검사 도구는 default export만 읽는다
export default TripDay;
