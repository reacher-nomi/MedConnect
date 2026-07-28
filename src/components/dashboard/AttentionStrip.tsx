import React from 'react';
import { Link } from 'react-router-dom';
import { ArrowRight, CalendarClock, CheckCircle2, MessageSquare, UserPen } from 'lucide-react';
import clsx from 'clsx';

/**
 * "What needs your attention" — the top of the patient dashboard.
 *
 * This replaces a row of counters that read `0 Uploaded`, `0 Upcoming`,
 * `29% Complete`. Counters describe the database; they don't answer the
 * question someone actually opens the app with, which is "is there anything
 * I need to do, and when is my next appointment?"
 *
 * Design rules here:
 *   - at most three items, ordered by urgency. A list of twelve "attention"
 *     items is just a to-do list, and people stop reading those.
 *   - when there is genuinely nothing, say so warmly. An empty state that
 *     reads "Nothing needs your attention today" is reassuring; a grid of
 *     zeros is not.
 */

export interface AttentionItem {
  id: string;
  icon: React.ElementType;
  title: string;
  detail?: string;
  to: string;
  cta: string;
  tone: 'accent' | 'warning' | 'info';
}

const TONES = {
  accent:  { wrap: 'bg-accent-50',   icon: 'text-accent-700'   },
  warning: { wrap: 'bg-warning-tint', icon: 'text-warning-solid' },
  info:    { wrap: 'bg-info-tint',    icon: 'text-info-solid'    },
} as const;

export function AttentionStrip({ items }: { items: AttentionItem[] }) {
  if (items.length === 0) {
    return (
      <div className="flex items-center gap-3 rounded-card border border-line bg-surface-1 px-5 py-4 shadow-card">
        <CheckCircle2 className="h-5 w-5 shrink-0 text-success-solid" aria-hidden="true" />
        <div>
          <p className="text-body font-medium text-fg-default">You&apos;re all caught up</p>
          <p className="text-footnote text-fg-muted">
            Nothing needs your attention today.
          </p>
        </div>
      </div>
    );
  }

  return (
    <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
      {items.map((item) => {
        const tone = TONES[item.tone];
        return (
          <li key={item.id}>
            <Link
              to={item.to}
              className={clsx(
                'group flex h-full items-start gap-3 rounded-card border border-line bg-surface-1 p-4',
                'shadow-card transition-colors duration-DEFAULT ease-calm hover:border-line-strong',
              )}
            >
              <span className={clsx('rounded-control p-2', tone.wrap)}>
                <item.icon className={clsx('h-4 w-4', tone.icon)} aria-hidden="true" />
              </span>
              <span className="min-w-0 flex-1">
                <span className="block text-body font-medium text-fg-default">{item.title}</span>
                {item.detail && (
                  <span className="mt-0.5 block text-footnote text-fg-muted">{item.detail}</span>
                )}
                <span className="mt-1.5 inline-flex items-center gap-1 text-footnote font-medium text-accent-700">
                  {item.cta}
                  <ArrowRight
                    className="h-3.5 w-3.5 transition-transform duration-DEFAULT group-hover:translate-x-0.5"
                    aria-hidden="true"
                  />
                </span>
              </span>
            </Link>
          </li>
        );
      })}
    </ul>
  );
}

export const ATTENTION_ICONS = {
  appointment: CalendarClock,
  contact: MessageSquare,
  profile: UserPen,
};
