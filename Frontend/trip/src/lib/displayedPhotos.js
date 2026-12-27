// 목록에 붙어 있는 사진만 지도와 공유한다. 사진 URL이나 장소 ID를 보관하지 않는다.
const photos = new WeakMap();
const subscribers = new WeakMap();
const pending = new WeakMap();
const shown = new WeakMap(); // 장소마다 지금 보이는 사진 모두. 두 목록이 같은 장소를 그리다 하나가 닫히면 남은 것을 쓴다

// 화면 밖에 있어 브라우저가 로딩을 미룬 목록 사진도 핀에 마우스를 올리면 표시한다.
export function requestPreview(place) {
  const image = pending.get(place);
  if (image) image.loading = 'eager';
}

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
    if (pending.get(place) === image) pending.delete(place);
    if (!image.naturalWidth) return;
    if (!shown.has(place)) shown.set(place, new Set());
    shown.get(place).add(entry);
    photos.set(place, entry);
    subscribers.get(place)?.forEach(update => update());
  };
  if (image.complete) publish();
  else {
    if (image.loading === 'lazy') pending.set(place, image);
    image.addEventListener('load', publish, { once: true });
  }
  return () => {
    if (pending.get(place) === image) pending.delete(place);
    image.removeEventListener('load', publish);
    shown.get(place)?.delete(entry);
    if (photos.get(place) !== entry) return;
    const rest = [...(shown.get(place) ?? [])].at(-1);
    if (rest) photos.set(place, rest);
    else photos.delete(place);
    subscribers.get(place)?.forEach(update => update());
  };
}

