import { Navigate, Outlet, useLocation } from 'react-router';
import { useAuth } from '../../hooks/useAuth';
import FullPageLoader from '../common/FullPageLoader';
import SessionUnavailable from './SessionUnavailable';

/**
 * Renders child routes only for authenticated users; signed-out visitors go to
 * /login. A session that couldn't be checked because of an outage shows a
 * recovery screen instead (see SessionUnavailable).
 */
export default function ProtectedRoute() {
  const { isAuthenticated, isInitializing, isUnavailable } = useAuth();
  const location = useLocation();

  // Wait for the stored session to be verified before deciding.
  if (isInitializing) return <FullPageLoader label="Checking your session…" />;
  // A stored session the server couldn't check (outage): keep it and offer a retry, don't redirect.
  if (isUnavailable) return <SessionUnavailable />;

  if (!isAuthenticated) {
    return <Navigate to="/login" replace state={{ from: location.pathname }} />;
  }
  return <Outlet />;
}
