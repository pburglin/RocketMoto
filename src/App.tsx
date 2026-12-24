import { BrowserRouter, Route, Routes } from 'react-router-dom';
import { X } from 'lucide-react';
import { AppProvider, useApp } from './context/AppStore';
import { PwaProvider } from './context/PwaContext';
import { RideQueueProvider } from './context/RideQueueContext';
import { InstallInstructionsDialog } from './components/InstallRocketMoto';
import { TopBar } from './components/TopBar';
import { Footer } from './components/Footer';
import { Home } from './pages/Home';
import { SearchResults } from './pages/SearchResults';
import { lazy, Suspense } from 'react';
import { Favorites } from './pages/Favorites';
import { MyList } from './pages/MyList';
import { Profile } from './pages/Profile';
import { Leaderboards } from './pages/Leaderboards';
import { FAQ } from './pages/FAQ';
import { Terms } from './pages/Terms';

const RouteDetails = lazy(async () => ({ default: (await import('./pages/RouteDetails')).RouteDetails }));
const RouteEditor = lazy(async () => ({ default: (await import('./pages/RouteEditor')).RouteEditor }));
const Moderation = lazy(async () => ({ default: (await import('./pages/Moderation')).Moderation }));

function ToastHost() {
  const { toast, dismissToast } = useApp();
  if (!toast) return null;
  return (
    <div className="toast-banner" role="status" aria-live="polite">
      <span>{toast.message}</span>
      <button
        type="button"
        onClick={dismissToast}
        aria-label="Dismiss notification"
        style={{ background: 'transparent', border: 'none', color: 'var(--ink-dim)', padding: 0, display: 'grid' }}
      >
        <X size={15} />
      </button>
    </div>
  );
}

function AppShell() {
  return (
    <div style={{ minHeight: '100vh', display: 'flex', flexDirection: 'column' }}>
      <a href="#main-content" className="skip-link">
        Skip to content
      </a>
      <TopBar />
      <main id="main-content" style={{ flex: 1 }}>
        <Suspense fallback={<p role="status">Loading…</p>}>
          <Routes>
            <Route path="/" element={<Home />} />
            <Route path="/search" element={<SearchResults />} />
            <Route path="/routes/new" element={<RouteEditor mode="create" />} />
            <Route path="/create" element={<RouteEditor mode="create" />} />
            <Route path="/routes/:id" element={<RouteDetails />} />
            <Route path="/routes/:id/edit" element={<RouteEditor mode="edit" />} />
            <Route path="/favorites" element={<Favorites />} />
            <Route path="/bookmarks" element={<Favorites />} />
            <Route path="/my-list" element={<MyList />} />
            <Route path="/submissions" element={<Moderation mode="mine" />} />
            <Route path="/admin/moderation" element={<Moderation mode="admin" />} />
            <Route path="/profile" element={<Profile />} />
            <Route path="/leaderboards" element={<Leaderboards />} />
            <Route path="/faq" element={<FAQ />} />
            <Route path="/terms" element={<Terms />} />
            <Route path="*" element={<Home />} />
          </Routes>
        </Suspense>
      </main>
      <Footer />
      <InstallInstructionsDialog />
      <ToastHost />
    </div>
  );
}

export default function App() {
  return (
    <BrowserRouter>
      <PwaProvider>
        <AppProvider>
          <RideQueueProvider>
            <AppShell />
          </RideQueueProvider>
        </AppProvider>
      </PwaProvider>
    </BrowserRouter>
  );
}
