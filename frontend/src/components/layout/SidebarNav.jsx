import { NavLink } from 'react-router';
import { Badge } from '@/components/ui/badge';
import { cn } from '@/lib/utils';
import { NAV_ITEMS } from './navigation';

const GROUPS = ['Workspace', 'Plan', 'Account'];

/**
 * Sidebar navigation, grouped. Icons are plain line icons (no coloured tiles).
 * The active page is a white raised row with a jade icon and a short jade bar on
 * the rail's edge, plus aria-current="page". Upcoming features (none at
 * present) render as disabled, non-interactive rows.
 */
export default function SidebarNav({ onNavigate }) {
  const upcoming = NAV_ITEMS.filter((item) => !item.to);

  return (
    <nav aria-label="Main" className="flex flex-col gap-5">
      {GROUPS.map((group) => {
        const items = NAV_ITEMS.filter((item) => item.to && (item.group ?? 'Workspace') === group);
        if (!items.length) return null;
        return (
          <div key={group}>
            <p id={`nav-group-${group}`} className="px-2.5 pb-1.5 text-[10.5px] font-semibold uppercase tracking-[0.12em] text-ink-faint">
              {group}
            </p>
            <ul aria-labelledby={`nav-group-${group}`} className="flex flex-col gap-px">
              {items.map(({ label, to, icon: Icon }) => (
                <li key={label}>
                  <NavLink
                    to={to}
                    onClick={onNavigate}
                    className={({ isActive }) =>
                      cn(
                        'group relative flex h-9 items-center gap-2.5 rounded-lg px-2.5 text-[13.5px] outline-none transition-colors',
                        'focus-visible:ring-2 focus-visible:ring-brand/80',
                        isActive
                          ? 'bg-canvas font-semibold text-ink shadow-[0_0_0_1px_var(--hairline-strong),0_1px_2px_rgb(0_0_0/0.04)]'
                          : 'font-medium text-ink-muted hover:bg-black/[0.04] hover:text-ink'
                      )
                    }
                  >
                    {({ isActive }) => (
                      <>
                        <span
                          className={cn('absolute -left-3 top-2 bottom-2 w-[3px] rounded-r-full bg-brand transition-opacity', isActive ? 'opacity-100' : 'opacity-0')}
                          aria-hidden="true"
                        />
                        <Icon className={cn('size-[17px] shrink-0', isActive ? 'text-brand' : 'text-ink-faint group-hover:text-ink-muted')} strokeWidth={isActive ? 2 : 1.75} aria-hidden="true" />
                        {label}
                      </>
                    )}
                  </NavLink>
                </li>
              ))}
            </ul>
          </div>
        );
      })}

      {upcoming.length > 0 && (
        <div>
          <p id="upcoming-nav-heading" className="px-2.5 pb-1.5 text-[11px] font-medium text-ink-muted">
            Coming next
          </p>
          <ul aria-labelledby="upcoming-nav-heading" className="flex flex-col gap-px">
            {upcoming.map(({ label, icon: Icon }) => (
              <li key={label}>
                <span aria-disabled="true" className="flex h-8 cursor-default items-center gap-2.5 px-2.5 text-[13.5px] text-ink-faint">
                  <Icon className="size-4" strokeWidth={1.75} aria-hidden="true" />
                  <span className="flex-1">{label}</span>
                  <Badge variant="soon">
                    Soon<span className="sr-only">: not available yet</span>
                  </Badge>
                </span>
              </li>
            ))}
          </ul>
        </div>
      )}
    </nav>
  );
}
