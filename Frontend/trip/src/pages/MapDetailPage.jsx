// MapDetailPage.jsx
import TripDay from '../components/TripDay';
import { watchSize, phoneSize } from '../lib/phoneLayout';
import React, { useCallback, useSyncExternalStore, useEffect, useMemo, useRef, useState } from 'react';
import { Map, APIProvider } from '@vis.gl/react-google-maps';
import PlacePin from '../components/PlacePin';
import LodgingLayer from '../components/LodgingLayer';
import RouteLegend from '../components/RouteLegend';
import MapRecenter from '../components/MapRecenter';
import ItineraryListOptimized from '../components/ItineraryListOptimized';
import DayBar from '../components/DayBar';
import DayPlans from '../components/DayPlans';
import MissedStops from '../components/MissedStops';
import TodayBar from '../components/TodayBar';
import { DemoMap } from '../components/DemoPlaces';
import DirectionsPolyline from '../components/DirectionsPolyline';
import './MapPage.css';
import { Link, useNavigate } from "react-router-dom";
import { useParams } from 'react-router-dom'; // ★ 필수 import
// 12.17 수정
import Button from 'react-bootstrap/Button';
import { scrollToStop } from '../lib/scrollToStop';
import { switchPlan } from '../lib/dayPlans';
import { writtenEnd } from '../lib/dayTime';
import { calendarDay, daySpan, localDate, sortedDayKeys } from '../lib/itinerary';
import { dayEnds, lodgingsOf } from '../lib/lodging';
import { hasOptional } from '../lib/needs';
import { holdTop } from '../lib/holdTop';
import { lateMinute, tripDayOn } from '../lib/today';

const CUSTOM_COLOR = "#6C5CE7";
const CLOCK_MS = 15 * 1000;

const MapDetailPage = ({
  scheduleData,
  itineraryByDay: savedItinerary, // 저장할 때 고른 안
  dayInfo: savedDayInfo, // 날짜별 숙소와 다른 안. 모양은 lib/dayInfo.js에 있다
  mapCenter,
  DAY_COLORS,
  API_KEY,
  demo, // 키 없는 로컬 예제 모드
  isOwner, // 이 일정을 만든 사람이 보고 있는지
}) => {
  const { id } = useParams();
  const navigate = useNavigate();
  // 여기서 바꿔 본 안은 저장하지 않는다.
  const [picked, setPicked] = useState({});
  const itineraryList = useRef(null);
  const { itinerary: itineraryByDay, dayInfo } = useMemo(() => Object.entries(picked)
    .reduce((state, [day, plan]) => switchPlan(state, day, plan), { itinerary: savedItinerary, dayInfo: savedDayInfo, locks: new globalThis.Map() }),
  [picked, savedItinerary, savedDayInfo]);
  const dayKeys = sortedDayKeys(itineraryByDay);
  const calendar = dayKeys.map((_, i) => calendarDay(scheduleData?.startDate, i));
  const showNeeds = hasOptional(itineraryByDay, dayInfo);

  // 여행 중에는 오늘부터 보인다. 분이 바뀔 때만 다시 그리고, 화면을 켜 둔 채 날이 바뀌면 다음 날로 옮긴다. 떠나기 전에 열어 둔 화면도 첫날이 되면 1일차로 옮긴다.
  const [now, setNow] = useState(() => new Date());
  // 마지막 날 일정이 자정을 넘기면 끝날 때까지 그날이 오늘이다. 다른 안을 눌러 봐도 바뀌지 않게 저장한 안으로 본다.
  const { startDate, endDate } = scheduleData ?? {};
  const lastDay = daySpan(startDate, endDate);
  const end = useMemo(() => writtenEnd({ ...savedDayInfo?.[`day${lastDay}`], ...dayEnds(savedDayInfo, lastDay, lastDay),
    places: savedItinerary[`day${lastDay}`] ?? [] }), [savedItinerary, savedDayInfo, lastDay]);
  const late = lateMinute(startDate, endDate, now, end);
  const clock = late ?? now;
  const tripDay = late === null ? tripDayOn(startDate, endDate, now) : lastDay;
  const today = tripDay && itineraryByDay[`day${tripDay}`] ? tripDay : null;
  const isTravelling = today !== null;
  const isWaiting = startDate > localDate(now);
  // 여행이 끝나 오늘이 없어져도 보던 날을 1일차나 전체로 되돌리지 않는다.
  const [lastToday, setLastToday] = useState(today);
  if (isTravelling && today !== lastToday) setLastToday(today);
  const openDay = today ?? lastToday;
  useEffect(() => {
    if (!isTravelling && !isWaiting) return undefined;
    const minuteOf = (date) => Math.floor(date / 60000);
    const timer = setInterval(() => setNow((last) => { const next = new Date(); return minuteOf(next) === minuteOf(last) ? last : next; }), CLOCK_MS);
    return () => clearInterval(timer);
  }, [isTravelling, isWaiting]);
  useEffect(() => {
    const list = itineraryList.current;
    const box = today && list?.querySelector(`[data-day="day${today}"]`);
    return box ? holdTop(list, box) : undefined;
  }, [today]);
  // 지도에 보이는 날. 고르기 전에는 여행 중이면 오늘, 아니면 전체다. 날이 바뀌면 전체를 고른 때를 빼고 새 오늘을 보인다.
  const [chosen, setChosen] = useState(null);
  const showDay = useCallback((next) => setChosen({ ...next, on: openDay }), [openDay]);
  const view = useMemo(() => (chosen && (chosen.day === null || chosen.on === openDay) ? chosen : { day: openDay && `day${openDay}` }), [chosen, openDay]);
  const mapDay = itineraryByDay[view.day]?.length ? view.day : null; // 갈 곳이 없는 날에는 전체를 보인다
  const shownPlaces = mapDay && itineraryByDay[mapDay];
  // 지도는 보이는 날의 장소에 맞춘다. 다른 날의 안을 바꿔 봐도 옮기지 않는다.
  const onlyDay = useMemo(() => (mapDay ? { [mapDay]: shownPlaces } : null), [mapDay, shownPlaces]);
  const openStop = (dayKey, place) => {
    if (mapDay) showDay({ day: dayKey, hold: true });
    scrollToStop(itineraryList.current, place.id);
  };
  // 예제 모드에서는 Google 지도 스크립트를 불러오지 않는다.
  const Provider = demo ? React.Fragment : APIProvider;
  const providerProps = demo ? {} : { apiKey: API_KEY, libraries: ["places"] };

  const phone = useSyncExternalStore(watchSize, phoneSize, () => false);
  const renderList = (onlyDay, showPhoto = true) => (
    <ItineraryListOptimized onlyDay={onlyDay} showPhoto={showPhoto}
      itineraryByDay={itineraryByDay}
      dayInfo={dayInfo}
      setItineraryByDay={() => {}} // 읽기 전용이라 빈 함수 전달
      removeFromItinerary={() => {}} // 삭제 불가
      dayColors={DAY_COLORS}
      isToggleOptimized={true} // 항상 최적화(보기) 모드
      calendar={calendar}
      mapLinks={!demo} // 예제 장소는 Google 지도에 없다
      renderPlans={(day) => <DayPlans day={day} state={{ itinerary: itineraryByDay, dayInfo }} count={dayKeys.length}
        onSwitch={(key, plan) => setPicked((prev) => ({ ...prev, [key]: plan }))} />}
      renderMissed={(day) => <MissedStops day={day} state={{ itinerary: itineraryByDay, dayInfo }} count={dayKeys.length} />}
    />
  );

  if (phone) return (
    <Provider {...providerProps}>
      <TripDay key={id + '-' + openDay} schedule={scheduleData} calendar={calendar} itinerary={itineraryByDay}
        dayInfo={dayInfo} now={clock} today={today} center={mapCenter} demo={demo} editTo={isOwner ? '/map/' + id : null}>
        {renderList}
      </TripDay>
    </Provider>
  );

  return (
    <Provider {...providerProps}>
      <div className="mappage-container trip-detail">
        
        {/* ===== 왼쪽 사이드바: 일정 목록만 표시 ===== */}
        <div className="sidebar">
          <div className="sidebar-header" style={{ 
  padding: '20px', 
  borderBottom: '1px solid #d4d4d4', 
  fontFamily: "'Pretendard', 'Noto Sans KR', sans-serif" // 👈 깔끔한 글꼴 지정
}}>
  <nav className="detail-links" aria-label="다른 화면으로 가기">
    <Link to="/">RoutePick 홈</Link>
    {isOwner && <Link to="/history">내 일정 목록</Link>}
  </nav>
  {/* 제목 영역: 더 굵고 꽉 찬 느낌으로 */}
  <div style={{ 
    fontSize: '28px',      
    fontWeight: '800',    // 아주 두껍게
    color: '#1a1a1a', 
    letterSpacing: '-0.5px', // 자간을 좁혀서 세련되게
    marginTop : '10px',
    marginBottom: '10px'   
  }}>
    {scheduleData?.title || "여행 일정"}
  </div>

  <div style={{ 
    display: 'flex', 
    justifyContent: 'space-between', 
    marginTop : '25px', // 간격을 살짝 더 벌림
    alignItems: 'center'
  }}>
    {/* 왼쪽 영역: 항목 이름을 옅게, 데이터를 진하게 */}
    <div style={{ fontSize : '14px', lineHeight: '1.8' }}>
      {/* <div style={{ color: '#666' }}>
        총 이동 경로 <span style={{ color: '#333', fontWeight: '600', marginLeft: '8px' }}>12.5km</span>
      </div>
      <div style={{ color: '#666' }}>
        총 이동 시간 <span style={{ color: '#333', fontWeight: '600', marginLeft: '8px'}}>2시간 30분</span>
      </div> */}
    </div>

    {/* 오른쪽 영역: 날짜를 살짝 흐리지만 정갈하게 */}
    <div style={{ 
      display: 'flex',
      fontSize: '14px', 
      color: '#888', 
      fontWeight: '500',
      letterSpacing: '0px',
      alignItems : 'center'
    }}>
      {scheduleData?.startDate} ~ {scheduleData?.endDate}
    </div>
  </div>
</div>

          {dayKeys.length > 1 && <DayBar list={itineraryList} view={view} onView={showDay} today={late === null && today && `day${today}`} days={dayKeys.map((key, i) => (
            { key, name: `${i + 1}일차`, date: calendar[i], color: DAY_COLORS[i % DAY_COLORS.length] }))} />}
          {today && <TodayBar day={today} date={calendar[today - 1].label} now={clock} itinerary={itineraryByDay}
            dayInfo={dayInfo} count={dayKeys.length} color={DAY_COLORS[(today - 1) % DAY_COLORS.length]} mapLinks={!demo} />}
          <div className="itinerary-tab" ref={itineraryList}>
            {renderList()}
          </div>
          {isOwner && <Button className="btn-optimize" style={{ backgroundColor: CUSTOM_COLOR, borderColor: CUSTOM_COLOR, fontWeight: 'bold' }}
          onClick={() => {
    // /map으로 이동하면서 현재 페이지의 데이터를 들고 가고 싶다면 state에 담아 보냅니다.


    navigate(`/map/${id}`, { 
      state: {
        id : id
      }
    });
  }}  >
                    수정하기
                  </Button>}
        </div>

        {/* ===== 오른쪽 지도 ===== */}
        <div className="map-container">
          {demo ? <DemoMap /> : <Map
            defaultCenter={mapCenter} // 초기 중심값
            defaultZoom={13}
            renderingType="VECTOR"
            isFractionalZoomEnabled
            gestureHandling="greedy"
            disableDefaultUI={false}
          >
            {/* 지도 중심 강제 이동 컴포넌트 */}
            <MapRecenter center={mapCenter} itinerary={onlyDay ?? itineraryByDay} lodgings={onlyDay ? [] : lodgingsOf(dayInfo, dayKeys.length)} />
            <LodgingLayer days={dayKeys} itinerary={itineraryByDay} dayInfo={dayInfo} colors={DAY_COLORS} showRoutes only={mapDay} />

            {/* 일정 마커 및 경로 표시 */}
            {dayKeys.map((dayKey, dayIndex) => {
                const dayPlaces = itineraryByDay[dayKey] || [];
                if (dayPlaces.length === 0) return null;
                const faint = Boolean(mapDay) && dayKey !== mapDay;

                return (
                  <React.Fragment key={dayKey}>
                    {/* A. 마커 표시 */}
                    {dayPlaces.map((place, idx) => (
                      <PlacePin
                        key={`marker-${place.id}-${dayIndex}-${idx}`}
                        place={place} kind="stop" day={dayIndex + 1} order={idx + 1}
                        faint={faint} joins={!mapDay}
                        onClick={() => openStop(dayKey, place)} previewOnClick action="일정 목록에서 보기"
                        color={DAY_COLORS[dayIndex % DAY_COLORS.length]} optional={showNeeds ? place.optional === true : undefined}
                      />
                    ))}

                    {/* B. 경로 그리기 */}
                    {dayPlaces.map((place, idx) => {
                      if (idx === dayPlaces.length - 1) return null; 
                      return (
                        <DirectionsPolyline
                          key={`route-${dayKey}-${idx}`}
                          origin={{ lat: dayPlaces[idx].lat, lng: dayPlaces[idx].lng }}
                          destination={{ lat: dayPlaces[idx + 1].lat, lng: dayPlaces[idx + 1].lng }}
                          color={DAY_COLORS[dayIndex % DAY_COLORS.length]} faint={faint}
                        />
                      );
                    })}
                  </React.Fragment>
                );
              })}
          </Map>}
          {!demo && <RouteLegend days={mapDay ? [mapDay] : dayKeys} itinerary={itineraryByDay} colors={DAY_COLORS} />}
        </div>
      </div>
    </Provider>
  );
};

export default MapDetailPage;
