// 목록에 붙어 있는 사진만 지도와 공유한다. 사진 URL이나 장소 ID를 보관하지 않는다.
const photos = new WeakMap();
const subscribers = new WeakMap();

export const photoFor = place => photos.get(place);

export function observePhoto(place, update) {
  if (!subscribers.has(place)) subscribers.set(place, new Set());
  const listeners = subscribers.get(place);
  listeners.add(update);
  return () => listeners.delete(update);
}

export function displayPhoto(place, entry) {
  const { image } = entry;
  const publish = () => {
    if (!image.naturalWidth) return;
    photos.set(place, entry);
    subscribers.get(place)?.forEach(update => update());
  };
  if (image.complete) publish();
  else image.addEventListener('load', publish, { once: true });
  return () => {
    image.removeEventListener('load', publish);
    if (photos.get(place) !== entry) return;
    photos.delete(place);
    subscribers.get(place)?.forEach(update => update());
  };
}

