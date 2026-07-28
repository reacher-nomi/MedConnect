import React, { useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { ChevronRight, ClipboardCheck, UserCheck, UserX } from 'lucide-react';
import { Button } from '../../components/ui/Button';
import { Badge } from '../../components/ui/Card';
import { ConfirmDialog } from '../../components/ui/Dialog';
import { EmptyState } from '../../components/ui/DataStates';
import { useToast } from '../../components/ui/Toast';
import { formatDate, relativeDay } from '../../lib/dates';
import { updateApplicantStatus } from './api';
import { researcherKeys, type PendingApplicant } from './researcherApi';

/**
 * Applicant review queue.
 *
 * Replaces `toast("3 applicants for this study")` — the core recruitment
 * workflow was a notification with no way to act on it.
 *
 * Deliberately a single cross-study queue rather than a per-study list: a
 * researcher's question is "who is waiting on me", not "who applied to study
 * four". The study each person applied to is shown on the row.
 */

const NEXT_ACTIONS = {
  applied: [
    { action: 'approve' as const, label: 'Move to screening', variant: 'primary' as const, icon: UserCheck },
    { action: 'reject' as const, label: 'Decline', variant: 'secondary' as const, icon: UserX },
  ],
  screening: [
    { action: 'enroll' as const, label: 'Enrol', variant: 'primary' as const, icon: UserCheck },
    { action: 'reject' as const, label: 'Decline', variant: 'secondary' as const, icon: UserX },
  ],
};

export function ApplicantQueue({ applicants }: { applicants: PendingApplicant[] }) {
  const toast = useToast();
  const qc = useQueryClient();
  const [pending, setPending] = useState<{ a: PendingApplicant; action: 'reject' } | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);

  const act = async (
    applicant: PendingApplicant,
    action: 'approve' | 'reject' | 'enroll',
  ) => {
    setBusyId(applicant.id);
    try {
      await updateApplicantStatus(applicant.id, action);
      await qc.invalidateQueries({ queryKey: researcherKeys.overview });
      toast.success(
        action === 'reject'
          ? `${applicant.patientName} declined`
          : action === 'enroll'
            ? `${applicant.patientName} enrolled`
            : `${applicant.patientName} moved to screening`,
      );
    } catch (err) {
      toast.error('Could not update', err instanceof Error ? err.message : undefined);
    } finally {
      setBusyId(null);
      setPending(null);
    }
  };

  if (applicants.length === 0) {
    return (
      <EmptyState
        compact
        icon={ClipboardCheck}
        title="Nobody is waiting on you"
        description="New applications to your studies will appear here."
      />
    );
  }

  return (
    <>
      <ul className="divide-y divide-line">
        {applicants.map((a) => {
          const waited = relativeDay(a.appliedDate);
          // Someone who applied over a week ago and heard nothing is the
          // problem worth surfacing, not the newest applicant.
          const stale = !waited;
          return (
            <li key={a.id} className="py-4 first:pt-0">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="min-w-0">
                  <p className="flex flex-wrap items-center gap-2 text-body font-medium text-fg-default">
                    {a.patientName}
                    <Badge tone={a.status === 'screening' ? 'info' : 'warning'}>
                      {a.status === 'screening' ? 'In screening' : 'Applied'}
                    </Badge>
                    {stale && <Badge tone="danger">Waiting since {formatDate(a.appliedDate)}</Badge>}
                  </p>
                  <p className="mt-0.5 flex flex-wrap items-center gap-x-2 text-footnote text-fg-muted">
                    <span className="truncate">{a.studyTitle}</span>
                    {a.condition && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span>{a.condition}</span>
                      </>
                    )}
                    <span aria-hidden="true">·</span>
                    <span>{waited ? `applied ${waited.toLowerCase()}` : formatDate(a.appliedDate)}</span>
                  </p>
                </div>

                <div className="flex shrink-0 gap-2">
                  {NEXT_ACTIONS[a.status].map((next) => (
                    <Button
                      key={next.action}
                      size="sm"
                      variant={next.variant}
                      loading={busyId === a.id}
                      onClick={() =>
                        next.action === 'reject'
                          ? setPending({ a, action: 'reject' })
                          : act(a, next.action)
                      }
                    >
                      <next.icon className="h-4 w-4" aria-hidden="true" />
                      {next.label}
                    </Button>
                  ))}
                </div>
              </div>
            </li>
          );
        })}
      </ul>

      {/* Declining someone from a cancer trial is not an undo-able click. */}
      <ConfirmDialog
        open={pending !== null}
        onOpenChange={(o) => !o && setPending(null)}
        title={`Decline ${pending?.a.patientName}?`}
        message="They'll be told their application wasn't successful. You can't reverse this from here."
        confirmLabel="Decline application"
        destructive
        pending={busyId !== null}
        onConfirm={async () => {
          if (pending) await act(pending.a, 'reject');
        }}
      />
    </>
  );
}

export { ChevronRight };
