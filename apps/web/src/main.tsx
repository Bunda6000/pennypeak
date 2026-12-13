import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './App';
import './index.css';
import { getStorageMode } from './device/storageMode';
import { offlineDownloader } from './device/offlineDownload';
import { registerServiceWorker } from './serviceWorker';
import { startTheme } from './theme';

startTheme();

const root = document.getElementById('root');
if (!root) throw new Error('Root element #root not found');

createRoot(root).render(
  <StrictMode>
    <App />
  </StrictMode>,
);

window.addEventListener(
  'load',
  () => void registerServiceWorker().then(() => offlineDownloader().start(getStorageMode)),
);
