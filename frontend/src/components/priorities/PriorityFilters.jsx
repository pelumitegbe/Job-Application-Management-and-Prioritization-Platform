import { RotateCcw } from 'lucide-react';
import { NativeSelect } from '@/components/ui/native-select';
import { Button } from '@/components/ui/button';
import { APPLICATION_STATUSES } from '@/constants/applications';
import { PRIORITY_CATEGORIES } from '../../utils/priorityInsights';

/** Category, status and include-rejected filters on one compact line. The order is always the backend's ranking. */
export default function PriorityFilters({ filters, onChange, disabled }) {
  const statuses = filters.includeRejected ? APPLICATION_STATUSES : APPLICATION_STATUSES.filter((s) => s !== 'Rejected');
  const active = filters.category || filters.status || filters.includeRejected;

  return (
    <form
      role="search"
      aria-label="Filter priorities"
      className="flex flex-col gap-3 sm:flex-row sm:flex-wrap sm:items-center sm:gap-x-5"
      onSubmit={(e) => e.preventDefault()}
    >
      <div className="flex items-center gap-2.5">
        <label htmlFor="filter-category" className="w-16 shrink-0 text-[13px] font-medium text-ink-muted sm:w-auto">
          Category
        </label>
        <NativeSelect id="filter-category" className="h-9 w-full sm:w-40" value={filters.category} disabled={disabled} onChange={(e) => onChange({ category: e.target.value })}>
          <option value="">All categories</option>
          {PRIORITY_CATEGORIES.map((c) => (
            <option key={c} value={c}>
              {c}
            </option>
          ))}
        </NativeSelect>
      </div>
      <div className="flex items-center gap-2.5">
        <label htmlFor="filter-status" className="w-16 shrink-0 text-[13px] font-medium text-ink-muted sm:w-auto">
          Status
        </label>
        <NativeSelect id="filter-status" className="h-9 w-full sm:w-40" value={filters.status} disabled={disabled} onChange={(e) => onChange({ status: e.target.value })}>
          <option value="">All statuses</option>
          {statuses.map((s) => (
            <option key={s} value={s}>
              {s}
            </option>
          ))}
        </NativeSelect>
      </div>
      <label className="flex h-9 cursor-pointer items-center gap-2 text-[13.5px] font-medium text-ink">
        <input
          type="checkbox"
          className="size-4 rounded border-input accent-[var(--primary)]"
          checked={filters.includeRejected}
          disabled={disabled}
          onChange={(e) => onChange({ includeRejected: e.target.checked, ...(!e.target.checked && filters.status === 'Rejected' && { status: '' }) })}
        />
        Include rejected
      </label>
      {active && (
        <Button type="button" variant="ghost" size="sm" className="h-9 w-fit" disabled={disabled} onClick={() => onChange({ category: '', status: '', includeRejected: false })}>
          <RotateCcw aria-hidden="true" />
          Reset filters
        </Button>
      )}
      <p className="text-[12.5px] text-ink-muted sm:ml-auto">Sorted by priority (highest first)</p>
    </form>
  );
}
