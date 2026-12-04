import { Link } from 'react-router';
import { ArrowRight } from 'lucide-react';

/**
 * Dashboard section heading over a thin ink rule: the title, an optional quiet
 * note on the same line, and a text link that turns jade on hover.
 */
export default function SectionHeader({ id, title, note, link }) {
  return (
    <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 border-b border-ink pb-2.5">
      <div className="flex min-w-0 flex-wrap items-baseline gap-x-3 gap-y-0.5">
        <h3 id={id} className="text-[17px] font-semibold tracking-[-0.02em] text-ink">
          {title}
        </h3>
        {note && <p className="text-[13px] text-ink-muted">{note}</p>}
      </div>
      {link && (
        <Link
          to={link.to}
          className="group inline-flex shrink-0 items-center gap-1 rounded text-[13px] font-medium text-ink-muted outline-none hover:text-brand focus-visible:text-brand focus-visible:ring-2 focus-visible:ring-brand/40"
        >
          {link.label}
          <ArrowRight className="size-3.5 transition-transform group-hover:translate-x-0.5" aria-hidden="true" />
        </Link>
      )}
    </div>
  );
}
