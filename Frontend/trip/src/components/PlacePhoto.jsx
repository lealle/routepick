import React, { useEffect, useRef, useState } from 'react';
import { displayedPhotos } from '../lib/displayedPhotos';
import { livePhotoOf, loadPlacePhoto, photoPlaceIdOf } from '../lib/placePhoto.js';
import GoogleCredit from './GoogleCredit';

const API_KEY = import.meta.env.VITE_GOOGLE_MAPS_API_KEY;

/** 장소 사진과 출처를 함께 그린다. DB를 거친 장소는 장소 ID로 사진을 새로 받고, 그 전이나 실패하면 fallback을 그린다. */
const PlacePhoto = ({ place, alt, fallback, className, overlay }) => {
  const live = livePhotoOf(place, API_KEY);
  const placeId = live ? null : photoPlaceIdOf(place);
  const [loaded, setLoaded] = useState(null);

  useEffect(() => {
    if (!placeId) return undefined;
    let active = true;
    loadPlacePhoto(placeId, API_KEY).then((photo) => {
      if (active) setLoaded({ placeId, photo });
    });
    return () => { active = false; };
  }, [placeId]);

  const photo = live ?? (placeId && loaded?.placeId === placeId ? loaded.photo : null);
  const image = useRef(null);
  useEffect(() => {
    if (!photo || !place) return;
    const entry = { image: image.current, credits: photo.credits, source: photo.source };
    displayedPhotos.set(place, entry);
    return () => {
      if (displayedPhotos.get(place) === entry) displayedPhotos.delete(place);
    };
  }, [place, photo]);
  return (
    <>
      <img ref={image} className={className} src={photo?.url ?? fallback} alt={alt} />
      {photo && <GoogleCredit credits={photo.credits} source={photo.source} overlay={overlay} />}
    </>
  );
};

export default PlacePhoto;
