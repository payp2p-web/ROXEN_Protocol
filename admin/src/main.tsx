import '@shared/polyfills';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import '../../src/index.css';
import { ErrorBoundary } from '@shared/components/ErrorBoundary';
import { AdminApp } from './AdminApp';

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <ErrorBoundary scopeLabel="Admin Website">
      <AdminApp />
    </ErrorBoundary>
  </StrictMode>,
);
