import { useEffect, useMemo, useRef, useState } from 'react';
import { useMapsLibrary } from '@vis.gl/react-google-maps';
import { isDemoPlace } from '../lib/demoPlaces';
import { googlePlaceIdOf } from '../lib/itinerary';
import { placeLink } from '../lib/mapLinks';
import { loadPlaceInfo, receivedPlace } from '../lib/mapsPlaces';
import { basisText, hoursOn } from '../lib/openingHours';
import { hasPosition } from '../lib/placeDetails';
import { sheetGrip } from '../lib/sheetGrip';
import PlacePhoto from './PlacePhoto';
import PlaceReviews from './PlaceReviews';
import './PlaceInfo.css';

// 일정에는 화면에 쓰는 값만 담는다. 영업시간은 담지 않는다.
const itineraryPlaceOf = (info) => ({
  id: info.place_id, name: info.name,
  lat: info.geometry.location.lat(), lng: info.geometry.location.lng(),
  formatted_address: info.formatted_address, rating: info.rating || 0,
  reviews: info.user_ratings_total || 0, photos: info.photos,
  types: info.types, isPOI: true,
});

// 핀은 장소 객체로 목록 사진을 찾는다. 창을 닫을 때 그 사진이 지워지지 않게 새 객체로 넘긴다.
const InfoPhoto = ({ source }) => {
  const place = useMemo(() => ({ ...source }), [source]);
  return <div className="rp-info-photo"><PlacePhoto place={place} alt="" fallback="/noimage.svg" /></div>;
};

// 누르거나 위로 끌면 펼치고, 아래로 끌면 접고, 접힌 채로 더 내리면 닫는다. 지도 크기가 함께 바뀌므로 손을 뗄 때 한 번만 바꾼다.
const SheetHandle = ({ expanded, onExpand, onClose }) => {
  const [start] = useState(() => ({ current: null }));
  return (
    <button type="button" className="rp-info-handle" aria-label="장소 정보 펼치기" aria-expanded={expanded}
      {...sheetGrip(start, { up: () => onExpand(true), down: () => (expanded ? onExpand(false) : onClose()), tap: () => onExpand(!expanded) })} />
  );
};

/**
 * 지도에서 누른 장소의 정보. 담기를 눌러야 onAdd를 부른다.
 * position은 이미 담긴 자리(글자)이고 없으면 null, visitDate는 영업시간을 볼 날 { label, weekday, iso }이다.
 * lodging은 이 장소가 숙소인 밤(글자)이다. 숙소여도 방문할 곳으로 담을 수 있다.
 * addLabel은 담기 단추의 글자다. 담을 날을 알면 그 날을 적는다.
 * actions는 아래쪽에 더할 단추를 돌려주는 함수다. 담을 때와 같은 장소를 받고, 아직 모르면 null을 받는다.
 * mobileSheet면 지도 다음 자리에 놓이는 시트로 그린다. 담은 뒤에는 onShowInList(일정에서 보기)를 앞에 두고 actions는 더보기로 접는다.
 */
const PlaceInfo = ({ place, position, lodging, visitDate, addLabel = '담기', onAdd, onClose, actions, mobileSheet = false, onShowInList }) => {
  const lib = useMapsLibrary('places');
  const panel = useRef(null);
  const body = useRef(null);
  const nameInput = useRef(null);
  const opener = useRef(null);
  const [failedId, setFailedId] = useState(null);
  const [, setReceivedId] = useState(null); // 응답을 받으면 다시 그린다. 내용은 mapsPlaces가 갖고 있다
  const [typed, setTyped] = useState({});
  const [expandedKey, setExpandedKey] = useState(null); // 펼친 장소. 다른 곳은 접힌 채로 연다

  const googleId = isDemoPlace(place) ? null : googlePlaceIdOf(place);
  const key = googleId ?? place.id;
  const info = googleId ? receivedPlace(googleId) : null;
  const expanded = expandedKey === key;
  const failed = Boolean(googleId) && !info && failedId === googleId;
  const loading = Boolean(googleId) && !info && !failed;

  useEffect(() => {
    if (!lib || !googleId || failed || receivedPlace(googleId)) return undefined;
    let active = true;
    loadPlaceInfo(lib, googleId).then(
      () => { if (active) setReceivedId(googleId); },
      () => { if (active) setFailedId(googleId); },
    );
    return () => { active = false; };
  }, [lib, googleId, failed]);

  const naming = Boolean(place.isCustom) && !position && !lodging;
  useEffect(() => {
    const from = document.activeElement;
    if (from && !panel.current.contains(from)) opener.current = from;
    (nameInput.current ?? panel.current).focus();
  }, [key]);

  const close = () => {
    onClose();
    if (opener.current?.isConnected !== false) opener.current?.focus();
  };
  // 지도를 움직이면 초점이 창 밖으로 나가므로 문서에서 듣는다. 목록과 검색창의 Escape는 그쪽에서 쓴다.
  useEffect(() => {
    const onKey = (event) => {
      if (event.key !== 'Escape' || event.isComposing) return;
      if (event.target?.closest?.('.sidebar-container, .searchbox-overlay')) return;
      close();
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  });

  const expand = (open) => {
    setExpandedKey(open ? key : null);
    if (!open && body.current) body.current.scrollTop = 0; // 접으면 이름부터 보인다
  };

  const typedName = typed.key === key ? typed.name : place.name ?? '';
  const known = hasPosition(place) ? place : info ? itineraryPlaceOf(info) : null;
  const full = naming ? { ...place, name: typedName.trim() || '사용자 지정 위치' } : known;
  const add = () => {
    if (full && onAdd(full)) panel.current?.focus(); // 담기 단추는 사라진다
  };

  const name = place.name?.trim() || place.placeName || info?.name;
  const address = place.formatted_address || place.vicinity || place.address || info?.formatted_address;
  const rating = place.rating || info?.rating;
  const reviews = [place.reviews, place.user_ratings_total, info?.user_ratings_total].find((n) => typeof n === 'number' && n > 0);
  const canReview = Boolean(googleId) && reviews > 0;
  const link = placeLink({ ...(known ?? place), name, place_id: googleId });
  const hours = hoursOn(info?.openingPeriods, visitDate.weekday, { current: info?.currentHours, date: visitDate.iso });
  const photoSource = [place, info].find((item) => item?.photos?.length || item?.photo_reference || item?.photoUrl);

  const folds = mobileSheet && Boolean(position);
  const extra = actions?.(full);

  return (
    <section className={mobileSheet ? 'rp-info rp-info-sheet' : 'rp-info'} data-expanded={(mobileSheet && expanded) || undefined} ref={panel} role="dialog" aria-labelledby="rp-info-name" tabIndex={-1}>
      {mobileSheet && <SheetHandle expanded={expanded} onExpand={expand} onClose={close} />}
      <button type="button" className="rp-info-close" aria-label="정보 닫기" onClick={close}>×</button>
      <div className="rp-info-body" ref={body} onClick={mobileSheet ? (event) => {
        if (event.target.closest('.rp-reviews-row[aria-expanded="false"]')) expand(true);
      } : undefined}>
        {photoSource && <InfoPhoto source={photoSource} />}
        <h2 id="rp-info-name">{naming ? '직접 고른 위치' : name || (loading ? '불러오는 중입니다' : '이름 정보 없음')}</h2>
        {naming && (
          <input className="rp-info-input" ref={nameInput} aria-label="장소 이름" placeholder="장소 이름" maxLength={100} value={typedName}
            onChange={(event) => setTyped({ key, name: event.target.value })}
            onKeyDown={(event) => {
              if (event.key !== 'Enter' || event.nativeEvent.isComposing) return;
              event.preventDefault();
              add();
            }} />
        )}
        {address && <p>{address}</p>}
        {!canReview && (rating || reviews) && <p>{rating ? `★ ${rating}` : ''}{rating && reviews ? ' · ' : ''}{reviews ? `리뷰 ${reviews.toLocaleString('ko-KR')}개` : ''}</p>}
        {hours && (
          <p>{visitDate.label} {hours.closed
            ? <strong className="rp-info-closed">이날은 쉽니다</strong>
            : hours.text} <small>{basisText(hours)}</small></p>
        )}
        {failed && (
          <p role="alert">장소 정보를 가져올 수 없습니다. <button type="button" className="rp-info-retry" onClick={() => setFailedId(null)}>다시 시도</button></p>
        )}
        {folds && extra && <div className="rp-info-actions rp-info-menu" id="rp-info-menu" hidden={!expanded}>{extra}</div>}
        {(googleId || known) && (
          <a className="rp-info-link" href={link} target="_blank" rel="noopener noreferrer">Google 지도에서 보기</a>
        )}
        {canReview && <PlaceReviews key={googleId} placeId={googleId} rating={rating} count={reviews} link={link} />}
      </div>
      <div className="rp-info-actions">
        <p role="status">{[position, lodging].filter(Boolean).join(' · ')}</p>
        {!position && (full || loading) && <button type="button" className="rp-info-add" disabled={!full} onClick={add}>{addLabel}</button>}
        {folds && onShowInList && <button type="button" className="rp-info-add" onClick={onShowInList}>일정에서 보기</button>}
        {folds && extra && (
          <button type="button" aria-expanded={expanded} aria-controls="rp-info-menu" onClick={() => expand(!expanded)}>{expanded ? '접기' : '더보기'}</button>
        )}
        {!folds && extra}
      </div>
    </section>
  );
};

export default PlaceInfo;
