// 예제 모드는 로컬 개발 서버에서만 켜지고, 합성 장소는 정해진 형식만 인정합니다.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { isDemoMode, isDemoPlace, registerDemoPlaces, searchDemoPlaces } from '../../src/lib/demoPlaces.js';

const DEMO = { DEV: true, MODE: 'docker', ROUTEPICK_LOCAL_API: true };

test('키 없는 docker 모드 개발 서버를 내 PC 주소로 열 때만 예제 모드다', () => {
  for (const host of ['localhost', '127.0.0.1', '[::1]']) assert.equal(isDemoMode(DEMO, host), true, host);
  for (const [env, host] of [
    [DEMO, 'routepick.example'], [DEMO, '192.168.0.10'], [DEMO, 'localhost.example'],
    [{ ...DEMO, DEV: false }, 'localhost'], // 빌드 결과물
    [{ ...DEMO, MODE: 'development' }, 'localhost'],
    [{ ...DEMO, ROUTEPICK_LOCAL_API: false }, 'localhost'], [{ ...DEMO, ROUTEPICK_LOCAL_API: undefined }, 'localhost'],
    [{ ...DEMO, ROUTEPICK_LOCAL_API: 'true' }, 'localhost'],
    [{ ...DEMO, VITE_GOOGLE_MAPS_API_KEY: 'test-only' }, 'localhost'],
  ]) assert.equal(isDemoMode(env, host), false, `${JSON.stringify(env)} ${host}`);
});

test('Google ID나 비슷한 이름은 예제 장소로 보지 않는다', () => {
  assert.ok(isDemoPlace({ id: 101, place_id: 'demo-place-01' }));
  for (const id of ['ChIJdemo-1', 'demo-../x', 'demo-', 'DEMO-1', 101, undefined]) assert.equal(isDemoPlace({ id }), false, String(id));
});

test('검색어로 예제 장소를 찾고, 빈 검색어면 모두 보여준다', () => {
  const all = searchDemoPlaces('');
  assert.ok(all.length >= 6 && all.every((p) => isDemoPlace(p) && p.name.startsWith('[예제]')));
  assert.equal(new Set(all.map((p) => p.id)).size, all.length);
  assert.deepEqual(searchDemoPlaces(' 부산 공원 ').map((p) => p.id), ['demo-place-05']);
  assert.deepEqual(searchDemoPlaces('없는 곳'), []);
});

test('등록 응답이 다른 장소이거나 비어 있으면 실패로 처리한다', async () => {
  for (const data of [null, '<html>', { googlePlaceId: 'demo-place-02' }]) {
    await assert.rejects(registerDemoPlaces({ post: async () => ({ data }) }, searchDemoPlaces('한강')));
  }
});
