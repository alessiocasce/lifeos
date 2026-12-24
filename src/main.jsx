import React from 'react';
import ReactDOM from 'react-dom/client';
import App from './App.jsx';
import './index.css';
import './styles/paletteTrial.css';
import './styles/foundations.css';
import { initializePwaUpdate } from './utils/pwaUpdate';

initializePwaUpdate();

ReactDOM.createRoot(document.getElementById('root')).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>,
);
