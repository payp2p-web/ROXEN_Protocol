import '@shared/polyfills';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import '../../src/index.css';
import { ErrorBoundary } from '@shared/components/ErrorBoundary';
import { UserApp } from './UserApp';

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <ErrorBoundary scopeLabel="User Website">
      <UserApp />
    </ErrorBoundary>
  </StrictMode>,
);
