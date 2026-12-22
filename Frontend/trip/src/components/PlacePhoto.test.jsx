import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import FoodSidebar from './FoodSidebar';
import GoogleCredit from './GoogleCredit';
import SearchResultItem from './SearchResultItem';

const author = { displayName: '사진가', uri: '//maps.google.com/maps/contrib/1' };
const credited = [{ authorAttributions: [author], googleMapsUri: 'https://maps.google.com/photo/1' }];
const LINK = 'href="https://maps.google.com/maps/contrib/1"';
const SOURCE = 'href="https://maps.google.com/photo/1"';
const item = (place) => renderToStaticMarkup(<SearchResultItem place={{ name: '장소', ...place }} isToggleOptimized />);

describe('Google 사진·리뷰 출처 표시', () => {
  it('작성자가 없어도 Google Maps 출처는 번역되지 않는 글자로 보인다', () => {
    const html = renderToStaticMarkup(<GoogleCredit credits={[]} source={null} />);
    expect(html).toContain('<span class="google-maps-text" translate="no">Google Maps</span>');
    expect(html).not.toContain('사진:');
  });

  it('원본 주소가 있으면 Google Maps 글자가 그 사진으로 가는 링크가 된다', () => {
    const html = renderToStaticMarkup(<GoogleCredit credits={[]} source="https://maps.google.com/photo/1" />);
    expect(html).toMatch(/<a class="google-maps-text" translate="no" href="https:\/\/maps\.google\.com\/photo\/1" target="_blank" rel="noopener noreferrer"[^>]*>Google Maps<\/a>/);
  });

  it('여러 작성자를 모두 보여 주고, 새 창 링크는 원래 화면에 접근하지 못한다', () => {
    const html = renderToStaticMarkup(<GoogleCredit credits={[{ name: '가', url: 'https://a.test/' }, { name: '나', url: null }]} />);
    expect(html).toContain('<a href="https://a.test/" target="_blank" rel="noopener noreferrer"');
    expect(html).toContain('가</a>, <span>나</span>');
  });

  it('이름에 든 태그는 글자로만 보인다', () => {
    const html = renderToStaticMarkup(<GoogleCredit credits={[{ name: '<img src=x>', url: null }]} />);
    expect(html).not.toContain('<img');
  });

  it('검색 결과와 AI 추천 장소의 사진 옆에 작성자와 원본 링크가 보인다', () => {
    const searched = item({ photos: [{ getUrl: () => 'https://img.test/1', ...credited[0] }] });
    expect(searched).toContain('src="https://img.test/1"');
    const recommended = item({ photo_reference: 'places/p1/photos/a', photos: credited });
    expect(recommended).toContain('/places/p1/photos/a/media');
    for (const html of [searched, recommended]) {
      expect(html).toContain(LINK);
      expect(html).toContain(SOURCE);
    }
  });

  it('랭킹에서 넘어온 장소는 만들어 둔 사진 주소와 출처를 함께 쓴다', () => {
    const html = item({ photoUrl: 'https://img.test/2', photos: credited });
    expect(html).toContain('src="https://img.test/2"');
    expect(html).toContain(LINK);
    expect(html).toContain(SOURCE);
  });

  it('저장된 장소는 사진을 새로 받기 전까지 기본 그림만 그리고, 옛 서버가 준 사진 이름도 쓰지 않는다', () => {
    for (const place of [{ place_id: 'p1' }, { place_id: 'p1', photoReferences: ['places/p1/photos/old'] }]) {
      const html = item(place);
      expect(html).toContain('src="/noimage.svg"');
      expect(html).not.toContain('photos/old');
      expect(html).not.toContain('Google Maps');
    }
  });

  it('근처 음식점 사진에 작성자와 원본 링크가 보인다', () => {
    const html = renderToStaticMarkup(<FoodSidebar basePlace={{ name: '기준' }} radius={700} restaurants={[
      { id: 'r1', name: '식당', photoUrl: 'https://img.test/3', photos: credited },
    ]} />);
    expect(html).toContain(LINK);
    expect(html).toContain(SOURCE);
  });
});
