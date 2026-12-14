import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { registerSW } from 'virtual:pwa-register';
import '@fontsource/plus-jakarta-sans/400.css';
import '@fontsource/plus-jakarta-sans/500.css';
import '@fontsource/plus-jakarta-sans/600.css';
import '@fontsource/plus-jakarta-sans/700.css';
import '@fontsource/plus-jakarta-sans/800.css';
import '@fontsource/jetbrains-mono/400.css';
import '@fontsource/jetbrains-mono/500.css';
import '@fontsource/jetbrains-mono/600.css';
import '@fontsource/jetbrains-mono/700.css';
import './index.css';
import { App } from './app/App';
import { ErrorBoundary } from './app/ErrorBoundary';
import { useToastStore } from './components/toastStore';

const updateSW = registerSW({
  immediate: true,
  onOfflineReady() {
    useToastStore.getState().showToast({
      title: 'Ready for offline use',
      description: 'App shell and assets are cached locally.',
      variant: 'success',
      durationMs: 3500,
    });
  },
  onNeedRefresh() {
    useToastStore.getState().showToast({
      title: 'Update available',
      description: 'Reload to apply the latest version of KaraokeFlow.',
      variant: 'info',
      durationMs: 0,
      action: {
        label: 'Reload',
        onClick: () => {
          void updateSW(true);
        },
      },
    });
  },
});

const rootElement = document.getElementById('root');

if (!rootElement) {
  throw new Error('Root element #root not found in document.');
}

createRoot(rootElement).render(
  <StrictMode>
    <ErrorBoundary>
      <App />
    </ErrorBoundary>
  </StrictMode>,
);
