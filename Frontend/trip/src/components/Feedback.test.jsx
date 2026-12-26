import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';

const css = readFileSync(new URL('./Feedback.css', import.meta.url), 'utf8');

it('휴대폰의 하루 일정과 아래 메뉴가 있는 화면에서는 알림이 맨 아래 단추보다 위에 뜬다', () => {
  const rule = css.match(/body:has\(\.rt-day, \.rt-dock\) \.rp-notices\s*{\s*bottom:\s*calc\((\d+)px \+ env\(safe-area-inset-bottom\)\)/);
  expect(Number(rule?.[1])).toBeGreaterThan(78); // 길찾기 줄의 높이
});
