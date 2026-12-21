import { useAuth } from './auth/AuthContext';
import { UpdatePrompt } from './pwa/UpdatePrompt';
import { Home } from './screens/Home';
import { SignIn } from './screens/SignIn';

export function App() {
  const { state } = useAuth();

  return (
    <>
      {state.status === 'loading' && (
        <p aria-busy="true" className="visually-hidden">
          Chargement…
        </p>
      )}
      {state.status === 'signedOut' && <SignIn />}
      {state.status === 'signedIn' && (
        <Home name={state.user.displayName?.split(' ')[0] ?? state.user.email ?? ''} />
      )}
      <UpdatePrompt />
    </>
  );
}
