import React from 'react';
import clsx from 'clsx';
import { ChevronRight } from 'lucide-react';
import { Link } from 'react-router-dom';

/**
 * Bento layout primitives.
 *
 * A Bento grid is modular cards of differing sizes on a shared grid. The
 * failure mode is that it becomes decorative — boxes sized for visual rhythm
 * rather than for what's inside them. The rule here: a card's span reflects
 * how much information it carries and how often it's needed, nothing else.
 *
 * Built on CSS grid auto-placement rather than fixed columns, so it collapses
 * to a single column on a phone with no breakpoint juggling.
 */

export function BentoGrid({
  className,
  children,
}: {
  className?: string;
  children: React.ReactNode;
}) {
  return (
    <div
      className={clsx(
        'grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4',
        // Rows stretch to the tallest card in the row rather than each card
        // sizing independently — otherwise the grid looks ragged.
        'auto-rows-[minmax(0,auto)]',
        className,
      )}
    >
      {children}
    </div>
  );
}

type Span = 1 | 2 | 3 | 4;

const SPANS: Record<Span, string> = {
  1: 'sm:col-span-1 lg:col-span-1',
  2: 'sm:col-span-2 lg:col-span-2',
  3: 'sm:col-span-2 lg:col-span-3',
  4: 'sm:col-span-2 lg:col-span-4',
};

interface BentoCardProps {
  /** Anchor target, so "review now" links can scroll to the right card. */
  id?: string;
  title?: string;
  description?: string;
  /** Grid width. Reflects information density, not visual balance. */
  span?: Span;
  icon?: React.ElementType;
  /** Adds a "view all" affordance in the header. */
  href?: string;
  hrefLabel?: string;
  action?: React.ReactNode;
  className?: string;
  bodyClassName?: string;
  children: React.ReactNode;
}

export function BentoCard({
  id,
  title,
  description,
  span = 1,
  icon: Icon,
  href,
  hrefLabel = 'View all',
  action,
  className,
  bodyClassName,
  children,
}: BentoCardProps) {
  return (
    // `section` + aria-label so a screen-reader user can navigate between
    // dashboard regions by landmark instead of tabbing through everything.
    <section
      id={id}
      // scroll-mt clears the sticky header when jumped to via an anchor.
      style={{ scrollMarginTop: '5rem' }}
      aria-label={title}
      className={clsx(
        'flex flex-col overflow-hidden rounded-card border border-line bg-surface-1 shadow-card',
        'transition-shadow duration-calm ease-calm',
        SPANS[span],
        className,
      )}
    >
      {(title || action) && (
        <header className="flex items-start justify-between gap-3 px-5 pt-4">
          <div className="min-w-0">
            <h2 className="flex items-center gap-2 text-body font-medium text-fg-default">
              {Icon && <Icon className="h-4 w-4 shrink-0 text-fg-subtle" aria-hidden="true" />}
              {title}
            </h2>
            {description && (
              <p className="mt-0.5 text-caption text-fg-subtle">{description}</p>
            )}
          </div>

          {action ??
            (href && (
              <Link
                to={href}
                className="flex shrink-0 items-center gap-0.5 rounded-control px-1.5 py-1 text-caption font-medium text-accent-700 transition-colors duration-DEFAULT hover:bg-accent-50"
              >
                {hrefLabel}
                <ChevronRight className="h-3.5 w-3.5" aria-hidden="true" />
              </Link>
            ))}
        </header>
      )}

      <div className={clsx('flex-1 px-5 pb-5 pt-3', bodyClassName)}>{children}</div>
    </section>
  );
}

/**
 * A single headline number. Deliberately separate from BentoCard — stat tiles
 * are read at a glance and shouldn't carry a header, a link, and a body.
 */
export function StatTile({
  label,
  value,
  hint,
  icon: Icon,
  tone = 'neutral',
  to,
}: {
  label: string;
  value: React.ReactNode;
  hint?: string;
  icon?: React.ElementType;
  tone?: 'neutral' | 'success' | 'warning' | 'danger';
  to?: string;
}) {
  const toneClass = {
    neutral: 'text-fg-default',
    success: 'text-success-solid',
    warning: 'text-warning-solid',
    danger: 'text-danger-solid',
  }[tone];

  const body = (
    <>
      <div className="flex items-center justify-between gap-2">
        <p className="text-caption font-medium uppercase tracking-wide text-fg-subtle">{label}</p>
        {Icon && <Icon className="h-4 w-4 shrink-0 text-fg-subtle" aria-hidden="true" />}
      </div>
      <p className={clsx('tabular mt-2 text-2xl font-medium leading-none', toneClass)}>{value}</p>
      {hint && <p className="mt-1.5 text-caption text-fg-subtle">{hint}</p>}
    </>
  );

  const base =
    'rounded-card border border-line bg-surface-1 p-4 shadow-card transition-colors duration-DEFAULT ease-calm';

  return to ? (
    <Link to={to} className={clsx(base, 'block hover:border-line-strong')}>
      {body}
    </Link>
  ) : (
    <div className={base}>{body}</div>
  );
}
