// 앱 안의 질문 창. 브라우저의 confirm·prompt가 막힌 곳(메신저 안 브라우저)에서도 저장과 이동이 되어야 한다.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { ask, askYes, getQuestion, subscribe } from '../../src/lib/ask.js';

test('질문은 답할 때까지 남고, 확인·취소·고른 값을 그대로 돌려준다', async () => {
  let changes = 0;
  const stop = subscribe(() => { changes += 1; });
  const yes = askYes('나갈까요?', '나가기');
  const question = getQuestion();
  assert.deepEqual([question.text, question.ok, question.cancel], ['나갈까요?', '나가기', '취소']);
  question.answer(true);
  assert.equal(await yes, true);
  assert.deepEqual([getQuestion(), changes], [null, 2]);

  const no = askYes('나갈까요?');
  getQuestion().answer(null);
  assert.equal(await no, false);

  const picked = ask({ title: '어느 날?', choices: [{ value: 'day1', label: '1일차' }] });
  getQuestion().answer('day1');
  assert.equal(await picked, 'day1');
  stop();
});

test('새 질문이 오면 먼저 연 질문은 취소로 끝나고, 늦은 답이 새 질문을 닫지 않는다', async () => {
  const first = ask({ title: '제목', input: '여행' });
  const old = getQuestion();
  const second = askYes('나갈까요?');
  assert.equal(await first, null);
  old.answer('늦은 답');
  assert.equal(getQuestion().text, '나갈까요?');
  getQuestion().answer(true);
  assert.equal(await second, true);
});

test('화면 코드는 브라우저의 confirm·prompt·alert를 부르지 않는다', () => {
  const src = new URL('../../src/', import.meta.url);
  const calls = readdirSync(src, { recursive: true }).filter((file) => /\.(js|jsx)$/.test(file) && !/\.test\./.test(file)).flatMap((file) =>
    readFileSync(new URL(file.replaceAll('\\', '/'), src), 'utf8').split('\n')
      .filter((line) => /(?<![\w.])(?:window\.|view\.|globalThis\.)?(?:confirm|prompt|alert)\(/.test(line) && !/^\s*(?:\/\/|\*)/.test(line))
      .map((line) => `${file}: ${line.trim()}`));
  assert.deepEqual(calls, []);
});
