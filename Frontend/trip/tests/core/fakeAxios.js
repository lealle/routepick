// 인증 테스트용 최소 axios. 인터셉터와 어댑터 연결만 흉내 내고 전송은 globalThis.fetch로 보냅니다.
const isObject = (value) => value !== null && typeof value === 'object';

/** axios의 timeout. 정한 시간 안에 답이 없으면 ECONNABORTED로 끝난다. */
function within(ms, config, answer) {
  if (!ms) return answer;
  let timer;
  const late = new Promise((_, reject) => {
    timer = setTimeout(() => reject(Object.assign(new Error(`timeout of ${ms}ms exceeded`), { code: 'ECONNABORTED', config, request: {} })), ms);
  });
  return Promise.race([answer, late]).finally(() => clearTimeout(timer));
}

async function transport(config) {
  const response = await within(config.timeout, config, fetch(`${config.baseURL ?? ''}${config.url}`, {
    method: config.method.toUpperCase(), headers: { ...config.headers }, body: config.data,
  }));
  const text = await response.text();
  let data = text;
  try { data = JSON.parse(text); } catch { /* JSON이 아닌 본문은 그대로 둡니다. */ }
  if (response.ok) return { status: response.status, data, config };
  throw Object.assign(new Error(`HTTP ${response.status}`), { config, response: { status: response.status, data } });
}

function create(defaults = {}) {
  const interceptors = { request: [], response: [] };
  const instance = (options) => {
    const config = { ...defaults, ...options, headers: { ...defaults.headers, ...options.headers } };
    if (isObject(config.data)) config.data = JSON.stringify(config.data);
    let chain = Promise.resolve(config);
    for (const handlers of interceptors.request) chain = chain.then(...handlers);
    chain = chain.then(config.adapter ?? transport);
    for (const handlers of interceptors.response) chain = chain.then(...handlers);
    return chain;
  };
  for (const method of ['get', 'delete']) instance[method] = (url, options) => instance({ ...options, method, url });
  for (const method of ['post', 'put', 'patch']) instance[method] = (url, data, options) => instance({ ...options, method, url, data });
  instance.interceptors = {
    request: { use: (...handlers) => interceptors.request.push(handlers) },
    response: { use: (...handlers) => interceptors.response.push(handlers) },
  };
  return instance;
}

export default Object.assign(create(), { create, defaults: {}, getAdapter: () => transport });
