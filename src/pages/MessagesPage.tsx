import React, { useEffect, useRef, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { ArrowLeft, Lock, MessageCircle, Send, ShieldCheck, XCircle } from 'lucide-react';
import clsx from 'clsx';
import { Button } from '../components/ui/Button';
import { Badge } from '../components/ui/Card';
import { CardSkeleton, EmptyState, ErrorState } from '../components/ui/DataStates';
import { useToast } from '../components/ui/Toast';
import { ConfirmDialog } from '../components/ui/Dialog';
import { ShareDetailsPicker } from '../components/messaging/ShareDetailsPicker';
import {
  useCloseConversation,
  useConversations,
  useSendMessage,
  useThread,
  useUpdateSharing,
} from '../features/messaging/queries';
import type { Conversation, PatientCard } from '../features/messaging/api';
import { relativeDay } from '../lib/dates';

/**
 * Private patient–researcher chat.
 *
 * A conversation exists only after the patient accepted a contact request.
 * Layout: list on the left, the open thread on the right. On small screens
 * only one of the two shows, chosen by whether a conversation id is in the URL.
 */

const MAX_LENGTH = 2000;

function timeLabel(iso: string) {
  const d = new Date(iso);
  const day = relativeDay(iso);
  const time = d.toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' });
  return day ? `${day}, ${time}` : `${d.toLocaleDateString()} ${time}`;
}

function partnerSubtitle(c: Conversation) {
  if (c.with.role === 'researcher') {
    return [c.with.title, c.with.institution].filter(Boolean).join(' · ');
  }
  const p = c.with.patient;
  return [p.ageRange && `${p.ageRange} years`, p.gender, p.condition].filter(Boolean).join(' · ');
}

// ---------------------------------------------------------------- list

function ConversationList({ activeId }: { activeId: number | null }) {
  const { data, isPending, isError, refetch } = useConversations();

  if (isPending) return <CardSkeleton rows={3} />;
  if (isError) return <ErrorState onRetry={() => refetch()} />;
  if (!data.length) {
    return (
      <EmptyState
        icon={MessageCircle}
        title="No conversations yet"
        description="A chat opens when a patient accepts a researcher's contact request."
        compact
      />
    );
  }

  return (
    <ul className="divide-y divide-line" aria-label="Conversations">
      {data.map((c) => (
        <li key={c.id}>
          <Link
            to={`/messages/${c.id}`}
            aria-current={c.id === activeId ? 'page' : undefined}
            className={clsx(
              'flex items-start gap-3 px-4 py-3 transition-colors',
              c.id === activeId ? 'bg-accent-50' : 'hover:bg-surface-3',
            )}
          >
            <span className="min-w-0 flex-1">
              <span className="flex items-center justify-between gap-2">
                <span className="truncate text-body font-medium text-fg-default">{c.with.name}</span>
                {c.unread > 0 && (
                  <span className="rounded-full bg-accent-600 px-2 text-caption font-medium text-fg-on-accent">
                    {c.unread}
                    <span className="sr-only"> unread</span>
                  </span>
                )}
              </span>
              <span className="block truncate text-footnote text-fg-muted">
                {c.lastMessage
                  ? `${c.lastMessage.mine ? 'You: ' : ''}${c.lastMessage.body}`
                  : 'No messages yet'}
              </span>
              {c.closed && <span className="text-caption text-fg-subtle">Closed</span>}
            </span>
          </Link>
        </li>
      ))}
    </ul>
  );
}

// ---------------------------------------------------------- side panels

/** What the researcher may see: always the summary, plus what the patient ticked. */
function SharedWithYou({ patient }: { patient: PatientCard }) {
  const s = patient.shared;
  const rows: [string, React.ReactNode][] = [
    ['Age', s.age != null ? `${s.age} years` : `${patient.ageRange ?? '?'} years (range)`],
    ['Gender', patient.gender],
    ['Condition', patient.condition],
  ];
  if (s.medicalConditions !== undefined) rows.push(['Other conditions', s.medicalConditions || '—']);
  if (s.allergies !== undefined) rows.push(['Allergies', s.allergies || '—']);
  if (s.familyHistory !== undefined) rows.push(['Family history', s.familyHistory || '—']);
  if (s.bloodType !== undefined)
    rows.push([
      'Blood type, height, weight',
      [s.bloodType || '—', s.heightCm ? `${s.heightCm} cm` : null, s.weightKg ? `${s.weightKg} kg` : null]
        .filter(Boolean)
        .join(' · '),
    ]);
  if (s.email) rows.push(['Email', <a className="text-accent-700 hover:underline" href={`mailto:${s.email}`}>{s.email}</a>]);
  if (s.phone) rows.push(['Phone', s.phone]);

  return (
    <section aria-labelledby="shared-heading" className="rounded-card border border-line bg-surface-1 p-4">
      <h2 id="shared-heading" className="flex items-center gap-2 text-body font-medium text-fg-default">
        <ShieldCheck className="h-4 w-4 text-accent-600" aria-hidden="true" />
        Shared with you
      </h2>
      <dl className="mt-3 space-y-2">
        {rows.map(([label, value]) => (
          <div key={label}>
            <dt className="text-caption text-fg-subtle">{label}</dt>
            <dd className="text-footnote text-fg-default">{value || '—'}</dd>
          </div>
        ))}
      </dl>
      <p className="mt-3 text-caption text-fg-subtle">
        The patient chose these details and can change them at any time.
      </p>
    </section>
  );
}

/** The patient's own control over what this researcher sees. */
function WhatYouShare({ conversation }: { conversation: Conversation }) {
  const [draft, setDraft] = useState<string[]>(conversation.sharedFields ?? []);
  const update = useUpdateSharing();
  const toast = useToast();
  const saved = conversation.sharedFields ?? [];
  const dirty = draft.slice().sort().join() !== saved.slice().sort().join();

  useEffect(() => setDraft(conversation.sharedFields ?? []), [conversation.sharedFields]);

  const save = async () => {
    try {
      await update.mutateAsync({ contactRequestId: conversation.contactRequestId, sharedFields: draft });
      toast.success('Sharing updated', 'The researcher sees the change straight away.');
    } catch (err) {
      toast.error('Could not save', err instanceof Error ? err.message : undefined);
    }
  };

  return (
    <section aria-labelledby="share-heading" className="rounded-card border border-line bg-surface-1 p-4">
      <h2 id="share-heading" className="flex items-center gap-2 text-body font-medium text-fg-default">
        <Lock className="h-4 w-4 text-accent-600" aria-hidden="true" />
        What you share
      </h2>
      <div className="mt-3">
        <ShareDetailsPicker value={draft} onChange={setDraft} disabled={update.isPending} />
      </div>
      {dirty && (
        <Button size="sm" variant="primary" className="mt-3" loading={update.isPending} onClick={save}>
          Save sharing
        </Button>
      )}
    </section>
  );
}

// -------------------------------------------------------------- thread

function Thread({ conversationId }: { conversationId: number }) {
  const { data, isPending, isError, refetch } = useThread(conversationId);
  const send = useSendMessage(conversationId);
  const close = useCloseConversation(conversationId);
  const toast = useToast();
  const [draft, setDraft] = useState('');
  const [confirmClose, setConfirmClose] = useState(false);
  const bottomRef = useRef<HTMLDivElement>(null);
  const count = data?.messages.length ?? 0;

  // Keep the newest message in view when one arrives.
  useEffect(() => {
    bottomRef.current?.scrollIntoView({ block: 'end' });
  }, [count]);

  if (isPending) return <CardSkeleton rows={4} />;
  if (isError) {
    return (
      <ErrorState
        title="Could not open this conversation"
        description="It may have been removed, or you are not part of it."
        onRetry={() => refetch()}
      />
    );
  }

  const { conversation, messages } = data;
  const isPatient = conversation.with.role === 'researcher';

  const submit = async (e?: React.FormEvent) => {
    e?.preventDefault();
    const body = draft.trim();
    if (!body) return;
    try {
      await send.mutateAsync(body);
      setDraft('');
    } catch (err) {
      toast.error('Message not sent', err instanceof Error ? err.message : undefined);
    }
  };

  return (
    <div className="grid gap-4 lg:grid-cols-[1fr_18rem]">
      <section className="flex min-h-[28rem] flex-col rounded-card border border-line bg-surface-1">
        <header className="flex items-start justify-between gap-3 border-b border-line px-4 py-3">
          <div className="min-w-0">
            <h2 className="truncate text-lead font-medium text-fg-default">{conversation.with.name}</h2>
            <p className="truncate text-footnote text-fg-muted">{partnerSubtitle(conversation)}</p>
          </div>
          {conversation.closed ? (
            <Badge tone="neutral">Closed</Badge>
          ) : (
            <Button size="sm" variant="secondary" onClick={() => setConfirmClose(true)}>
              <XCircle className="h-4 w-4" aria-hidden="true" />
              Close chat
            </Button>
          )}
        </header>

        <ol className="flex-1 space-y-3 overflow-y-auto px-4 py-4" aria-live="polite" aria-label="Messages">
          {messages.length === 0 && (
            <li className="py-8 text-center text-footnote text-fg-subtle">
              No messages yet. Say hello.
            </li>
          )}
          {messages.map((m) => (
            <li key={m.id} className={clsx('flex', m.mine ? 'justify-end' : 'justify-start')}>
              <div
                className={clsx(
                  'max-w-[80%] rounded-card px-3 py-2',
                  m.mine ? 'bg-accent-600 text-fg-on-accent' : 'bg-surface-3 text-fg-default',
                )}
              >
                <p className="whitespace-pre-wrap break-words text-body">{m.body}</p>
                <p className={clsx('mt-1 text-caption', m.mine ? 'text-fg-on-accent/80' : 'text-fg-subtle')}>
                  {timeLabel(m.createdAt)}
                  {m.mine && m.readAt && ' · Seen'}
                </p>
              </div>
            </li>
          ))}
          <div ref={bottomRef} />
        </ol>

        {conversation.closed ? (
          <p className="border-t border-line px-4 py-3 text-footnote text-fg-muted">
            This conversation was closed. You can still read it.
          </p>
        ) : (
          <form onSubmit={submit} className="flex items-end gap-2 border-t border-line p-3">
            <label htmlFor="chat-input" className="sr-only">
              Message
            </label>
            <textarea
              id="chat-input"
              value={draft}
              onChange={(e) => setDraft(e.target.value.slice(0, MAX_LENGTH))}
              onKeyDown={(e) => {
                // Enter sends, Shift+Enter makes a new line.
                if (e.key === 'Enter' && !e.shiftKey) {
                  e.preventDefault();
                  submit();
                }
              }}
              rows={2}
              placeholder="Write a message…"
              className="min-h-[2.75rem] flex-1 resize-none rounded-control border border-line-strong bg-surface-1 px-3 py-2 text-body text-fg-default focus:border-accent-600 focus:outline-none focus:ring-1 focus:ring-accent-600"
            />
            <Button type="submit" variant="primary" loading={send.isPending} disabled={!draft.trim()}>
              <Send className="h-4 w-4" aria-hidden="true" />
              <span className="sr-only sm:not-sr-only">Send</span>
            </Button>
          </form>
        )}
      </section>

      <aside className="space-y-4">
        {isPatient ? (
          <WhatYouShare conversation={conversation} />
        ) : (
          conversation.with.role === 'patient' && <SharedWithYou patient={conversation.with.patient} />
        )}
        <p className="px-1 text-caption text-fg-subtle">
          Messages stay inside MedConnect. Don't send documents or passwords here.
        </p>
      </aside>

      <ConfirmDialog
        open={confirmClose}
        onOpenChange={setConfirmClose}
        title="Close this chat?"
        message="Neither of you can send new messages afterwards. The history stays readable."
        confirmLabel="Close chat"
        pending={close.isPending}
        onConfirm={async () => {
          try {
            await close.mutateAsync();
          } catch (err) {
            toast.error('Could not close', err instanceof Error ? err.message : undefined);
          } finally {
            setConfirmClose(false);
          }
        }}
      />
    </div>
  );
}

// ---------------------------------------------------------------- page

const MessagesPage: React.FC = () => {
  const { conversationId } = useParams<{ conversationId?: string }>();
  const navigate = useNavigate();
  const activeId = conversationId && /^\d+$/.test(conversationId) ? Number(conversationId) : null;

  return (
    <div className="mx-auto max-w-6xl px-4 py-8 sm:px-6">
      <h1 className="text-display font-medium text-fg-default">Messages</h1>
      <p className="mt-1 text-body text-fg-muted">
        Private conversations between patients and researchers.
      </p>

      <div className="mt-6 grid gap-4 md:grid-cols-[18rem_1fr]">
        <div
          className={clsx(
            'overflow-hidden rounded-card border border-line bg-surface-1',
            activeId != null && 'hidden md:block',
          )}
        >
          <ConversationList activeId={activeId} />
        </div>

        <div className={clsx(activeId == null && 'hidden md:block')}>
          {activeId != null ? (
            <>
              <button
                onClick={() => navigate('/messages')}
                className="mb-3 inline-flex items-center gap-1 text-footnote font-medium text-accent-700 hover:underline md:hidden"
              >
                <ArrowLeft className="h-4 w-4" aria-hidden="true" /> All conversations
              </button>
              <Thread key={activeId} conversationId={activeId} />
            </>
          ) : (
            <EmptyState
              icon={MessageCircle}
              title="Pick a conversation"
              description="Choose someone on the left to read and reply."
            />
          )}
        </div>
      </div>
    </div>
  );
};

export default MessagesPage;
