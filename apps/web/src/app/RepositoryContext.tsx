import { createContext, use, type ReactNode } from 'react';
import type { Repository } from '../data/model';

const RepositoryContext = createContext<Repository | null>(null);

export function RepositoryProvider({
  repository,
  children,
}: {
  repository: Repository;
  children: ReactNode;
}) {
  return <RepositoryContext value={repository}>{children}</RepositoryContext>;
}

export function useRepository(): Repository {
  const value = use(RepositoryContext);
  if (!value) throw new Error('useRepository doit être utilisé dans <RepositoryProvider>');
  return value;
}
