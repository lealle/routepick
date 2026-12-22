import React from 'react';
import './PhotoCredit.css';
import { photoCreditsOf } from '../lib/placePhoto.js';

/** 사진 작성자. 작성자가 없는 사진이면 아무것도 그리지 않는다. overlay는 사진 위 아래쪽에 겹쳐 그린다. */
const PhotoCredit = ({ place, credits = photoCreditsOf(place), overlay = false }) => {
  if (credits.length === 0) return null;
  const names = credits.map(({ name }) => name).join(', ');

  return (
    <div className={`photo-credit${overlay ? ' photo-credit-overlay' : ''}`} title={`사진: ${names}`}>
      사진:{' '}
      {credits.map(({ name, url }, i) => (
        <React.Fragment key={i}>
          {i > 0 && ', '}
          {url
            ? <a href={url} target="_blank" rel="noopener noreferrer" onClick={(e) => e.stopPropagation()}>{name}</a>
            : <span>{name}</span>}
        </React.Fragment>
      ))}
    </div>
  );
};

export default PhotoCredit;
