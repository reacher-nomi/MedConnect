import React, {
  createContext,
  useCallback,
  useContext,
  useMemo,
  useState,
} from 'react';
import * as RadixToast from '@radix-ui/react-toast';
import { AlertTriangle, Check, Info, X } from 'lucide-react';

/**
 * Toast notifications, replacing the 20 `alert()` calls in the app.
 *
 * Why alert() had to go:
 *   - it blocks the entire page and the JS thread until dismissed
 *   - it cannot be styled, so it reads as a browser error rather than as part
 *     of the app — which erodes trust on a health platform specifically
 *   - it does not queue: two results in quick succession means two blocking
 *     dialogs stacked on top of each other
 *   - it is not announced usefully to assistive technology
 *
 * Radix Toast renders into an aria-live region, so screen readers announce
 * these without stealing focus. That distinction matters: a success message
 * should not interrupt what someone is doing, but an error should be heard.
 */

type ToastVariant = 'success' | 'error' | 'info';

interface ToastItem {
  id: number;
  title: string;
  description?: string;
  variant: ToastVariant;
}

interface ToastContextValue {
  toast: (title: string, opts?: { description?: string; variant?: ToastVariant }) => void;
  success: (title: string, description?: string) => void;
  error: (title: string, description?: string) => void;
}

const ToastContext = createContext<ToastContextValue | undefined>(undefined);

export function useToast() {
  const ctx = useContext(ToastContext);
  if (!ctx) throw new Error('useToast must be used within a ToastProvider');
  return ctx;
}

const VARIANTS = {
  success: {
    icon: Check,
    wrap: 'border-line bg-success-tint',
    iconColor: 'text-success-solid',
    titleColor: 'text-success-solid',
  },
  error: {
    icon: AlertTriangle,
    wrap: 'border-line bg-danger-tint',
    iconColor: 'text-danger-solid',
    titleColor: 'text-danger-solid',
  },
  info: {
    icon: Info,
    wrap: 'border-line bg-info-tint',
    iconColor: 'text-info-solid',
    titleColor: 'text-info-solid',
  },
} as const;

let nextId = 0;

export function ToastProvider({ children }: { children: React.ReactNode }) {
  const [items, setItems] = useState<ToastItem[]>([]);

  const push = useCallback(
    (title: string, opts?: { description?: string; variant?: ToastVariant }) => {
      setItems((prev) => [
        ...prev,
        { id: nextId++, title, description: opts?.description, variant: opts?.variant ?? 'info' },
      ]);
    },
    [],
  );

  const value = useMemo<ToastContextValue>(
    () => ({
      toast: push,
      success: (title, description) => push(title, { description, variant: 'success' }),
      error: (title, description) => push(title, { description, variant: 'error' }),
    }),
    [push],
  );

  const dismiss = (id: number) => setItems((prev) => prev.filter((t) => t.id !== id));

  return (
    <ToastContext.Provider value={value}>
      {/* Errors stay up longer than confirmations — you need time to read them. */}
      <RadixToast.Provider swipeDirection="right" duration={5000}>
        {children}

        {items.map((item) => {
          const v = VARIANTS[item.variant];
          const Icon = v.icon;
          return (
            <RadixToast.Root
              key={item.id}
              duration={item.variant === 'error' ? 8000 : 4000}
              onOpenChange={(open) => !open && dismiss(item.id)}
              className={`flex items-start gap-3 rounded-card border p-4 shadow-raised
                animate-toast-in data-[state=closed]:opacity-0 ${v.wrap}`}
            >
              <Icon className={`mt-0.5 h-5 w-5 shrink-0 ${v.iconColor}`} aria-hidden="true" />
              <div className="min-w-0 flex-1">
                <RadixToast.Title className={`text-sm font-medium ${v.titleColor}`}>
                  {item.title}
                </RadixToast.Title>
                {item.description && (
                  <RadixToast.Description className="mt-1 text-sm text-fg-muted">
                    {item.description}
                  </RadixToast.Description>
                )}
              </div>
              <RadixToast.Close
                aria-label="Dismiss notification"
                className="shrink-0 rounded p-0.5 text-fg-subtle transition-colors hover:text-fg-default"
              >
                <X className="h-4 w-4" aria-hidden="true" />
              </RadixToast.Close>
            </RadixToast.Root>
          );
        })}

        {/*
          Bottom on mobile, top-right on desktop: on a phone the top of the
          screen is where the OS status bar and browser chrome live, and the
          bottom is within thumb reach for dismissal.
        */}
        <RadixToast.Viewport
          className="fixed bottom-0 right-0 z-[100] flex w-full max-w-sm flex-col gap-2 p-4
            sm:bottom-auto sm:top-0"
        />
      </RadixToast.Provider>
    </ToastContext.Provider>
  );
}
