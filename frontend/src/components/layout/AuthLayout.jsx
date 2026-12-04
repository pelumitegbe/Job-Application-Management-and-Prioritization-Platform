import { APP_TAGLINE } from '@/config';
import Logo from '../common/Logo';

const PRINCIPLES = [
  { title: 'Track every stage', text: 'From saved to offer, with dates, notes and links in one place.' },
  { title: 'Rank by priority', text: 'Deadlines, follow-ups, stage and interest combine into one explainable score.' },
  { title: 'Never miss a follow-up', text: 'Overdue and upcoming actions are gathered by day, in your own time zone.' },
];

/**
 * Shared layout for login and registration, in the same language as the
 * workspace: white canvas, ink type, jade accents, thin rules.
 * - lg and up: the form on the left; an editorial panel on the right with the
 *   product's promise, its three principles and the scoring formula.
 * - below lg: logo and a one-line promise above the form.
 */
export default function AuthLayout({ title, subtitle, children, footer }) {
  return (
    <div className="min-h-full bg-canvas lg:grid lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
      <div className="flex min-h-full flex-col px-5 pb-10 pt-6 sm:px-10 lg:min-h-screen">
        <header>
          <Logo ink />
          <p className="mt-6 max-w-sm text-[15px] leading-relaxed text-ink-muted lg:hidden">Know which application deserves your attention next.</p>
        </header>

        <main className="flex flex-1 items-start justify-center pt-8 lg:items-center lg:pt-0">
          <div className="w-full max-w-[400px]">
            <div className="mb-8">
              <h1 className="text-[30px] font-semibold leading-tight tracking-[-0.03em] text-ink sm:text-[34px]">{title}</h1>
              {subtitle && <p className="mt-2 text-[15px] text-ink-muted">{subtitle}</p>}
            </div>
            {children}
            {footer && <div className="mt-8 border-t border-hairline pt-6 text-[13.5px] text-ink-muted">{footer}</div>}
          </div>
        </main>
      </div>

      <aside className="hidden border-l border-hairline bg-rail lg:block" aria-label="About the platform">
        <div className="sticky top-0 flex h-screen min-h-[640px] flex-col justify-between px-14 py-12 xl:px-20">
          <p className="text-[11px] font-semibold uppercase tracking-[0.12em] text-primary">Job application management &amp; prioritization</p>

          <div>
            <h2 className="max-w-md text-[40px] font-semibold leading-[1.08] tracking-[-0.035em] text-ink xl:text-[46px]">
              Know which application deserves your attention next.
            </h2>
            <p className="mt-4 max-w-md text-[15px] leading-relaxed text-ink-muted">{APP_TAGLINE}</p>

            <ol className="mt-10 max-w-md border-t border-ink">
              {PRINCIPLES.map(({ title: principle, text }, index) => (
                <li key={principle} className="grid grid-cols-[2.25rem_minmax(0,1fr)] gap-x-3 border-b border-hairline py-4">
                  <span className="pt-0.5 font-mono text-[12px] font-medium text-ink-faint" aria-hidden="true">
                    {String(index + 1).padStart(2, '0')}
                  </span>
                  <div>
                    <p className="text-[14.5px] font-semibold tracking-[-0.01em] text-ink">{principle}</p>
                    <p className="mt-0.5 text-[13.5px] leading-relaxed text-ink-muted">{text}</p>
                  </div>
                </li>
              ))}
            </ol>
          </div>

          <p className="font-mono text-[12px] text-ink-muted">
            Priority <span className="text-primary">=</span> 0.40 deadline + 0.25 follow-up + 0.20 stage + 0.15 interest
          </p>
        </div>
      </aside>
    </div>
  );
}
