import React from 'react';
import clsx from 'clsx';

/**
 * Surfaces and status pills.
 *
 * `density` is the whole "one system, two users" idea in a single prop:
 * patient screens use `comfortable`, researcher tables use `compact`. Same
 * component, same tokens, different breathing room — rather than two designs
 * that drift apart.
 */

interface CardProps extends React.HTMLAttributes<HTMLDivElement> {
  density?: 'comfortable' | 'compact';
  interactive?: boolean;
}

export function Card({
  density = 'comfortable',
  interactive = false,
  className,
  children,
  ...props
}: CardProps) {
  return (
    <div
      className={clsx(
        'rounded-card border border-line bg-surface-1',
        density === 'comfortable' ? 'p-5' : 'p-3',
        interactive && 'transition-colors hover:border-line-strong',
        className,
      )}
      {...props}
    >
      {children}
    </div>
  );
}

/**
 * Bento grid for dashboards. auto-fit rather than fixed columns so it collapses
 * on a phone without extra breakpoints.
 */
export function BentoGrid({ className, children, ...props }: React.HTMLAttributes<HTMLDivElement>) {
  return (
    <div
      className={clsx('grid gap-4 [grid-template-columns:repeat(auto-fit,minmax(260px,1fr))]', className)}
      {...props}
    >
      {children}
    </div>
  );
}

type Tone = 'neutral' | 'success' | 'warning' | 'danger' | 'info' | 'accent';

const TONES: Record<Tone, string> = {
  neutral: 'bg-surface-3 text-fg-muted',
  success: 'bg-success-tint text-success-solid',
  warning: 'bg-warning-tint text-warning-solid',
  danger: 'bg-danger-tint text-danger-solid',
  info: 'bg-info-tint text-info-solid',
  accent: 'bg-accent-50 text-accent-800',
};

/**
 * Status pill. Text always comes from the same colour family as the fill, so
 * contrast can't drift — and status is never communicated by colour alone,
 * which is why this renders a label rather than a coloured dot.
 */
export function Badge({
  tone = 'neutral',
  children,
  className,
}: {
  tone?: Tone;
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <span
      className={clsx(
        'inline-flex items-center rounded-full px-2.5 py-0.5 text-caption font-medium',
        TONES[tone],
        className,
      )}
    >
      {children}
    </span>
  );
}

/** Empty states as an invitation rather than an apology. */
export function EmptyState({
  icon: Icon,
  title,
  description,
  action,
}: {
  icon: React.ElementType;
  title: string;
  description?: string;
  action?: React.ReactNode;
}) {
  return (
    <div className="py-12 text-center">
      <Icon className="mx-auto h-10 w-10 text-fg-subtle" aria-hidden="true" />
      <p className="mt-3 text-body font-medium text-fg-default">{title}</p>
      {description && <p className="mx-auto mt-1 max-w-sm text-sm text-fg-muted">{description}</p>}
      {action && <div className="mt-5">{action}</div>}
    </div>
  );
}
