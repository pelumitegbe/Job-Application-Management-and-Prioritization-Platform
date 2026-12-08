import { APP_FULL_NAME, APP_NAME, APP_TAGLINE } from '@/config';
import dashboardPreview from '@/assets/jobtrack-dashboard-preview.webp';
import Logo from '../common/Logo';

// A real screenshot of the JobTrack dashboard (1120 × 760 CSS px at 2×), captured
// in an isolated test environment with the synthetic presentation dataset.
const PREVIEW_ALT =
  'The JobTrack dashboard with sample data: a summary of 4 overdue follow-ups, 4 due today and 10 more this week; ' +
  'totals of 30 applications, 14 in progress, 6 interviews and 2 offers; top priorities led by Stripe (88, Critical) ' +
  'and Google (84, Critical); and a list of upcoming follow-up actions.';

// The panel is hidden below lg, where Chrome would still fetch a lazy <img>. The
// <source> only matches from 1024px, so phones get a 1-pixel placeholder instead.
const LG_MEDIA = '(min-width: 1024px)';
const PLACEHOLDER = 'data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7';

/**
 * Shared layout for login and registration, in the same language as the
 * workspace: white canvas, ink type, jade accents, thin rules.
 * - lg and up: the form on the left; on the right, the full project name, a
 *   short description and a screenshot of the dashboard.
 * - below lg: the logo and full project name above the form; no preview.
 */
export default function AuthLayout({ title, subtitle, children, footer }) {
  return (
    <div className="min-h-full bg-canvas lg:grid lg:grid-cols-[minmax(0,1fr)_minmax(0,1.25fr)] xl:grid-cols-[minmax(0,5fr)_minmax(0,7fr)]">
      <div className="flex min-h-full flex-col px-5 pb-10 pt-6 sm:px-10 lg:min-h-screen lg:px-8 xl:px-10">
        <header>
          <Logo />
          <p className="mt-5 max-w-sm text-[13px] font-semibold leading-snug text-primary lg:hidden">{APP_FULL_NAME}</p>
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

      <aside
        className="hidden border-l border-hairline bg-rail lg:flex lg:min-h-screen lg:flex-col lg:justify-center lg:px-10 lg:py-12 xl:px-14"
        aria-label={`About ${APP_NAME}`}
      >
        <div className="mx-auto w-full max-w-[760px]">
          <p className="text-[13px] font-semibold leading-snug text-primary">{APP_FULL_NAME}</p>
          <h2 className="mt-4 text-[34px] font-semibold leading-[1.1] tracking-[-0.03em] text-ink xl:text-[38px]">
            Keep your job search organized.
          </h2>
          <p className="mt-3 max-w-xl text-[15.5px] leading-relaxed text-ink-muted">{APP_TAGLINE}</p>

          <figure className="mt-8">
            <picture>
              <source media={LG_MEDIA} srcSet={dashboardPreview} />
              <img
                src={PLACEHOLDER}
                width={2240}
                height={1520}
                alt={PREVIEW_ALT}
                loading="lazy"
                decoding="async"
                className="block h-auto w-full rounded-xl border border-hairline-strong bg-card shadow-[0_1px_2px_rgb(21_24_30/0.06),0_8px_24px_-12px_rgb(21_24_30/0.18)]"
              />
            </picture>
          </figure>
        </div>
      </aside>
    </div>
  );
}
