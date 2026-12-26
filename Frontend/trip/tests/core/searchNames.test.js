// 자동완성 목록이 장소 이름을 먼저, 주소를 아래에 보여 주는지 확인합니다.
// 한 줄로 이으면 한국어 주소가 앞에 와서, 좁은 화면에서는 이름이 보이지 않습니다.
import assert from 'node:assert/strict';
import test from 'node:test';
import { openScreen } from './screenHarness.js';

const words = (text) => ({ text, toString: () => text });

/** 자동완성이 prediction 하나를 답한 화면에서, 그 항목 안에 보이는 글을 차례대로 돌려준다. */
async function optionTexts(t, prediction) {
  const lib = {
    AutocompleteSessionToken: class {},
    AutocompleteSuggestion: { fetchAutocompleteSuggestions: async () => ({ suggestions: [{ placePrediction: { placeId: 'pick', ...prediction } }] }) },
  };
  const ui = await openScreen('components/SearchBox.jsx', {
    modules: { 'react-google-maps': { useMapsLibrary: () => lib, useMap: () => null } },
  });
  t.after(ui.close);
  ui.find('input')[0].props.onChange({ target: { value: '아키하바라' } });
  ui.refresh();
  await new Promise((resolve) => setTimeout(resolve, 400));
  await ui.settle();
  const [option] = ui.find((node) => node.props.role === 'option');
  return [option.props.children].flat().filter(Boolean).map((part) => part.props?.children ?? part);
}

test('자동완성은 이름을 먼저, 주소를 그다음에 보여 준다', async (t) => {
  assert.deepEqual(await optionTexts(t, {
    text: words('일본 도쿄도 지요다구 아키하바라역'),
    mainText: words('아키하바라역'), secondaryText: words('일본 도쿄도 지요다구'),
  }), ['아키하바라역', '일본 도쿄도 지요다구']);
});

test('주소가 없는 후보는 이름만 보여 준다', async (t) => {
  assert.deepEqual(await optionTexts(t, { text: words('도쿄'), mainText: words('도쿄'), secondaryText: null }), ['도쿄']);
});

test('이름이 따로 오지 않은 후보는 받은 글을 그대로 보여 준다', async (t) => {
  assert.deepEqual(await optionTexts(t, { text: words('일본 도쿄도 지요다구 아키하바라역') }), ['일본 도쿄도 지요다구 아키하바라역']);
});
