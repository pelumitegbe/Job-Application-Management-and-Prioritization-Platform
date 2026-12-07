import { Plus } from 'lucide-react';
import { Button } from '@/components/ui/button';
import CompanyMonogram from '../common/CompanyMonogram';
import SectionHeader from '../common/SectionHeader';
import StatusBadge from '../applications/StatusBadge';
import { formatDate, formatLocalDate, pluralize } from '../../utils/formatters';

/** The latest applications (same data as the statistics) as a flat, compact table. */
export default function RecentApplications({ recent, total, isLoading, error, onAdd, onSelect }) {
  const isEmpty = !isLoading && !error && total === 0;

  return (
    <section aria-labelledby="recent-heading" className="min-w-0">
      <SectionHeader
        id="recent-heading"
        title={isEmpty ? 'No applications yet' : 'Recent applications'}
        note={!isEmpty && total ? `Latest of ${pluralize(total, 'application')}` : undefined}
        link={isEmpty ? undefined : { to: '/applications', label: 'View all applications' }}
      />

      <div>
        {isLoading && (
          <div aria-hidden="true">
            {[0, 1, 2].map((i) => (
              <div key={i} className="flex items-center gap-3 border-b border-hairline py-3.5 last:border-b-0">
                <span className="size-7 animate-pulse rounded-[7px] bg-gray-100" />
                <span className="h-3 w-1/3 animate-pulse rounded bg-gray-100" />
              </div>
            ))}
          </div>
        )}

        {isEmpty && (
          <div className="flex flex-col items-start gap-3 py-6">
            <p className="text-[14px] text-ink-muted">Add the jobs you’re applying for and follow each one from Saved to Offer.</p>
            <Button variant="brand" onClick={onAdd} className="h-9 rounded-lg px-3.5 text-[13.5px]">
              <Plus aria-hidden="true" />
              Add your first application
            </Button>
          </div>
        )}

        {!isLoading && !error && recent.length > 0 && (
          <table className="w-full table-fixed text-left">
            <caption className="sr-only">Most recently added applications</caption>
            <thead className="hidden sm:table-header-group">
              <tr className="border-b border-hairline text-[11px] font-semibold uppercase tracking-[0.06em] text-ink-muted">
                <th scope="col" className="py-2.5 font-semibold">Application</th>
                <th scope="col" className="w-36 py-2.5 font-semibold">Status</th>
                <th scope="col" className="w-32 py-2.5 font-semibold">Deadline</th>
                <th scope="col" className="w-32 py-2.5 text-right font-semibold">Added</th>
              </tr>
            </thead>
            <tbody>
              {recent.map((application) => (
                <tr
                  key={application.id}
                  className="group relative border-b border-hairline last:border-b-0 has-[button:focus-visible]:outline-2 has-[button:focus-visible]:outline-brand/80"
                >
                  <td className="py-3 pr-3">
                    <div className="flex min-w-0 items-center gap-3">
                      <CompanyMonogram name={application.company} size="sm" />
                      <div className="min-w-0">
                        <p className="truncate text-[14px] font-semibold tracking-[-0.01em] text-ink">
                          <button
                            type="button"
                            onClick={() => onSelect?.(application)}
                            aria-label={`${application.position} at ${application.company}: view details`}
                            className="text-left outline-none transition-colors group-hover:text-brand after:absolute after:inset-0 after:content-[''] focus-visible:underline"
                          >
                            {application.position}
                          </button>
                        </p>
                        <p className="truncate text-[13px] text-ink-muted">
                          {application.company}
                          <span className="sm:hidden"> · {application.status}</span>
                        </p>
                      </div>
                    </div>
                  </td>
                  <td className="hidden py-3 sm:table-cell">
                    <StatusBadge status={application.status} />
                  </td>
                  <td className="hidden py-3 font-mono text-[12.5px] text-ink-muted sm:table-cell">{application.deadline ? formatDate(application.deadline) : '—'}</td>
                  <td className="hidden py-3 text-right font-mono text-[12.5px] text-ink-muted sm:table-cell">{formatLocalDate(application.createdAt)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
    </section>
  );
}
