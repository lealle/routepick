import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import FoodSidebar from './FoodSidebar';
import PhotoCredit from './PhotoCredit';
import SearchResultItem from './SearchResultItem';

const author = { displayName: '사진가', uri: '//maps.google.com/maps/contrib/1' };
const credited = [{ authorAttributions: [author] }];
const LINK = 'href="https://maps.google.com/maps/contrib/1"';
const item = (place) => renderToStaticMarkup(<SearchResultItem place={{ name: '장소', ...place }} isToggleOptimized />);

describe('사진 작성자 표시', () => {
  it('작성자가 없으면 아무것도 그리지 않는다', () => {
    expect(renderToStaticMarkup(<PhotoCredit place={{ photos: [{ authorAttributions: [] }] }} />)).toBe('');
  });

  it('여러 작성자를 모두 보여 주고, 새 창 링크는 원래 화면에 접근하지 못한다', () => {
    const html = renderToStaticMarkup(<PhotoCredit credits={[{ name: '가', url: 'https://a.test/' }, { name: '나', url: null }]} />);
    expect(html).toContain('<a href="https://a.test/" target="_blank" rel="noopener noreferrer"');
    expect(html).toContain('가</a>, <span>나</span>');
  });

  it('이름에 든 태그는 글자로만 보인다', () => {
    const html = renderToStaticMarkup(<PhotoCredit credits={[{ name: '<img src=x>', url: null }]} />);
    expect(html).not.toContain('<img');
  });

  it('검색 결과와 AI 추천 장소의 사진 옆에 작성자가 보인다', () => {
    const searched = item({ photos: [{ getUrl: () => 'https://img.test/1', authorAttributions: [author] }] });
    expect(searched).toContain('src="https://img.test/1"');
    expect(searched).toContain(LINK);
    const recommended = item({ photo_reference: 'places/p1/photos/a', photos: credited });
    expect(recommended).toContain('/places/p1/photos/a/media');
    expect(recommended).toContain(LINK);
  });

  it('랭킹에서 넘어온 장소는 만들어 둔 사진 주소와 작성자를 함께 쓴다', () => {
    const html = item({ photoUrl: 'https://img.test/2', photos: credited });
    expect(html).toContain('src="https://img.test/2"');
    expect(html).toContain(LINK);
  });

  it('저장된 장소는 새로 받기 전까지 DB의 옛 사진을 그리지 않는다', () => {
    const html = item({ photoReferences: ['places/p1/photos/old'] });
    expect(html).toContain('src="/noimage.svg"');
    expect(html).not.toContain('photos/old');
  });

  it('근처 음식점 사진에 작성자가 보인다', () => {
    const html = renderToStaticMarkup(<FoodSidebar basePlace={{ name: '기준' }} radius={700} restaurants={[
      { id: 'r1', name: '식당', photoUrl: 'https://img.test/3', photos: credited },
    ]} />);
    expect(html).toContain(LINK);
  });
});
