import React from 'react';
import ReactDOM from 'react-dom/client';
import { installPhotinoBridge } from './photinoBridge';
import App from './App';
import './index.css';

installPhotinoBridge();

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>
);
