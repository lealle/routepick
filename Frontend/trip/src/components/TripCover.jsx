import { useCallback, useSyncExternalStore } from 'react';
import { observePhoto, photoFor } from '../lib/displayedPhotos';
import GoogleCredit from './GoogleCredit';
import PreviewPhoto from './PreviewPhoto';

// 목록에서 불러온 사진이 없을 때는 CSS의 기본 배경을 그대로 쓴다.
export default function TripCover({ place }) {
  const subscribe = useCallback(update => place ? observePhoto(place, update) : () => {}, [place]);
  const photo = useSyncExternalStore(subscribe, () => photoFor(place), () => undefined);
  return (
    <div className="rp-cover">
      {photo && <>
        <PreviewPhoto photo={photo} width={720} />
        <GoogleCredit credits={photo.credits} source={photo.source} overlay />
      </>}
    </div>
  );
}
