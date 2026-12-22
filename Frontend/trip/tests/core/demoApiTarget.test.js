// vite.config.js의 실제 프록시 대상이 로컬 개발 API일 때만 예제 모드를 허용해, 합성 장소가 외부 서버로 가지 않게 합니다.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as demo from '../../src/lib/demoPlaces.js';

const FLAG = 'import.meta.env.ROUTEPICK_LOCAL_API';
const source = readFileSync(new URL('../../vite.config.js', import.meta.url), 'utf8')
  .replace(/^import .*$/gm, '').replace('export default', 'return');

// 설정 파일의 실제 코드를 실행합니다. Vite와 플러그인만 가짜입니다.
function configure(target, command = 'serve') {
  const env = target === undefined ? {} : { ROUTEPICK_API: target };
  const config = new Function('defineConfig', 'react', 'process', 'isLocalApi', source)((c) => c, () => null, { env }, demo.isLocalApi);
  const { server, define = {} } = typeof config === 'function' ? config({ command }) : config;
  return { target: server.proxy['/sts'].target, define };
}

const envFor = (target) => ({ DEV: true, MODE: 'docker', ROUTEPICK_LOCAL_API: JSON.parse(configure(target).define[FLAG] ?? 'false') });
const allowed = (target) => demo.isDemoMode(envFor(target), 'localhost');

test('대상을 지정하지 않으면 예제 모드를 켜지 않고 지정하라고 안내한다', () => {
  for (const target of [undefined, '']) {
    assert.equal(allowed(target), false);
    assert.equal(demo.isApiTargetUnconfirmed(envFor(target)), true);
    assert.equal(configure(target).target, 'http://localhost:8080'); // 지도 키를 쓰는 일반 개발 서버의 기본값은 그대로
  }
});

test('안내는 키 없는 docker 모드 개발 서버에서만 나온다', () => {
  const env = envFor(undefined);
  for (const other of [{ DEV: false }, { MODE: 'development' }, { VITE_GOOGLE_MAPS_API_KEY: 'test-only' }, { ROUTEPICK_LOCAL_API: true }]) {
    assert.equal(demo.isApiTargetUnconfirmed({ ...env, ...other }), false, JSON.stringify(other));
  }
});

test('직접 지정한 내 PC 주소, Docker 예제의 api 서비스는 예제 모드를 쓴다', () => {
  for (const target of ['http://localhost:8080', 'http://127.0.0.1:8190', 'http://[::1]:8080/', 'http://api:8080']) {
    assert.equal(allowed(target), true, target);
    assert.equal(demo.isApiTargetUnconfirmed(envFor(target)), false, target);
  }
});

test('외부이거나 모호한 대상은 프록시는 그대로 두고 예제 모드만 끈다', () => {
  for (const target of [
    'https://routepick.example', 'http://routepick.example:8080', 'http://192.168.0.10:8080', 'http://0.0.0.0:8080',
    'http://localhost.example:8080', 'http://127.0.0.1.example:8080', 'http://notlocalhost:8080', 'http://api.example:8080',
    'http://api', 'http://api:80', 'http://api:18080', 'https://api:8080', 'https://localhost:8080', '//localhost:8080', 'localhost:8080',
    'http://localhost@routepick.example', 'http://localhost:8080@routepick.example', 'http://user:pw@localhost:8080',
    'http://localhost\\@routepick.example', 'http://localhost:8080/api', 'http://localhost:8080?x=1', 'http://localhost:8080#x',
    ' http://localhost:8080', 'http://localhost:8080\n', 'http://localhost:', 'http://2130706433:8080',
  ]) {
    assert.equal(allowed(target), false, JSON.stringify(target));
    assert.equal(demo.isApiTargetUnconfirmed(envFor(target)), true, JSON.stringify(target));
    assert.equal(configure(target).target, target);
  }
});

test('클라이언트에는 참·거짓만 전달하고 빌드에는 아무것도 넣지 않는다', () => {
  assert.deepEqual(configure('http://user:pw@routepick.example').define, { [FLAG]: 'false' });
  assert.deepEqual(configure('http://localhost:8080').define, { [FLAG]: 'true' });
  assert.deepEqual(configure('http://localhost:8080', 'build').define, {});
});
