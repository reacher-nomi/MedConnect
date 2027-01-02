import React from 'react';
import { useNavigate } from 'react-router-dom';
import {
  ArrowRight, Check, ClipboardCheck, FlaskConical, Inbox, MessageSquare, UserPlus, Users, X,
MessageCircle, } from 'lucide-react';
import { Dialog } from '../ui/Dialog';
import { Button } from '../ui/Button';
import { Badge } from '../ui/Card';
import { CardSkeleton, EmptyState } from '../ui/DataStates';
import { useToast } from '../ui/Toast';
import { AcceptContactDialog } from '../messaging/AcceptContactDialog';
import { useAuth } from '../../contexts/AuthContext';
import { relativeDay, formatDate, pluralise } from '../../lib/dates';
import {
  useNotifications, useRespondToContactRequest,
} from '../../features/notifications/queries';
import type { AppNotification, NotificationKind } from '../../features/notifications/api';

/**
 * Notification centre.
 *
 * Renders the aggregated feed, so community join requests and study applicants
 * appear alongside contact requests. Previously this read only contact
 * requests — a moderator with people waiting to join saw "Nothing new".
 *
 * Contact requests can be answered inline because accept/decline is the whole
 * interaction. Join requests and applicants link out, because deciding on
 * those needs context the popover shouldn't try to reproduce.
 */

interface Props {
  isOpen: boolean;
  onClose: () => void;
}

const KIND_META: Record<NotificationKind, { icon: React.ElementType; label: string; tone: 'warning' | 'info' | 'success' | 'neutral' }> = {
  contact_request:  { icon: MessageSquare,  label: 'Contact request', tone: 'warning' },
  contact_response: { icon: MessageSquare,  label: 'Response',        tone: 'neutral' },
  join_request:     { icon: UserPlus,       label: 'Join request',    tone: 'warning' },
  join_approved:    { icon: Users,          label: 'Community',       tone: 'success' },
  study_applicant:  { icon: ClipboardCheck, label: 'New applicant',   tone: 'warning' },
  study_decision:   { icon: FlaskConical,   label: 'Study update',    tone: 'info'    },
  message:          { icon: MessageCircle,  label: 'Message',         tone: 'info'    },
};

const NotificationCenter: React.FC<Props> = ({ isOpen, onClose }) => {
  const { user } = useAuth();
  const navigate = useNavigate();
  const toast = useToast();
  const { data, isPending } = useNotifications();
  const respond = useRespondToContactRequest();

  const items = data?.notifications ?? [];
  const actionable = data?.actionableCount ?? 0;

  // Accepting is a consent step with its own dialog (what to share).
  const [accepting, setAccepting] = React.useState<{
    id: string;
    researcherName?: string;
    message?: string;
  } | null>(null);

  const handleRespond = async (n: AppNotification, decision: 'accept' | 'decline') => {
    // ids are prefixed by source ("contact-12") so they're unique across kinds.
    const requestId = n.id.replace(/^contact-/, '');
    if (decision === 'accept') {
      onClose();
      setAccepting({
        id: requestId,
        researcherName: n.title.replace(/ wants to contact you$/, ''),
        message: n.body,
      });
      return;
    }
    try {
      await respond.mutateAsync({ requestId, response: decision });
      toast.success('Request declined');
    } catch (err) {
      toast.error('Could not respond', err instanceof Error ? err.message : undefined);
    }
  };

  const go = (n: AppNotification) => {
    onClose();
    navigate(n.actionUrl);
  };

  return (
    <>
    <Dialog
      open={isOpen}
      onOpenChange={(open) => !open && onClose()}
      title="Notifications"
      description={
        actionable > 0
          ? `${pluralise(actionable, 'item')} need your attention`
          : 'Requests, approvals and updates'
      }
      size="md"
    >
      {isPending ? (
        <div className="space-y-3">
          <CardSkeleton rows={2} />
          <CardSkeleton rows={2} />
        </div>
      ) : items.length === 0 ? (
        <EmptyState
          icon={Inbox}
          title="Nothing new"
          description={
            user?.role === 'patient'
              ? 'Contact requests and community updates will appear here.'
              : 'Study applicants and community join requests will appear here.'
          }
        />
      ) : (
        <ul className="divide-y divide-line">
          {items.map((n) => {
            const meta = KIND_META[n.kind];
            const Icon = meta.icon;
            const when = relativeDay(n.createdAt) ?? formatDate(n.createdAt);
            const inlineAnswer = n.kind === 'contact_request';

            return (
              <li key={n.id} className="py-4 first:pt-0 last:pb-0">
                <div className="flex items-start gap-3">
                  <span
                    aria-hidden="true"
                    className={`mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-full ${
                      n.actionable ? 'bg-warning-tint' : 'bg-surface-3'
                    }`}
                  >
                    <Icon
                      className={`h-4 w-4 ${n.actionable ? 'text-warning-solid' : 'text-fg-subtle'}`}
                    />
                  </span>

                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <p className="text-body font-medium text-fg-default">{n.title}</p>
                      <Badge tone={meta.tone}>{meta.label}</Badge>
                      {when && <span className="text-caption text-fg-subtle">{when}</span>}
                    </div>

                    {n.body && (
                      <p className="mt-1.5 rounded-control bg-surface-3 px-3 py-2 text-footnote text-fg-muted">
                        {n.body}
                      </p>
                    )}

                    {inlineAnswer ? (
                      <>
                        <div className="mt-3 flex flex-wrap gap-2">
                          <Button
                            size="sm" variant="primary" loading={respond.isPending}
                            onClick={() => handleRespond(n, 'accept')}
                          >
                            <Check className="h-4 w-4" aria-hidden="true" />
                            Accept
                          </Button>
                          <Button
                            size="sm" variant="secondary"
                            onClick={() => handleRespond(n, 'decline')}
                          >
                            <X className="h-4 w-4" aria-hidden="true" />
                            Decline
                          </Button>
                        </div>
                        <p className="mt-2 text-caption text-fg-subtle">
                          Accepting opens a private chat. You choose what they can see.
                        </p>
                      </>
                    ) : (
                      <button
                        onClick={() => go(n)}
                        className="mt-2.5 inline-flex items-center gap-1 text-footnote font-medium text-accent-700 hover:underline"
                      >
                        {n.kind === 'join_request'
                          ? 'Review request'
                          : n.kind === 'study_applicant'
                            ? 'Review applicant'
                            : n.kind === 'study_decision'
                              ? 'View study'
                              : 'Open'}
                        <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                      </button>
                    )}
                  </div>
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </Dialog>
    <AcceptContactDialog request={accepting} onClose={() => setAccepting(null)} />
    </>
  );
};

export default NotificationCenter;
