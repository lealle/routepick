// 내 일정 화면은 불러오는 중, 일정 없음, 실패를 구분하고 실제 일정만 카드로 보여 줍니다.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { AuthError } from '../../src/lib/authSession.js';
import { httpError, lostConnection, openScreen } from './screenHarness.js';

const PATH = 'pages/History/HistoryComponent.jsx';
const route = (n) => ({ routeId: n, title: `합성 일정 ${n}`, startDate: '2026-12-01', endDate: '2026-12-03', mainPlaceGoogleId: `test-place-0${n}` });
const LIKES = '/sts/api/v1/users/7/likes';
// 서버는 일정 번호를 hashid로만 받고(HashidToLongConverter), 목록에는 원래 번호를 준다.
const likeOf = (n) => `/sts/api/v1/users/7/routes/hash-${n}/likes`;
// likes는 하트 목록 응답이고, 나머지 조회는 get이 답한다.
const open = (get, { likes = () => [], api, ...options } = {}) =>
  openScreen(PATH, { ...options, api: { get: (url) => (url === LIKES ? likes() : get(url)), delete: () => null, ...api } });
const titles = (ui) => ui.find('history-date-title').map((node) => node.props.children);
const hearts = (ui) => ui.nodes.filter(({ type }) => type === 'heart-on' || type === 'heart-off').map(({ type }) => type);
const heartButtons = (ui) => ui.find((node) => node.props.onClick && /^heart-/.test(node.props.children?.type));
const button = (ui, label) => ui.find((node) => node.type === 'button' && node.props.children === label)[0];
const noCard = (ui) => {
  for (const name of ['history-card', 'btn-detail', 'btn-share', 'history-trash-icon']) assert.equal(ui.find(name).length, 0, name);
};

test('불러오는 동안에는 안내만 보이고 카드가 없다', async () => {
  const ui = await open(() => new Promise(() => {}));
  await ui.settle();
  noCard(ui);
  assert.match(ui.text, /불러오는 중/);
  assert.doesNotMatch(ui.text, /아직|못했습니다/);
});

test('일정이 없으면 없다고 알리고, 새 일정 만들기는 그대로 쓸 수 있다', async () => {
  const ui = await open(() => []);
  await ui.settle();
  noCard(ui);
  assert.match(ui.text, /아직 저장한 일정이 없습니다/);
  assert.doesNotMatch(ui.text, /불러오는 중|못했습니다/);
  assert.equal(ui.find((node) => node.props.role === 'alert').length, 0);
  await ui.press(ui.find('history-card2')[0]);
  assert.match(ui.text, /새로운 일정 생성/);
});

for (const [name, error, message, retry] of [
  ['로그인 끊김(401)', () => httpError(401, ''), /로그인/, false],
  ['로그인 갱신 거절', () => new AuthError('AUTH_REQUIRED'), /로그인/, false],
  ['권한 없음(403)', () => httpError(403, ''), /권한/, false],
  ['없는 주소(404)', () => httpError(404), /찾을 수 없/, false],
  ['연결 끊김', () => lostConnection(), /연결/, true],
  ['개발 서버 프록시가 API에 연결하지 못함(본문 없는 500)', () => httpError(500, ''), /연결/, true],
  ['서버 오류(500)', () => httpError(500), /서버/, true],
  ['갱신 서버 중단', () => new AuthError('AUTH_UNAVAILABLE'), /잠시/, true],
]) {
  test(`목록 조회 실패를 빈 목록과 구분한다: ${name}`, async () => {
    let respond = () => { throw error(); };
    const ui = await open(() => respond());
    await ui.settle();
    noCard(ui);
    const [alert] = ui.find((node) => node.props.role === 'alert');
    assert.ok(alert, '실패 안내가 있어야 한다');
    assert.match(ui.text, message);
    assert.doesNotMatch(ui.text, /불러오는 중|아직 저장한/);
    assert.equal(Boolean(button(ui, '다시 시도')), retry);
    if (!retry) return;
    respond = () => [route(1)];
    await ui.press(button(ui, '다시 시도'));
    assert.deepEqual(titles(ui), ['합성 일정 1']);
    assert.equal(ui.find((node) => node.props.role === 'alert').length, 0);
  });
}

test('실패 원인마다 안내가 다르다', async () => {
  const seen = new Set();
  for (const error of [httpError(401, ''), httpError(403, ''), httpError(404), lostConnection(), httpError(500)]) {
    const ui = await open(() => { throw error; });
    await ui.settle();
    seen.add(ui.text);
  }
  assert.equal(seen.size, 5);
});

test('목록이 아닌 응답은 빈 목록이 아니라 실패다', async () => {
  const ui = await open(() => '<!doctype html>');
  await ui.settle();
  noCard(ui);
  assert.doesNotMatch(ui.text, /아직 저장한/);
  assert.equal(ui.find((node) => node.props.role === 'alert').length, 1);
});

test('로그인하지 않았으면 요청을 보내지 않고 로그인을 안내한다', async () => {
  const urls = [];
  const ui = await open((url) => { urls.push(url); return []; }, { user: null });
  await ui.settle();
  assert.deepEqual(urls, []);
  noCard(ui);
  assert.ok(ui.find((node) => node.props.to === '/login').length > 0);
});

test('여행 목록의 상세와 공유 버튼을 일정 이름으로 구분할 수 있다', async () => {
  const ui = await open(() => [route(1), route(2)]);
  await ui.settle();
  for (const [button, action] of [['btn-detail', '자세히 보기'], ['btn-share', '공유하기']]) {
    assert.deepEqual(ui.find(button).map(node => node.props['aria-label']),
      [1, 2].map(n => `합성 일정 ${n} ${action}`));
  }
});

test('실제 일정만 순서대로 그리고, 요청은 한 번이며 상세로 이동한다', async () => {
  const urls = [];
  const ui = await open((url) => { urls.push(url); return [route(3), route(1), route(2)]; });
  await ui.settle();
  assert.deepEqual(urls, ['/member/hash-7']);
  assert.deepEqual(titles(ui), ['합성 일정 3', '합성 일정 1', '합성 일정 2']);
  assert.match(ui.text, /2026\.12\.01 – 2026\.12\.03/);
  await ui.press(ui.find('btn-detail')[1]);
  assert.deepEqual(ui.log.navigate, ['/mapdetail/hash-1']);
});

test('다시 조회하는 동안 기존 카드를 유지하고, 늦게 온 이전 응답은 버린다', async () => {
  const waiting = [];
  const ui = await open(() => new Promise((resolve) => { waiting.push(resolve); }));
  waiting[0]([route(1), route(2)]);
  await ui.settle();
  await ui.press(ui.find('history-trash-icon')[0]); // 삭제하면 목록을 다시 조회한다
  assert.equal(waiting.length, 2);
  assert.deepEqual(titles(ui), ['합성 일정 1', '합성 일정 2']);
  assert.doesNotMatch(ui.text, /불러오는 중/);
  await ui.press(ui.find('history-trash-icon')[0]);
  waiting[2]([route(2)]);
  await ui.settle();
  waiting[1]([route(1), route(2)]);
  await ui.settle();
  assert.deepEqual(titles(ui), ['합성 일정 2']);
});

/** 일정 1, 2가 있는 목록을 엽니다. visible은 서버에 저장된 공개 여부, patched는 보낸 공개 변경 요청입니다. */
async function openShare({ visible = {}, detail, patch, copy = () => true } = {}) {
  const patched = [];
  const ui = await openScreen(PATH, {
    api: {
      get: (url) => {
        if (url.startsWith('/member/')) return [route(1), route(2)];
        return detail ? detail(url) : { isPublic: visible[url] === true };
      },
      patch: (url, body) => {
        patched.push([url, body]);
        if (patch) return patch(url, body);
        visible[url.replace('/visibility', '')] = body.isPublic;
        return { isPublic: body.isPublic };
      },
    },
    window: { location: { origin: 'http://localhost' } },
    document: { execCommand: copy },
  });
  await ui.settle();
  const share = (n) => ui.press(ui.find('btn-share')[n - 1]);
  const link = () => ui.find('input')[0]?.props.value;
  return { ui, patched, share, link };
}
const PUBLISH = '공개하고 링크 만들기';
const UNPUBLISH = '비공개로 되돌리기';

test('공유하기는 누구나 볼 수 있다고 알리고, 취소하면 공개하지 않는다', async () => {
  const { ui, patched, share, link } = await openShare();
  await share(2);
  assert.match(ui.text, /링크를 아는 사람은 누구나/);
  assert.equal(link(), undefined);
  await ui.press(button(ui, '취소하기'));
  assert.deepEqual(patched, []);
  assert.equal(button(ui, PUBLISH), undefined);
  assert.deepEqual(ui.log.alerts, []);
});

test('확인하면 그 일정만 공개하고 공개 상태라는 안내와 링크를 보여 준다', async () => {
  const { ui, patched, share, link } = await openShare();
  await share(2);
  const publish = button(ui, PUBLISH);
  publish.props.onClick(); // 화면이 다시 그려지기 전의 두 번째 누름까지 막아야 한다
  await ui.press(publish);
  assert.deepEqual(patched, [['/hash-2/visibility', { isPublic: true }]]);
  assert.equal(link(), 'http://localhost/mapdetail/hash-2');
  assert.match(ui.text, /공개 상태/);
});

test('공개하기 전과 공개한 뒤에 숙소와 직접 찍은 장소도 보인다고 알린다', async () => {
  const { ui, share } = await openShare({ visible: { '/hash-1': true } });
  for (const n of [1, 2]) {
    await share(n);
    assert.match(ui.text, /숙소와 지도에서 직접 찍은 장소의 이름과 위치도/);
    await ui.press(button(ui, n === 1 ? '닫기' : '취소하기'));
  }
});

test('이미 공개한 일정은 다시 묻지 않고 링크를 보여 준다', async () => {
  const { ui, patched, share, link } = await openShare({ visible: { '/hash-1': true } });
  await share(1);
  assert.equal(link(), 'http://localhost/mapdetail/hash-1');
  await ui.press(button(ui, '닫기'));
  await share(2);
  await ui.press(button(ui, PUBLISH));
  await ui.press(button(ui, '닫기'));
  await share(2);
  assert.equal(link(), 'http://localhost/mapdetail/hash-2');
  assert.equal(patched.length, 1);
});

test('공유 창에서 비공개로 되돌리면 링크를 숨기고, 다시 공유할 때 또 묻는다', async () => {
  const { ui, patched, share, link } = await openShare({ visible: { '/hash-1': true } });
  await share(1);
  await ui.press(button(ui, UNPUBLISH));
  assert.deepEqual(patched, [['/hash-1/visibility', { isPublic: false }]]);
  assert.equal(link(), undefined);
  assert.match(ui.text, /비공개로 되돌렸습니다/);
  await ui.press(button(ui, '닫기'));
  await share(1);
  assert.ok(button(ui, PUBLISH));
});

test('공개 여부를 바꾸지 못하면 창 안에서 알리고 상태를 바꾸지 않는다', async () => {
  for (const patch of [() => { throw httpError(500); }, () => { throw lostConnection(); }, () => '']) {
    const asked = await openShare({ patch });
    await asked.share(1);
    await asked.ui.press(button(asked.ui, PUBLISH));
    assert.equal(asked.ui.find((node) => node.props.role === 'alert').length, 1);
    assert.equal(asked.link(), undefined);
    assert.equal(button(asked.ui, PUBLISH).props.disabled, false);

    const shared = await openShare({ patch, visible: { '/hash-1': true } });
    await shared.share(1);
    await shared.ui.press(button(shared.ui, UNPUBLISH));
    assert.equal(shared.ui.find((node) => node.props.role === 'alert').length, 1);
    assert.equal(shared.link(), 'http://localhost/mapdetail/hash-1');
    assert.doesNotMatch(shared.ui.text, /되돌렸습니다/);
    assert.deepEqual([...asked.ui.log.alerts, ...shared.ui.log.alerts], []);
  }
});

test('공개 여부를 확인하지 못하면 공개하지 않고 먼저 묻는다', async () => {
  const { ui, patched, share } = await openShare({ detail: () => { throw httpError(500); } });
  await share(1);
  assert.ok(button(ui, PUBLISH));
  assert.deepEqual(patched, []);
});

test('늦게 온 다른 일정의 공개 여부는 버린다', async () => {
  const waiting = {};
  const { ui, share, link } = await openShare({ detail: (url) => new Promise((resolve) => { waiting[url] = resolve; }) });
  await share(1);
  await ui.press(button(ui, '닫기'));
  await share(2);
  waiting['/hash-1']({ isPublic: true });
  await ui.settle();
  assert.equal(link(), undefined);
  waiting['/hash-2']({ isPublic: false });
  await ui.settle();
  assert.ok(button(ui, PUBLISH));
});

test('링크 복사는 성공했을 때만 복사했다고 알린다', async () => {
  const fail = () => { throw new Error('복사 차단'); };
  for (const [copy, message] of [[() => true, /링크를 복사했습니다/], [() => false, /복사하지 못했습니다/], [fail, /복사하지 못했습니다/]]) {
    const { ui, share } = await openShare({ visible: { '/hash-1': true }, copy });
    await share(1);
    await ui.press(button(ui, '복사하기'));
    assert.match(ui.text, message);
    assert.deepEqual(ui.log.alerts, []);
  }
});

test('새 일정 창을 다시 열면 전에 고른 날짜가 남지 않는다', async () => {
  const dates = { startDate: '2026-12-10', endDate: '2026-12-12' };
  const ui = await open(() => []);
  await ui.settle();
  const choose = () => { ui.find('calendar')[0].props.onDateSelectComplete(dates); ui.refresh(); };
  const usable = () => button(ui, '확인하기').props.style.pointerEvents === 'auto';
  await ui.press(ui.find('history-card2')[0]);
  choose();
  assert.equal(usable(), true);
  await ui.press(button(ui, '취소하기'));
  await ui.press(ui.find('history-card2')[0]);
  assert.equal(usable(), false);
  await ui.press(button(ui, '확인하기'));
  assert.deepEqual(ui.log.navigate, []);
  choose();
  await ui.press(button(ui, '확인하기'));
  assert.deepEqual(ui.log.navigate, ['/map']);
  assert.deepEqual(ui.log.navigateOptions, [{ state: { schedule: dates } }]);
});

test('하트를 누르면 그 일정만 켜지고 다시 누르면 꺼진다', async () => {
  const ui = await open(() => [route(1), route(2), route(3)]);
  await ui.settle();
  await assert.doesNotReject(ui.press(heartButtons(ui)[0]));
  assert.equal(hearts(ui)[0], 'heart-on');
  await ui.press(heartButtons(ui)[2]);
  assert.deepEqual(hearts(ui), ['heart-on', 'heart-off', 'heart-on']);
  await ui.press(heartButtons(ui)[0]);
  assert.deepEqual(hearts(ui), ['heart-off', 'heart-off', 'heart-on']);
});

test('누르지 않은 일정의 하트는 꺼져 있다', async () => {
  const ui = await open(() => [route(1), route(2)]);
  await ui.settle();
  assert.deepEqual(hearts(ui), ['heart-off', 'heart-off']);
});

test('누른 하트를 서버에 저장하고, 다시 열면 저장한 하트가 켜져 있다', async () => {
  const sent = [];
  const ui = await open(() => [route(1), route(2)], {
    likes: () => [{ likeId: 1, routeId: 2 }],
    api: { place: (url) => { sent.push(['POST', url]); }, delete: (url) => { sent.push(['DELETE', url]); } },
  });
  await ui.settle();
  assert.deepEqual(hearts(ui), ['heart-off', 'heart-on']);
  await ui.press(heartButtons(ui)[0]);
  await ui.press(heartButtons(ui)[1]);
  assert.deepEqual(hearts(ui), ['heart-on', 'heart-off']);
  assert.deepEqual(sent, [['POST', likeOf(1)], ['DELETE', likeOf(2)]]);
});

test('하트를 저장하지 못하면 되돌리고 알린다', async () => {
  const ui = await open(() => [route(1)], { api: { place: () => { throw httpError(500); } } });
  await ui.settle();
  await ui.press(heartButtons(ui)[0]);
  assert.deepEqual(hearts(ui), ['heart-off']);
  assert.match(ui.log.alerts.join(), /하트를 저장하지 못했습니다/);
});

test('다른 창에서 이미 누른 하트는 실패로 보지 않는다', async () => {
  const ui = await open(() => [route(1)], { api: { place: () => { throw httpError(400, { code: 'LIKE_DUPLICATE' }); } } });
  await ui.settle();
  await ui.press(heartButtons(ui)[0]);
  assert.deepEqual(hearts(ui), ['heart-on']);
  assert.deepEqual(ui.log.alerts, []);
});

test('저장을 기다리는 동안 같은 하트를 또 눌러도 요청은 한 번이다', async () => {
  let sent = 0;
  const ui = await open(() => [route(1)], { api: { place: () => { sent++; return new Promise(() => {}); } } });
  await ui.settle();
  await ui.press(heartButtons(ui)[0]);
  await ui.press(heartButtons(ui)[0]);
  assert.equal(sent, 1);
  assert.deepEqual(hearts(ui), ['heart-on']);
});

test('새 일정과 여행별 동작은 키보드로 누를 수 있는 이름 있는 단추다', async () => {
  const ui = await open(() => [route(1)]);
  await ui.settle();
  assert.equal(ui.find('history-card2')[0].type, 'button');
  const names = ui.find('button').map((node) => node.props['aria-label']).filter(Boolean);
  assert.deepEqual(names, ['합성 일정 1 하트', '합성 일정 1 자세히 보기', '합성 일정 1 공유하기', '합성 일정 1 삭제']);
  assert.equal(heartButtons(ui)[0].props['aria-pressed'], false);
});

test('로그인 전에는 조회 실패 대신 내 여행을 확인하는 방법을 안내한다', async () => {
  const ui = await open(() => [], { user: null });
  await ui.settle();
  assert.doesNotMatch(ui.text, /불러오지 못했습니다/);
  assert.match(ui.text, /로그인하고 내 여행/);
});

test('공개 전에는 선택한 여행 이름과 취소를 먼저 보여 준다', async () => {
  const { ui, share } = await openShare();
  await share(2);
  assert.match(ui.text, /합성 일정 2.{0,12}공개할까요/);
  assert.ok(ui.text.indexOf('취소하기') < ui.text.indexOf(PUBLISH));
});

test('여행 표지를 열지 못하면 해당 여행에만 기본 그림을 표시한다', async () => {
  const ui = await open(() => [route(1), route(2)]);
  await ui.settle();
  const photos = () => ui.find(node => node.type === 'photo');
  const [first, second] = photos();
  assert.notEqual(first.props.fallback, second.props.fallback);
  first.props.onError();
  await ui.settle();
  assert.equal(ui.find(node => node.type === 'img' && node.props.src === first.props.fallback).length, 1);
  assert.equal(photos().length, 1);
  assert.equal(photos()[0].props.place.place_id, second.props.place.place_id);
});
