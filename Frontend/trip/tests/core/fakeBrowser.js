// 브라우저의 window 중 방문 기록과 이벤트만 흉내 냅니다. 뒤로 가기는 브라우저처럼 주소를 먼저 바꾸고 나중에 popstate를 보냅니다.
// window에 직접 오는 이벤트는 capture로 등록해도 먼저 불리지 않고 등록한 순서대로 불립니다(Chrome에서 popstate로 확인).
export function fakeWindow({ entries = [{ url: '/', state: { idx: 0 } }], confirm = () => true } = {}) {
  const stack = entries.map((entry) => ({ ...entry }));
  let at = stack.length - 1;
  const listeners = [];
  const same = (type, run, options) => (item) => item.type === type && item.run === run && item.capture === Boolean(options?.capture ?? options);
  const fire = (type, detail = {}) => {
    let stopped = false;
    const event = {
      ...detail, type, defaultPrevented: false, preventDefault() { this.defaultPrevented = true; },
      stopImmediatePropagation() { stopped = true; },
    };
    for (const { run } of listeners.filter((item) => item.type === type)) {
      if (!stopped) run(event);
    }
    return event;
  };
  const urlPart = (part) => new URL(stack[at].url, 'http://localhost')[part];
  return {
    confirm, fire, listeners, url: () => stack[at].url,
    addEventListener(type, run, options) {
      if (!listeners.some(same(type, run, options))) listeners.push({ type, run, capture: Boolean(options?.capture ?? options) });
    },
    removeEventListener(type, run, options) {
      const index = listeners.findIndex(same(type, run, options));
      if (index >= 0) listeners.splice(index, 1);
    },
    location: {
      reload() {}, get pathname() { return urlPart('pathname'); }, get search() { return urlPart('search'); }, get hash() { return urlPart('hash'); },
    },
    history: {
      get state() { return stack[at].state; },
      pushState(state, _, url) { stack.splice(++at, stack.length, { state, url: url ?? stack[at - 1].url }); },
      replaceState(state, _, url) { stack[at] = { state, url: url ?? stack[at].url }; },
      go(delta) {
        queueMicrotask(() => {
          if (!delta || !stack[at + delta]) return;
          at += delta;
          fire('popstate');
        });
      },
      back() { this.go(-1); },
    },
  };
}
