import { useEffect } from 'react';
import { useMapsLibrary } from '@vis.gl/react-google-maps';
import { nearby } from '../lib/mapsPlaces';

export default function NearbyFoodController({ selectedPlace, radius, onResults }) {
  const lib = useMapsLibrary('places');
  useEffect(() => {
    if (!lib || !selectedPlace) return;
    let active = true;
    const { lat, lng } = selectedPlace;
    nearby(lib, { lat, lng }, radius, 'restaurant').then(places => {
      if (!active) return;
      const items = places.filter(p => p.rating > 3.5 && p.user_ratings_total > 10);
      onResults(items.map(p => ({
        id: p.place_id, placeId: p.place_id, name: p.name,
        rating: p.rating, reviews: p.user_ratings_total, vicinity: p.vicinity,
        lat: p.geometry.location.lat(), lng: p.geometry.location.lng(),
        photos: p.photos, type: 'restaurant',
        photoUrl: p.photos[0]?.getUrl({maxWidth: 400, maxHeight: 300}) ?? null,
      })));
    }).catch(() => {
      if (active) {
        onResults([]);
        console.warn('음식점 검색에 실패했습니다.');
      }
    });
    return () => { active = false; };
  }, [lib, selectedPlace, radius, onResults]);
  return null;
}
