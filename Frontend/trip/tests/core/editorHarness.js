// 편집 화면의 실제 소스(map.jsx -> MapPage.jsx -> useRouteLogic.jsx)를 의존성 설치 없이 이어서 실행합니다.
// JSX(화면 그리기)만 빼고 상태·이벤트·저장 요청은 원본 코드를 그대로 돌리며, 네트워크와 지도는 가짜입니다.
import { existsSync, readFileSync } from 'node:fs';
import { setImmediate } from 'node:timers';
import { fileURLToPath } from 'node:url';
import { answerWith } from './askHarness.js';
import { fakeWindow } from './fakeBrowser.js';
import { hasPosition, loadPlaceDetails, loadPlaceTypes, PlaceDetailsError } from '../../src/lib/placeDetails.js';

const SRC = new URL('../../src/', import.meta.url);
export const read = (path) => readFileSync(new URL(path, SRC), 'utf8').replace(/\r\n/g, '\n');

function between(source, start, end) {
  const from = source.indexOf(start);
  const to = source.indexOf(end, from);
  if (from < 0 || to < 0) throw new Error(`하네스가 소스 구간을 찾지 못했습니다: ${start} ~ ${end}`);
  return source.slice(from, to);
}

// 상대 경로의 .js 모듈은 실제 구현을, 나머지(React, 라우터, axios, 화면 컴포넌트)는 가짜를 씁니다.
export async function resolveImports(source, path, fakes) {
  const scope = {};
  for (const [, clause, from] of source.matchAll(/^import\s+([^'"]+?)\s+from\s+['"]([^'"]+)['"]/gm)) {
    let module = fakes[from.split('/').at(-1).replace(/\.jsx?$/, '')];
    if (!module && from.startsWith('.')) {
      const base = new URL(from, new URL(path, SRC)).href;
      const file = [base, `${base}.js`].find((url) => url.endsWith('.js') && existsSync(fileURLToPath(url)));
      if (file) module = await import(file);
    }
    const [, name, group] = clause.match(/^(\w+)?\s*,?\s*(?:\{([^}]*)\})?/);
    if (name) scope[name] = module?.default;
    for (const item of (group ?? '').split(',').map((s) => s.trim()).filter(Boolean)) {
      const [imported, local = imported] = item.split(/\s+as\s+/);
      scope[local] = module?.[imported];
    }
  }
  return scope;
}

export const evaluate = (scope, code) => new Function(...Object.keys(scope), code)(...Object.values(scope));

// useState·useEffect·useRef의 순서와 의존성 비교만 구현한 최소 렌더러.
export function createHooks() {
  let slots; let cursor; let dirty; let effects;
  const mounted = new Set();
  const next = (init) => {
    const i = cursor++;
    if (!(i in slots)) slots[i] = init();
    return slots[i];
  };
  const useEffect = (run, deps) => {
    const slot = next(() => ({}));
    if (!slot.deps || !deps || deps.some((d, i) => !Object.is(d, slot.deps[i]))) {
      slot.deps = deps;
      mounted.add(slot);
      effects.push(() => { slot.cleanup?.(); slot.cleanup = run(); });
    }
  };
  return {
    api: {
      useState(initial) {
        const slot = next(() => {
          const s = { value: typeof initial === 'function' ? initial() : initial };
          s.set = (value) => {
            const updated = typeof value === 'function' ? value(s.value) : value;
            if (!Object.is(updated, s.value)) { s.value = updated; dirty = true; }
          };
          return s;
        });
        return [slot.value, slot.set];
      },
      useMemo(create, deps) {
        const slot = next(() => ({}));
        if (!slot.deps || deps.some((d, i) => !Object.is(d, slot.deps[i]))) Object.assign(slot, { deps, value: create() });
        return slot.value;
      },
      useSyncExternalStore(subscribe, read) {
        useEffect(() => subscribe(() => { dirty = true; }), [subscribe]);
        return read();
      },
      useRef: (value) => next(() => ({ current: value })),
      useEffect,
      useLayoutEffect: useEffect,
      useCallback(fn, deps) {
        const slot = next(() => ({}));
        if (!slot.deps || deps.some((d, i) => !Object.is(d, slot.deps[i]))) Object.assign(slot, { deps, fn });
        return slot.fn;
      },
    },
    instance() {
      const own = [];
      return (component, props) => {
        const outer = effects;
        [slots, cursor, effects] = [own, 0, []];
        const output = component(props);
        effects = [...effects, ...outer]; // React처럼 자식의 효과를 먼저 실행합니다.
        return output;
      };
    },
    unmount: () => mounted.forEach((slot) => slot.cleanup?.()),
    flush(render) {
      let output;
      for (let i = 0; ; i++) {
        if (i > 50) throw new Error('렌더링이 끝나지 않습니다.');
        [dirty, effects] = [false, []];
        output = render();
        effects.forEach((run) => run());
        if (!dirty) return output;
      }
    },
  };
}

// 1756f48의 예제 전용 화면. 지금은 같은 편집 화면을 쓰므로 이전 소스를 실행할 때만 있습니다.
const OLD_VIEW = '  return (\n    <APIProvider';
const PREVIEW = "  if (import.meta.env.MODE === 'docker'";

export async function createStage({ params, state = null, api = {}, user = { memberId: 7 }, session = {}, window = fakeWindow() }) {
  const hooks = createHooks();
  const log = { put: [], post: [], place: [], google: [], optimize: [], generate: [], alerts: [], notices: [], navigate: [], navigateOptions: [],
    prompts: [], answer: () => '새 여행', choose: () => null }; // prompts: 제목 창의 기본값, answer: 그 창에 사용자가 넣는 값(취소는 null), choose: 고르는 창에서 고르는 값
  const notify = (text, tone, options) => { log.alerts.push(text); log.notices.push({ text, tone, ...options }); }; // 앱 알림. 브라우저 alert는 두지 않아 부르면 실패한다
  const location = { state };
  const navigate = (to, options) => { log.navigate.push(to); log.navigateOptions.push(options); };
  const send = (method, record) => (url, body, options) => {
    const copy = body && JSON.parse(JSON.stringify(body));
    const headers = options?.headers;
    if (record) record.push({ url, body: copy, ...(headers && { headers }) });
    return new Promise((resolve) => { resolve(api[method]?.(url, copy, headers)); }).then((data) => ({ data }));
  };
  const client = {
    get: send('get'), put: send('put', log.put), post: send('post', log.post), delete: send('delete'), patch: send('patch'),
    interceptors: { request: { use() {} }, response: { use() {} } },
  };
  const fakes = {
    react: { ...hooks.api, default: {} },
    'react-router-dom': {
      useLocation: () => location, useParams: () => params, useNavigate: () => navigate,
    },
    axios: { default: { create: () => client } },
    axiosConfig: { default: { get: send('get'), post: send('place', log.place), delete: send('delete') } }, // 예제 장소 등록, 마이페이지, 하트가 쓰는 인증된 공용 클라이언트
    hashids: { default: class { encode(id) { return `hash-${id}`; } } },
    // 저장된 일정의 장소 정보. 조회 규칙은 실제 코드를 쓰고 Google의 답만 가짜입니다. api.google로 바꿀 수 있습니다.
    placeDetails: { PlaceDetailsError, hasPosition, loadPlaceTypes, loadPlaceDetails: (ids) => loadPlaceDetails(ids, 'test-only', async (url) => {
      const id = url.match(/places\/([^?]+)/)[1];
      log.google.push(id);
      return (api.google ?? googlePlace)(id);
    }) },
    notify: { notify }, 'react-dom': { createPortal: (children) => children },
    AuthContext: { useAuth: () => ({ user, ...session }) },
  };
  const env = {
    console: { log() {}, warn() {}, error() {} },
    localStorage: { getItem: () => null, setItem() {}, removeItem() {} },
    window, document: { title: '' },
  };
  // 질문 창의 답. 예·아니요는 window.confirm에 넣은 가짜 답을 쓴다. 화면은 브라우저의 confirm을 부르지 않는다.
  answerWith(({ text, input, choices, ...question }) => {
    if (choices) return log.choose({ text, choices, ...question });
    if (input === undefined) return env.window.confirm(text) || null;
    log.prompts.push(input);
    return log.answer(input);
  });

  const hookPath = 'pages/Route/useRouteLogic.jsx';
  const hookSource = read(hookPath);
  const useRouteLogic = evaluate({ ...env, ...await resolveImports(hookSource, hookPath, fakes) },
    `${hookSource.replace(/^import .*$/gm, '').replaceAll('import.meta.env', '({})')
      .replace('export default useRouteLogic;', '')}\nreturn useRouteLogic;`);
  fakes.useRouteLogic = { default: useRouteLogic };
  return { hooks, log, fakes, env };
}

function createUi({ hooks, log, params, render }) {
  const ui = { log, params, chooseDay() {} };
  ui.refresh = () => Object.assign(ui, hooks.flush(render));
  ui.settle = async () => {
    for (let i = 0; i < 5; i++) { await new Promise(setImmediate); ui.refresh(); }
  };
  ui.act = async (action) => { const result = action(ui); ui.refresh(); await ui.settle(); return result; };
  ui.close = hooks.unmount; // 화면을 떠남
  ui.refresh();
  return ui;
}

/** 편집 화면을 엽니다. 반환한 ui는 렌더링할 때마다 최신 핸들러와 상태로 바뀝니다. */
export async function openEditor({ routeId, state, api, optimize, generate, nearby, demo = false, window } = {}) {
  const params = { routeId };
  const { hooks, log, fakes, env } = await createStage({ params, state, api, window });

  // MapPage에 넘기는 값과, MapPage가 하위 화면에 넘기는 값은 JSX에 적힌 연결을 그대로 읽습니다.
  const appPath = 'map.jsx';
  const appSource = read(appPath);
  const appScope = await resolveImports(appSource, appPath, fakes);
  appScope.aiClient = {
    optimize: (body) => {
      const copy = JSON.parse(JSON.stringify(body));
      log.optimize.push(copy);
      return Promise.resolve(optimize(copy));
    },
    generate: async (body) => {
      log.generate.push(body);
      if (!generate) throw new Error('테스트에서 생성 요청은 없어야 합니다.');
      return generate(body);
    },
    nearby: async (body) => nearby(body),
  };
  const wiring = [...appSource.slice(appSource.indexOf('<MapPage\n')).matchAll(/^\s+(\w+)=\{(\w+)\}/gm)]
    .map(([, prop, value]) => `${prop}: ${value}`).join(', ');
  const App = evaluate({ ...env, ...appScope, API_KEY: 'test-only', DEMO: demo },
    `${between(appSource, 'const App = () => {', appSource.includes(PREVIEW) ? PREVIEW : '  return (\n    <MapPage')}
      return { ${wiring} };\n};\nreturn App;`);

  const pagePath = 'pages/MapPage.jsx';
  const pageSource = read(pagePath);
  const wired = (pattern) => {
    const match = pageSource.match(pattern);
    if (!match) throw new Error(`하네스가 화면 연결을 찾지 못했습니다: ${pattern}`);
    return match[1];
  };
  const outputs = {
    list: wired(/<ItineraryListNormal\s+list=\{(\w+)\}/),
    drag: wired(/<DragDropContext onDragEnd=\{(\w+)\}/),
    add: wired(/<PlaceInfo onAdd=\{(\w+)\}/),
    optimize: wired(/const optimizeProps = [\s\S]*?(\w+)\(\);\s*\}\) \};/),
    save: wired(/const save = \(\) => \(routeId \? \w+\(\) : (\w+)\(\)\)/),
    update: wired(/const save = \(\) => \(routeId \? (\w+)\(\)/),
    remove: 'removeFromItinerary', nearby: 'handleNearby', itinerary: 'itineraryByDay', isOptimized: 'isOptimized', dayCount: 'dayCount',
  };
  if (pageSource.includes('[targetDay, setTargetDay]')) outputs.chooseDay = 'setTargetDay';
  const MapPage = evaluate({ ...env, ...await resolveImports(pageSource, pagePath, fakes) },
    `${between(pageSource, 'const MapPage = ({', pageSource.includes(OLD_VIEW) ? OLD_VIEW : '  return (\n    <Provider')}
      return { ${Object.entries(outputs).map(([key, name]) => `${key}: ${name}`).join(', ')} };\n};\nreturn MapPage;`);

  const app = hooks.instance();
  const page = hooks.instance();
  return Object.assign(createUi({ hooks, log, params, render: () => page(MapPage, app(App)) }), { window: env.window });
}

/** 상세 조회 화면(mapdetail.jsx)을 엽니다. view는 화면이 고른 반환문(loading, failed, ready)입니다. */
export async function openDetail({ id, state, api }) {
  const params = { id };
  const { hooks, log, fakes, env } = await createStage({ params, state, api });
  const path = 'mapdetail.jsx';
  const source = read(path);
  const body = source.slice(0, source.indexOf('  return (\n    <MapDetailPage'))
    .replace(/^import .*$/gm, '').replaceAll('import.meta.env', '({})')
    .replace(/return \(\n\s+<div[\s\S]*?\n {4}\);/g, (jsx) => `return { view: '${jsx.includes('불러오는 중') ? 'loading' : 'failed'}' };`);
  const retry = body.includes('const retry =') ? 'retry' : 'undefined';
  const App = evaluate({ ...env, ...await resolveImports(source, path, fakes) },
    `${body.replaceAll("{ view: 'failed' }", `{ view: 'failed', retry: ${retry} }`)}
      return { view: 'ready', itinerary: itineraryByDay, schedule: scheduleData, center: mapCenter };\n};\nreturn App;`);
  const app = hooks.instance();
  return createUi({ hooks, log, params, render: () => app(App) });
}

export const dragInList = (from, to, id = 'normal-list') => ({
  source: { droppableId: id, index: from }, destination: { droppableId: id, index: to }, type: 'DEFAULT',
});

/** 서버의 일정 상세 응답. days는 일자별 합성 장소 번호입니다. 예: [[1, 2], [], [3]] */
export function savedRoute(days, { startDate = '2026-12-01', endDate } = {}) {
  const last = new Date(`${startDate}T00:00:00Z`);
  last.setUTCDate(last.getUTCDate() + days.length - 1);
  return {
    routeId: 55, memberId: 7, title: '합성 일정', startDate, endDate: endDate ?? last.toISOString().slice(0, 10), editVersion: 3,
    places: days.map((day) => day.map((n, i) => ({
      id: 100 + n, googlePlaceId: `test-place-0${n}`, orderIndex: i + 1,
    }))),
  };
}

/** Google이 합성 장소 ID에 주는 응답. 모르는 ID는 404입니다. */
export function googlePlace(id) {
  const n = Number(/^test-place-0(\d+)$/.exec(id)?.[1]);
  return { ok: Boolean(n), status: n ? 200 : 404, json: async () => ({
    displayName: { text: `장소 ${n}` }, formattedAddress: `합성 주소 ${n}`, types: [],
    location: { latitude: 37 + n / 100, longitude: 127 + n / 100 }, rating: 4, userRatingCount: 10,
  }) };
}

/** 검색 결과 화면이 일정에 추가하는 장소 모양. */
export const searched = (n) => ({
  id: `test-place-0${n}`, name: `장소 ${n}`, formatted_address: `합성 주소 ${n}`, rating: 4, reviews: 10,
  lat: 37 + n / 100, lng: 127 + n / 100, photos: [{ getUrl: () => `photo-${n}` }], type: 'searched',
});

export const ids = (days) => days.map((day) => day.map((n) => `test-place-0${n}`));
export const keyOf = (request) => request.headers?.['Idempotency-Key'];
export const sentIds = (request) => request.body.places.map((day) => day.map((place) => place.placeId));
