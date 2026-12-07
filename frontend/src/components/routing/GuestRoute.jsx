import { Navigate, Outlet, useLocation } from 'react-router';
import { useAuth } from '../../hooks/useAuth';
import FullPageLoader from '../common/FullPageLoader';
import SessionUnavailable from './SessionUnavailable';

/**
 * Login/registration routes: authenticated users are sent on to the page they
 * originally asked for (set by ProtectedRoute), or the dashboard.
 */
export default function GuestRoute() {
  const { isAuthenticated, isInitializing, isUnavailable } = useAuth();
  const location = useLocation();

  if (isInitializing) return <FullPageLoader label="Checking your session…" />;
  // A stored session exists but couldn't be checked: retry it, or log out to use the form.
  if (isUnavailable) return <SessionUnavailable />;
  if (isAuthenticated) return <Navigate to={safeRedirectPath(location.state?.from)} replace />;
  return <Outlet />;
}

/** Only allow same-app paths (e.g. "/dashboard"), never external URLs. */
export function safeRedirectPath(from) {
  return typeof from === 'string' && from.startsWith('/') && !from.startsWith('//') && from !== '/login' && from !== '/register'
    ? from
    : '/dashboard';
}
