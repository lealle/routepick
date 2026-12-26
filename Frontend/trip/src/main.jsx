import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import './index.css';
import App from './App.jsx';
import './resources/css/TravelScreens.css';
import ReactDOM from 'react-dom/client';
import Modal from 'react-modal';
import { watchHistory } from './lib/leaveGuard.js';

Modal.setAppElement('#root');

watchHistory(window); // BrowserRouter보다 먼저 등록해야 한다

createRoot(document.getElementById('root')).render(
  //<StrictMode>
  <div>
    <App />
  </div>
  //</StrictMode>,
);