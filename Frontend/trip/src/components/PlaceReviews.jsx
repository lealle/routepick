import { useEffect, useRef, useState } from 'react';
import { useMapsLibrary } from '@vis.gl/react-google-maps';
import { getReviews } from '../lib/mapsPlaces';
import { creditOf } from '../lib/placePhoto';
import './PlaceReviews.css';

const SHOWN = 3;
const newTab = { target: '_blank', rel: 'noopener noreferrer' };

/** 네 줄까지 보이고, 잘렸을 때만 '더 보기'를 둔다. */
const ReviewText = ({ text }) => {
  const box = useRef(null);
  const [open, setOpen] = useState(false);
  const [cut, setCut] = useState(false);
  useEffect(() => {
    // 창 크기가 그대로여도 목록을 여닫으면 정보 창의 폭이 바뀐다. 지켜보기 시작할 때도 한 번 잰다.
    const element = box.current;
    const observer = new window.ResizeObserver(() => setCut(element.scrollHeight > element.clientHeight + 1));
    observer.observe(element);
    return () => observer.disconnect();
  }, []);
  return (
    <>
      <p className="rp-review-text" data-open={open || undefined} ref={box}>{text}</p>
      {(cut || open) && (
        <button type="button" aria-expanded={open} onClick={() => setOpen(!open)}>{open ? '줄이기' : '더 보기'}</button>
      )}
    </>
  );
};

// Google 규칙: 리뷰마다 작성자(사진, 이름, 프로필 링크)와 원문 링크를 함께 보인다.
const Review = ({ review }) => {
  const { credits: [author], source } = creditOf(review);
  const name = author?.name ?? '작성자';
  const stars = Math.round(review.rating ?? 0);
  return (
    <li className="rp-review">
      <div className="rp-review-head">
        <span className="rp-review-photo" aria-hidden="true">
          {[...name][0]}
          {review.photo && <img src={review.photo} alt="" referrerPolicy="no-referrer" onError={(event) => { event.currentTarget.hidden = true; }} />}
        </span>
        <div>
          {author?.url ? <a href={author.url} {...newTab}>{name}</a> : <strong>{name}</strong>}
          <small>{[review.when, review.visited && `${review.visited} 방문`, review.translated && 'Google 번역'].filter(Boolean).join(' · ')}</small>
        </div>
        {source && <a className="rp-review-source" href={source} aria-label={`${name} 리뷰 원문, Google 지도에서 보기`} {...newTab}>원문</a>}
      </div>
      {stars > 0 && (
        <span className="rp-review-stars" role="img" aria-label={`별점 ${stars}점`}>{'★'.repeat(stars)}<i>{'★'.repeat(5 - stars)}</i></span>
      )}
      {review.text && <ReviewText text={review.text} />}
    </li>
  );
};

/**
 * 정보 창의 평점 줄과 리뷰. 줄을 누를 때만 리뷰를 조회한다.
 * link는 Google 지도의 장소 주소다. 장소가 바뀌면 key를 바꿔 접힌 상태로 다시 시작한다.
 */
const PlaceReviews = ({ placeId, rating, count, link }) => {
  const lib = useMapsLibrary('places');
  const row = useRef(null);
  const [view, setView] = useState(null); // { status, reviews }이고 접으면 null이다
  const load = async () => {
    const request = { status: 'loading' };
    setView(request);
    let result;
    try {
      result = { status: 'done', reviews: (await getReviews(lib, placeId)).slice(0, SHOWN) };
    } catch {
      result = { status: 'failed' };
    }
    setView((now) => (now === request ? result : now)); // 받는 동안 접었으면 늦은 결과는 버린다
  };
  // 가로로 든 휴대폰처럼 낮은 창에서는 펼친 리뷰가 보이지 않으므로 줄을 위로 올린다.
  useEffect(() => {
    const body = row.current?.closest?.('.rp-info-body');
    if (!body || view?.status !== 'done') return;
    const [line, area] = [row.current, body].map((element) => element.getBoundingClientRect());
    if (area.bottom - line.bottom < 160) body.scrollTop += line.top - area.top;
  }, [view?.status]);
  const message = { loading: '리뷰를 불러오는 중입니다', failed: '리뷰를 가져오지 못했습니다' }[view?.status]
    ?? (view?.reviews.length === 0 ? '보여 줄 리뷰가 없습니다' : '');

  return (
    <>
      <button type="button" className="rp-reviews-row" ref={row} disabled={!lib} aria-expanded={Boolean(view)} onClick={() => (view ? setView(null) : load())}>
        {rating && <strong><i>★</i> {rating}</strong>}{' '}
        <span>리뷰 {count.toLocaleString('ko-KR')}개</span>{' '}
        <span className="rp-reviews-toggle">{view ? '접기' : '보기'}</span>
      </button>
      {view && (
        <div className="rp-reviews">
          <p role="status">{message}</p>
          {view.status === 'loading' && <div className="rp-reviews-wait" aria-hidden="true"><i /><i /><i /></div>}
          {view.status === 'failed' && <button type="button" onClick={load}>다시 시도</button>}
          {view.reviews?.length > 0 && (
            <>
              <p className="rp-reviews-about"><span className="google-maps-text" translate="no">Google Maps</span> 관련성 순으로 {view.reviews.length}개</p>
              <ul>{view.reviews.map((review, index) => <Review key={index} review={review} />)}</ul>
              <a className="rp-reviews-more" href={link} {...newTab}>Google 지도에서 더 보기</a>
            </>
          )}
        </div>
      )}
    </>
  );
};

export default PlaceReviews;
