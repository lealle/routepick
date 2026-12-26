import { readFileSync } from 'node:fs';
import { renderToStaticMarkup } from 'react-dom/server';
import { MemoryRouter } from 'react-router-dom';
import { describe, expect, it } from 'vitest';
import TripDay from './TripDay';
import ItineraryListOptimized from './ItineraryListOptimized';

const { pinPhotoShown } = TripDay;
const css = readFileSync(new URL('./TripDay.css', import.meta.url), 'utf8');
// 선택자에 주어진 조각이 모두 든 규칙들의 선언부
const rule = (...parts) => css.split('}').map(r => r.split('{'))
  .filter(([selector, body]) => body && parts.every(part => selector.includes(part)))
  .map(r => r.at(-1)).join(';');

const rect = (left, top, width, height) => ({ left, top, width, height, right: left + width, bottom: top + height });
function map(photo, { placed = true } = {}) {
  const canvas = photo && { getBoundingClientRect: () => photo, closest: () => (placed ? {} : null) };
  return {
    querySelector: selector => (selector === '.rt-label[data-active] canvas' ? canvas : null),
    getBoundingClientRect: () => rect(0, 0, 390, 400),
  };
}

describe('확대 지도의 선택 핀 사진 판정', () => {
  it('지도 안에 놓인 사진만 보이는 것으로 본다', () => {
    expect(pinPhotoShown(map(rect(100, 100, 96, 52)))).toBe(true);
  });

  it('사진이 없거나 이름표를 놓지 못했으면 보이지 않는다', () => {
    expect(pinPhotoShown(map(null))).toBe(false);
    expect(pinPhotoShown(map(rect(100, 100, 96, 52), { placed: false }))).toBe(false);
    expect(pinPhotoShown(map(rect(0, 0, 0, 0)))).toBe(false);
    expect(pinPhotoShown(null)).toBe(false);
  });

  it('지도를 옮겨 사진이 일부라도 잘리면 보이지 않는다', () => {
    for (const photo of [rect(-10, 100, 96, 52), rect(320, 100, 96, 52), rect(100, -1, 96, 52), rect(100, 380, 96, 52)]) {
      expect(pinPhotoShown(map(photo))).toBe(false);
    }
  });
});

describe('모바일 일정 상세 화면', () => {
  const place = { id: 'a', name: '아주 긴 이름의 장소', lat: 35, lng: 138 };
  const html = renderToStaticMarkup(<MemoryRouter>
    <TripDay schedule={{ title: '누마즈', startDate: '2026-12-30', endDate: '2027-01-03' }}
      calendar={[{ number: 30, weekday: '수', label: '12월 30일' }]} itinerary={{ day1: [place] }}
      dayInfo={{}} now={new Date(2026, 11, 1)} today={null} demo>{() => null}</TripDay>
  </MemoryRouter>);

  it('핀 사진을 확인하기 전에는 하단 사진을 그대로 둔다', () => {
    expect(html).toContain('class="rt-photo"');
    expect(html).not.toContain('data-pin-photo');
  });

  it('핀 사진이 보이는 확대 지도에서만 하단 사진을 접고 긴 이름을 줄 바꿈한다', () => {
    expect(rule('[data-view=large]', '[data-pin-photo]', '.rt-photo')).toContain('display:none');
    expect(rule('[data-view=large]', '[data-pin-photo]', '.rt-row b')).toContain('white-space:normal');
    expect(rule('[data-view=large]', '.rt-foot small')).toContain('white-space:normal');
  });

  it('상세 보기는 날짜 제목을 다시 쓰지 않는다', () => {
    const list = onlyDay => renderToStaticMarkup(<ItineraryListOptimized
      onlyDay={onlyDay} itineraryByDay={{ day1: [] }} dayInfo={{}} dayColors={['#145bd5']}
      renderPlans={() => <p>대체 일정</p>} />);
    const detail = list('day1');
    expect(detail).not.toContain('class="day-header"');
    expect(detail).toContain('대체 일정');
    expect(list()).toContain('class="day-header"');
  });

  it('두 목록의 시각과 번호가 같은 파랑이고 상세 사진은 오른쪽에 놓인다', () => {
    expect(rule('.rt-day')).toContain('--blue:#145bd5');
    expect(rule('.rt-row time')).toContain('color:var(--blue)');
    expect(rule('.rt-details', '.rp-clock')).toContain('color:var(--blue)');
    expect(rule('.rt-details', '.result-index')).toContain('color:var(--blue)');
    expect(rule('.rt-details', '.result-photo')).toContain('grid-area:1 / 6 / span 3');
  });
});
