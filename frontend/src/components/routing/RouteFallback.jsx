import AppLayout from '../layout/AppLayout';
import Spinner from '../common/Spinner';

/**
 * Shown while a lazily loaded page's code downloads: the real app shell (rail,
 * header with the page title) with a quiet spinner, so navigation never
 * flashes a blank screen.
 */
export default function RouteFallback({ title }) {
  return (
    <AppLayout title={title} hideTimezoneSuggestion>
      <div className="flex min-h-[40vh] flex-col items-center justify-center gap-3 text-ink-muted" role="status" aria-live="polite" data-testid="route-loading">
        <Spinner size="lg" className="text-primary" />
        <p className="text-[13px]">Opening {title}…</p>
      </div>
    </AppLayout>
  );
}
