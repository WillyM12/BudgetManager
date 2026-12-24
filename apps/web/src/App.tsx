import { useEffect } from 'react';
import { useAuth } from './auth/AuthContext';
import { HouseholdProvider, useHouseholdState } from './app/HouseholdContext';
import { MonthProvider } from './app/MonthContext';
import { useRouter } from './app/router';
import { UpdatePrompt } from './pwa/UpdatePrompt';
import { ChargeFormScreen } from './screens/ChargeFormScreen';
import { ChargesScreen } from './screens/ChargesScreen';
import { ClassifyScreen } from './screens/ClassifyScreen';
import { DetailScreen } from './screens/DetailScreen';
import { RemindersScreen } from './screens/RemindersScreen';
import { ReviewScreen } from './screens/ReviewScreen';
import { HistoryScreen } from './screens/HistoryScreen';
import { HomeScreen } from './screens/HomeScreen';
import { HousePaymentScreen, HouseScreen } from './screens/HouseScreen';
import { IncomesScreen } from './screens/IncomesScreen';
import { Onboarding } from './screens/Onboarding';
import { OperationsScreen } from './screens/OperationsScreen';
import { SettingsScreen } from './screens/SettingsScreen';
import { SignIn } from './screens/SignIn';

export function App() {
  const { state } = useAuth();

  return (
    <>
      {state.status === 'loading' && <Loading />}
      {state.status === 'signedOut' && <SignIn />}
      {state.status === 'signedIn' && (
        <HouseholdProvider uid={state.user.uid}>
          <HouseholdGate
            uid={state.user.uid}
            defaultName={state.user.displayName?.split(' ')[0] ?? ''}
          />
        </HouseholdProvider>
      )}
      <UpdatePrompt />
    </>
  );
}

function Loading() {
  return (
    <p aria-busy="true" className="visually-hidden">
      Chargement…
    </p>
  );
}

function HouseholdGate({ uid, defaultName }: { uid: string; defaultName: string }) {
  const household = useHouseholdState();
  if (household.status === 'loading') return <Loading />;
  if (household.status === 'none') return <Onboarding uid={uid} defaultName={defaultName} />;
  return (
    <MonthProvider>
      <Routes uid={uid} />
    </MonthProvider>
  );
}

function Routes({ uid }: { uid: string }) {
  const { path, params, navigate } = useRouter();
  const known =
    /^\/(operations(\/[\w-]+)?|charges(\/[\w-]+)?|maison(\/[\w-]+)?|revenus|detail|bilan|historique|rappels|reglages)?$/.test(
      path,
    );

  // Lien d'invitation ouvert par un membre déjà installé, ou adresse inconnue : accueil.
  useEffect(() => {
    if (params.has('invitation') || !known) navigate('/', { replace: true });
  }, [params, known, navigate]);

  if (path === '/operations') return <OperationsScreen />;
  if (path.startsWith('/operations/'))
    return <ClassifyScreen transactionId={path.slice('/operations/'.length)} />;
  if (path === '/charges') return <ChargesScreen />;
  if (path === '/charges/nouvelle') return <ChargeFormScreen chargeId={null} />;
  if (path.startsWith('/charges/'))
    return <ChargeFormScreen chargeId={path.slice('/charges/'.length)} />;
  if (path === '/maison') return <HouseScreen />;
  if (path === '/maison/nouveau') return <HousePaymentScreen paymentId={null} />;
  if (path.startsWith('/maison/'))
    return <HousePaymentScreen paymentId={path.slice('/maison/'.length)} />;
  if (path === '/revenus') return <IncomesScreen />;
  if (path === '/detail') return <DetailScreen />;
  if (path === '/bilan') return <ReviewScreen />;
  if (path === '/historique') return <HistoryScreen />;
  if (path === '/rappels') return <RemindersScreen />;
  if (path === '/reglages') return <SettingsScreen uid={uid} />;
  return <HomeScreen />;
}
