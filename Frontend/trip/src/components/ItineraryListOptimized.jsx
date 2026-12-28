// components/ItineraryListOptimized.jsx
import React, { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { DragDropContext, Droppable, Draggable } from "@hello-pangea/dnd";
import SearchResultItem from "./SearchResultItem";
import LodgingStop from "./LodgingStop";
import LegTime from "./LegTime";
import StayTime from "./StayTime";
import DayTotal from "./DayTotal";
import NeedMark from "./NeedMark";
import MapLink from "./MapLink";
import { ask } from "../lib/ask";
import { moveQuestion, spotOf } from "../lib/dayDrop";
import { clockText, dayTime, durationText } from "../lib/dayTime";
import { dayEnds } from "../lib/lodging";
import { googlePlaceIdOf } from "../lib/itinerary";
import { directionsLink, placeLink } from "../lib/mapLinks";
import { isDated, knownHours, visitProblem } from "../lib/openingHours";
import { subscribe, timeBetween, timesVersion } from "../lib/routeTimes";
import { UNASSIGNED_COLOR } from "../lib/routePalette.js";
import "./DayTimeline.css";
import "./DayMove.css";

const ItineraryListOptimized = ({
  dayColors,
  onlyDay,
  showPhoto = true,
  calendar,
  addDay,
  itineraryByDay,
  removeFromItinerary,
  onSelectDay,
  onSelectPlace,
  onAssignDay,
  lockedIds,
  onToggleLock,
  renderPlans, // 날짜 제목 아래에 그 날의 안을 견주는 목록을 그린다
  renderMissed, // 하루 합계 아래에 지금 안에서 빠진 선택 장소를 그린다
  busy,
  isToggleOptimized,
  dayInfo,
  onPickLodging, // 읽기 전용 상세 화면은 숙소 단추를 두지 않는다
  onRemoveLodging,
  onChangeTime, // (dayKey, index, { travel | returnTravel | stayMin }). 없으면 시간을 읽기만 한다
  onChangeDayTime, // (dayKey, { startTime | endTime })
  onChangeNeed, // (dayKey, index, optional). 없으면 필수·선택을 읽기만 한다
  mapLinks = false, // Google 지도와 길찾기를 여는 링크를 둔다. 저장한 일정에서만 켠다
  phonePlan = false,
  basketOpen,
  onToggleBasket,
  inEditor = false,
}) => {
  useSyncExternalStore(subscribe, timesVersion, timesVersion); // 경로 선이 이동 시간을 받으면 다시 그린다
  const [expandedId, setExpandedId] = useState(null);
  const [restFrom, setRestFrom] = useState(null); // 남은 시간을 펼친 장소의 id
  const now = useRef(null); // 날짜를 묻는 사이 일정이 바뀌면 바뀐 일정에서 옮긴다
  useEffect(() => { now.current = { itineraryByDay, onAssignDay }; });
  // 1) 방어 코드
  if (!itineraryByDay) return null;

  const dayKeys = Object.keys(itineraryByDay)
    .filter(key => key !== 'day0')
    .sort((a, b) => Number(a.slice(3)) - Number(b.slice(3)));
  const pending = itineraryByDay.day0?.length > 0;
  const movable = inEditor && (pending || Object.values(itineraryByDay).flat().length > (dayKeys.length > 1 ? 0 : 1));
  const askDay = async (place, from) => {
    const day = await ask(moveQuestion({ place, from, days: dayKeys, itinerary: itineraryByDay, calendar }));
    const source = day && spotOf(now.current.itineraryByDay, place.id);
    if (source) now.current.onAssignDay(source, day);
  };
  const renderPlaces = (dayKey, dayPlaces, time, problems = []) => (
    <Droppable droppableId={dayKey} type="PLACE">
      {(listProvided, snapshot) => (
        <div
          ref={listProvided.innerRef}
          className="day-places"
          data-drop-target={snapshot.isDraggingOver || undefined}
          {...listProvided.droppableProps}
        >
          {dayPlaces.length === 0 && (
             <div className="day-empty">
               {!inEditor ? "정해진 장소가 없어요" : pending ? "여기로 끌어 놓기" : "장소를 추가해주세요"}
             </div>
          )}

          {dayPlaces.map((place, index) => (
            <Draggable
              key={place.id}
              draggableId={String(place.id)}
              index={index}
              isDragDisabled={!inEditor}
              disableInteractiveElementBlocking // 번호 단추를 끄는 자리로 쓴다. 다른 단추는 끄는 자리가 아니다
            >
              {(placeProvided, placeSnapshot) => (
                <div
                  data-expanded={phonePlan ? expandedId === place.id : undefined}
                  data-stop-id={encodeURIComponent(place.id)}
                  className={`place-item ${
                    placeSnapshot.isDragging ? "dragging" : ""
                  }`}
                  ref={placeProvided.innerRef}
                  {...placeProvided.draggableProps}
                  onKeyDown={event => {
                    const { target: focused, currentTarget: row } = event; // 초점은 번호에 있다
                    if (dayKey !== 'day0' || placeSnapshot.isDragging || (focused !== row && !focused.classList.contains('rp-grip')) ||
                        event.altKey || event.metaKey || event.ctrlKey || event.shiftKey) return;
                    const target = `day${event.key}`;
                    if (!dayKeys.includes(target)) return;
                    event.preventDefault();
                    onAssignDay({ day: dayKey, index }, target);
                  }}
                  onClick={(e) => {
                    e.stopPropagation();
                    onSelectPlace?.(place, dayKey, index); // 읽기 전용 상세 화면은 넘기지 않는다
                  }}
                >
                  {time?.stops[index].leg && (
                    <LegTime key={time.stops[index].leg.from.id} leg={time.stops[index].leg} busy={busy}
                      link={mapLinks && directionsLink(time.stops[index].leg)}
                      onChange={onChangeTime && (travel => onChangeTime(dayKey, index, { travel }))} />
                  )}
                  <div className="rp-stop-card">
                    {time && time.stops[index].arrive !== null && <p className="rp-clock">{clockText(time.stops[index].arrive)}<span> 도착</span></p>}
                    <SearchResultItem showPhoto={showPhoto}
                      place={place}
                      summary={phonePlan && time && (
                        <span className="rp-stop-summary">
                          {time.stops[index].arrive !== null && <time>{clockText(time.stops[index].arrive)}</time>}
                          {durationText(time.stops[index].stayMin)} 머무름
                        </span>
                      )}
                      onIndex={time && (event => { event.stopPropagation(); setRestFrom(restFrom === place.id ? null : place.id); })}
                      indexPressed={restFrom === place.id}
                      index={dayKey === 'day0' ? '' : index + 1}
                      grip={inEditor && {
                        ...placeProvided.dragHandleProps,
                        'aria-keyshortcuts': dayKey === 'day0' ? dayKeys.map(key => key.slice(3)).join(' ') : undefined,
                      }}
                      onDelete={removeFromItinerary}
                      isToggleOptimized={isToggleOptimized}
                    >
                      {phonePlan && (
                        <button type="button" className="rp-stop-more" aria-expanded={expandedId === place.id}
                          aria-label={`${place.name || '장소'} 편집`} onClick={event => {
                            event.stopPropagation();
                            setExpandedId(expandedId === place.id ? null : place.id);
                          }}>•••</button>
                      )}
                      {phonePlan && dayKey === 'day0' && addDay && addDay !== 'day0' && (
                        <button type="button" className="rp-assign" disabled={busy}
                          aria-label={`${place.name || '장소'} ${addDay.slice(3)}일차에 추가`}
                          onClick={event => { event.stopPropagation(); onAssignDay({ day: dayKey, index }, addDay); }}>
                          {addDay.slice(3)}일차에 추가
                        </button>
                      )}
                      {phonePlan && expandedId === place.id && dayKeys.some(key => key !== dayKey) && (
                        <button type="button" className="rp-move-day" disabled={busy}
                          aria-label={`${place.name || '장소'} ${dayKey === 'day0' ? '날짜 정하기' : '다른 날짜로 이동'}`} aria-haspopup="dialog"
                          onClick={event => { event.stopPropagation(); askDay(place, dayKey); }}>
                          {dayKey === 'day0' ? '날짜 정하기' : '다른 날짜로 이동'}
                        </button>
                      )}
                      {inEditor && dayKey !== 'day0' && dayKeys.length > 1 && (
                        <button type="button" className="rp-pin" disabled={busy}
                          aria-label={`${place.name || place.placeName || '장소'} ${dayKey.slice(3)}일차 고정`}
                          aria-pressed={lockedIds.has(place.id)}
                          title={lockedIds.has(place.id) ? '날짜 고정 해제' : '최적화할 때 이 날짜에 고정'}
                          onClick={event => {
                            event.stopPropagation();
                            onToggleLock(place.id);
                          }}>
                          <svg viewBox="0 0 24 24" width="17" height="17" aria-hidden="true" stroke="currentColor"
                            strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" fill="none">
                            <path d="M6 3h12l-2 2v5l3 3v2H5v-2l3-3V5Z" />
                            <path d="M12 15v6" />
                          </svg>
                        </button>
                      )}
                    </SearchResultItem>
                  </div>
                  {problems[index] && <p className="rp-hours-problem">{problems[index]}</p>}
                  <div className="rp-stop-row">
                    {time && (
                      <StayTime stop={time.stops[index]} showRest={restFrom === place.id} busy={busy}
                        onChange={onChangeTime && (stayMin => onChangeTime(dayKey, index, { stayMin }))} />
                    )}
                    {mapLinks && <MapLink href={placeLink(place)} label={`${place.name?.trim() || '장소'} Google 지도에서 보기`}>지도</MapLink>}
                    <NeedMark place={place} busy={busy} onChange={onChangeNeed && (optional => onChangeNeed(dayKey, index, optional))} />
                  </div>
                </div>
              )}
            </Draggable>
          ))}
          {listProvided.placeholder}
        </div>
      )}
    </Droppable>
  );

  // 편집 화면에서는 상단 달력과 목록이 같은 드래그 영역을 공유한다.
  const Scope = inEditor ? React.Fragment : DragDropContext;
  return (
    <Scope>
      {movable && <p className="rp-move-tip">왼쪽 동그라미를 누른 채 끌면 옮길 수 있어요.</p>}
      {pending && (
        <section className="itinerary-wrapper rp-unassigned" aria-label="미지정 장소"
          style={{ '--day-color': UNASSIGNED_COLOR }}>
          {phonePlan ? (
            <button type="button" className="rp-basket-toggle" aria-expanded={basketOpen}
              aria-label={`담은 곳 ${itineraryByDay.day0.length}개`} onClick={onToggleBasket}>
              담은 곳 <b>{itineraryByDay.day0.length}</b><span>{basketOpen && addDay === 'day0' ? '위에서 날짜를 고르세요' : '날짜 미지정'}</span>
              <svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.7" aria-hidden="true"><path d="m3 10 5-5 5 5"/></svg>
            </button>
          ) : <h3>미지정 <span className="rp-count">{itineraryByDay.day0.length}곳</span>
            <span className="rp-key-tip">숫자 1~{dayKeys.length}로 일차 지정</span>
          </h3>}
          {renderPlaces('day0', itineraryByDay.day0)}
        </section>
      )}
      {/* type="DAY"를 추가하여 Day끼리 드래그 가능하게 설정 */}
      <Droppable droppableId="all-days" type="DAY">
        {(provided) => (
          <div
            className="itinerary-wrapper"
            ref={provided.innerRef}
            {...provided.droppableProps}
          >
            {dayKeys.map((dayKey, dayIndex) => {
              if (onlyDay && onlyDay !== dayKey) return null;
              const dayPlaces = itineraryByDay[dayKey] || [];
              const date = calendar?.[Number(dayKey.slice(3)) - 1];
              const night = dayIndex + 1;
              const { start, end } = dayEnds(dayInfo, night, dayKeys.length);
              const { startTime, endTime } = dayInfo?.[dayKey] ?? {};
              const time = dayTime({ places: dayPlaces, start, end, startTime, endTime }, timeBetween);
              const weekday = date?.weekday;
              const hours = time.stops.map(({ place }) => knownHours(googlePlaceIdOf(place)));
              const problems = time.stops.map(({ arrive, leave }, i) => visitProblem(hours[i]?.periods, weekday, arrive, leave, { current: hours[i]?.current, date: date?.iso }));
              const usualProblems = problems.filter((problem, i) => problem && !isDated(hours[i].current, date?.iso)).length;

              return (
                // Day 자체를 Draggable로 감싸기
                <Draggable
                  key={dayKey}
                  draggableId={dayKey}
                  index={dayIndex}
                  isDragDisabled={!inEditor}
                >
                  {(dayProvided, daySnapshot) => (
                    <div
                      className="day-box"
                      data-day={dayKey}
                      data-add-target={dayKey === addDay || undefined}
                      data-timed={(startTime && dayPlaces.length > 0) || undefined}
                      ref={dayProvided.innerRef}
                      {...dayProvided.draggableProps}
                      style={{
                        ...dayProvided.draggableProps.style,
                        '--day-color': dayColors?.[dayIndex % dayColors.length],
                        // 드래그 중일 때 약간의 스타일 변화 (선택사항)
                        opacity: daySnapshot.isDragging ? 0.9 : 1,
                        background: 'white',
                      }}
                    >
                      {/* 모바일 단일 날짜 상세는 TripDay 상단에 이미 날짜가 있다. */}
                      {(!onlyDay || inEditor) && <div
                        className="day-header"
                        onClick={() => onSelectDay && onSelectDay(dayKey)}
                        style={{
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'space-between'
                        }}
                      >
                        <h3 className="day-title" style={{ margin: 0, fontSize: '18px' }}>
                          <span className="rp-stop-title">
                            {dayIndex + 1}일차
                            {date && <span className="rp-stop-date">{inEditor ? `${date.stamp} ${date.weekday}` : date.short}</span>}
                          </span>
                        </h3>
                        {onPickLodging && night < dayKeys.length && (
                          <button type="button" className="rp-lodging-set" disabled={busy} aria-label={`${night}일차 밤 숙소 ${end ? '바꾸기' : '정하기'}`}
                            onClick={event => { event.stopPropagation(); onPickLodging(night); }}>{end ? '숙소 바꾸기' : '숙소 정하기'}</button>
                        )}
                        {inEditor && <span className="rp-count">
                          {dayKey === addDay && <span className="rp-target-label">추가 대상</span>}
                          {dayPlaces.length}곳
                        </span>}
                        {inEditor && dayKeys.length > 1 && <span className="rp-day-grip" {...dayProvided.dragHandleProps}
                          aria-label={`${night}일차 통째로 옮기기`} title="누른 채 끌어 날짜 순서 바꾸기"
                          onClick={event => event.stopPropagation()}>↕</span>}
                      </div>}
                      {(!phonePlan || dayInfo?.[dayKey]?.otherPlans?.length > 0) && renderPlans?.(dayKey)}

                      <LodgingStop place={start} label="출발 숙소" clock={dayPlaces.length > 0 && startTime} link={mapLinks && start && placeLink(start)} />
                      {renderPlaces(dayKey, dayPlaces, time, problems)}
                      {time.back && (
                        <LegTime key={`${time.back.from.id}-${end.id}`} leg={time.back} busy={busy} link={mapLinks && directionsLink(time.back)}
                          onChange={onChangeTime && (returnTravel => onChangeTime(dayKey, dayPlaces.length - 1, { returnTravel }))} />
                      )}
                      <LodgingStop place={end} label="돌아갈 숙소" clock={clockText(time.finish)} link={mapLinks && end && placeLink(end)} busy={busy} removeLabel={`${night}일차 밤 숙소 빼기`}
                        onRemove={onRemoveLodging && (() => onRemoveLodging(night))} />
                      <DayTotal time={time} day={night} problems={problems.filter(Boolean).length} usualProblems={usualProblems} startTime={startTime} endTime={endTime} busy={busy}
                        onChange={onChangeDayTime && (values => onChangeDayTime(dayKey, values))} />
                      {renderMissed?.(dayKey)}
                      {phonePlan && !dayInfo?.[dayKey]?.otherPlans?.length && renderPlans?.(dayKey)}
                    </div>
                  )}
                </Draggable>
              );
            })}
            {provided.placeholder}
          </div>
        )}
      </Droppable>
    </Scope>
  );
};

export default ItineraryListOptimized;
