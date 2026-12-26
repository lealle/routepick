// 정보 창의 리뷰: 보려고 누를 때만 리뷰만 조회해 앞의 3개를 보입니다. 조회 코드는 실제이고 Google만 가짜입니다.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { openScreen } from './screenHarness.js';
import { getReviews } from '../../src/lib/mapsPlaces.js';

const review = (n, more) => ({
  text: `글 ${n}`, rating: 4, relativePublishTimeDescription: `${n}주 전`, textLanguageCode: 'ko', originalTextLanguageCode: 'ko',
  authorAttribution: { displayName: `작성자 ${n}`, uri: `https://maps.test/user/${n}`, photoURI: `https://photo.test/${n}` },
  googleMapsURI: `https://maps.test/review/${n}`, ...more,
});
const five = [1, 2, 3, 4, 5].map((n) => review(n));

/** asked는 리뷰 요청 [[ID, 항목]], infos는 장소 정보 요청 [ID], replies는 보류한 리뷰 응답입니다. */
function google({ reviews = five, count = 1234, hold = false } = {}) {
  const asked = [];
  const infos = [];
  const replies = {};
  class Place {
    constructor({ id, requestedLanguage }) { Object.assign(this, { id, requestedLanguage }); }
    async fetchFields({ fields }) {
      if (!fields.includes('reviews')) {
        infos.push(this.id);
        Object.assign(this, { displayName: `가게 ${this.id}`, location: { lat: () => 37, lng: () => 127 }, rating: 4.4, userRatingCount: count, photos: [], types: [] });
        return;
      }
      assert.equal(this.requestedLanguage, 'ko');
      asked.push([this.id, ...fields]);
      if (hold) { const wait = Promise.withResolvers(); replies[this.id] = wait; await wait.promise; }
      this.reviews = reviews;
    }
  }
  return { Place, asked, infos, replies };
}

/** 크기 변화를 지켜보는 요소들. size로 크기를 바꾸고 알린다. */
const watched = new Map();
class ResizeObserver {
  constructor(run) { this.run = run; }
  observe(element) { this.element = element; watched.set(element, this.run); }
  disconnect() { watched.delete(this.element); }
}
const size = (scrollHeight, clientHeight) => watched.forEach((run, element) => { Object.assign(element, { scrollHeight, clientHeight }); run(); });

async function openInfo(place, lib = google()) {
  const props = { place, position: null, visitDate: { label: '12/31 (목)', weekday: '목' }, onAdd: (item) => { props.added = item; return true; }, onClose() {} };
  const ui = await openScreen('components/PlaceInfo.jsx', {
    props, nested: { PlaceReviews: 'components/PlaceReviews.jsx' }, modules: { 'react-google-maps': { useMapsLibrary: () => lib } },
    document: { addEventListener() {}, removeEventListener() {} }, window: { ResizeObserver },
  });
  await ui.settle();
  const show = async (next) => { props.place = next; ui.refresh(); await ui.settle(); };
  return { ui, props, lib, show };
}
const poi = (id) => ({ id, isPOI: true });
const row = (ui) => ui.find('rp-reviews-row')[0];
const items = (ui) => ui.find('rp-review');
const links = (ui) => ui.find('a').map((node) => node.props.href);

test('누르기 전에는 리뷰를 묻지 않고, 누르면 리뷰만 물어 앞의 3개를 차례로 보인다', async () => {
  const { ui, lib } = await openInfo(poi('r1'));
  assert.match(ui.text, /4\.4 리뷰 1,234 ?개 보기/);
  assert.equal(row(ui).props['aria-expanded'], false);
  assert.deepEqual(lib.asked, []);
  assert.equal(items(ui).length, 0);

  await ui.press(row(ui));
  assert.deepEqual(lib.asked, [['r1', 'reviews']], '비싼 등급이므로 다른 항목을 함께 받지 않는다');
  assert.equal(row(ui).props['aria-expanded'], true);
  assert.equal(items(ui).length, 3);
  assert.match(ui.text, /글 1.*글 2.*글 3/);
  assert.doesNotMatch(ui.text, /글 [45]/);
});

test('Google이 요구하는 정렬 기준, 출처, 작성자, 원문 링크를 보인다', async () => {
  const { ui } = await openInfo(poi('r2'));
  await ui.press(row(ui));
  assert.match(ui.text, /관련성 순으로 3 ?개/);
  assert.equal(ui.find('google-maps-text')[0].props.translate, 'no');
  assert.deepEqual(ui.find('img').map((node) => node.props.src), [1, 2, 3].map((n) => `https://photo.test/${n}`));
  for (const n of [1, 2, 3]) {
    assert.match(ui.text, new RegExp(`작성자 ${n}.*${n}주 전`));
    assert.ok(links(ui).includes(`https://maps.test/user/${n}`));
    assert.ok(links(ui).includes(`https://maps.test/review/${n}`));
  }
  assert.equal(ui.find((node) => node.props['aria-label'] === '별점 4점').length, 3);
});

test('번역한 글과 방문한 달을 알리고, 원문 그대로면 알리지 않는다', async () => {
  const { ui } = await openInfo(poi('r3'), google({ reviews: [
    review(1, { originalTextLanguageCode: 'ja' }), review(2, { visitDateYear: 2026, visitDateMonth: 0 }),
  ] }));
  await ui.press(row(ui));
  assert.match(ui.text, /1주 전 · Google 번역/);
  assert.match(ui.text, /2주 전 · 2026년 1월 방문/);
  assert.equal(ui.text.match(/Google 번역/g).length, 1);
  assert.match(ui.text, /관련성 순으로 2 ?개/);
});

test('글, 사진, 별점, 링크가 없는 리뷰도 건너뛰지 않는다', async () => {
  const bare = { authorAttribution: { displayName: '이름만' } };
  const { ui } = await openInfo(poi('r4'), google({ reviews: [bare, review(2)] }));
  await ui.press(row(ui));
  assert.equal(items(ui).length, 2);
  assert.match(ui.text, /이름만/);
  assert.doesNotMatch(ui.text, /undefined|null|NaN/);
});

test('더 보기는 글이 잘린 동안에만 있고, 창의 폭이 바뀌면 다시 잰다', async () => {
  watched.clear(); // 앞의 테스트가 연 화면은 세지 않는다
  const { ui } = await openInfo(poi('v1'), google({ reviews: [review(1)] }));
  await ui.press(row(ui));
  const more = (label) => ui.find((node) => node.type === 'button' && node.props.children === label)[0];
  assert.equal(more('더 보기'), undefined);
  size(400, 90); // 목록을 펼쳐 정보 창이 좁아졌다
  await ui.settle();
  assert.ok(more('더 보기'));
  size(45, 45); // 다시 넓어졌다
  await ui.settle();
  assert.equal(more('더 보기'), undefined);
  size(200, 90);
  await ui.settle();
  await ui.press(more('더 보기'));
  size(200, 200); // 펼치면 잘린 글이 없지만 줄일 수 있어야 한다
  await ui.settle();
  assert.ok(more('줄이기'));
  ui.close();
  assert.equal(watched.size, 0);
});

test('접었다 펴거나 다른 화면에서 다시 열어도 새로고침 전까지 한 번만 묻는다', async () => {
  const { ui, lib } = await openInfo(poi('r5'));
  await ui.press(row(ui));
  await ui.press(row(ui));
  assert.equal(items(ui).length, 0);
  await ui.press(row(ui));
  assert.equal(items(ui).length, 3);
  assert.equal(lib.asked.length, 1);
  const again = await openInfo(poi('r5'));
  await again.ui.press(row(again.ui));
  assert.equal(items(again.ui).length, 3);
  assert.deepEqual(again.lib.asked, []);
});

test('실패하면 알리고, 다시 시도를 누를 때만 다시 묻는다', async () => {
  const lib = google({ hold: true });
  const { ui } = await openInfo(poi('r6'), lib);
  await ui.press(row(ui));
  assert.match(ui.text, /리뷰를 불러오는 중입니다/);
  lib.replies.r6.reject(new Error());
  await ui.settle();
  assert.match(ui.text, /리뷰를 가져오지 못했습니다/);
  assert.equal(lib.asked.length, 1);
  await ui.press(ui.find((node) => node.type === 'button' && node.props.children === '다시 시도')[0]);
  lib.replies.r6.resolve();
  await ui.settle();
  assert.equal(lib.asked.length, 2);
  assert.equal(items(ui).length, 3);
});

test('다른 장소를 열면 접히고, 늦게 온 앞 장소의 리뷰는 보이지 않는다', async () => {
  const lib = google({ hold: true });
  const { ui, show } = await openInfo(poi('r7'), lib);
  await ui.press(row(ui));
  await show(poi('r8'));
  assert.equal(row(ui).props['aria-expanded'], false);
  lib.replies.r7.resolve();
  await ui.settle();
  assert.equal(items(ui).length, 0);
  assert.equal(lib.asked.length, 1);
});

test('받는 동안 접으면 답이 와도 다시 펼치지 않는다', async () => {
  const lib = google({ hold: true });
  const { ui } = await openInfo(poi('r9'), lib);
  await ui.press(row(ui));
  await ui.press(row(ui));
  lib.replies.r9.resolve();
  await ui.settle();
  assert.equal(row(ui).props['aria-expanded'], false);
  assert.equal(items(ui).length, 0);
});

test('받은 리뷰가 없으면 없다고 알린다', async () => {
  for (const [id, reviews] of [['s1', []], ['s2', undefined], ['s3', null]]) {
    assert.deepEqual(await getReviews(google({ reviews: reviews ?? null }), `${id}-raw`), []);
    const { ui } = await openInfo(poi(id), google({ reviews: reviews ?? null }));
    await ui.press(row(ui));
    assert.match(ui.text, /보여 줄 리뷰가 없습니다/);
    assert.doesNotMatch(ui.text, /관련성 순/);
  }
});

test('리뷰가 0개인 장소, 직접 찍은 곳, 예제에는 리뷰 줄이 없다', async () => {
  const none = await openInfo(poi('t1'), google({ count: 0 }));
  assert.match(none.ui.text, /★ 4\.4/, '평점은 그대로 보인다');
  for (const { ui } of [none,
    await openInfo({ id: 'custom-1', isCustom: true, name: '', lat: 35, lng: 138, photos: [] }),
    await openInfo({ id: 'demo-1', name: '예제', lat: 37, lng: 127, rating: 4, reviews: 9 })]) assert.equal(row(ui), undefined);
});

test('일정에 담는 장소에는 리뷰 글이 들어가지 않는다', async () => {
  const { ui, props } = await openInfo(poi('u1'));
  await ui.press(row(ui));
  await ui.press(ui.find((node) => node.type === 'button' && node.props.children === '담기')[0]);
  assert.equal(props.added.reviews, 1234);
  assert.doesNotMatch(JSON.stringify(props.added), /글 1|작성자/);
});
