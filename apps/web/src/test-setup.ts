import '@testing-library/jest-dom/vitest';
import { vi } from 'vitest';

vi.mock('firebase/auth', async () => (await import('./test/mocks')).firebaseAuthModule);
vi.mock('virtual:pwa-register/react', async () => (await import('./test/mocks')).pwaModule);

// jsdom n'implémente pas le défilement.
window.scrollTo = () => {};
