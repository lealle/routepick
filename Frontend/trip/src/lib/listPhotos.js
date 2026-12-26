// 일정 목록의 사진을 끈 것을 이 브라우저에 기억한다. 저장소를 막아 둔 브라우저에서는 이번에만 적용한다.
const KEY = 'rp-list-photos';
const attempt = (run) => { try { return run(globalThis.localStorage); } catch { return null; } };

export const readShowPhotos = () => attempt((storage) => storage.getItem(KEY)) !== 'off';
export const keepShowPhotos = (show) => { attempt((storage) => storage.setItem(KEY, show ? 'on' : 'off')); };
