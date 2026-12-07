import { INTEREST_LABELS, INTEREST_LEVELS } from '@/constants/applications';
import { cn } from '@/lib/utils';

/** Read-only interest level: five pips, with the value as accessible text. */
export function InterestLevelIndicator({ value, className }) {
  if (!Number.isInteger(value)) return null;
  return (
    <span className={cn('inline-flex items-center gap-[3px]', className)} title={`Interest: ${value} of 5 (${INTEREST_LABELS[value]})`}>
      {INTEREST_LEVELS.map((level) => (
        <span key={level} className={cn('h-1.5 w-3 rounded-full', level <= value ? 'bg-ink/70' : 'bg-hairline-strong')} aria-hidden="true" />
      ))}
      <span className="sr-only">
        Interest {value} of 5 ({INTEREST_LABELS[value]})
      </span>
    </span>
  );
}

/**
 * Interest level picker: a radio group styled as a 1-5 segmented control.
 * Native radios keep arrow-key navigation and screen-reader semantics.
 */
export function InterestLevelInput({ value, onChange, name = 'interestLevel', error, errorId, disabled }) {
  return (
    <fieldset className="flex flex-col gap-2" aria-describedby={error ? errorId : undefined} disabled={disabled}>
      <legend className="mb-2 text-[13px] font-semibold leading-none text-ink">Interest level</legend>
      <div className="grid grid-cols-5 gap-1 rounded-lg border border-input p-1">
        {INTEREST_LEVELS.map((level) => (
          <label key={level} className="relative cursor-pointer">
            <input
              type="radio"
              name={name}
              value={level}
              checked={value === level}
              onChange={() => onChange(level)}
              className="peer sr-only"
            />
            <span
              className={cn(
                'flex h-8 items-center justify-center rounded-md text-[13.5px] font-semibold text-ink-muted transition-colors',
                'hover:bg-black/[0.04] hover:text-ink',
                'peer-checked:bg-primary peer-checked:text-white',
                'peer-focus-visible:ring-3 peer-focus-visible:ring-ring/80'
              )}
              aria-hidden="true"
            >
              {level}
            </span>
            <span className="sr-only">
              {level} – {INTEREST_LABELS[level]}
            </span>
          </label>
        ))}
      </div>
      <p className="text-[13px] text-muted-foreground" aria-hidden="true">
        {INTEREST_LABELS[value] ? `${value} – ${INTEREST_LABELS[value]}` : 'Choose 1 (very low) to 5 (very high).'}
      </p>
      {error && (
        <p id={errorId} className="text-[13px] text-destructive">
          {error}
        </p>
      )}
    </fieldset>
  );
}
