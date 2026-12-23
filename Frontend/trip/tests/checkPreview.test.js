// dev/check-preview.mjs가 키 없는 예제 화면의 결함을 잡고, 켜져 있는 개발 서버의 캐시와 포트를 건드리지 않는지 확인합니다.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import process from 'node:process';
import { fileURLToPath } from 'node:url';

const ROOT = fileURLToPath(new URL('../', import.meta.url));
const SCRIPT = readFileSync(new URL('../../../dev/check-preview.mjs', import.meta.url));
const FAKE = new URL('./fakeVite.js', import.meta.url).href;

/** Compose의 web 컨테이너와 같은 방법(표준 입력)과 환경 변수로 실행합니다. */
function run({ fault, env = {} } = {}) {
  const dir = mkdtempSync(join(tmpdir(), 'check-preview-test-'));
  const report = join(dir, 'report.json');
  const clean = Object.fromEntries(Object.entries(process.env).filter(([key]) => !/^(VITE_|ROUTEPICK_|NODE_)/.test(key)));
  try {
    const { status, stdout, stderr } = spawnSync(process.execPath, ['--import', FAKE, '--input-type=module'], {
      cwd: ROOT, input: SCRIPT, encoding: 'utf8', timeout: 60_000,
      env: { ...clean, ROUTEPICK_API: 'http://api:8080', VITE_SALT: 'test', ...env, FAKE_VITE: JSON.stringify({ fault, report }) },
    });
    return { status, output: stdout + stderr, passed: /preview PASS/.test(stdout), seen: JSON.parse(readFileSync(report, 'utf8')) };
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

test('현재 화면은 통과하고, 공용 캐시·포트·외부 요청 없이 끝나며 임시 캐시를 지운다', () => {
  const { status, output, passed, seen } = run();
  assert.equal(status, 0, output);
  assert.equal(passed, true);
  assert.ok(!`${seen.cacheDir}/`.startsWith(`${seen.sharedCacheDir}/`), `공용 캐시를 씁니다: ${seen.cacheDir}`);
  assert.equal(existsSync(seen.cacheDir), false);
  assert.deepEqual([seen.middlewareMode, seen.opensWebSocket, seen.closed, seen.fetches], [true, false, true, []]);
});

const [PLACES, SELECT, SAVE] = [/must list its own places in order/, /must be selectable/, /save button must be shown and enabled/];
const DAY = 'const day = places?.[i];';
for (const [name, reason, file, from, to] of [
  ['모든 장소가 1일차에 뭉치면', PLACES, 'lib/aiClient.js', DAY, 'const day = i === 0 ? places.flat() : [];'],
  ['날짜가 뒤바뀌면', PLACES, 'lib/aiClient.js', DAY, 'const day = places?.[days - 1 - i];'],
  ['하루 안의 표시 순서가 뒤바뀌면', PLACES, 'lib/aiClient.js', DAY, 'const day = places?.[i]?.toReversed();'],
  ['장소가 하나 빠지면', PLACES, 'lib/aiClient.js', DAY, 'const day = places?.[i]?.slice(-1);'],
  ['날짜 제목이 틀리면', PLACES, 'components/ItineraryListOptimized.jsx', 'Day {dayIndex + 1}', 'Day {dayIndex}'],
  ['날짜 선택이 없으면', SELECT, 'pages/MapPage.jsx', '{dayCount > 1 && (', '{false && ('],
  ['고를 수 있는 날짜가 하루뿐이면', SELECT, 'pages/MapPage.jsx', '{DAY_KEYS.map((key, i) => <option', '{DAY_KEYS.slice(1).map((key, i) => <option'],
  ['저장 단추가 비활성이면', SAVE, 'pages/MapPage.jsx', 'onClick={onSaveClick} disabled={isSaving}', 'onClick={onSaveClick} disabled'],
  ['저장 단추가 없으면', SAVE, 'pages/MapPage.jsx', '<button className="btn-save-main" onClick={onSaveClick} disabled={isSaving}>', '<button hidden>'],
  ['키 없는 예제 안내가 없으면', /example notice must replace/, 'pages/MapPage.jsx', '{demo ? <DemoMap /> : <Map', '{demo ? null : <Map'],
  ['Google 주소가 들어가면', /must not refer to Google Maps/, 'components/DemoPlaces.jsx', '<strong>RoutePick', '<img src="https://maps.googleapis.com/x" /><strong>RoutePick'],
]) {
  test(`${name} 실패하고, 그때도 임시 캐시를 지운다`, () => {
    const { status, output, passed, seen } = run({ fault: { file, from, to } });
    assert.match(output, reason);
    assert.deepEqual([status, passed, seen.closed, existsSync(seen.cacheDir)], [1, false, true, false]);
  });
}

test('지도 키가 있는 실제 모드는 이유를 알리며 거부하고 키를 출력하지 않는다', () => {
  const { status, output, passed } = run({ env: { VITE_GOOGLE_MAPS_API_KEY: 'test-only-key' } });
  assert.match(output, /AssertionError.*keyless/);
  assert.deepEqual([status, passed, output.includes('test-only-key')], [1, false, false]);
});

for (const [name, target] of [['미지정', ''], ['외부', 'http://routepick.example']]) {
  test(`API 대상이 ${name}이면 이유를 알리며 거부하고 주소를 출력하지 않는다`, () => {
    const { status, output, passed } = run({ env: { ROUTEPICK_API: target } });
    assert.match(output, /AssertionError.*ROUTEPICK_API/);
    assert.deepEqual([status, passed, output.includes('routepick.example')], [1, false, false]);
  });
}

for (const fault of [{ listen: true }, { connect: true }]) {
  test(`검사 중에 ${fault.listen ? '포트를 열려고' : '밖으로 연결하려고'} 하면 막고 실패한다`, () => {
    const { status, output, passed } = run({ fault });
    assert.match(output, /check-preview must not/);
    assert.deepEqual([status, passed], [1, false]);
  });
}

test('PowerShell이 표준 입력으로 넘겨도 깨지지 않도록 ASCII만 쓴다', () => {
  assert.ok(SCRIPT.every((byte) => byte < 128));
});
