// 눌러도 아무 일이 없는 링크, 시험용 화면, 콘솔에 남기는 사용자 데이터를 다시 넣지 않습니다.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { globSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { openScreen } from './screenHarness.js';

const SRC = fileURLToPath(new URL('../../src/', import.meta.url));
const sources = globSync('**/*.{js,jsx,ts,tsx}', { cwd: SRC }).map((file) => [file.replaceAll('\\', '/'), readFileSync(`${SRC}/${file}`, 'utf8')]);
const filesWith = (pattern) => sources.filter(([, code]) => pattern.test(code)).map(([file]) => file);

test('아무 데도 가지 않는 링크가 없다', () => assert.deepEqual(filesWith(/href="#"/), []));
test('화면 코드는 console.log를 남기지 않는다', () => assert.deepEqual(filesWith(/console\.log\(/), []));
test('시험용 화면 주소가 없다', () => assert.deepEqual(filesWith(/\/test-spring|\/test-page|\/dashboard/), []));

test('홈의 검색과 AI 설명은 키보드로 누를 수 있는 단추다', async () => {
  const ui = await openScreen('pages/Intro/IntroCommponent.jsx');
  assert.deepEqual([ui.find('search-icon')[0].type, ui.find('search-icon')[0].props.type, ui.find('search-icon')[0].props['aria-label']], ['button', 'submit', '검색']);
  const [info] = ui.find('info-link');
  assert.equal(info.type, 'button');
  await ui.press(info);
  assert.match(ui.text, /AI 톡톡 플래너란/);
});
