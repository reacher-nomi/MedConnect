import React from 'react';
import clsx from 'clsx';
import { Loader2 } from 'lucide-react';

/**
 * The one button.
 *
 * Previously every button carried its own Tailwind string, which is why the
 * primary action was emerald on some screens and blue on others. Variants are
 * named by INTENT, not colour — so re-theming means editing this file.
 *
 * Sizing follows Material Design 3's touch-target guidance: the default is
 * 40px tall and `lg` is 48px. Anything below 40px is hard to hit reliably on a
 * phone, which matters here because patients are often on mobile.
 */

type Variant = 'primary' | 'secondary' | 'ghost' | 'danger';
type Size = 'sm' | 'md' | 'lg';

interface ButtonProps extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: Variant;
  size?: Size;
  loading?: boolean;
  fullWidth?: boolean;
  /** Icon-only buttons MUST pass this, or screen readers announce nothing. */
  'aria-label'?: string;
}

const VARIANTS: Record<Variant, string> = {
  primary: 'bg-accent-600 text-fg-on-accent hover:bg-accent-700 active:bg-accent-800',
  secondary: 'border border-line-strong bg-surface-1 text-fg-muted hover:bg-surface-0 active:bg-surface-3',
  ghost: 'text-fg-muted hover:bg-surface-3 active:bg-surface-3',
  danger: 'bg-danger-solid text-fg-on-accent hover:bg-danger-solid active:bg-danger-solid',
};

const SIZES: Record<Size, string> = {
  sm: 'h-9 px-3 text-sm gap-1.5',
  md: 'h-10 px-4 text-sm gap-2',
  lg: 'h-12 px-6 text-base gap-2',
};

export function Button({
  variant = 'secondary',
  size = 'md',
  loading = false,
  fullWidth = false,
  disabled,
  children,
  className,
  ...props
}: ButtonProps) {
  return (
    <button
      // A button mid-request must not be clickable twice, but we keep the
      // reason visible rather than silently greying it out.
      disabled={disabled || loading}
      aria-busy={loading || undefined}
      className={clsx(
        'inline-flex items-center justify-center rounded-control font-medium',
        'transition-colors disabled:cursor-not-allowed disabled:opacity-60',
        VARIANTS[variant],
        SIZES[size],
        fullWidth && 'w-full',
        className,
      )}
      {...props}
    >
      {loading && <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />}
      {children}
    </button>
  );
}
