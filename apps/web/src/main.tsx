import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './App';
import { RepositoryProvider } from './app/RepositoryContext';
import { RouterProvider } from './app/router';
import { AuthProvider } from './auth/AuthContext';
import { firestoreRepository } from './data/firestoreRepository';
import { auth, db } from './firebase';
import './styles/global.css';

const root = document.getElementById('root');
if (!root) throw new Error('Élément #root introuvable');

createRoot(root).render(
  <StrictMode>
    <RouterProvider>
      <RepositoryProvider repository={firestoreRepository(db)}>
        <AuthProvider auth={auth}>
          <App />
        </AuthProvider>
      </RepositoryProvider>
    </RouterProvider>
  </StrictMode>,
);
