// 음식점 반경: 막대를 움직이는 동안에는 유료 주변 검색을 부르지 않고, 멈춘 뒤 마지막 값으로 한 번만 부릅니다.
import { test, mock } from 'node:test';
import assert from 'node:assert/strict';
import { openScreen } from './screenHarness.js';

async function openSidebar() {
  const chosen = [];
  const props = { basePlace: { name: '기준 장소' }, restaurants: [], radius: 700, onClose() {}, onAddRestaurant() {} };
  props.onRadiusChange = (radius) => { chosen.push(radius); props.radius = radius; };
  const ui = await openScreen('components/FoodSidebar.jsx', { props });
  const slide = (value) => { ui.find((node) => node.props.type === 'range')[0].props.onChange({ target: { value: String(value) } }); ui.refresh(); };
  return { ui, chosen, slide, props };
}

test('막대를 끄는 동안에는 숫자만 바뀌고, 멈추면 마지막 반경으로 한 번 검색한다', async () => {
  mock.timers.enable({ apis: ['setTimeout'] });
  try {
    const { ui, chosen, slide } = await openSidebar();
    for (let radius = 800; radius <= 2000; radius += 100) { slide(radius); mock.timers.tick(50); }
    assert.match(ui.text, /2000 ?m/);
    assert.deepEqual(chosen, []);
    mock.timers.tick(1000);
    ui.refresh();
    assert.deepEqual(chosen, [2000]);
    mock.timers.tick(5000);
    assert.deepEqual(chosen, [2000]);
  } finally { mock.timers.reset(); }
});

test('제자리로 돌려놓거나 화면을 떠나면 검색하지 않는다', async () => {
  mock.timers.enable({ apis: ['setTimeout'] });
  try {
    const back = await openSidebar();
    back.slide(900); back.slide(700);
    mock.timers.tick(5000);
    assert.deepEqual(back.chosen, []);
    const left = await openSidebar();
    left.slide(900);
    left.ui.close();
    mock.timers.tick(5000);
    assert.deepEqual(left.chosen, []);
  } finally { mock.timers.reset(); }
});

test('찾는 종류가 바뀌면 막대는 새 반경을 가리키고, 앞에서 끌던 값으로 검색하지 않는다', async () => {
  mock.timers.enable({ apis: ['setTimeout'] });
  try {
    const { ui, chosen, slide, props } = await openSidebar();
    slide(900);
    Object.assign(props, { type: 'tourist_attraction', radius: 2000 });
    ui.refresh();
    const [range] = ui.find((node) => node.props.type === 'range');
    assert.equal(range.props.value, 2000);
    assert.equal(range.props['aria-label'], '관광명소 검색 반경');
    mock.timers.tick(5000);
    assert.deepEqual(chosen, []);
  } finally { mock.timers.reset(); }
});
