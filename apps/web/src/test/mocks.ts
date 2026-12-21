/**
 * Doublures partagées par les tests : Firebase Auth et l'enregistrement du
 * service worker. Branchées dans test-setup.ts.
 */
import type { Auth, User } from 'firebase/auth';
import { vi } from 'vitest';

type Listener = (user: Partial<User> | null) => void;

export const authMock = {
  listener: null as Listener | null,
  signInWithPopup: vi.fn<() => Promise<void>>(),
  signOut: vi.fn<() => Promise<void>>(),
};

export const firebaseAuthModule = {
  GoogleAuthProvider: class {
    providerId = 'google.com';
  },
  onAuthStateChanged: (_auth: Auth, callback: Listener) => {
    authMock.listener = callback;
    return () => {};
  },
  signInWithPopup: () => authMock.signInWithPopup(),
  signOut: () => authMock.signOut(),
};

export const pwaMock = { needRefresh: false, update: vi.fn() };

export const pwaModule = {
  useRegisterSW: () => ({
    needRefresh: [pwaMock.needRefresh, vi.fn()],
    offlineReady: [false, vi.fn()],
    updateServiceWorker: pwaMock.update,
  }),
};
