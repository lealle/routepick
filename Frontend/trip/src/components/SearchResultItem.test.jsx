import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import SearchResultItem from './SearchResultItem';

const place = {
  id: 'place-1', vicinity: '합성 주소', rating: 4.5, reviews: 12,
  photo_reference: 'places/place-1/photos/a',
};
const render = (item, props = {}) => renderToStaticMarkup(<SearchResultItem place={item} onDelete={() => {}} index={3} {...props} />);
const titleOf = (html) => html.match(/<div class="result-title"[^>]*>(.*?)<\/div>/s)[1];

describe('이름 없는 장소의 제목', () => {
  it.each([
    ['항목 없음', {}],
    ['null', { name: null }],
    ['빈 문자열', { name: '' }],
    ['공백', { name: ' \t ' }],
  ])('%s이면 이름 정보 없음으로 보인다', (_, name) => {
    expect(titleOf(render({ ...place, ...name }))).toBe('이름 정보 없음');
  });

  it('정상 이름은 앞뒤 공백까지 그대로 보인다', () => {
    expect(titleOf(render({ ...place, name: '경복궁' }))).toBe('경복궁');
    expect(titleOf(render({ ...place, name: ' 북촌 ' }))).toBe(' 북촌 ');
  });

  it('제목 말고는 이름이 빈 장소의 화면이 달라지지 않는다', () => {
    const html = render({ ...place, name: '' });
    expect(html.split('이름 정보 없음')).toHaveLength(2);
    expect(html).toContain('합성 주소');
    expect(html).toContain('/places/place-1/photos/a/media');
    expect(html).toContain('>3</div>');
  });

  it('장소 객체를 바꾸지 않고, 추가할 때도 원래 객체를 넘긴다', () => {
    const original = Object.freeze({ ...place, name: null });
    const added = [];
    const element = SearchResultItem({ place: original, onAdd: (item) => added.push(item) });
    const clickAll = (node) => {
      if (Array.isArray(node)) return node.forEach(clickAll);
      if (node?.type === 'button') node.props.onClick({ stopPropagation() {} });
      return clickAll(node?.props?.children ?? []);
    };
    clickAll([element]);
    expect(added).toHaveLength(1);
    expect(added[0]).toBe(original);
    expect(original.name).toBeNull();
  });
});
