import React, { useMemo, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import {
  CalendarClock, FileText, FlaskConical, MapPin, Plus, Search, Trash2, Upload, Users,
} from 'lucide-react';
import AppointmentModal from '../appointments/AppointmentModal';
import { AttentionStrip, ATTENTION_ICONS, type AttentionItem } from './AttentionStrip';
import { BentoGrid, BentoCard } from '../ui/Bento';
import { Button } from '../ui/Button';
import { Badge } from '../ui/Card';
import { ConfirmDialog } from '../ui/Dialog';
import { CardSkeleton, EmptyState, ErrorState } from '../ui/DataStates';
import { useToast } from '../ui/Toast';
import { useProfile } from '../../features/profile/queries';
import { useStudies, useMyStudies } from '../../features/studies/queries';
import {
  useMedicalRecords, useCreateMedicalRecord, useDeleteMedicalRecord,
} from '../../features/ehr/queries';
import {
  useAppointments, useCreateAppointment, useUpdateAppointment, useDeleteAppointment,
} from '../../features/appointments/queries';
import { useContactRequests, useRespondToContactRequest } from '../../features/notifications/queries';
import { AcceptContactDialog } from '../messaging/AcceptContactDialog';
import { formatDate, formatDateTime, isUpcoming, pluralise, relativeDay } from '../../lib/dates';
import type { Profile } from '../../types/data';

/**
 * Patient dashboard.
 *
 * Structured around the three questions a patient actually opens the app to
 * answer — is there anything I need to do, when is my next appointment, and
 * what's happening with my studies — rather than around a row of counters.
 *
 * The previous version led with four tiles that read `0 Uploaded`,
 * `0 Upcoming`, `29% Complete`. Those describe the database, not the person's
 * situation, and three of the four were zero for any new user.
 */
const PatientDashboard: React.FC = () => {
  const navigate = useNavigate();
  const toast = useToast();

  const { data: profile } = useProfile();
  const { data: allStudies = [], isPending: loadingStudies } = useStudies();
  const { data: myStudies = [] } = useMyStudies();
  const { data: records = [], isPending: loadingRecords, isError: recordsFailed, refetch: refetchRecords }
    = useMedicalRecords();
  const { data: appointments = [], isPending: loadingAppointments } = useAppointments();
  const { data: contactRequests = [] } = useContactRequests();

  const createRecord = useCreateMedicalRecord();
  const deleteRecord = useDeleteMedicalRecord();
  const createAppointment = useCreateAppointment();
  const updateAppointment = useUpdateAppointment();
  const deleteAppointment = useDeleteAppointment();
  const respond = useRespondToContactRequest();
  const [accepting, setAccepting] = useState<{
    id: string;
    researcherName?: string;
    message?: string;
  } | null>(null);

  const [pendingDelete, setPendingDelete] = useState<string | null>(null);
  const [showAppointmentModal, setShowAppointmentModal] = useState(false);
  const [appointmentMode, setAppointmentMode] = useState<'create' | 'edit'>('create');
  const [selectedAppointment, setSelectedAppointment] = useState<any>(null);

  /* ------------------------------------------------------------ derived */

  const upcoming = useMemo(
    () =>
      appointments
        .filter((a: any) => isUpcoming(a.appointment_date) && a.status !== 'cancelled')
        .sort((a: any, b: any) => +new Date(a.appointment_date) - +new Date(b.appointment_date)),
    [appointments],
  );
  const nextAppointment = upcoming[0];
  const pendingRequests = contactRequests.filter((r: any) => r.status === 'pending');

  /**
   * Profile gaps the user can actually act on.
   *
   * Every entry here MUST have a matching input on ProfilePage, and each links
   * to the tab that contains it. Previously this suggested "allergies" while
   * the profile form had no allergies field at all — an instruction the user
   * could not follow.
   */
  const missingProfileFields = useMemo(() => {
    const p = profile as Profile | undefined;
    if (!p) return [];
    const pp: any = p.patient_profile ?? {};
    return ([
      [!p.bio?.trim(), 'a short bio', 'personal'],
      [!pp.phone_number?.trim(), 'a phone number', 'personal'],
      [!p.emergency_contact?.name?.trim(), 'an emergency contact', 'emergency'],
      [!pp.blood_type?.trim(), 'your blood type', 'clinical'],
      [!pp.allergies?.trim(), 'your allergies', 'clinical'],
      [!pp.medical_conditions?.trim(), 'other medical conditions', 'clinical'],
    ] as Array<[boolean, string, string]>)
      .filter(([missing]) => missing)
      .map(([, label, tab]) => ({ label, tab }));
  }, [profile]);

  /**
   * At most three, ordered by urgency: time-bound first, then things other
   * people are waiting on, then self-service housekeeping.
   */
  const attention: AttentionItem[] = useMemo(() => {
    const items: AttentionItem[] = [];

    if (nextAppointment) {
      const rel = relativeDay(nextAppointment.appointment_date);
      items.push({
        id: 'appointment',
        icon: ATTENTION_ICONS.appointment,
        title: rel ? `Appointment ${rel.toLowerCase()}` : 'Next appointment',
        detail: [formatDateTime(nextAppointment.appointment_date), nextAppointment.doctor_name]
          .filter(Boolean).join(' · '),
        to: '/dashboard#appointments',
        cta: 'View details',
        tone: rel === 'Today' || rel === 'Tomorrow' ? 'warning' : 'accent',
      });
    }

    if (pendingRequests.length > 0) {
      items.push({
        id: 'requests',
        icon: ATTENTION_ICONS.contact,
        title: pluralise(pendingRequests.length, 'researcher wants', 'researchers want') + ' to contact you',
        detail: 'They can only see your profile once you accept.',
        to: '/dashboard#requests',
        cta: 'Review requests',
        tone: 'info',
      });
    }

    if (missingProfileFields.length > 0 && items.length < 3) {
      items.push({
        id: 'profile',
        icon: ATTENTION_ICONS.profile,
        // Actionable, unlike "29% complete" — it names what's missing and why.
        title: `Add ${missingProfileFields[0].label}`,
        detail: 'A fuller profile helps match you to suitable studies.',
        to: `/profile?tab=${missingProfileFields[0].tab}`,
        cta: 'Update profile',
        tone: 'accent',
      });
    }

    return items.slice(0, 3);
  }, [nextAppointment, pendingRequests.length, missingProfileFields]);

  const recommended = useMemo(() => {
    const condition = (profile as any)?.patient_profile?.cancer_type?.trim()?.toLowerCase();
    const appliedIds = new Set(myStudies.map((s: any) => String(s.id)));
    return allStudies
      .filter((s: any) => !appliedIds.has(String(s.id)))
      .map((s: any) => ({
        ...s,
        matches: condition
          ? `${s.title ?? ''} ${s.description ?? ''}`.toLowerCase().includes(condition)
          : false,
      }))
      // Condition matches first — a real reason, not a random score.
      .sort((a, b) => Number(b.matches) - Number(a.matches))
      .slice(0, 3);
  }, [allStudies, myStudies, profile]);

  /* ------------------------------------------------------------ handlers */

  const handleUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (!['image/jpeg', 'image/png', 'application/pdf'].includes(file.type)) {
      toast.error('Unsupported file type', 'Upload a JPG, PNG or PDF.');
      e.target.value = ''; return;
    }
    if (file.size > 10 * 1024 * 1024) {
      toast.error('File too large', 'Maximum size is 10 MB.');
      e.target.value = ''; return;
    }
    const form = new FormData();
    form.append('file', file);
    try {
      await createRecord.mutateAsync(form);
      toast.success('Document uploaded');
    } catch (err) {
      toast.error('Upload failed', err instanceof Error ? err.message : undefined);
    } finally {
      e.target.value = '';
    }
  };

  const confirmDelete = async () => {
    if (!pendingDelete) return;
    try {
      await deleteRecord.mutateAsync(pendingDelete);
      toast.success('Document deleted');
    } catch (err) {
      toast.error('Could not delete', err instanceof Error ? err.message : undefined);
    } finally {
      setPendingDelete(null);
    }
  };

  const handleRespond = async (id: string, response: 'accept' | 'decline') => {
    if (response === 'accept') {
      // Consent step: the dialog asks what to share, then opens the chat.
      const r = pendingRequests.find((x) => x.id === id);
      setAccepting({ id, researcherName: r?.researcherName, message: r?.message });
      return;
    }
    try {
      await respond.mutateAsync({ requestId: id, response });
      toast.success('Request declined');
    } catch (err) {
      toast.error('Could not respond', err instanceof Error ? err.message : undefined);
    }
  };

  const handleSaveAppointment = async (data: any) => {
    const payload = { ...data, appointment_date: new Date(data.appointment_date).toISOString() };
    if (appointmentMode === 'create') await createAppointment.mutateAsync(payload);
    else await updateAppointment.mutateAsync({ id: String(selectedAppointment.id), data: payload });
  };

  const openAppointment = (mode: 'create' | 'edit', appointment?: any) => {
    setAppointmentMode(mode);
    setSelectedAppointment(appointment ?? null);
    setShowAppointmentModal(true);
  };

  const firstName = (profile as any)?.first_name;

  /* --------------------------------------------------------------- view */

  return (
    <div className="mx-auto max-w-7xl px-4 py-8 sm:px-6 lg:px-8">
      {/* One line, not three. The greeting is context; the strip below is content. */}
      <h1 className="text-display font-medium text-fg-default">
        {firstName ? `Hello, ${firstName}` : 'Your health'}
      </h1>

      <section aria-label="Needs your attention" className="mt-5">
        <AttentionStrip items={attention} />
      </section>

      <BentoGrid className="mt-6">
        {/* Appointments — widest, because a date is the highest-value fact here. */}
        <BentoCard
          span={2}
          title="Appointments"
          icon={CalendarClock}
          action={
            <Button size="sm" variant="secondary" onClick={() => openAppointment('create')}>
              <Plus className="h-4 w-4" aria-hidden="true" />
              Add
            </Button>
          }
        >
          {loadingAppointments ? (
            <CardSkeleton rows={2} />
          ) : upcoming.length === 0 ? (
            <EmptyState
              compact
              icon={CalendarClock}
              title="No appointments scheduled"
              description="Add one to keep track of visits and treatments."
              action={
                <Button size="sm" variant="secondary" onClick={() => openAppointment('create')}>
                  Add appointment
                </Button>
              }
            />
          ) : (
            <ul className="divide-y divide-line">
              {upcoming.slice(0, 3).map((a: any) => {
                const rel = relativeDay(a.appointment_date);
                return (
                  <li key={a.id}>
                    <button
                      onClick={() => openAppointment('edit', a)}
                      className="flex w-full items-start justify-between gap-3 py-3 text-left transition-colors duration-DEFAULT hover:bg-surface-3/60"
                    >
                      <span className="min-w-0">
                        <span className="block text-body font-medium text-fg-default">
                          {a.doctor_name || 'Appointment'}
                        </span>
                        <span className="mt-0.5 block text-footnote text-fg-muted">
                          {formatDateTime(a.appointment_date)}
                        </span>
                        {a.address && (
                          <span className="mt-1 flex items-center gap-1 text-caption text-fg-subtle">
                            <MapPin className="h-3 w-3 shrink-0" aria-hidden="true" />
                            <span className="truncate">{a.address}</span>
                          </span>
                        )}
                      </span>
                      {rel && (
                        <Badge tone={rel === 'Today' || rel === 'Tomorrow' ? 'warning' : 'neutral'}>
                          {rel}
                        </Badge>
                      )}
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
        </BentoCard>

        {/* Studies you're in */}
        <BentoCard span={2} title="Your studies" icon={FlaskConical} href="/search" hrefLabel="Find more">
          {myStudies.length === 0 ? (
            <EmptyState
              compact
              icon={FlaskConical}
              title="You haven't joined a study yet"
              description="Browse studies recruiting for your condition."
              action={
                <Button size="sm" variant="secondary" onClick={() => navigate('/search')}>
                  Browse studies
                </Button>
              }
            />
          ) : (
            <ul className="divide-y divide-line">
              {myStudies.slice(0, 3).map((s: any) => (
                <li key={s.id} className="flex items-start justify-between gap-3 py-3">
                  <span className="min-w-0">
                    <span className="block truncate text-body font-medium text-fg-default">
                      {s.title}
                    </span>
                    <span className="mt-0.5 block text-footnote text-fg-muted">
                      {[s.phase, s.location].filter(Boolean).join(' · ') || 'Details pending'}
                    </span>
                  </span>
                  <Badge tone={s.status === 'enrolled' ? 'success' : 'neutral'}>
                    {s.participationStatus ?? s.status ?? 'Applied'}
                  </Badge>
                </li>
              ))}
            </ul>
          )}
        </BentoCard>

        {/* Contact requests — only rendered when there are any. A card that
            exists solely to say "none" is noise. */}
        {pendingRequests.length > 0 && (
          <BentoCard
            span={2}
            title="Contact requests"
            description="Researchers who would like to talk to you"
            icon={Users}
          >
            <ul className="divide-y divide-line">
              {pendingRequests.slice(0, 2).map((r: any) => (
                <li key={r.id} className="py-3">
                  <p className="text-body font-medium text-fg-default">
                    {r.researcherName ?? r.fromUserName ?? 'A researcher'}
                  </p>
                  {r.message && (
                    <p className="mt-1 line-clamp-2 text-footnote text-fg-muted">{r.message}</p>
                  )}
                  <div className="mt-2.5 flex gap-2">
                    <Button size="sm" variant="primary" onClick={() => handleRespond(r.id, 'accept')}>
                      Accept
                    </Button>
                    <Button size="sm" variant="secondary" onClick={() => handleRespond(r.id, 'decline')}>
                      Decline
                    </Button>
                  </div>
                </li>
              ))}
            </ul>
          </BentoCard>
        )}

        {/* Records */}
        <BentoCard
          span={2}
          title="Health records"
          description={records.length > 0 ? pluralise(records.length, 'document') : undefined}
          icon={FileText}
          action={
            <label className="cursor-pointer">
              <input
                type="file"
                accept="image/jpeg,image/png,application/pdf"
                onChange={handleUpload}
                className="sr-only"
              />
              <span className="inline-flex h-9 items-center gap-1.5 rounded-control border border-line-strong px-3 text-sm font-medium text-fg-muted transition-colors duration-DEFAULT hover:bg-surface-3">
                <Upload className="h-4 w-4" aria-hidden="true" />
                {createRecord.isPending ? 'Uploading…' : 'Upload'}
              </span>
            </label>
          }
        >
          {loadingRecords ? (
            <CardSkeleton rows={2} />
          ) : recordsFailed ? (
            <ErrorState
              compact
              description="Your records are safe — we just couldn't load them."
              onRetry={() => refetchRecords()}
            />
          ) : records.length === 0 ? (
            <EmptyState
              compact
              icon={FileText}
              title="No documents yet"
              description="Upload test results or letters to keep them in one place."
            />
          ) : (
            <ul className="divide-y divide-line">
              {records.slice(0, 4).map((r: any) => (
                <li key={r.id} className="flex items-center justify-between gap-3 py-2.5">
                  <span className="min-w-0">
                    <span className="block truncate text-body text-fg-default">{r.title}</span>
                    <span className="text-caption text-fg-subtle">
                      {formatDate(r.date ?? r.created_at) ?? 'Date not recorded'}
                    </span>
                  </span>
                  <button
                    onClick={() => setPendingDelete(r.id)}
                    aria-label={`Delete ${r.title}`}
                    className="shrink-0 rounded-control p-1.5 text-fg-subtle transition-colors duration-DEFAULT hover:bg-danger-tint hover:text-danger-solid"
                  >
                    <Trash2 className="h-4 w-4" aria-hidden="true" />
                  </button>
                </li>
              ))}
            </ul>
          )}
        </BentoCard>

        {/* Recommendations — with a reason, never a fabricated score. */}
        <BentoCard span={4} title="Studies you might be eligible for" icon={Search} href="/search">
          {loadingStudies ? (
            <div className="grid gap-3 sm:grid-cols-3">
              {[0, 1, 2].map((i) => <CardSkeleton key={i} rows={2} />)}
            </div>
          ) : recommended.length === 0 ? (
            <EmptyState
              compact
              icon={Search}
              title="No new studies right now"
              description="We'll show studies here as they open for recruitment."
            />
          ) : (
            <ul className="grid gap-3 sm:grid-cols-3">
              {recommended.map((s: any) => (
                <li key={s.id}>
                  <Link
                    to="/search"
                    className="flex h-full flex-col rounded-control border border-line p-4 transition-colors duration-DEFAULT hover:border-line-strong"
                  >
                    <span className="flex items-start justify-between gap-2">
                      <span className="line-clamp-2 text-body font-medium text-fg-default">
                        {s.title}
                      </span>
                    </span>
                    <span className="mt-1.5 text-footnote text-fg-muted">
                      {[s.phase, s.location].filter(Boolean).join(' · ')}
                    </span>
                    <span className="mt-auto pt-3">
                      <Badge tone={s.matches ? 'accent' : 'neutral'}>
                        {s.matches ? 'Matches your condition' : 'Recruiting'}
                      </Badge>
                    </span>
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </BentoCard>
      </BentoGrid>

      <AppointmentModal
        isOpen={showAppointmentModal}
        onClose={() => setShowAppointmentModal(false)}
        appointment={selectedAppointment}
        onSave={handleSaveAppointment}
        onDelete={async (id: number) => { await deleteAppointment.mutateAsync(String(id)); }}
        mode={appointmentMode}
      />

      <ConfirmDialog
        open={pendingDelete !== null}
        onOpenChange={(open) => !open && setPendingDelete(null)}
        title="Delete this document?"
        message="This permanently removes it from your health record. It can't be undone."
        confirmLabel="Delete"
        destructive
        pending={deleteRecord.isPending}
        onConfirm={confirmDelete}
      />

      <AcceptContactDialog request={accepting} onClose={() => setAccepting(null)} />
    </div>
  );
};

export default PatientDashboard;
