// 앱 안의 질문 창(lib/ask.js)에 사용자 대신 답합니다. 한 번에 한 사람만 답하므로 새로 부르면 앞의 것을 그만둡니다.
import { getQuestion, subscribe } from '../../src/lib/ask.js';

let stop = () => {};

/** reply(질문)이 돌려준 값으로 답합니다. null은 취소입니다. undefined면 답하지 않고 창을 열어 둡니다. */
export function answerWith(reply) {
  stop();
  stop = subscribe(() => {
    const question = getQuestion();
    if (!question) return;
    const value = reply(question);
    if (value !== undefined) question.answer(value);
  });
}
