import { AppProvider, useApp } from './context/AppContext';
import { AppShell } from './components/AppShell';
import { LoginPage } from './pages/LoginPage';
import { ConsolePage } from './pages/ConsolePage';
import { TripsPage } from './pages/TripsPage';
import { FootprintPage } from './pages/FootprintPage';
import { ChargingPage } from './pages/ChargingPage';
import { EfficiencyPage } from './pages/EfficiencyPage';
import { StatusPage } from './pages/StatusPage';
import { AccountsPage } from './pages/AccountsPage';

function MainRouter() {
  const { loadingAuth, user, page } = useApp();

  if (loadingAuth) {
    return (
      <div
        style={{
          minHeight: '100vh',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          color: 'var(--text-muted)',
          fontSize: 14,
        }}
      >
        正在加载 Xiaomi EV Owner Manager...
      </div>
    );
  }

  if (!user) {
    return <LoginPage />;
  }

  return (
    <AppShell>
      {page === 'console' && <ConsolePage />}
      {page === 'trips' && <TripsPage />}
      {page === 'footprint' && <FootprintPage />}
      {page === 'charging' && <ChargingPage />}
      {page === 'efficiency' && <EfficiencyPage />}
      {page === 'status' && <StatusPage />}
      {page === 'accounts' && <AccountsPage />}
    </AppShell>
  );
}

export function App() {
  return (
    <AppProvider>
      <MainRouter />
    </AppProvider>
  );
}

export default App;
