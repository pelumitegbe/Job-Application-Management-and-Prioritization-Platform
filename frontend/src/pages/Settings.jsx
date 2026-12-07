import AppLayout from '../components/layout/AppLayout';
import PageHeader from '../components/common/PageHeader';
import TimezoneSettings from '../components/settings/TimezoneSettings';
import { useAuth } from '../hooks/useAuth';

function formatLongDate(value) {
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? '—' : date.toLocaleDateString(undefined, { year: 'numeric', month: 'long', day: 'numeric' });
}

/** Settings: clearly separated sections set with rules, headings and whitespace (no cards). */
export default function Settings() {
  const { user } = useAuth();
  return (
    <AppLayout title="Settings" hideTimezoneSuggestion>
      <div className="flex flex-col gap-10">
        <PageHeader id="settings-heading" title="Settings" description="Preferences for your account." />

        <section aria-labelledby="account-settings-heading" className="grid gap-x-12 gap-y-5 border-t border-ink pt-5 lg:grid-cols-[16rem_minmax(0,1fr)]">
          <div>
            <h3 id="account-settings-heading" className="text-[17px] font-semibold tracking-[-0.02em] text-ink">
              Account
            </h3>
            <p className="mt-1.5 text-[13.5px] leading-relaxed text-ink-muted">The details you signed up with.</p>
          </div>
          <dl className="grid grid-cols-1 gap-x-8 gap-y-4 text-[13.5px] [overflow-wrap:anywhere] sm:grid-cols-3">
            <div className="min-w-0">
              <dt className="text-[11px] font-semibold uppercase tracking-[0.06em] text-ink-muted">Name</dt>
              <dd className="mt-1 truncate font-semibold text-ink">{user?.name}</dd>
            </div>
            <div className="min-w-0">
              <dt className="text-[11px] font-semibold uppercase tracking-[0.06em] text-ink-muted">Email</dt>
              <dd className="mt-1 break-all font-semibold text-ink">{user?.email}</dd>
            </div>
            <div className="min-w-0">
              <dt className="text-[11px] font-semibold uppercase tracking-[0.06em] text-ink-muted">Member since</dt>
              <dd className="mt-1 font-semibold text-ink">{formatLongDate(user?.createdAt)}</dd>
            </div>
          </dl>
        </section>

        <TimezoneSettings />
      </div>
    </AppLayout>
  );
}
