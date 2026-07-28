import React, { useState } from 'react';
import { Globe, Lock, ShieldCheck, Users } from 'lucide-react';
import { Button } from '../../components/ui/Button';
import { Badge } from '../../components/ui/Card';
import { Dialog } from '../../components/ui/Dialog';
import { pluralise } from '../../lib/dates';
import type { Community } from './api';

/**
 * Group header with the join-state machine.
 *
 * Four distinct states, and conflating any of them is what makes a group
 * product feel broken:
 *
 *   not a member  → "Join" (public) / "Request to join" (private)
 *   pending       → "Requested" — disabled, with an explanation
 *   member        → "Joined", with Leave behind a menu so it isn't a mis-click
 *   moderator     → the above plus a badge and access to the queue
 */

interface Props {
  community: Community;
  onJoin: (message?: string) => Promise<void>;
  onLeave: () => void;
  joining?: boolean;
  tab: 'feed' | 'members' | 'requests';
  onTabChange: (t: 'feed' | 'members' | 'requests') => void;
}

export function CommunityHeader({
  community, onJoin, onLeave, joining, tab, onTabChange,
}: Props) {
  const [askOpen, setAskOpen] = useState(false);
  const [note, setNote] = useState('');

  const status = community.membershipStatus;
  const isMember = status === 'active';
  const isPending = status === 'pending';

  const handleJoinClick = async () => {
    // A private group asks why you want in — moderators need something to
    // decide on, and it discourages drive-by requests.
    if (community.isPrivate) setAskOpen(true);
    else await onJoin();
  };

  const submitRequest = async () => {
    await onJoin(note.trim() || undefined);
    setAskOpen(false);
    setNote('');
  };

  const TABS = [
    { id: 'feed' as const, label: 'Discussion' },
    { id: 'members' as const, label: 'Members', hidden: !isMember && community.isPrivate },
    {
      id: 'requests' as const,
      label: community.pendingCount > 0 ? `Requests (${community.pendingCount})` : 'Requests',
      hidden: !community.canModerate,
    },
  ].filter((t) => !t.hidden);

  return (
    <>
      <div className="rounded-card border border-line bg-surface-1 shadow-card">
        <div className="p-5 sm:p-6">
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <h1 className="text-title font-medium text-fg-default">{community.name}</h1>
                {community.canModerate && (
                  <Badge tone="accent">
                    <ShieldCheck className="mr-1 h-3 w-3" aria-hidden="true" />
                    Moderator
                  </Badge>
                )}
              </div>

              <div className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-footnote text-fg-muted">
                <span className="flex items-center gap-1.5">
                  {community.isPrivate ? (
                    <><Lock className="h-3.5 w-3.5" aria-hidden="true" /> Private group</>
                  ) : (
                    <><Globe className="h-3.5 w-3.5" aria-hidden="true" /> Public group</>
                  )}
                </span>
                <span aria-hidden="true">·</span>
                <span className="flex items-center gap-1.5">
                  <Users className="h-3.5 w-3.5" aria-hidden="true" />
                  {pluralise(community.memberCount, 'member')}
                </span>
                <span aria-hidden="true">·</span>
                <span>{community.category}</span>
              </div>

              {community.description && (
                <p className="mt-3 max-w-2xl text-body text-fg-muted">{community.description}</p>
              )}
            </div>

            <div className="flex shrink-0 items-center gap-2">
              {isMember ? (
                <Button variant="secondary" onClick={onLeave}>Leave group</Button>
              ) : isPending ? (
                // Disabled but explained — a bare greyed-out button reads as broken.
                <Button variant="secondary" disabled title="A moderator is reviewing your request">
                  Requested
                </Button>
              ) : (
                <Button variant="primary" onClick={handleJoinClick} loading={joining}>
                  {community.isPrivate ? 'Request to join' : 'Join group'}
                </Button>
              )}
            </div>
          </div>

          {isPending && (
            <p className="mt-4 rounded-control bg-info-tint px-3 py-2 text-footnote text-info-solid">
              Your request is waiting for a moderator. You&apos;ll be able to see and join the
              discussion once it&apos;s approved.
            </p>
          )}
        </div>

        {/* Tabs only make sense once you can see anything. */}
        {(isMember || !community.isPrivate) && (
          <div className="flex gap-1 border-t border-line px-3">
            {TABS.map((t) => (
              <button
                key={t.id}
                onClick={() => onTabChange(t.id)}
                aria-current={tab === t.id ? 'page' : undefined}
                className={`-mb-px border-b-2 px-3 py-3 text-sm font-medium transition-colors duration-DEFAULT ${
                  tab === t.id
                    ? 'border-accent-600 text-accent-700'
                    : 'border-transparent text-fg-muted hover:text-fg-default'
                }`}
              >
                {t.label}
              </button>
            ))}
          </div>
        )}
      </div>

      <Dialog
        open={askOpen}
        onOpenChange={setAskOpen}
        title={`Request to join ${community.name}`}
        description="Moderators review each request. Adding a note helps them decide."
        size="sm"
        footer={
          <>
            <Button variant="secondary" onClick={() => setAskOpen(false)}>Cancel</Button>
            <Button variant="primary" onClick={submitRequest} loading={joining}>
              Send request
            </Button>
          </>
        }
      >
        <label htmlFor="join-note" className="block text-sm font-medium text-fg-muted">
          Why do you want to join? <span className="font-normal text-fg-subtle">(optional)</span>
        </label>
        <textarea
          id="join-note"
          rows={3}
          value={note}
          onChange={(e) => setNote(e.target.value)}
          placeholder="Diagnosed last year and looking for others going through the same treatment."
          className="mt-1.5 w-full rounded-control border border-line-strong bg-surface-1 px-3 py-2 text-body"
        />
        <p className="mt-2 text-caption text-fg-subtle">
          Moderators will see your name and this note. Nothing from your health record is shared.
        </p>
      </Dialog>
    </>
  );
}
