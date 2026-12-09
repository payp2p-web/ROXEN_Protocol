import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import '../../src/index.css';
import { ErrorBoundary } from '@shared/components/ErrorBoundary';
import { testConnection } from '@shared/firebase';
import { UserApp } from './UserApp';

void testConnection();

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <ErrorBoundary scopeLabel="User Website">
      <UserApp />
    </ErrorBoundary>
  </StrictMode>,
);
