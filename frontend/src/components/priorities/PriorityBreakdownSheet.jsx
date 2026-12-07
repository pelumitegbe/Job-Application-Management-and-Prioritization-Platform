import { Info, PanelRightOpen } from 'lucide-react';
import { Sheet, SheetContent, SheetDescription, SheetTitle } from '@/components/ui/sheet';
import { Button } from '@/components/ui/button';
import StatusBadge from '../applications/StatusBadge';
import CompanyMonogram from '../common/CompanyMonogram';
import { CategoryBadge, ScoreMeter, UrgencyBadges } from './PriorityIndicators';
import { CATEGORY_STYLES, FACTORS, FORMULA } from '../../utils/priorityInsights';
import { formatDate } from '../../utils/formatters';

const points = (n) => (Number.isInteger(n) ? String(n) : n.toFixed(1));

/**
 * Explainable breakdown of one backend-scored application. Every number shown
 * comes from the API's `priority` object; nothing is recalculated here.
 */
export default function PriorityBreakdownSheet({ item, open, onOpenChange, onOpenDetails, referenceDate, timezone }) {
  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent side="right" closeLabel="Close breakdown" className="overflow-y-auto bg-card">
        {item && <BreakdownBody item={item} onOpenDetails={onOpenDetails} referenceDate={referenceDate} timezone={timezone} />}
      </SheetContent>
    </Sheet>
  );
}

function BreakdownBody({ item, onOpenDetails, referenceDate, timezone }) {
  const { priority } = item;
  const style = CATEGORY_STYLES[priority.category] || CATEGORY_STYLES['No action'];

  return (
    <>
      <header className="border-b border-hairline px-6 pb-5 pr-16 pt-6">
        <p className="text-[11px] font-semibold uppercase tracking-[0.08em] text-ink-muted">Priority breakdown · Rank #{item.rank}</p>
        <div className="mt-3 flex items-start gap-3.5">
          <CompanyMonogram name={item.company} />
          <div className="min-w-0">
            <SheetTitle className="[overflow-wrap:anywhere] text-[19px] font-semibold leading-snug tracking-[-0.02em] text-ink">{item.position}</SheetTitle>
            <SheetDescription className="[overflow-wrap:anywhere] text-[14px] text-ink-muted">{item.company}</SheetDescription>
            <StatusBadge status={item.status} className="mt-1.5" />
          </div>
        </div>
      </header>

      <div className="flex flex-col px-6">
        <section aria-labelledby="overall-heading" className="border-b border-hairline py-5">
          <h3 id="overall-heading" className="text-[13px] font-medium text-ink-muted">
            Overall score
          </h3>
          <div className="mt-2 flex items-end justify-between gap-4">
            <ScoreMeter score={priority.score} category={priority.category} size="lg" className="w-40" />
            <CategoryBadge category={priority.category} className="pb-1" />
          </div>
          <p className="mt-3 text-[13px] text-ink-muted">
            Category: <span className="font-semibold text-ink">{priority.category}</span>
            {priority.nextActionDate && (
              <>
                {' '}· Next action <span className="font-mono text-ink">{formatDate(priority.nextActionDate)}</span>
              </>
            )}
          </p>
          {priority.override && (
            <p className="mt-2 flex items-start gap-2 text-[13px] text-ink" data-testid="priority-override">
              <Info className="mt-0.5 size-4 shrink-0 text-ink-muted" aria-hidden="true" />
              {priority.override}
            </p>
          )}
          <UrgencyBadges application={item} className="mt-3" />
        </section>

        <section aria-labelledby="factors-heading" className="border-b border-hairline py-5">
          <h3 id="factors-heading" className="text-[15px] font-semibold tracking-[-0.01em] text-ink">
            How the score is made
          </h3>
          <p className="mt-1.5 font-mono text-[12.5px] text-ink-muted" data-testid="priority-formula">
            {FORMULA}
          </p>
          <table className="mt-3 w-full text-left text-[13px]" data-testid="factor-table">
            <caption className="sr-only">Factor scores and weighted contributions</caption>
            <thead>
              <tr className="border-b border-hairline text-[11px] uppercase tracking-[0.06em] text-ink-muted">
                <th scope="col" className="py-2 pr-2 font-semibold">Factor</th>
                <th scope="col" className="px-2 py-2 text-right font-semibold">Score</th>
                <th scope="col" className="px-2 py-2 text-right font-semibold">Weight</th>
                <th scope="col" className="py-2 pl-2 text-right font-semibold">Points</th>
              </tr>
            </thead>
            <tbody>
              {FACTORS.map(({ key, letter, label }) => {
                const factor = priority.factors[key];
                return (
                  <tr key={key} className="border-b border-hairline align-top last:border-b-0" data-testid={`factor-${key}`}>
                    <th scope="row" className="py-2.5 pr-2 font-medium text-ink">
                      {label} <span className="text-ink-muted">({letter})</span>
                      <span className="mt-1.5 block h-[3px] overflow-hidden rounded-full bg-hairline" aria-hidden="true">
                        <span className={`block h-full rounded-full ${style.bar}`} style={{ width: `${factor.score}%` }} />
                      </span>
                    </th>
                    <td className="px-2 py-2.5 text-right font-mono text-[12.5px] tabular-nums">{factor.score}/100</td>
                    <td className="px-2 py-2.5 text-right font-mono text-[12.5px] tabular-nums">{Math.round(factor.weight * 100)}%</td>
                    <td className="py-2.5 pl-2 text-right font-mono text-[12.5px] font-semibold tabular-nums text-ink">{points(factor.contribution)}</td>
                  </tr>
                );
              })}
            </tbody>
            <tfoot>
              <tr className="border-t border-ink">
                <th scope="row" colSpan={3} className="py-2.5 pr-2 text-right font-semibold text-ink">
                  Total {priority.override ? '(before override)' : '(rounded to score)'}
                </th>
                <td className="py-2.5 pl-2 text-right font-mono text-[13px] font-bold tabular-nums text-ink">{points(priority.rawScore)}</td>
              </tr>
            </tfoot>
          </table>
        </section>

        <section aria-labelledby="explanations-heading" className="py-5">
          <h3 id="explanations-heading" className="text-[15px] font-semibold tracking-[-0.01em] text-ink">
            Why it ranks here
          </h3>
          <ul className="mt-2 flex list-disc flex-col gap-1.5 pl-5 text-[13.5px] leading-relaxed text-ink marker:text-ink-faint" data-testid="priority-explanations">
            {priority.explanations.map((text) => (
              <li key={text}>{text}</li>
            ))}
          </ul>
          {referenceDate && (
            <p className="mt-3 text-[12px] text-ink-muted">
              Dates compared with {formatDate(referenceDate)}, today in {(timezone ?? 'UTC').replaceAll('_', ' ')} (calendar days).
            </p>
          )}
          <Button variant="outline" className="mt-5 w-full sm:w-auto" onClick={() => onOpenDetails(item)}>
            <PanelRightOpen aria-hidden="true" />
            Open application details
          </Button>
        </section>
      </div>
    </>
  );
}
