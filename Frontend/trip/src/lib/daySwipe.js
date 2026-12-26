// 하루 화면을 옆으로 밀어 날짜를 바꾸는 판정. 길이는 px, 시각은 ms이다.
const SLOP = 10; // 이만큼 움직이면 가로인지 세로인지 정한다
const FAR = 64; // 이만큼 밀면 바꾼다
const FLICK = 30; // 짧게 튕길 때는 이만큼이면 된다
const FLICK_MS = 250;
const EDGE = 24; // 화면 양 끝에서 시작한 손짓은 휴대폰의 뒤로 가기다

/**
 * 손짓 하나를 따라가는 함수를 돌려준다. 화면 끝에서 시작했으면 null.
 * 그 함수는 손가락 자리를 받아 { offset: 화면을 옮길 거리, to: 갈 날, ready: 지금 놓으면 바뀌는지 }를 돌려준다.
 * 아직 방향을 모르거나 세로로 움직이기 시작했으면 끝까지 null이다.
 */
export function startSwipe(start, { day, count, width }) {
  if (start.x < EDGE || start.x > width - EDGE) return null;
  let sideways = null;
  return ({ x, y, at }) => {
    const [dx, dy] = [x - start.x, y - start.y];
    const far = Math.abs(dx);
    if (sideways === null && Math.hypot(dx, dy) >= SLOP) sideways = far > Math.abs(dy) * 1.5;
    if (!sideways) return null;
    const to = day - Math.sign(dx);
    if (to < 1 || to > count) return { offset: dx / 4, to, ready: false }; // 더 갈 날이 없다
    return { offset: dx, to, ready: far >= FAR || (far >= FLICK && at - start.at <= FLICK_MS) };
  };
}
