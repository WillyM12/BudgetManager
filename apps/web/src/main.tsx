import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './App';
import { RepositoryProvider } from './app/RepositoryContext';
import { RouterProvider } from './app/router';
import { AuthProvider } from './auth/AuthContext';
import { bankApi } from './data/bankApi';
import { firestoreRepository } from './data/firestoreRepository';
import { auth, db } from './firebase';
import './styles/global.css';

const bankUrl = import.meta.env.VITE_BANK_SYNC_URL;
const bank = bankUrl
  ? bankApi(bankUrl, async () => {
      const user = auth.currentUser;
      if (!user) throw new Error('Connexion requise');
      return user.getIdToken();
    })
  : null;

const root = document.getElementById('root');
if (!root) throw new Error('Élément #root introuvable');

createRoot(root).render(
  <StrictMode>
    <RouterProvider>
      <RepositoryProvider repository={firestoreRepository(db, bank)}>
        <AuthProvider auth={auth}>
          <App />
        </AuthProvider>
      </RepositoryProvider>
    </RouterProvider>
  </StrictMode>,
);
