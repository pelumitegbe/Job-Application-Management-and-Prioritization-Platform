import { CloudOff, LogOut, RotateCw } from 'lucide-react';
import Logo from '../common/Logo';
import Button from '../common/Button';
import { useAuth } from '../../hooks/useAuth';

/**
 * Shown instead of a protected page when a stored session exists but the
 * server couldn't confirm it (backend down, offline, 5xx). The session is kept:
 * "Try again" re-checks it (as does coming back online or returning to the tab),
 * and "Log out" discards it. Nothing here redirects to the login page.
 */
export default function SessionUnavailable() {
  const { restoreError, isRetrying, retrySession, logout } = useAuth();

  return (
    <main className="flex min-h-full flex-col bg-canvas px-5 py-8 sm:px-8">
      <Logo />
      <div className="mx-auto flex w-full max-w-md flex-1 flex-col justify-center py-12">
        <section aria-labelledby="session-unavailable-heading" className="border-t border-ink pt-6" data-testid="session-unavailable">
          <CloudOff className="size-6 text-ink-muted" aria-hidden="true" />
          <h1 id="session-unavailable-heading" className="mt-4 text-[26px] font-semibold leading-tight tracking-[-0.03em] text-ink">
            Can&apos;t reach the server
          </h1>
          <p className="mt-3 text-[14.5px] leading-relaxed text-ink-muted" role="alert">
            {restoreError?.message}
          </p>
          <p className="mt-2 text-[13.5px] leading-relaxed text-ink-muted">You&apos;re still signed in on this device. We&apos;ll try again when your connection returns, or you can retry now.</p>
          <div className="mt-6 flex flex-wrap items-center gap-3">
            <Button onClick={retrySession} disabled={isRetrying}>
              <RotateCw className={isRetrying ? 'animate-spin' : undefined} aria-hidden="true" />
              {isRetrying ? 'Trying again…' : 'Try again'}
            </Button>
            <Button variant="secondary" onClick={logout} disabled={isRetrying}>
              <LogOut aria-hidden="true" />
              Log out
            </Button>
          </div>
          {isRetrying && (
            <span className="sr-only" role="status">
              Checking your session…
            </span>
          )}
        </section>
      </div>
    </main>
  );
}
