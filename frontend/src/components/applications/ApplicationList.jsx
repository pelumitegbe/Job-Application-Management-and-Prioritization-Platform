import { ExternalLink, Pencil, Trash2 } from 'lucide-react';
import { cn } from '@/lib/utils';
import { formatDate } from '../../utils/formatters';
import CompanyMonogram from '../common/CompanyMonogram';
import StatusBadge from './StatusBadge';
import { InterestLevelIndicator } from './InterestLevel';

const EMPTY = <span className="text-ink-faint">—</span>;
const iconButton =
  'inline-flex size-8 shrink-0 items-center justify-center rounded-md text-ink-muted outline-none transition-colors focus-visible:ring-3 focus-visible:ring-ring/35';

const describe = (application) => `${application.position} at ${application.company}`;

function JobLink({ application, className }) {
  if (!application.jobUrl) return null;
  return (
    <a
      href={application.jobUrl}
      target="_blank"
      rel="noopener noreferrer"
      className={cn(iconButton, 'size-7 hover:bg-black/[0.05] hover:text-primary', className)}
      aria-label={`Open job posting for ${describe(application)} (opens in a new tab)`}
    >
      <ExternalLink className="size-3.5" aria-hidden="true" />
    </a>
  );
}

/** The position doubles as the "view details" control; it turns jade on row hover. */
function ViewButton({ application, onView, className }) {
  return (
    <button
      type="button"
      onClick={() => onView(application)}
      aria-label={`${describe(application)}: view details`}
      className={cn(
        'rounded-sm text-left text-[14px] font-semibold tracking-[-0.01em] text-ink outline-none transition-colors group-hover:text-primary hover:underline underline-offset-4 focus-visible:ring-3 focus-visible:ring-ring/35',
        className
      )}
    >
      {application.position}
    </button>
  );
}

function RowActions({ application, onEdit, onDelete }) {
  return (
    <div className="flex items-center justify-end gap-0.5">
      <button type="button" onClick={() => onEdit(application)} className={cn(iconButton, 'hover:bg-black/[0.05] hover:text-ink')} aria-label={`Edit ${describe(application)}`}>
        <Pencil className="size-[15px]" aria-hidden="true" />
      </button>
      <button type="button" onClick={() => onDelete(application)} className={cn(iconButton, 'hover:bg-red-50 hover:text-red-700')} aria-label={`Delete ${describe(application)}`}>
        <Trash2 className="size-[15px]" aria-hidden="true" />
      </button>
    </div>
  );
}

/** Desktop (md and up): a flat table under a thin ink rule, hairlines between rows. */
function ApplicationTable({ applications, onView, onEdit, onDelete }) {
  return (
    <div className="hidden border-t border-ink md:block" data-testid="applications-table">
      <table className="w-full table-fixed text-left text-[13.5px]">
        <caption className="sr-only">Your job applications, newest first</caption>
        <thead className="border-b border-hairline text-[11px] font-semibold uppercase tracking-[0.06em] text-ink-muted">
          <tr>
            <th scope="col" className="w-[36%] py-3 pr-3 font-semibold">
              Application
            </th>
            <th scope="col" className="w-[14%] px-3 py-3 font-semibold">
              Status
            </th>
            <th scope="col" className="hidden w-[14%] px-3 py-3 font-semibold lg:table-cell">
              Location
            </th>
            <th scope="col" className="w-[12%] px-3 py-3 font-semibold">
              Applied
            </th>
            <th scope="col" className="w-[12%] px-3 py-3 font-semibold">
              Deadline
            </th>
            <th scope="col" className="w-[10%] px-3 py-3 font-semibold">
              Interest
            </th>
            <th scope="col" className="w-[80px] py-3 pl-3 text-right">
              <span className="sr-only">Actions</span>
            </th>
          </tr>
        </thead>
        <tbody className="divide-y divide-hairline">
          {applications.map((application) => (
            <tr key={application.id} className="group transition-colors hover:bg-black/[0.018]">
              <td className="py-3 pr-3">
                <div className="flex items-center gap-3">
                  <CompanyMonogram name={application.company} />
                  <div className="min-w-0 flex-1">
                    <ViewButton application={application} onView={onView} className="block max-w-full truncate" />
                    <p className="truncate text-[13px] text-ink-muted">{application.company}</p>
                  </div>
                  <JobLink application={application} />
                </div>
              </td>
              <td className="px-3 py-3">
                <StatusBadge status={application.status} />
              </td>
              <td className="hidden truncate px-3 py-3 text-ink-muted lg:table-cell">{application.location || EMPTY}</td>
              <td className="px-3 py-3 font-mono text-[12.5px] text-ink-muted">{formatDate(application.applicationDate) || EMPTY}</td>
              <td className="px-3 py-3 font-mono text-[12.5px] text-ink-muted">{formatDate(application.deadline) || EMPTY}</td>
              <td className="px-3 py-3">
                <InterestLevelIndicator value={application.interestLevel} />
              </td>
              <td className="py-3 pl-3">
                <RowActions application={application} onEdit={onEdit} onDelete={onDelete} />
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

const textAction = 'inline-flex h-9 items-center rounded-md px-2 text-[13px] font-semibold outline-none transition-colors focus-visible:ring-3 focus-visible:ring-ring/35';

/** Mobile (below md): compact rows separated by hairlines, no cards and no horizontal scrolling. */
function ApplicationCards({ applications, onView, onEdit, onDelete }) {
  return (
    <ul className="divide-y divide-hairline border-t border-ink md:hidden" data-testid="applications-cards" aria-label="Your job applications, newest first">
      {applications.map((application) => {
        const applied = formatDate(application.applicationDate);
        const deadline = formatDate(application.deadline);
        return (
          <li key={application.id} className="group py-4">
            <div className="flex items-start gap-3">
              <CompanyMonogram name={application.company} />
              <div className="min-w-0 flex-1">
                <ViewButton application={application} onView={onView} className="break-words" />
                <p className="break-words text-[13px] text-ink-muted">{application.company}</p>
                <div className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-1.5">
                  <StatusBadge status={application.status} />
                  <InterestLevelIndicator value={application.interestLevel} />
                </div>
                {(application.location || applied || deadline) && (
                  <dl className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-[12.5px] text-ink-muted">
                    {application.location && (
                      <div className="flex min-w-0 gap-1">
                        <dt className="sr-only">Location</dt>
                        <dd className="break-words">{application.location}</dd>
                      </div>
                    )}
                    {applied && (
                      <div className="flex gap-1">
                        <dt>Applied</dt>
                        <dd className="font-mono text-ink">{applied}</dd>
                      </div>
                    )}
                    {deadline && (
                      <div className="flex gap-1">
                        <dt>Deadline</dt>
                        <dd className="font-mono text-ink">{deadline}</dd>
                      </div>
                    )}
                  </dl>
                )}
              </div>
              <JobLink application={application} className="-mr-1 -mt-0.5" />
            </div>
            <div className="mt-2 flex gap-1 pl-12">
              <button type="button" onClick={() => onView(application)} className={cn(textAction, '-ml-2 text-ink hover:bg-black/[0.04]')} aria-label={`View details for ${describe(application)}`}>
                Details
              </button>
              <button type="button" onClick={() => onEdit(application)} className={cn(textAction, 'text-ink hover:bg-black/[0.04]')} aria-label={`Edit ${describe(application)}`}>
                Edit
              </button>
              <button type="button" onClick={() => onDelete(application)} className={cn(textAction, 'text-red-700 hover:bg-red-50')} aria-label={`Delete ${describe(application)}`}>
                Delete
              </button>
            </div>
          </li>
        );
      })}
    </ul>
  );
}

/**
 * Responsive application listing: a table from md up, compact rows below md.
 * Both are rendered; CSS hides the one that doesn't fit (display:none also
 * hides it from assistive technology), so there is no JavaScript layout logic.
 */
export default function ApplicationList({ applications, busy = false, onView, onEdit, onDelete }) {
  const handlers = { onView, onEdit, onDelete };
  return (
    <div aria-busy={busy || undefined} className={cn('transition-opacity', busy && 'opacity-60')}>
      <ApplicationTable applications={applications} {...handlers} />
      <ApplicationCards applications={applications} {...handlers} />
    </div>
  );
}
