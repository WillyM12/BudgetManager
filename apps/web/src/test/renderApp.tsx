import { act, render } from '@testing-library/react';
import type { Auth, User } from 'firebase/auth';
import { App } from '../App';
import { RepositoryProvider } from '../app/RepositoryContext';
import { RouterProvider } from '../app/router';
import { AuthProvider } from '../auth/AuthContext';
import { MemoryRepository } from './memoryRepository';
import { authMock } from './mocks';

export function renderApp({
  repository = new MemoryRepository(),
  path = '/',
  user,
}: {
  repository?: MemoryRepository;
  path?: string;
  user?: Partial<User> | null;
} = {}) {
  window.history.replaceState(null, '', path);
  render(
    <RouterProvider>
      <RepositoryProvider repository={repository}>
        <AuthProvider auth={{} as Auth}>
          <App />
        </AuthProvider>
      </RepositoryProvider>
    </RouterProvider>,
  );
  if (user !== undefined) emitUser(user);
  return { repository };
}

export function emitUser(user: Partial<User> | null) {
  act(() => {
    authMock.listener?.(user);
  });
}
