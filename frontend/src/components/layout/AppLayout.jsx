import { useState } from 'react';
import { Link, useNavigate } from 'react-router';
import { LogOut, Menu } from 'lucide-react';
import { cn } from '@/lib/utils';
import { useAuth } from '@/hooks/useAuth';
import { Button } from '@/components/ui/button';
import { Sheet, SheetContent, SheetTitle, SheetTrigger } from '@/components/ui/sheet';
import Logo from '../common/Logo';
import SidebarNav from './SidebarNav';
import TimezoneSuggestion from '../settings/TimezoneSuggestion';

function initials(name = '') {
  return name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0].toUpperCase())
    .join('');
}

function SidebarContents({ onNavigate }) {
  return (
    <div className="flex-1 overflow-y-auto px-3 pb-6 pt-2">
      <SidebarNav onNavigate={onNavigate} />
    </div>
  );
}

/**
 * Shell for authenticated pages.
 * - lg and up: a quiet gray rail (navigation) beside the content column.
 * - below lg: the rail moves into a slide-over sheet opened from the header.
 * Every page sits on the white canvas (`canvas="plain"`, the default).
 */
export default function AppLayout({ title, children, hideTimezoneSuggestion = false, canvas = 'plain' }) {
  const { user, logout } = useAuth();
  const navigate = useNavigate();
  const [menuOpen, setMenuOpen] = useState(false);

  function handleLogout() {
    logout();
    navigate('/login', { replace: true });
  }

  return (
    <div className={cn('min-h-full lg:grid lg:grid-cols-[244px_minmax(0,1fr)]', canvas === 'plain' ? 'bg-canvas' : 'bg-background')}>
      <a
        href="#main-content"
        className="sr-only focus:not-sr-only focus:fixed focus:left-3 focus:top-3 focus:z-50 focus:rounded-lg focus:bg-card focus:px-3 focus:py-2 focus:text-sm focus:font-semibold focus:shadow-md focus:ring-3 focus:ring-ring/80"
      >
        Skip to content
      </a>

      {/* Desktop rail */}
      <aside className="hidden lg:sticky lg:top-0 lg:flex lg:h-screen lg:flex-col lg:border-r lg:border-hairline lg:bg-rail">
        <div className="flex h-16 items-center px-5">
          <Link to="/dashboard" className="rounded-md outline-none focus-visible:ring-2 focus-visible:ring-brand/80">
            <Logo ink />
          </Link>
        </div>
        <SidebarContents />
      </aside>

      <div className={cn('flex min-h-full min-w-0 flex-col lg:min-h-screen', canvas === 'plain' ? 'bg-canvas' : 'bg-background')}>
        <header
          className={cn(
            'sticky top-0 z-30 flex h-16 items-center gap-3 border-b border-hairline px-4 backdrop-blur-md sm:px-6 lg:px-10',
            canvas === 'plain' ? 'bg-canvas/85' : 'bg-card/85'
          )}
        >
          {/* Mobile navigation */}
          <Sheet open={menuOpen} onOpenChange={setMenuOpen}>
            <SheetTrigger asChild>
              <Button variant="ghost" size="icon" className="-ml-2 size-10 lg:hidden" aria-label="Open navigation">
                <Menu className="size-5" aria-hidden="true" />
              </Button>
            </SheetTrigger>
            <SheetContent aria-describedby={undefined} className="bg-rail">
              <SheetTitle className="sr-only">Navigation</SheetTitle>
              <div className="flex h-16 items-center border-b border-hairline pl-5 pr-14">
                <Logo ink />
              </div>
              <SidebarContents onNavigate={() => setMenuOpen(false)} />
            </SheetContent>
          </Sheet>

          <h1 className="min-w-0 flex-1 truncate text-[14px] font-semibold tracking-[-0.01em] text-ink-muted">{title}</h1>

          <div className="flex items-center gap-3">
            <div className="flex min-w-0 items-center gap-2.5">
              <span className="flex size-8 shrink-0 items-center justify-center rounded-full bg-ink text-[11px] font-semibold tracking-wide text-white" aria-hidden="true">
                {initials(user?.name)}
              </span>
              <div className="hidden min-w-0 leading-tight md:block">
                <p className="max-w-48 truncate text-[13px] font-medium text-ink">{user?.name}</p>
                <p className="max-w-48 truncate text-[12px] text-ink-muted">{user?.email}</p>
              </div>
              <span className="sr-only md:hidden">Signed in as {user?.name}</span>
            </div>
            <span className="hidden h-6 w-px bg-hairline-strong sm:block" aria-hidden="true" />
            <Button variant="ghost" size="sm" onClick={handleLogout} className="h-9 min-w-9 text-ink-muted hover:text-ink">
              <LogOut aria-hidden="true" />
              <span className="sr-only sm:not-sr-only">Log out</span>
            </Button>
          </div>
        </header>

        <main id="main-content" tabIndex={-1} className="flex-1 outline-none">
          <div className="mx-auto w-full max-w-6xl px-4 py-6 sm:px-6 sm:py-8 lg:px-10 lg:py-10">
            {!hideTimezoneSuggestion && <TimezoneSuggestion />}
            {children}
          </div>
        </main>
      </div>
    </div>
  );
}
