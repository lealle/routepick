import React, { useEffect, useState } from 'react';
import { livePhotoOf, loadSavedPhoto } from '../lib/placePhoto.js';
import PhotoCredit from './PhotoCredit';

const API_KEY = import.meta.env.VITE_GOOGLE_MAPS_API_KEY;

/** 장소 사진과 작성자를 함께 그린다. DB에서 읽은 장소(photoReferences)는 사진을 새로 받고, 그 전이나 실패하면 fallback을 그린다. */
const PlacePhoto = ({ place, alt, fallback, className, overlay }) => {
  const live = livePhotoOf(place, API_KEY);
  const savedName = live ? null : place.photoReferences?.[0];
  const [saved, setSaved] = useState(null);

  useEffect(() => {
    if (!savedName) return undefined;
    let active = true;
    loadSavedPhoto(savedName, API_KEY).then((photo) => {
      if (active) setSaved({ name: savedName, photo });
    });
    return () => { active = false; };
  }, [savedName]);

  const photo = live ?? (saved?.name === savedName ? saved?.photo : null);
  return (
    <>
      <img className={className} src={photo?.url ?? fallback} alt={alt} />
      {photo && <PhotoCredit credits={photo.credits} overlay={overlay} />}
    </>
  );
};

export default PlacePhoto;
