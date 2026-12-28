// 일정 목록에서 끌 수 있는 자리. 손가락이 장소 위에 잠깐 머물렀다가 밀리면 스크롤이 되어야 한다.
import { readFileSync } from 'node:fs';
import { DragDropContext } from '@hello-pangea/dnd';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import ItineraryListNormal from './ItineraryListNormal';
import ItineraryListOptimized from './ItineraryListOptimized';

const place = (id) => ({ id, name: `장소 ${id}`, address: '합성 주소' });
const DAYS = { day1: [place('a'), place('b')], day2: [place('c')] };
const noop = () => {};

const draw = (list) => renderToStaticMarkup(<DragDropContext onDragEnd={noop}>{list}</DragDropContext>);
const editor = (itineraryByDay = DAYS) => draw(<ItineraryListOptimized inEditor itineraryByDay={itineraryByDay} lockedIds={new Set()}
  removeFromItinerary={noop} onSelectDay={noop} onSelectPlace={noop} onAssignDay={noop} onToggleLock={noop}
  onPickLodging={noop} onChangeTime={noop} onChangeDayTime={noop} onChangeNeed={noop} />);
const saved = () => renderToStaticMarkup(<ItineraryListOptimized itineraryByDay={DAYS} isToggleOptimized />);
/** 끌기를 시작할 수 있는 요소의 여는 태그 */
const handles = (html) => html.match(/<[^>]*data-rfd-drag-handle-draggable-id="[^>]*>/g) ?? [];
const classOf = (tag) => tag.match(/class="([^"]*)"/)?.[1] ?? '';

describe('편집 화면의 끄는 자리', () => {
  it('장소는 번호만, 날짜는 옮기기 표시만 끌 수 있다', () => {
    const tags = handles(editor());
    expect(tags).toHaveLength(5); // 날짜 2, 장소 3
    expect(tags.filter((tag) => classOf(tag).includes('result-index'))).toHaveLength(3);
    expect(tags.filter((tag) => classOf(tag).includes('rp-day-grip'))).toHaveLength(2);
  });

  it('번호를 눌러 남은 시간을 보는 단추는 그대로다', () => {
    const [first] = handles(editor()).filter((tag) => tag.startsWith('<button'));
    expect(first).toContain('aria-label="1번째 장소 a부터 남은 시간"');
  });

  it('날짜를 정하지 않은 장소도 번호 자리로 옮기고 숫자 단축키를 읽어 준다', () => {
    const tag = handles(editor({ day0: [place('z')], ...DAYS })).find((item) => item.includes('draggable-id="z"'));
    expect(classOf(tag)).toContain('result-index');
    expect(tag).toContain('aria-label="장소 z 옮기기"');
    expect(tag).toContain('aria-keyshortcuts="1 2"');
  });

  it('옮길 곳이 있을 때만 옮기는 방법을 알린다', () => {
    expect(editor()).toContain('왼쪽 동그라미를 누른 채 끌면');
    expect(editor({ day1: [place('a')] })).not.toContain('rp-move-tip');
  });

  it('전체 순서로 볼 때도 번호만 끌 수 있다', () => {
    const tags = handles(draw(<ItineraryListNormal list={DAYS.day1} removeFromItinerary={noop} onSelectPlace={noop} />));
    expect(tags.map(classOf)).toEqual([expect.stringContaining('result-index'), expect.stringContaining('result-index')]);
  });

  it('전체 순서로 볼 때도 옮기는 방법을 알린다', () => {
    const merged = (list) => draw(<ItineraryListNormal list={list} removeFromItinerary={noop} onSelectPlace={noop} />);
    expect(merged(DAYS.day1)).toContain('번호를 누른 채 끌면');
    expect(merged([place('a')])).not.toContain('번호를 누른 채 끌면');
  });

  it('끌리지 않는 자리에 끌기 표시를 그리지 않는다', () => {
    for (const file of ['./DayTimeline.css', '../pages/ItineraryPanel.css']) {
      expect(readFileSync(new URL(file, import.meta.url), 'utf8')).not.toMatch(/\.result-card[^{}]*::after/);
    }
  });

  it('끄는 자리는 손가락 크기로 넓힌다', () => {
    const css = readFileSync(new URL('./DayTimeline.css', import.meta.url), 'utf8');
    expect(css).toMatch(/\.rp-grip::after\s*{[^}]*inset:\s*-10px/);
    expect(css).toMatch(/\.rp-day-grip\s*{[^}]*width:\s*44px;[^}]*height:\s*44px/);
  });

  it('끌려오는 행이 날짜 탭을 덮지 않고, 날짜 이동 단추는 손가락 크기다', () => {
    const css = readFileSync(new URL('./DayMove.css', import.meta.url), 'utf8');
    const ROW = 5000; // 끌기 라이브러리가 끌려오는 행에 주는 z-index
    expect(Number(css.match(/:has\(\.place-item\.dragging\) \.rp-day-options\s*{[^}]*z-index:\s*(\d+)/)?.[1])).toBeGreaterThan(ROW);
    expect(css).toMatch(/\.rp-move-day\s*{[^}]*min-height:\s*44px/);
  });
});

it('저장한 일정을 볼 때는 아무것도 끌리지 않는다', () => {
  expect(handles(saved())).toHaveLength(0);
});
