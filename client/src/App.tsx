import React from 'react';
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import { AuthProvider, useAuth } from './context/AuthContext';
import { BrandLogo, Footer } from './components/Layout';
import { LandingPage } from './pages/LandingPage';
import { RegisterPage, SignInPage } from './pages/AuthPages';
import { DashboardPage } from './pages/DashboardPage';
import { MonitorFormPage } from './pages/MonitorFormPage';
import { MonitorDetailPage } from './pages/MonitorDetailPage';
import { IncidentsPage } from './pages/IncidentsPage';
import { StatusPagesAdminPage } from './pages/StatusPagesAdminPage';
import { PublicStatusPage } from './pages/PublicStatusPage';
import { NotFoundPage, PrivacyPage } from './pages/PrivacyAndNotFoundPages';

function ServiceUnavailableView({
  message,
  onRetry,
}: {
  message: string | null;
  onRetry: () => void;
}) {
  return (
    <div style={{ minHeight: '100vh', display: 'flex', flexDirection: 'column' }}>
      <header className="topbar">
        <div className="container topbar-inner">
          <a href="/">
            <BrandLogo />
          </a>
        </div>
      </header>
      <main className="auth-wrap" style={{ flex: 1 }}>
        <div className="empty-state" style={{ maxWidth: 480, width: '100%' }}>
          <div
            className="mono text-amber"
            style={{ fontSize: 13, fontWeight: 600, marginBottom: 8 }}
          >
            CONNECTION ISSUE
          </div>
          <h3>We cannot reach the PulseCheck API right now</h3>
          <p>
            {message ||
              'The server or database may be temporarily unavailable. Please try again in a moment.'}
          </p>
          <button type="button" className="btn btn-primary" onClick={onRetry}>
            Try again
          </button>
        </div>
      </main>
      <Footer />
    </div>
  );
}

function RequireAuth({ children }: { children: React.ReactElement }) {
  const { user, loading, apiUnreachable, apiErrorMessage, refreshUser } = useAuth();
  if (loading) {
    return (
      <div className="loading-box" style={{ minHeight: '100vh', justifyContent: 'center' }}>
        <div className="spinner" />
        Checking session...
      </div>
    );
  }
  if (apiUnreachable) {
    return <ServiceUnavailableView message={apiErrorMessage} onRetry={() => void refreshUser()} />;
  }
  if (!user) {
    return <Navigate to="/sign-in" replace />;
  }
  return children;
}

export function App() {
  return (
    <AuthProvider>
      <BrowserRouter>
        <Routes>
          <Route path="/" element={<LandingPage />} />
          <Route path="/register" element={<RegisterPage />} />
          <Route path="/sign-in" element={<SignInPage />} />
          <Route path="/privacy" element={<PrivacyPage />} />
          <Route path="/status/:slug" element={<PublicStatusPage />} />

          <Route
            path="/app"
            element={
              <RequireAuth>
                <DashboardPage />
              </RequireAuth>
            }
          />
          <Route
            path="/app/monitors/new"
            element={
              <RequireAuth>
                <MonitorFormPage />
              </RequireAuth>
            }
          />
          <Route
            path="/app/monitors/:id/edit"
            element={
              <RequireAuth>
                <MonitorFormPage />
              </RequireAuth>
            }
          />
          <Route
            path="/app/monitors/:id"
            element={
              <RequireAuth>
                <MonitorDetailPage />
              </RequireAuth>
            }
          />
          <Route
            path="/app/incidents"
            element={
              <RequireAuth>
                <IncidentsPage />
              </RequireAuth>
            }
          />
          <Route
            path="/app/status-pages"
            element={
              <RequireAuth>
                <StatusPagesAdminPage />
              </RequireAuth>
            }
          />

          <Route path="*" element={<NotFoundPage />} />
        </Routes>
      </BrowserRouter>
    </AuthProvider>
  );
}

export default App;
