import { defineConfig } from 'vitest/config';

// Exécuté via `pnpm test:rules` (à la racine), qui démarre l'émulateur Firestore.
export default defineConfig({
  test: {
    globals: true,
    include: ['tests/**/*.test.ts'],
    fileParallelism: false,
  },
});
