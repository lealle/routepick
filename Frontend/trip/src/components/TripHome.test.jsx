import { renderToStaticMarkup } from 'react-dom/server';
import { MemoryRouter } from 'react-router-dom';
import { describe, expect, it } from 'vitest';
import TripHome, { TravelNav } from './TripHome';

function home(titles, loggedIn = true) {
  const active = titles.map((title, i) => ({
    trip: { title, startDate: '2026-12-30', endDate: '2027-01-03' },
    day: 2, routeKey: String(i), to: '/mapdetail/' + i,
  }));
  return renderToStaticMarkup(<MemoryRouter>
    <TripHome active={active} loggedIn={loggedIn} now={new Date(2026, 11, 31)} />
  </MemoryRouter>);
}

describe('모바일 여행 홈', () => {
  it('전체 메뉴는 소개 구역으로 이동하는 링크가 아닌 대화상자 단추다', () => {
    expect(home([], false)).toMatch(/<button[^>]*aria-label="전체 메뉴"[^>]*aria-haspopup="dialog"/);
  });

  it('같은 날 두 여행이 있으면 하나의 일정으로 시작하고 전환 단추를 제공한다', () => {
    const html = home(['누마즈', '시즈오카']);
    expect(html).toContain('12.30 - 01.03 · 2일차');
    expect(html).toContain('여행 전환');
    expect(html).toContain('href="/mapdetail/0"');
    expect(html).not.toContain('href="/mapdetail/1"');
    expect(html).toContain('href="/mytravel"');
  });

  it('여행이 없으면 만들기와 로그인으로 갈 수 있고 전환 단추가 없다', () => {
    const html = home([], false);
    for (const path of ['/login', '/map', '/history', '/survey/SurveyFirstPage']) {
      expect(html).toContain('href="' + path + '"');
    }
    expect(html).not.toContain('여행 전환');
    expect(home(['강릉'])).not.toContain('여행 전환');
  });
  it('아래 메뉴의 로그인은 보던 화면으로 돌아오게 한다', () => {
    const nav = (page, loggedIn) => renderToStaticMarkup(<MemoryRouter initialEntries={['/' + page]}>
      <TravelNav page={page} loggedIn={loggedIn} />
    </MemoryRouter>);
    expect(nav('ranking', false)).toContain('href="/login?next=%2Franking"');
    expect(nav('mytravel', false)).toContain('href="/login?next=%2Fmytravel"');
    expect(nav('ranking', true)).toContain('href="/mytravel"');
  });
});
