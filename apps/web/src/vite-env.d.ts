/// <reference types="vite/client" />

declare const __APP_VERSION__: string;
declare const __APP_COMMIT__: string;

interface ImportMetaEnv {
  readonly VITE_FIREBASE_API_KEY: string;
  readonly VITE_FIREBASE_AUTH_DOMAIN: string;
  readonly VITE_FIREBASE_PROJECT_ID: string;
  readonly VITE_FIREBASE_APP_ID: string;
  /** « true » : utilise les émulateurs Firebase locaux (développement et tests). */
  readonly VITE_USE_EMULATORS?: string;
  /** Nom de l'environnement affiché dans l'appli hors production. */
  readonly VITE_ENV_LABEL?: string;
  /** Adresse du service de synchronisation bancaire ; absente : pas de synchronisation. */
  readonly VITE_BANK_SYNC_URL?: string;
  /** Clé publique VAPID des notifications ; absente : notifications indisponibles. */
  readonly VITE_VAPID_PUBLIC_KEY?: string;
}
