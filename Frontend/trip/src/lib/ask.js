// 앱 안의 질문 창. 여기서는 질문과 답만 맡고, 그리는 일은 components/AskDialog.jsx가 합니다.
// 브라우저의 confirm·prompt는 쓰지 않습니다. 메신저 안의 브라우저처럼 막힌 곳에서는 창 없이 취소로 끝나,
// 저장이나 이동이 이유 없이 멈춘 것처럼 보입니다.

let question = null;
let serial = 0;
const listeners = new Set();

function publish(next) {
  question = next;
  listeners.forEach((listener) => listener());
}

export const getQuestion = () => question;
export function subscribe(listener) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/**
 * 질문을 띄우고 답을 기다립니다. 취소하면 null이고, 먼저 열린 질문은 취소한 것으로 봅니다.
 * - 기본: 확인하면 true
 * - input(처음 값): 적은 글자. 빈칸만으로는 답할 수 없다
 * - choices([{ value, label, note }]): 고른 value
 */
export function ask({ title, text, ok = '확인', cancel = '취소', input, choices, danger }) {
  question?.answer(null);
  return new Promise((resolve) => {
    const own = { id: ++serial, title, text, ok, cancel, input, choices, danger, answer(value) {
      if (question === own) publish(null);
      resolve(value);
    } };
    publish(own);
  });
}

/** 예·아니요 질문. ok에는 '삭제'처럼 할 일을 적습니다. */
export const askYes = async (text, ok) => (await ask({ text, ok })) === true;
