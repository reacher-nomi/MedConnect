import React, { useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  CalendarClock, ClipboardCheck, FlaskConical, MapPin, Plus, Search, Users,
} from 'lucide-react';
import { AttentionStrip, ATTENTION_ICONS, type AttentionItem } from './AttentionStrip';
import { BentoGrid, BentoCard } from '../ui/Bento';
import { Button } from '../ui/Button';
import { Badge } from '../ui/Card';
import { CardSkeleton, EmptyState, ErrorState } from '../ui/DataStates';
import { useToast } from '../ui/Toast';
import { useAuth } from '../../contexts/AuthContext';
import { useProfile } from '../../features/profile/queries';
import { useResearcherOverview } from '../../features/studies/researcherApi';
import { ApplicantQueue } from '../../features/studies/ApplicantQueue';
import { ScheduleAppointmentDialog } from '../../features/studies/ScheduleAppointmentDialog';
import { CreateStudyDialog } from '../../features/studies/CreateStudyDialog';
import { formatDateTime, pluralise, relativeDay } from '../../lib/dates';

/**
 * Researcher dashboard.
 *
 * Built around the three questions a researcher opens the app with — who is
 * waiting on my decision, how is recruitment tracking, and what is happening
 * this week — rather than the previous row of counters (Profile / Participants
 * / Find Patients / Recruitment), three of which were links dressed as stats.
 *
 * Reviewing applicants used to be a toast reading "3 applicants for this
 * study". It is now the primary card.
 */
const ResearcherDashboard: React.FC = () => {
  const navigate = useNavigate();
  const toast = useToast();
  const { user } = useAuth();
  const { data: profile } = useProfile();
  const { data, isPending, isError, refetch } = useResearcherOverview();

  const [schedulingStudyId, setSchedulingStudyId] = useState<string | null>(null);
  const [showCreate, setShowCreate] = useState(false);

  const studies = data?.studies ?? [];
  const applicants = data?.applicants ?? [];
  const appointments = data?.appointments ?? [];
  const totals = data?.totals;

  /**
   * Studies that need intervention, not just studies that exist.
   *
   * "Recruiting but nobody enrolled" and "recruiting but full" are both states
   * a researcher must act on and neither is visible from a progress bar alone.
   */
  const stalled = useMemo(
    () => studies.filter((s) => s.status === 'recruiting' && s.enrolled === 0 && s.pending === 0),
    [studies],
  );
  const full = useMemo(
    () => studies.filter((s) => s.status === 'recruiting' && s.target > 0 && s.enrolled >= s.target),
    [studies],
  );

  const attention: AttentionItem[] = useMemo(() => {
    const items: AttentionItem[] = [];

    if (applicants.length > 0) {
      items.push({
        id: 'applicants',
        icon: ClipboardCheck,
        title: `${pluralise(applicants.length, 'person')} waiting on your decision`,
        detail: applicants[0].studyTitle,
        to: '/dashboard#applicants',
        cta: 'Review now',
        tone: 'warning',
      });
    }

    if (appointments[0]) {
      const rel = relativeDay(appointments[0].when);
      items.push({
        id: 'appointment',
        icon: ATTENTION_ICONS.appointment,
        title: rel ? `Study visit ${rel.toLowerCase()}` : 'Next study visit',
        detail: `${appointments[0].patientName} · ${formatDateTime(appointments[0].when)}`,
        to: '/dashboard#visits',
        cta: 'View schedule',
        tone: 'accent',
      });
    }

    if (full.length > 0 && items.length < 3) {
      items.push({
        id: 'full',
        icon: Users,
        title: `${pluralise(full.length, 'study', 'studies')} reached the enrolment target`,
        detail: 'Close recruitment so patients stop applying.',
        to: '/dashboard#studies',
        cta: 'Review studies',
        tone: 'info',
      });
    }

    if (stalled.length > 0 && items.length < 3) {
      items.push({
        id: 'stalled',
        icon: Search,
        title: `${pluralise(stalled.length, 'study', 'studies')} with no applicants yet`,
        detail: 'Search for patients who match the eligibility criteria.',
        to: '/search/patients',
        cta: 'Find patients',
        tone: 'info',
      });
    }

    return items.slice(0, 3);
  }, [applicants, appointments, full, stalled]);

  if (isPending) {
    return (
      <div className="mx-auto max-w-7xl space-y-4 px-4 py-8 sm:px-6">
        <CardSkeleton rows={2} />
        <CardSkeleton rows={4} />
      </div>
    );
  }

  if (isError || !data) {
    return (
      <div className="mx-auto max-w-7xl px-4 py-16">
        <ErrorState
          description="We couldn't load your workspace right now."
          onRetry={() => refetch()}
        />
      </div>
    );
  }

  const firstName = (profile as any)?.first_name ?? user?.firstName;

  return (
    <div className="mx-auto max-w-7xl px-4 py-8 sm:px-6 lg:px-8">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="text-display font-medium text-fg-default">
            {firstName ? `Hello, ${firstName}` : 'Your research'}
          </h1>
          <p className="mt-1 text-body text-fg-muted">
            {totals
              ? `${pluralise(totals.recruiting, 'study', 'studies')} recruiting · ${pluralise(totals.enrolled, 'participant')} enrolled`
              : 'Manage your studies and participants'}
          </p>
        </div>
        <Button variant="primary" onClick={() => setShowCreate(true)}>
          <Plus className="h-4 w-4" aria-hidden="true" />
          New study
        </Button>
      </div>

      <section aria-label="Needs your attention" className="mt-5">
        <AttentionStrip items={attention} />
      </section>

      <BentoGrid className="mt-6">
        {/* Widest and first — this is the researcher's core job. */}
        <BentoCard
          span={4}
          id="applicants"
          title="Applicants awaiting a decision"
          description={applicants.length > 0
            ? 'Oldest first — people who applied longest ago are at the top'
            : undefined}
          icon={ClipboardCheck}
        >
          <ApplicantQueue applicants={applicants} />
        </BentoCard>

        <BentoCard
          span={2}
          id="studies"
          title="Recruitment"
          description="Progress toward each enrolment target"
          icon={FlaskConical}
        >
          {studies.length === 0 ? (
            <EmptyState
              compact
              icon={FlaskConical}
              title="No studies yet"
              description="Create one to start recruiting participants."
              action={
                <Button size="sm" variant="secondary" onClick={() => setShowCreate(true)}>
                  Create a study
                </Button>
              }
            />
          ) : (
            <ul className="space-y-4">
              {studies.slice(0, 5).map((s) => {
                const atTarget = s.target > 0 && s.enrolled >= s.target;
                return (
                  <li key={s.id}>
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0">
                        <p className="truncate text-body font-medium text-fg-default">{s.title}</p>
                        <p className="mt-0.5 flex items-center gap-2 text-caption text-fg-subtle">
                          <span>{s.phase}</span>
                          {s.location && (
                            <>
                              <span aria-hidden="true">·</span>
                              <span className="flex items-center gap-1">
                                <MapPin className="h-3 w-3" aria-hidden="true" />
                                {s.location}
                              </span>
                            </>
                          )}
                        </p>
                      </div>
                      <div className="flex shrink-0 items-center gap-2">
                        {s.pending > 0 && <Badge tone="warning">{s.pending} new</Badge>}
                        <Badge tone={s.status === 'recruiting' ? 'success' : 'neutral'}>
                          {s.status.replace(/_/g, ' ')}
                        </Badge>
                      </div>
                    </div>

                    <div className="mt-2 flex items-center gap-3">
                      <div
                        role="progressbar"
                        aria-valuenow={s.progress}
                        aria-valuemin={0}
                        aria-valuemax={100}
                        aria-label={`${s.title} enrolment`}
                        className="h-1.5 flex-1 overflow-hidden rounded-full bg-surface-3"
                      >
                        <div
                          className={`h-full rounded-full transition-all duration-calm ease-calm ${
                            atTarget ? 'bg-success-solid' : 'bg-accent-600'
                          }`}
                          style={{ width: `${Math.min(s.progress, 100)}%` }}
                        />
                      </div>
                      <span className="tabular shrink-0 text-caption text-fg-subtle">
                        {s.enrolled}/{s.target || '—'}
                      </span>
                    </div>

                    <div className="mt-2 flex gap-2">
                      <Button size="sm" variant="ghost" onClick={() => setSchedulingStudyId(s.id)}>
                        <CalendarClock className="h-4 w-4" aria-hidden="true" />
                        Schedule visit
                      </Button>
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
        </BentoCard>

        <BentoCard span={2} id="visits" title="Upcoming study visits" icon={CalendarClock}>
          {appointments.length === 0 ? (
            <EmptyState
              compact
              icon={CalendarClock}
              title="No visits scheduled"
              description="Schedule one from a study once someone is enrolled."
            />
          ) : (
            <ul className="divide-y divide-line">
              {appointments.map((a) => {
                const rel = relativeDay(a.when);
                return (
                  <li key={a.id} className="flex items-start justify-between gap-3 py-3">
                    <div className="min-w-0">
                      <p className="text-body font-medium text-fg-default">{a.patientName}</p>
                      <p className="mt-0.5 text-footnote text-fg-muted">
                        {formatDateTime(a.when)}
                      </p>
                      {a.studyTitle && (
                        <p className="truncate text-caption text-fg-subtle">{a.studyTitle}</p>
                      )}
                    </div>
                    {rel && (
                      <Badge tone={rel === 'Today' || rel === 'Tomorrow' ? 'warning' : 'neutral'}>
                        {rel}
                      </Badge>
                    )}
                  </li>
                );
              })}
            </ul>
          )}
        </BentoCard>
      </BentoGrid>

      <ScheduleAppointmentDialog
        studyId={schedulingStudyId}
        onClose={() => setSchedulingStudyId(null)}
      />

      <CreateStudyDialog
        open={showCreate}
        onOpenChange={setShowCreate}
        onCreated={() => {
          refetch();
          toast.success('Study created', 'It is now visible to patients as recruiting.');
        }}
      />
    </div>
  );
};

export default ResearcherDashboard;
