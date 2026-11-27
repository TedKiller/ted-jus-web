import React from 'react';
import ReactDOM from 'react-dom/client';
import App from './App';
import './index.css';
import type { TedJusAPI } from '../electron/preload/index';

declare global {
  interface Window {
    tedJusAPI: TedJusAPI;
  }
}

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>
);
