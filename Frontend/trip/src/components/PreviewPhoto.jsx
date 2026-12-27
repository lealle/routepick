import { useLayoutEffect, useRef } from 'react';

// 이미 로드한 사진만 복사한다. 확대하거나 핀을 오가도 Places 조회나 이미지 요청이 생기지 않는다.
export default function PreviewPhoto({ photo, width = 480 }) {
  const canvas = useRef(null);
  useLayoutEffect(() => {
    const { image } = photo;
    const el = canvas.current;
    const scale = Math.max(el.width / image.naturalWidth, el.height / image.naturalHeight);
    const w = image.naturalWidth * scale, h = image.naturalHeight * scale;
    el.getContext('2d').drawImage(image, (el.width - w) / 2, (el.height - h) / 2, w, h);
  }, [photo, width]);
  return <canvas ref={canvas} width={width} height={width * .56} aria-hidden="true" />;
}
