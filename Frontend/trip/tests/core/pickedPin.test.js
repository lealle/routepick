// 휴대폰 편집기에서 담은 핀의 체크 배지와, 아직 담지 않은 핀을 골랐을 때의 강조를 확인합니다.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { openScreen } from './screenHarness.js';
import { searched } from './editorHarness.js';

const css = readFileSync(new URL('../../src/components/PlacePin.css', import.meta.url), 'utf8');
const rule = (selector) => css.split('}').find((part) => part.split('{')[0].trim().endsWith(selector))?.split('{')[1] ?? '';

async function pin(t, props) {
  const asked = [];
  const ui = await openScreen('components/PlacePin.jsx', {
    props: { place: searched(1), ...props },
    modules: { 'react-google-maps': { useMap: () => null, useMapsLibrary: () => null }, pinLayout: {},
      displayedPhotos: { observePhoto: () => () => {}, photoFor: () => undefined, requestPreview: (place) => asked.push(place) } },
    document: { createElement: () => ({ style: { setProperty() {} } }) },
  });
  t.after(ui.close);
  return { ui, asked, badges: ui.find('rp-picked').length, label: ui.find('rp-stop')[0].props['aria-label'] };
}

test('담은 핀은 번호와 필수·선택 표시를 둔 채 체크 배지를 더한다', async (t) => {
  for (const [optional, need] of [[false, 'must'], [true, 'optional']]) {
    const stop = await pin(t, { kind: 'stop', day: 2, order: 3, optional, picked: true });
    assert.equal(stop.badges, 1);
    assert.equal(stop.ui.text, '2·3');
    assert.deepEqual(stop.ui.find('rp-need').map((n) => n.props['data-need']), [need]);
    assert.match(stop.label, /2일차 · 3번째/);
    assert.deepEqual(stop.asked, []);
  }
  assert.equal((await pin(t, { kind: 'unassigned', picked: true })).badges, 1);
});

test('picked가 없는 데스크톱·상세 핀과 담지 않은 핀, 옅은 점에는 배지가 없다', async (t) => {
  for (const props of [{ kind: 'stop', day: 1, order: 1 }, { kind: 'stop', day: 1, order: 1, picked: false }, { kind: 'unassigned' },
    { kind: 'search', picked: true }, { kind: 'nearby', picked: true }, { kind: 'lodging', picked: true },
    { kind: 'stop', day: 1, order: 1, faint: true, picked: true }]) {
    assert.equal((await pin(t, props)).badges, 0, JSON.stringify(props));
  }
});

test('배지는 필수·선택 표시의 반대쪽 모서리에 놓인다', () => {
  assert.match(rule('.rp-picked'), /left: -/);
  assert.match(rule('.rp-need'), /right: -/);
});

test('담지 않은 검색 핀과 주변 핀은 고르면 채운 색으로 커진다', () => {
  for (const kind of ['search', 'nearby']) {
    const style = rule(`.rp-stop[data-kind="${kind}"][aria-pressed="true"]`);
    assert.match(style, /background: var\(--pin-color\)/, kind);
    assert.match(style, /transform: scale\(1\.[2-9]/, kind);
  }
});
