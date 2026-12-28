// 화면 소스(.jsx)를 JSX까지 실제로 실행해 눌러 봅니다. 상태·효과는 editorHarness의 최소 렌더러를 쓰고,
// 네트워크·지도·끌어 놓기·모달·사진은 가짜입니다. 실제 React와 브라우저의 모양은 확인하지 않습니다.
import { setImmediate } from 'node:timers';
import { transformWithEsbuild } from 'vite';
import { createStage, evaluate, read, resolveImports } from './editorHarness.js';

const Fragment = Symbol('Fragment');
const h = (type, props, ...children) => ({ type, props: { ...props, children: children.length > 1 ? children : children[0] } });
const IMPORTS = /^import\s[^;]*?['"][^'"]+['"];?[ \t]*(?:\/\/.*)?$/gm;

/** 실제 .jsx 컴포넌트를 불러옵니다. fakes에 없는 상대 경로의 .js는 실제 구현을 씁니다. */
export async function loadScreen(path, { fakes, env, viteEnv = {} }) {
  const source = read(path);
  const { code } = await transformWithEsbuild(source.replace(IMPORTS, ''), path, {
    jsx: 'transform', jsxFactory: 'h', jsxFragment: 'Fragment', sourcemap: false,
  });
  const scope = { ...env, ...await resolveImports(source, path, fakes), h, Fragment, viteEnv };
  return evaluate(scope, code.replaceAll('import.meta.env', 'viteEnv').replace(/^export function /gm, 'function ').replace('export default function', 'return function').replace(/export default (\w+);/, 'return $1;'));
}

// 가짜 컴포넌트. host는 이름만 남기고, 끌어 놓기는 안쪽 화면을 그대로 그립니다.
const host = (name) => ({ default: name });
const provided = { innerRef: null, draggableProps: { style: {} }, dragHandleProps: {}, droppableProps: {}, placeholder: null };
const passDrag = ({ children }) => children(provided, { isDragging: false });
const FAKES = {
  'react-modal': { default: ({ isOpen, children }) => (isOpen ? children : null) },
  fa: { FaHeart: 'heart-on', FaRegHeart: 'heart-off' },
  fi: { FiArrowRight: 'arrow', FiShare: 'share', FiTrash2: 'trash' },
  NearbyStops: host('nearby-stops'), OwnCalendar: host('calendar'), PlacePhoto: host('photo'), GoogleCredit: host('google-credit'), 'RoutePick.png': {},
  dnd: { DragDropContext: ({ onDragEnd, children }) => h('drag-context', { onDragEnd }, children), Droppable: passDrag, Draggable: passDrag },
  SearchResultItem: host('place-card'), Button: host('button'), 'react-google-maps': { Map: 'map', Marker: 'marker', APIProvider: 'google-provider' },
  MapRecenter: host('recenter'), DirectionsPolyline: host('directions'), MapClickHandler: host('map-click'), PlaceInfo: host('place-info'), PlaceReviews: host('place-reviews'), PlacePin: host('map-pin'), NearbyFoodController: host('food-search'), SearchBox: { default: () => h('input', { 'aria-label': '장소 검색' }) }, FoodSidebar: host('food-panel'), DemoPlaces: { DemoMap: 'demo-map', DemoSearchBox: () => h('input', { 'aria-label': '예제 장소 검색' }), ApiTargetNotice: 'api-target' },
};

/**
 * 화면을 엽니다. nested는 함께 실제로 실행할 하위 컴포넌트({ 이름: 경로 })이고, 나머지는 이름만 있는 가짜입니다.
 * modules는 가짜 대신 넣을 모듈({ 이름: 모듈 })입니다.
 * ui.nodes는 그려진 요소, ui.text는 보이는 글자입니다. ref에는 querySelector('이름' 또는 '[속성="값"]')와 focus만 있는
 * 가짜 요소를 넣고, 마지막으로 초점을 받은 요소를 ui.focused에 둡니다. canFocus가 거짓이면 숨겨진 요소처럼 초점을 받지 않습니다.
 */
export async function openScreen(path, { props = {}, params = {}, state, api, user, session, viteEnv, nested = {}, modules = {}, window = {}, document = {}, localStorage, canFocus = () => true } = {}) {
  const { hooks, log, fakes, env } = await createStage({ params, state, api, user, session });
  Object.assign(fakes, FAKES, modules);
  fakes['react-router-dom'].Link = 'a';
  fakes.react.default = { Fragment };
  if (localStorage) env.localStorage = localStorage;
  const page = { ...env.document, ...document, activeElement: null };
  Object.assign(env, { document: page, window: { ...env.window, ...window } });
  for (const [name, file] of Object.entries(nested)) {
    fakes[name] = { default: await loadScreen(file, { fakes, env, viteEnv }) };
  }
  const Screen = await loadScreen(path, { fakes, env, viteEnv });

  const instances = new Map();
  const nodes = [];
  const text = [];
  const element = (node, inside) => ({
    node, style: {},
    select() {}, showModal() {}, close() {},
    scrollIntoView(options) { (log.scrolls ??= []).push({ node, options }); },
    contains(other) { return other === this || inside.includes(other?.node); },
    focus() { if (!node.props.disabled && canFocus(node)) page.activeElement = this; },
    querySelector(selector) {
      const [, name, value] = selector.match(/^\[([\w-]+)="(.*)"\]$/) ?? [];
      const found = inside.find((child) => (name ? String(child.props[name]) === value : child.type === selector));
      return found ? element(found, []) : null;
    },
  });
  const walk = (node, key) => {
    if (node === null || node === undefined || typeof node === 'boolean') return;
    if (Array.isArray(node)) { node.forEach((child, i) => walk(child, `${key}.${child?.props?.key ?? i}`)); return; }
    if (typeof node !== 'object') { text.push(String(node)); return; }
    const { type, props: own } = node;
    if (typeof type === 'function') {
      const id = `${key}/${type.name}`;
      if (!instances.has(id)) instances.set(id, hooks.instance());
      walk(instances.get(id)(type, own), id);
      return;
    }
    if (type !== Fragment) nodes.push(node);
    const first = nodes.length;
    walk(own.children, `${key}/${String(type)}`);
    if (own.ref) own.ref.current = element(node, nodes.slice(first));
  };
  const ui = { log, page, close: hooks.unmount, get focused() { return page.activeElement?.node; } };
  const render = () => {
    nodes.length = 0;
    text.length = 0;
    walk(h(Screen, props), 'root');
    return { nodes: [...nodes], text: text.join(' ').replace(/\s+/g, ' ').trim() };
  };
  ui.refresh = () => Object.assign(ui, hooks.flush(render));
  ui.settle = async () => { for (let i = 0; i < 8; i++) { await new Promise(setImmediate); ui.refresh(); } };
  ui.find = (match) => ui.nodes.filter((node) => (typeof match === 'function' ? match(node)
    : node.type === match || String(node.props.className ?? '').split(' ').includes(match)));
  ui.press = async (node, event = {}) => {
    node.props.onClick({ stopPropagation() {}, preventDefault() {}, ...event }); // 요청이 끝나기를 기다리지 않는다
    ui.refresh();
    await ui.settle();
  };
  ui.refresh();
  return ui;
}

/** 지도에서 장소를 누르고 정보 창의 담기를 누릅니다. 담겼으면 참. */
export function addFromMap(ui, place) {
  ui.find('map-click')[0].props.onPlaceSelect(place);
  ui.refresh();
  return ui.find('place-info')[0].props.onAdd(place);
}

/** 서버가 상태 코드로 답한 오류(axios 모양). data는 Spring 오류 본문입니다. */
export const httpError = (status, data = { success: false, code: 'RUNTIME_EXCEPTION' }) =>
  Object.assign(new Error(`HTTP ${status}`), { response: { status, data } });

/** 응답을 받지 못한 연결 오류(axios 모양). */
export const lostConnection = (code = 'ERR_NETWORK') => Object.assign(new Error('Network Error'), { code, request: {} });
