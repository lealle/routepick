import { useEffect, useRef, useState } from 'react';
import './DayBar.css';

const HANDS = ['pointerdown', 'wheel', 'keydown'];
const FOLLOW_MS = 250; // 목록을 빠르게 넘기는 동안 지나가는 날마다 지도를 옮기지 않는다

/**
 * 저장한 일정의 목록 위에 붙어 있는 날짜 줄. 날짜를 누르면 목록을 그날로 옮기고 지도에 그날만 보인다. 목록을 밀면 보고 있는 날에 밑줄을 긋는다.
 * view는 지도에 보이는 날 { day, hold }이고 day가 null이면 전체다. 하루만 볼 때 목록을 손으로 다른 날까지 밀면 지도도 따라간다.
 * hold면 목록이 어디에 있든 그날로 두고 손이 닿을 때까지 따라가지 않는다. 짧은 마지막 날이나 지도에서 누른 장소는 목록 맨 위까지 올라오지 못한다.
 * today는 여행 중인 날의 key이고, 그 단추에는 요일 대신 '오늘'을 적는다.
 * days는 [{ key: 'day1', name: '1일차', date, color }]이고 date는 calendarDay의 결과다. list는 날짜 칸(data-day)이 든 요소의 ref다.
 */
const DayBar = ({ days, list, today, view, onView }) => {
  const held = useRef(false);
  const byHand = useRef(false);
  const [current, setCurrent] = useState(view.day ?? days[0].key);
  const [seen, setSeen] = useState(view);
  if (seen !== view) {
    setSeen(view);
    if (view.hold && view.day) setCurrent(view.day);
  }

  useEffect(() => {
    const onHand = () => { held.current = false; byHand.current = true; };
    const onScroll = ({ target }) => {
      if (held.current || !list.current || !(target instanceof Element) || !target.contains(list.current)) return;
      const boxes = [...list.current.querySelectorAll('[data-day]')];
      if (!boxes.length) return;
      // 위에 붙어 있는 줄들의 높이는 날짜 칸의 scroll-margin-top에 있다
      const line = target.getBoundingClientRect().top + parseFloat(getComputedStyle(boxes[0]).scrollMarginTop) + 8;
      const { scrollTop, clientHeight, scrollHeight } = target;
      const atEnd = scrollTop > 0 && scrollTop + clientHeight >= scrollHeight - 2;
      const passed = atEnd ? boxes : boxes.filter((box) => box.getBoundingClientRect().top <= line);
      setCurrent((passed.at(-1) ?? boxes[0]).dataset.day);
    };
    HANDS.forEach((name) => window.addEventListener(name, onHand, true));
    window.addEventListener('scroll', onScroll, true); // 화면 폭에 따라 스크롤하는 요소가 다르다
    return () => {
      HANDS.forEach((name) => window.removeEventListener(name, onHand, true));
      window.removeEventListener('scroll', onScroll, true);
    };
  }, [list]);

  useEffect(() => {
    if (!view.hold) return;
    held.current = true;
    byHand.current = false;
  }, [view]);

  useEffect(() => {
    if (!view.day || view.day === current || !byHand.current) return undefined;
    const timer = setTimeout(() => onView({ day: current }), FOLLOW_MS);
    return () => clearTimeout(timer);
  }, [view, current, onView]);

  const goTo = (key) => {
    onView({ day: key, hold: true });
    list.current?.querySelector(`[data-day="${key}"]`)?.scrollIntoView({ block: 'start', inline: 'nearest' });
  };

  return (
    <div className="day-row" data-all={!view.day || undefined}>
      <button type="button" className="day-all" aria-pressed={!view.day} aria-label="지도에 모든 날짜 보기" onClick={() => onView({ day: null })}>전체</button>
      <nav className="day-bar" aria-label="날짜 바로가기">
        {days.map(({ key, name, date, color }) => (
          <button key={key} type="button" style={{ '--day-color': color }} aria-current={key === current ? 'true' : undefined}
            aria-label={[name, date?.label, key === today && '오늘'].filter(Boolean).join(' ')} onClick={() => goTo(key)}>{key === today ? `${date.day} 오늘` : date?.short ?? name}</button>
        ))}
      </nav>
    </div>
  );
};

export default DayBar;
