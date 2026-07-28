import React from 'react';
import clsx from 'clsx';
import { AlertTriangle, Inbox, RefreshCw } from 'lucide-react';
import { Button } from './Button';

/**
 * Data states — the piece missing from the design brief.
 *
 * In a health product these are not styling concerns, they are safety
 * concerns. Three situations look identical if you don't design them apart:
 *
 *   "not recorded"   — no reading was ever taken
 *   "loading"        — a reading exists, we don't have it yet
 *   "failed to load" — a reading exists, we couldn't fetch it
 *
 * A blank space where a blood pressure should be is dangerous precisely
 * because it reads as "normal, nothing to report". These components make the
 * distinction explicit and impossible to render by accident.
 */

/* ------------------------------------------------------------------ loading */

export function Skeleton({ className }: { className?: string }) {
  return (
    <div
      // aria-hidden: a screen reader should hear the region's aria-busy state,
      // not a stream of meaningless placeholder boxes.
      aria-hidden="true"
      className={clsx(
        'relative overflow-hidden rounded-control bg-surface-3',
        'after:absolute after:inset-0 after:animate-shimmer',
        'after:bg-gradient-to-r after:from-transparent after:via-black/[0.04] after:to-transparent',
        'dark:after:via-white/[0.06]',
        className,
      )}
    />
  );
}

/** Skeleton shaped like the card it replaces, so layout doesn't jump. */
export function CardSkeleton({ rows = 3 }: { rows?: number }) {
  return (
    <div
      role="status"
      aria-busy="true"
      aria-label="Loading"
      className="rounded-card border border-line bg-surface-1 p-5 shadow-card"
    >
      <Skeleton className="h-4 w-1/3" />
      <div className="mt-4 space-y-2.5">
        {Array.from({ length: rows }).map((_, i) => (
          <Skeleton key={i} className={i === rows - 1 ? 'h-3.5 w-2/3' : 'h-3.5 w-full'} />
        ))}
      </div>
    </div>
  );
}

/* -------------------------------------------------------------------- empty */

export function EmptyState({
  icon: Icon = Inbox,
  title,
  description,
  action,
  compact = false,
}: {
  icon?: React.ElementType;
  title: string;
  description?: string;
  action?: React.ReactNode;
  compact?: boolean;
}) {
  return (
    <div className={clsx('text-center', compact ? 'py-8' : 'py-14')}>
      <Icon className="mx-auto h-9 w-9 text-fg-subtle" aria-hidden="true" />
      {/* An invitation, not an apology — never "Nothing here yet." */}
      <p className="mt-3 text-body font-medium text-fg-default">{title}</p>
      {description && (
        <p className="mx-auto mt-1.5 max-w-sm text-footnote text-fg-muted">{description}</p>
      )}
      {action && <div className="mt-5">{action}</div>}
    </div>
  );
}

/* -------------------------------------------------------------------- error */

export function ErrorState({
  title = 'Couldn’t load this',
  description,
  onRetry,
  compact = false,
}: {
  title?: string;
  description?: string;
  onRetry?: () => void;
  compact?: boolean;
}) {
  return (
    // role="alert" so assistive tech announces a failure that the user did not
    // trigger and would otherwise never learn about.
    <div role="alert" className={clsx('text-center', compact ? 'py-8' : 'py-14')}>
      <AlertTriangle className="mx-auto h-9 w-9 text-danger-solid" aria-hidden="true" />
      <p className="mt-3 text-body font-medium text-fg-default">{title}</p>
      <p className="mx-auto mt-1.5 max-w-sm text-footnote text-fg-muted">
        {description ?? 'This information is unavailable right now. It has not been deleted.'}
      </p>
      {onRetry && (
        <Button variant="secondary" size="sm" onClick={onRetry} className="mt-5">
          <RefreshCw className="h-4 w-4" aria-hidden="true" />
          Try again
        </Button>
      )}
    </div>
  );
}

/* ----------------------------------------------------------- clinical value */

type ValueState = 'ok' | 'missing' | 'error' | 'loading';

/**
 * A single clinical reading, with its state made explicit.
 *
 * `source` and `recordedAt` are not decoration. "Trust" in a health product
 * means the user can tell where a number came from and how old it is — a
 * blood pressure from a home cuff two months ago and one taken in clinic this
 * morning are different pieces of evidence, and presenting them identically
 * is how a product loses credibility with clinicians.
 */
export function ClinicalValue({
  label,
  value,
  unit,
  state = 'ok',
  source,
  recordedAt,
  tone = 'neutral',
}: {
  label: string;
  value?: string | number | null;
  unit?: string;
  state?: ValueState;
  source?: string;
  recordedAt?: string;
  tone?: 'neutral' | 'success' | 'warning' | 'danger';
}) {
  const toneClass = {
    neutral: 'text-fg-default',
    success: 'text-success-solid',
    warning: 'text-warning-solid',
    danger: 'text-danger-solid',
  }[tone];

  return (
    <div className="min-w-0">
      <p className="text-caption font-medium uppercase tracking-wide text-fg-subtle">{label}</p>

      {state === 'loading' && <Skeleton className="mt-1.5 h-7 w-20" />}

      {state === 'missing' && (
        // Explicitly "not recorded" — never an empty space, which reads as
        // "normal" to someone scanning quickly.
        <p className="mt-1 text-body italic text-fg-subtle">Not recorded</p>
      )}

      {state === 'error' && (
        <p className="mt-1 flex items-center gap-1.5 text-body text-danger-solid">
          <AlertTriangle className="h-4 w-4 shrink-0" aria-hidden="true" />
          Unavailable
        </p>
      )}

      {state === 'ok' && (
        <p className={clsx('tabular mt-0.5 text-2xl font-medium leading-tight', toneClass)}>
          {value}
          {unit && <span className="ml-1 text-footnote font-normal text-fg-muted">{unit}</span>}
        </p>
      )}

      {(source || recordedAt) && state === 'ok' && (
        <p className="mt-1 truncate text-caption text-fg-subtle">
          {[source, recordedAt].filter(Boolean).join(' · ')}
        </p>
      )}
    </div>
  );
}
