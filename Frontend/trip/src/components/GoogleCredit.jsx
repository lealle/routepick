import React from 'react';
import './GoogleCredit.css';

const newTab = { target: '_blank', rel: 'noopener noreferrer', onClick: (e) => e.stopPropagation() };

/** Google이 정한 출처 표기. 번역하거나 줄을 나누거나 대소문자를 바꾸면 안 된다. source가 있으면 원본으로 가는 링크다. */
const GoogleMapsText = ({ source, title }) => (source
  ? <a className="google-maps-text" translate="no" href={source} {...newTab} title={title}>Google Maps</a>
  : <span className="google-maps-text" translate="no">Google Maps</span>);

/** Google에서 받은 사진이나 리뷰의 작성자와 출처. overlay는 사진 위 아래쪽에 겹쳐 그린다. */
const GoogleCredit = ({ label = '사진', credits = [], source = null, overlay = false }) => (
  <div className={`google-credit${overlay ? ' google-credit-overlay' : ''}`}>
    {credits.length > 0 && (
      <span>
        {label}:{' '}
        {credits.map(({ name, url }, i) => (
          <React.Fragment key={i}>
            {i > 0 && ', '}
            {url ? <a href={url} {...newTab}>{name}</a> : <span>{name}</span>}
          </React.Fragment>
        ))}
      </span>
    )}
    <GoogleMapsText source={source} title={`Google Maps에서 ${label} 원본 보기`} />
  </div>
);

export default GoogleCredit;
