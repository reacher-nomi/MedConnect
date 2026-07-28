import React from 'react';
import * as RadixDialog from '@radix-ui/react-dialog';
import { X } from 'lucide-react';

/**
 * Accessible dialog, built on Radix.
 *
 * The six hand-rolled modals this replaces all shared the same defects:
 *   - Escape did nothing
 *   - no focus trap, so Tab walked you out into the page behind
 *   - focus was never returned to the element that opened the dialog
 *   - the background scrolled underneath
 *   - clicking the backdrop didn't close
 *   - no role="dialog", no aria-modal, no labelled title — a screen reader
 *     had no way to know a dialog had opened at all
 *
 * Radix handles every one of those. It is worth the dependency precisely
 * because getting this right by hand is fiddly and easy to get subtly wrong.
 *
 * `title` is required rather than optional: an unlabelled dialog is announced
 * as just "dialog", which is useless. If a design has no visible heading, pass
 * the title and set `hideTitle` so it stays available to screen readers.
 */

interface DialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  description?: string;
  hideTitle?: boolean;
  size?: 'sm' | 'md' | 'lg';
  children: React.ReactNode;
  footer?: React.ReactNode;
}

const SIZES = {
  sm: 'max-w-md',
  md: 'max-w-xl',
  lg: 'max-w-3xl',
} as const;

export function Dialog({
  open,
  onOpenChange,
  title,
  description,
  hideTitle = false,
  size = 'md',
  children,
  footer,
}: DialogProps) {
  return (
    <RadixDialog.Root open={open} onOpenChange={onOpenChange}>
      <RadixDialog.Portal>
        {/*
          Glass is allowed here — it sits over the page, not over clinical
          values, and the panel itself is fully opaque so nothing readable
          ever renders on a translucent surface.
        */}
        <RadixDialog.Overlay
          className="fixed inset-0 z-50 bg-black/40 backdrop-blur-sm animate-overlay-in"
        />

        <RadixDialog.Content
          className={`fixed left-1/2 top-1/2 z-50 w-[calc(100vw-2rem)] ${SIZES[size]}
            -translate-x-1/2 -translate-y-1/2 rounded-card bg-surface-1 shadow-overlay
            animate-content-in focus:outline-none max-h-[calc(100vh-4rem)] flex flex-col`}
        >
          <div className="flex items-start justify-between gap-4 border-b border-line px-6 py-4">
            <div className={hideTitle ? 'sr-only' : ''}>
              <RadixDialog.Title className="text-lg font-medium text-fg-default">
                {title}
              </RadixDialog.Title>
              {description && (
                <RadixDialog.Description className="mt-1 text-sm text-fg-muted">
                  {description}
                </RadixDialog.Description>
              )}
            </div>

            <RadixDialog.Close
              aria-label="Close dialog"
              className="rounded-control p-1 text-fg-subtle transition-colors hover:bg-surface-3 hover:text-fg-muted"
            >
              <X className="h-5 w-5" aria-hidden="true" />
            </RadixDialog.Close>
          </div>

          {/* Only the body scrolls, so the title and actions stay reachable. */}
          <div className="flex-1 overflow-y-auto px-6 py-5">{children}</div>

          {footer && (
            <div className="flex justify-end gap-3 border-t border-line px-6 py-4">
              {footer}
            </div>
          )}
        </RadixDialog.Content>
      </RadixDialog.Portal>
    </RadixDialog.Root>
  );
}

/**
 * Confirmation dialog, replacing window.confirm().
 *
 * `destructive` isn't decoration — deleting a medical record is irreversible,
 * so the action reads in danger colours and the cancel button is the one that
 * receives initial focus.
 */
interface ConfirmDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  message: string;
  confirmLabel?: string;
  cancelLabel?: string;
  destructive?: boolean;
  onConfirm: () => void | Promise<void>;
  pending?: boolean;
}

export function ConfirmDialog({
  open,
  onOpenChange,
  title,
  message,
  confirmLabel = 'Confirm',
  cancelLabel = 'Cancel',
  destructive = false,
  onConfirm,
  pending = false,
}: ConfirmDialogProps) {
  const cancelRef = React.useRef<HTMLButtonElement>(null);

  return (
    <RadixDialog.Root open={open} onOpenChange={onOpenChange}>
      <RadixDialog.Portal>
        <RadixDialog.Overlay className="fixed inset-0 z-50 bg-black/40 backdrop-blur-sm animate-overlay-in" />
        <RadixDialog.Content
          // Focus the safe option, not the destructive one.
          onOpenAutoFocus={(e) => {
            e.preventDefault();
            cancelRef.current?.focus();
          }}
          className="fixed left-1/2 top-1/2 z-50 w-[calc(100vw-2rem)] max-w-sm -translate-x-1/2
            -translate-y-1/2 rounded-card bg-surface-1 p-6 shadow-overlay animate-content-in focus:outline-none"
        >
          <RadixDialog.Title className="text-lg font-medium text-fg-default">
            {title}
          </RadixDialog.Title>
          <RadixDialog.Description className="mt-2 text-sm leading-relaxed text-fg-muted">
            {message}
          </RadixDialog.Description>

          <div className="mt-6 flex justify-end gap-3">
            <button
              ref={cancelRef}
              onClick={() => onOpenChange(false)}
              className="rounded-control border border-line-strong px-4 py-2 text-sm font-medium
                text-fg-muted transition-colors hover:bg-surface-0"
            >
              {cancelLabel}
            </button>
            <button
              onClick={onConfirm}
              disabled={pending}
              className={`rounded-control px-4 py-2 text-sm font-medium text-fg-on-accent transition-colors
                disabled:opacity-60 ${
                  destructive
                    ? 'bg-danger-solid hover:bg-danger-solid'
                    : 'bg-accent-600 hover:bg-accent-700'
                }`}
            >
              {pending ? 'Working…' : confirmLabel}
            </button>
          </div>
        </RadixDialog.Content>
      </RadixDialog.Portal>
    </RadixDialog.Root>
  );
}
