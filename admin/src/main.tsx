import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import '../../src/index.css';
import { ErrorBoundary } from '@shared/components/ErrorBoundary';
import { testConnection } from '@shared/firebase';
import { AdminApp } from './AdminApp';

void testConnection();

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <ErrorBoundary scopeLabel="Admin Website">
      <AdminApp />
    </ErrorBoundary>
  </StrictMode>,
);
