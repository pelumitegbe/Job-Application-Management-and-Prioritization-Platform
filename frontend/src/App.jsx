import { lazy, Suspense } from 'react';
import { Navigate, Route, Routes } from 'react-router';
import { useAuth } from './hooks/useAuth';
import ProtectedRoute from './components/routing/ProtectedRoute';
import GuestRoute from './components/routing/GuestRoute';
import FullPageLoader from './components/common/FullPageLoader';
import SessionUnavailable from './components/routing/SessionUnavailable';
import RouteFallback from './components/routing/RouteFallback';
import { ToastProvider } from './context/ToastContext';
import Login from './pages/Login';
import Register from './pages/Register';
import Dashboard from './pages/Dashboard';
import NotFound from './pages/NotFound';

// Route-level code splitting: the login pages and the dashboard (the first
// screen after login) are in the main bundle; every other page downloads the
// first time it is opened. Shared code (layout, dialogs, UI kit) stays shared.
const Applications = lazy(() => import('./pages/Applications'));
const BulkAddApplications = lazy(() => import('./pages/BulkAddApplications'));
const Priorities = lazy(() => import('./pages/Priorities'));
const ActionCenter = lazy(() => import('./pages/ActionCenter'));
const Calendar = lazy(() => import('./pages/Calendar'));
const Settings = lazy(() => import('./pages/Settings'));

function lazyPage(Page, title) {
  return (
    <Suspense fallback={<RouteFallback title={title} />}>
      <Page />
    </Suspense>
  );
}

function RootRedirect() {
  const { isAuthenticated, isInitializing, isUnavailable } = useAuth();
  if (isInitializing) return <FullPageLoader label="Checking your session…" />;
  if (isUnavailable) return <SessionUnavailable />;
  return <Navigate to={isAuthenticated ? '/dashboard' : '/login'} replace />;
}

export default function App() {
  return (
    <ToastProvider>
      <Routes>
        <Route path="/" element={<RootRedirect />} />
        <Route element={<GuestRoute />}>
          <Route path="/login" element={<Login />} />
          <Route path="/register" element={<Register />} />
        </Route>
        <Route element={<ProtectedRoute />}>
          <Route path="/dashboard" element={<Dashboard />} />
          <Route path="/applications" element={lazyPage(Applications, 'Applications')} />
          <Route path="/applications/bulk" element={lazyPage(BulkAddApplications, 'Add applications')} />
          <Route path="/priorities" element={lazyPage(Priorities, 'Priorities')} />
          <Route path="/actions" element={lazyPage(ActionCenter, 'Action Center')} />
          <Route path="/calendar" element={lazyPage(Calendar, 'Calendar')} />
          <Route path="/settings" element={lazyPage(Settings, 'Settings')} />
        </Route>
        <Route path="*" element={<NotFound />} />
      </Routes>
    </ToastProvider>
  );
}
