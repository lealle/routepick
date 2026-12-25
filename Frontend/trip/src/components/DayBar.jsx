import { useEffect, useRef, useState } from 'react';
import './DayBar.css';

const HANDS = ['pointerdown', 'wheel', 'keydown'];

/**
 * 저장한 일정의 목록 위에 붙어 있는 날짜 줄. 누르면 그날로 옮기고, 목록을 밀면 보고 있는 날에 밑줄을 긋는다.
 * days는 [{ key: 'day1', name: '1일차', date, color }]이고 date는 calendarDay의 결과다. list는 날짜 칸(data-day)이 든 요소의 ref다.
 */
const DayBar = ({ days, list }) => {
  const bar = useRef(null);
  const picked = useRef(false); // 짧은 마지막 날은 맨 위까지 올라오지 못한다. 누른 날은 손으로 밀기 전까지 그대로 둔다
  const [current, setCurrent] = useState(days[0].key);

  useEffect(() => {
    const onHand = () => { picked.current = false; };
    const onScroll = ({ target }) => {
      if (picked.current || !list.current || !target.contains?.(list.current)) return;
      const line = bar.current.getBoundingClientRect().bottom + 8;
      const boxes = [...list.current.querySelectorAll('[data-day]')];
      const { scrollTop, clientHeight, scrollHeight } = target;
      const atEnd = scrollTop > 0 && scrollTop + clientHeight >= scrollHeight - 2;
      const passed = atEnd ? boxes : boxes.filter((box) => box.getBoundingClientRect().top <= line);
      setCurrent((passed.at(-1) ?? boxes[0])?.dataset.day);
    };
    HANDS.forEach((name) => window.addEventListener(name, onHand, true));
    window.addEventListener('scroll', onScroll, true); // 화면 폭에 따라 스크롤하는 요소가 다르다
    return () => {
      HANDS.forEach((name) => window.removeEventListener(name, onHand, true));
      window.removeEventListener('scroll', onScroll, true);
    };
  }, [list]);

  const goTo = (key) => {
    picked.current = true;
    setCurrent(key);
    list.current?.querySelector(`[data-day="${key}"]`)?.scrollIntoView({ block: 'start', inline: 'nearest' });
  };

  return (
    <nav className="day-bar" ref={bar} aria-label="날짜 바로가기">
      {days.map(({ key, name, date, color }) => (
        <button key={key} type="button" style={{ '--day-color': color }} aria-current={key === current ? 'true' : undefined}
          aria-label={date ? `${name} ${date.label}` : name} onClick={() => goTo(key)}>{date?.short ?? name}</button>
      ))}
    </nav>
  );
};

export default DayBar;
