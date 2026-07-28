import React, { useState } from 'react';
import { ShieldCheck, UserMinus } from 'lucide-react';
import { Button } from '../../components/ui/Button';
import { Badge } from '../../components/ui/Card';
import { ConfirmDialog } from '../../components/ui/Dialog';
import { CardSkeleton, EmptyState } from '../../components/ui/DataStates';
import { useToast } from '../../components/ui/Toast';
import { formatDate } from '../../lib/dates';
import { useJoinRequests, useMembers, useRemoveMember, useRespondToJoinRequest } from './queries';

function Avatar({ name }: { name: string }) {
  const initials = name.split(' ').map((p) => p[0]).slice(0, 2).join('').toUpperCase();
  return (
    <span
      aria-hidden="true"
      className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-accent-50 text-caption font-medium text-accent-800"
    >
      {initials || '?'}
    </span>
  );
}

/** Member directory. Moderators additionally get a remove control. */
export function MembersPanel({
  communityId, canModerate,
}: { communityId: string; canModerate: boolean }) {
  const { data: members = [], isPending, isError } = useMembers(communityId);
  const removeMember = useRemoveMember(communityId);
  const toast = useToast();
  const [pendingRemoval, setPendingRemoval] = useState<{ id: string; name: string } | null>(null);

  if (isPending) return <CardSkeleton rows={4} />;
  if (isError) {
    return (
      <EmptyState
        title="Members are visible to the group only"
        description="Join this community to see who else is here."
      />
    );
  }

  return (
    <>
      <ul className="divide-y divide-line rounded-card border border-line bg-surface-1">
        {members.map((m) => (
          <li key={m.id} className="flex items-center gap-3 px-4 py-3">
            <Avatar name={m.name} />
            <div className="min-w-0 flex-1">
              <p className="flex items-center gap-2 text-body font-medium text-fg-default">
                <span className="truncate">{m.name}</span>
                {m.isModerator && (
                  <Badge tone="accent">
                    <ShieldCheck className="mr-1 h-3 w-3" aria-hidden="true" />
                    Mod
                  </Badge>
                )}
              </p>
              <p className="text-caption text-fg-subtle">
                {m.role === 'researcher' ? 'Researcher' : 'Patient'} · joined {formatDate(m.joinedAt)}
              </p>
            </div>

            {canModerate && !m.isModerator && (
              <Button
                size="sm"
                variant="ghost"
                aria-label={`Remove ${m.name}`}
                onClick={() => setPendingRemoval({ id: m.id, name: m.name })}
              >
                <UserMinus className="h-4 w-4" aria-hidden="true" />
              </Button>
            )}
          </li>
        ))}
      </ul>

      <ConfirmDialog
        open={pendingRemoval !== null}
        onOpenChange={(o) => !o && setPendingRemoval(null)}
        title={`Remove ${pendingRemoval?.name}?`}
        message="They'll lose access to this group's posts and won't be able to rejoin."
        confirmLabel="Remove"
        destructive
        pending={removeMember.isPending}
        onConfirm={async () => {
          if (!pendingRemoval) return;
          try {
            await removeMember.mutateAsync(pendingRemoval.id);
            toast.success('Member removed');
          } catch (err) {
            toast.error('Could not remove', err instanceof Error ? err.message : undefined);
          } finally {
            setPendingRemoval(null);
          }
        }}
      />
    </>
  );
}

/**
 * Moderator queue.
 *
 * Shows the requester's note, because approving a stranger into a group where
 * people discuss their diagnosis should be a judgement, not a reflex.
 */
export function RequestsPanel({ communityId }: { communityId: string }) {
  const { data: requests = [], isPending } = useJoinRequests(communityId, true);
  const respond = useRespondToJoinRequest(communityId);
  const toast = useToast();

  if (isPending) return <CardSkeleton rows={3} />;

  if (requests.length === 0) {
    return (
      <div className="rounded-card border border-line bg-surface-1">
        <EmptyState
          compact
          icon={ShieldCheck}
          title="No requests waiting"
          description="New requests to join will appear here."
        />
      </div>
    );
  }

  const decide = async (membershipId: string, decision: 'approve' | 'reject', name: string) => {
    try {
      await respond.mutateAsync({ membershipId, decision });
      toast.success(decision === 'approve' ? `${name} added to the group` : 'Request declined');
    } catch (err) {
      toast.error('Could not respond', err instanceof Error ? err.message : undefined);
    }
  };

  return (
    <ul className="divide-y divide-line rounded-card border border-line bg-surface-1">
      {requests.map((r) => (
        <li key={r.id} className="px-4 py-4">
          <div className="flex items-start gap-3">
            <Avatar name={r.name} />
            <div className="min-w-0 flex-1">
              <p className="text-body font-medium text-fg-default">{r.name}</p>
              <p className="text-caption text-fg-subtle">
                {r.role === 'researcher' ? 'Researcher' : 'Patient'} · requested {formatDate(r.joinedAt)}
              </p>
              {r.joinMessage && (
                <p className="mt-2 rounded-control bg-surface-3 px-3 py-2 text-footnote text-fg-muted">
                  “{r.joinMessage}”
                </p>
              )}
              <div className="mt-3 flex gap-2">
                <Button size="sm" variant="primary"
                  onClick={() => decide(r.id, 'approve', r.name)}>
                  Approve
                </Button>
                <Button size="sm" variant="secondary"
                  onClick={() => decide(r.id, 'reject', r.name)}>
                  Decline
                </Button>
              </div>
            </div>
          </div>
        </li>
      ))}
    </ul>
  );
}
