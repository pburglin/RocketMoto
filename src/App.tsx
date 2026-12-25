import { Component, lazy, Suspense, type ReactNode } from 'react';
import { BrowserRouter, Link, Navigate, Route, Routes, useLocation } from 'react-router-dom';
import { X } from 'lucide-react';
import { AppProvider, useApp } from './context/AppStore';
import { PwaProvider } from './context/PwaContext';
import { RideQueueProvider } from './context/RideQueueContext';
import { InstallInstructionsDialog } from './components/InstallRocketMoto';
import { TopBar } from './components/TopBar';
import { Footer } from './components/Footer';
import { Home } from './pages/Home';
import { SearchResults } from './pages/SearchResults';

const RouteDetails = lazy(async () => ({ default: (await import('./pages/RouteDetails')).RouteDetails }));
const RouteEditor = lazy(async () => ({ default: (await import('./pages/RouteEditor')).RouteEditor }));
const Moderation = lazy(async () => ({ default: (await import('./pages/Moderation')).Moderation }));
const Favorites = lazy(async () => ({ default: (await import('./pages/Favorites')).Favorites }));
const MyList = lazy(async () => ({ default: (await import('./pages/MyList')).MyList }));
const Profile = lazy(async () => ({ default: (await import('./pages/Profile')).Profile }));
const Leaderboards = lazy(async () => ({ default: (await import('./pages/Leaderboards')).Leaderboards }));
const FAQ = lazy(async () => ({ default: (await import('./pages/FAQ')).FAQ }));
const Terms = lazy(async () => ({ default: (await import('./pages/Terms')).Terms }));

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

interface RouteErrorBoundaryProps {
  resetKey: string;
  children: ReactNode;
}

interface RouteErrorBoundaryState {
  hasError: boolean;
}

class RouteErrorBoundary extends Component<RouteErrorBoundaryProps, RouteErrorBoundaryState> {
  state: RouteErrorBoundaryState = { hasError: false };

  static getDerivedStateFromError(): RouteErrorBoundaryState {
    return { hasError: true };
  }

  componentDidUpdate(prevProps: RouteErrorBoundaryProps) {
    if (this.state.hasError && prevProps.resetKey !== this.props.resetKey) {
      this.setState({ hasError: false });
    }
  }

  private handleReload = () => {
    window.location.reload();
  };

  private handleReset = () => {
    this.setState({ hasError: false });
  };

  render() {
    if (this.state.hasError) {
      return (
        <section
          className="container"
          role="alert"
          aria-labelledby="route-error-heading"
          aria-describedby="route-error-description"
          style={{ paddingBlock: '3rem' }}
        >
          <div
            style={{
              maxWidth: '34rem',
              marginInline: 'auto',
              padding: '2rem',
              background: 'var(--bg-card)',
              border: '1px solid var(--line)',
            }}
          >
            <h1 id="route-error-heading" className="font-display" style={{ margin: '0 0 0.75rem', fontSize: '2rem', lineHeight: 1.1 }}>
              This page couldn&apos;t load
            </h1>
            <p id="route-error-description" style={{ margin: '0 0 1.5rem', color: 'var(--ink-muted)' }}>
              A connection issue or app update may have interrupted loading this page. Reload the page to try again, or return home.
            </p>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.75rem' }}>
              <button type="button" className="btn btn-primary" onClick={this.handleReload}>
                Reload page
              </button>
              <Link to="/" className="btn btn-secondary" onClick={this.handleReset}>
                Go to Home
              </Link>
            </div>
          </div>
        </section>
      );
    }

    return this.props.children;
  }
}

function AppShell() {
  const location = useLocation();
  const routeResetKey = `${location.pathname}${location.search}${location.hash}:${location.key}`;

  return (
    <div style={{ minHeight: '100vh', display: 'flex', flexDirection: 'column' }}>
      <a href="#main-content" className="skip-link">
        Skip to content
      </a>
      <TopBar />
      <main id="main-content" style={{ flex: 1 }}>
        <RouteErrorBoundary resetKey={routeResetKey}>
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
              <Route path="*" element={<Navigate to="/" replace />} />
            </Routes>
          </Suspense>
        </RouteErrorBoundary>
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
