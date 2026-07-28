import React, { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Download, Eye, ShieldAlert, Trash2 } from 'lucide-react';
import { Button } from '../../components/ui/Button';
import { Dialog } from '../../components/ui/Dialog';
import { CardSkeleton, EmptyState } from '../../components/ui/DataStates';
import { useToast } from '../../components/ui/Toast';
import { useAuth } from '../../contexts/AuthContext';
import { formatDateTime } from '../../lib/dates';
import { deleteMyAccount, exportMyData, getMyAccessLog } from './gdprApi';

/**
 * Privacy and data controls.
 *
 * Three GDPR rights, made usable: export (Art. 15/20), access log (Art. 15),
 * and erasure (Art. 17). Written in plain language — "download everything we
 * hold about you" rather than "exercise your right to data portability" —
 * because a right described in legal terminology is one most people won't use.
 */
export function PrivacyPanel() {
  const toast = useToast();
  const { logout } = useAuth();

  const [exporting, setExporting] = useState(false);
  const [showLog, setShowLog] = useState(false);
  const [showDelete, setShowDelete] = useState(false);
  const [password, setPassword] = useState('');
  const [confirmText, setConfirmText] = useState('');
  const [deleting, setDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState('');

  const { data: entries = [], isPending: loadingLog } = useQuery({
    queryKey: ['access-log'],
    queryFn: getMyAccessLog,
    enabled: showLog,
  });

  const handleExport = async () => {
    setExporting(true);
    try {
      await exportMyData();
      toast.success('Download started', 'Your data is saving as a JSON file.');
    } catch (err) {
      toast.error('Export failed', err instanceof Error ? err.message : undefined);
    } finally {
      setExporting(false);
    }
  };

  const handleDelete = async () => {
    setDeleteError('');
    setDeleting(true);
    try {
      await deleteMyAccount(password);
      toast.success('Account deleted', 'Your data has been removed.');
      await logout();
      window.location.assign('/');
    } catch (err) {
      setDeleteError(err instanceof Error ? err.message : 'Could not delete your account.');
    } finally {
      setDeleting(false);
    }
  };

  const Row = ({
    icon: Icon, title, description, action, danger = false,
  }: {
    icon: React.ElementType; title: string; description: string;
    action: React.ReactNode; danger?: boolean;
  }) => (
    <div className="flex flex-wrap items-start justify-between gap-4 py-5">
      <div className="flex min-w-0 items-start gap-3">
        <Icon
          className={`mt-0.5 h-5 w-5 shrink-0 ${danger ? 'text-danger-solid' : 'text-fg-subtle'}`}
          aria-hidden="true"
        />
        <div className="min-w-0">
          <p className="text-body font-medium text-fg-default">{title}</p>
          <p className="mt-0.5 max-w-lg text-footnote text-fg-muted">{description}</p>
        </div>
      </div>
      <div className="shrink-0">{action}</div>
    </div>
  );

  return (
    <>
      <div className="divide-y divide-line rounded-card border border-line bg-surface-1 px-5">
        <Row
          icon={Download}
          title="Download your data"
          description="Everything we hold about you — profile, records, appointments, posts — as a JSON file."
          action={
            <Button variant="secondary" onClick={handleExport} loading={exporting}>
              Download
            </Button>
          }
        />

        <Row
          icon={Eye}
          title="Who has accessed your data"
          description="A record of when a researcher viewed or searched information about you."
          action={
            <Button variant="secondary" onClick={() => setShowLog(true)}>
              View log
            </Button>
          }
        />

        <Row
          danger
          icon={Trash2}
          title="Delete your account"
          description="Permanently removes your profile, health records, appointments and posts. This cannot be undone."
          action={
            <Button variant="danger" onClick={() => setShowDelete(true)}>
              Delete account
            </Button>
          }
        />
      </div>

      {/* --- access log --- */}
      <Dialog
        open={showLog}
        onOpenChange={setShowLog}
        title="Who has accessed your data"
        description="Most recent first. Your own activity is not listed."
        size="md"
      >
        {loadingLog ? (
          <CardSkeleton rows={4} />
        ) : entries.length === 0 ? (
          <EmptyState
            icon={Eye}
            title="No access recorded"
            description="Nobody has viewed or searched your information yet."
          />
        ) : (
          <ul className="divide-y divide-line">
            {entries.map((e, i) => (
              <li key={i} className="flex items-start justify-between gap-3 py-3">
                <div className="min-w-0">
                  <p className="text-body text-fg-default">{e.by}</p>
                  <p className="text-footnote text-fg-muted">
                    {e.action} · {e.resource.replace(/_/g, ' ')}
                  </p>
                </div>
                <span className="shrink-0 text-caption text-fg-subtle">
                  {formatDateTime(e.when)}
                </span>
              </li>
            ))}
          </ul>
        )}
      </Dialog>

      {/* --- delete account --- */}
      <Dialog
        open={showDelete}
        onOpenChange={(o) => {
          setShowDelete(o);
          if (!o) { setPassword(''); setConfirmText(''); setDeleteError(''); }
        }}
        title="Delete your account"
        size="sm"
        footer={
          <>
            <Button variant="secondary" onClick={() => setShowDelete(false)}>Cancel</Button>
            <Button
              variant="danger"
              loading={deleting}
              // Two independent confirmations: the password proves it's you,
              // typing DELETE proves you meant it. Neither alone is enough for
              // an irreversible action on medical data.
              disabled={!password || confirmText !== 'DELETE'}
              onClick={handleDelete}
            >
              Delete permanently
            </Button>
          </>
        }
      >
        <div className="flex items-start gap-3 rounded-control bg-danger-tint p-3">
          <ShieldAlert className="mt-0.5 h-5 w-5 shrink-0 text-danger-solid" aria-hidden="true" />
          <p className="text-footnote text-danger-solid">
            This removes your profile, health records, appointments, study applications and
            community posts. It cannot be undone. Consider downloading your data first.
          </p>
        </div>

        <div className="mt-4 space-y-4">
          <div>
            <label htmlFor="del-pw" className="block text-sm font-medium text-fg-muted">
              Your password
            </label>
            <input
              id="del-pw"
              type="password"
              autoComplete="current-password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              className="mt-1 h-10 w-full rounded-control border border-line-strong bg-surface-1 px-3 text-body"
            />
          </div>

          <div>
            <label htmlFor="del-confirm" className="block text-sm font-medium text-fg-muted">
              Type <span className="font-mono font-medium text-fg-default">DELETE</span> to confirm
            </label>
            <input
              id="del-confirm"
              value={confirmText}
              onChange={(e) => setConfirmText(e.target.value)}
              className="mt-1 h-10 w-full rounded-control border border-line-strong bg-surface-1 px-3 text-body"
            />
          </div>

          {deleteError && (
            <p role="alert" className="rounded-control bg-danger-tint px-3 py-2 text-sm text-danger-solid">
              {deleteError}
            </p>
          )}
        </div>
      </Dialog>
    </>
  );
}
