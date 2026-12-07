import { RotateCw } from 'lucide-react';
import Button from '../common/Button';
import StatBand from '../common/StatBand';
import { STAT_DEFINITIONS } from '../../utils/applicationStats';

const STATS = [
  { key: 'total', label: 'Total applications' },
  { key: 'inProgress', label: 'In progress' },
  { key: 'interviews', label: 'Interviews' },
  { key: 'offers', label: 'Offers' },
];

/**
 * Four figures counted by the server over all of the user's applications as one ledger band: large dark
 * numbers, clear labels, thin rules above and below, thin vertical separators.
 * No icons, colours or containers.
 */
export default function StatsOverview({ stats, isLoading, error, onRetry }) {
  return (
    <section aria-labelledby="overview-heading" aria-busy={isLoading || undefined}>
      <h3 id="overview-heading" className="sr-only">
        Overview
      </h3>

      {error && !isLoading ? (
        <div className="flex flex-col items-start gap-3 border-y border-hairline py-5" role="alert">
          <p className="text-[14px] text-ink">
            <span className="font-semibold text-red-700">Couldn&apos;t load your statistics.</span> {error.message || 'Something went wrong. Please try again.'}
          </p>
          <Button variant="secondary" size="sm" onClick={onRetry}>
            <RotateCw aria-hidden="true" />
            Try again
          </Button>
        </div>
      ) : (
        <>
          {isLoading && <span className="sr-only" role="status">Loading statistics…</span>}
          <StatBand
            isLoading={isLoading || !stats}
            items={STATS.map(({ key, label }) => ({ key, label, value: stats?.[key], hint: STAT_DEFINITIONS[key], testId: `stat-${key}` }))}
          />
        </>
      )}
    </section>
  );
}
