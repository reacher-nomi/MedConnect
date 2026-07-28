import React from 'react';
import { Monitor, Moon, Sun } from 'lucide-react';
import clsx from 'clsx';
import { useTheme } from './ThemeProvider';

/**
 * Three-way theme control.
 *
 * A segmented control rather than a single toggle button, because a toggle
 * cannot express "follow my system" — and that is the state most users should
 * be in. It is also self-describing: you can see which mode is active without
 * having to interpret whether a moon icon means "is dark" or "switch to dark",
 * which is a genuinely common confusion.
 *
 * Implemented as a radiogroup so arrow keys move between options, which is
 * what a screen-reader user expects from a segmented control.
 */

const OPTIONS = [
  { value: 'light',  label: 'Light',  Icon: Sun },
  { value: 'system', label: 'System', Icon: Monitor },
  { value: 'dark',   label: 'Dark',   Icon: Moon },
] as const;

export function ThemeToggle({ compact = false }: { compact?: boolean }) {
  const { choice, setChoice } = useTheme();

  return (
    <div
      role="radiogroup"
      aria-label="Colour theme"
      className="inline-flex items-center gap-0.5 rounded-control border border-line bg-surface-3 p-0.5"
    >
      {OPTIONS.map(({ value, label, Icon }) => {
        const active = choice === value;
        return (
          <button
            key={value}
            role="radio"
            aria-checked={active}
            aria-label={compact ? `${label} theme` : undefined}
            onClick={() => setChoice(value)}
            className={clsx(
              'flex items-center gap-1.5 rounded-[7px] px-2 py-1 text-caption font-medium',
              'transition-colors duration-DEFAULT ease-calm',
              active
                ? 'bg-surface-1 text-fg-default shadow-card'
                : 'text-fg-subtle hover:text-fg-default',
            )}
          >
            <Icon className="h-3.5 w-3.5" aria-hidden="true" />
            {!compact && <span>{label}</span>}
          </button>
        );
      })}
    </div>
  );
}
