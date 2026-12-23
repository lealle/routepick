import React from 'react';
import './TabButton.css';

const TabButton = ({ isActive, onClick, children }) => {
  return (
    <button
      type="button"
      aria-pressed={isActive}
      className={`tab-button ${isActive ? 'active' : ''}`}
      onClick={onClick}
    >
      {children}
    </button>
  );
};

export default TabButton;
