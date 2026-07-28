import React, { useState } from 'react';
import {
  Building2, CalendarDays, CheckCircle2, ClipboardList, Coins, Mail, MapPin, Phone, Users,
} from 'lucide-react';
import { Dialog } from '../../components/ui/Dialog';
import { Button } from '../../components/ui/Button';
import { Badge } from '../../components/ui/Card';
import { useToast } from '../../components/ui/Toast';
import { formatDate, pluralise } from '../../lib/dates';
import { useApplyToStudy } from './queries';
import type { StudySummary } from './api';

/**
 * Study detail.
 *
 * Rewritten on the Dialog primitive (Escape, focus trap, backdrop close), and
 * restructured around the question a patient is actually asking: *can I join,
 * and what would it involve?*
 *
 * The previous version led with sponsor and endpoint — information a
 * researcher wants. Eligibility and commitment now come first; the scientific
 * detail sits below for those who want it.
 */

interface Props {
  study: StudySummary | null;
  onClose: () => void;
  isPatient: boolean;
}

function Fact({
  icon: Icon, label, value,
}: { icon: React.ElementType; label: string; value?: string | null }) {
  return (
    <div className="flex items-start gap-2.5">
      <Icon className="mt-0.5 h-4 w-4 shrink-0 text-fg-subtle" aria-hidden="true" />
      <div className="min-w-0">
        <p className="text-caption font-medium uppercase tracking-wide text-fg-subtle">{label}</p>
        <p className="mt-0.5 text-body text-fg-default">
          {value || <span className="italic text-fg-subtle">Not specified</span>}
        </p>
      </div>
    </div>
  );
}

export function StudyDetailDialog({ study, onClose, isPatient }: Props) {
  const toast = useToast();
  const apply = useApplyToStudy();
  const [error, setError] = useState('');

  if (!study) return null;

  const criteria = Array.isArray(study.eligibilityCriteria)
    ? (study.eligibilityCriteria as string[])
    : String(study.eligibilityCriteria || '')
        .split(/\r?\n|;/)
        .map((c) => c.trim())
        .filter(Boolean);

  const applied = !!study.participationStatus;
  const recruiting = study.status === 'recruiting';
  const canApply = isPatient && recruiting && !applied;

  const handleApply = async () => {
    setError('');
    try {
      await apply.mutateAsync(study.id);
      toast.success('Application sent', 'The research team will review it and be in touch.');
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not send your application.');
    }
  };

  return (
    <Dialog
      open={study !== null}
      onOpenChange={(o) => !o && onClose()}
      title={study.title}
      size="lg"
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>Close</Button>
          {isPatient && (
            applied ? (
              <Button variant="secondary" disabled>
                <CheckCircle2 className="h-4 w-4" aria-hidden="true" />
                Already applied
              </Button>
            ) : (
              <Button
                variant="primary"
                onClick={handleApply}
                loading={apply.isPending}
                disabled={!canApply}
                title={!recruiting ? 'This study is not recruiting' : undefined}
              >
                Apply to join
              </Button>
            )
          )}
        </>
      }
    >
      <div className="space-y-6">
        <div className="flex flex-wrap items-center gap-2">
          <Badge tone={recruiting ? 'success' : 'neutral'}>
            {recruiting ? 'Recruiting' : study.status?.replace(/_/g, ' ')}
          </Badge>
          <Badge tone="neutral">{study.phase}</Badge>
          {applied && <Badge tone="accent">You applied · {study.participationStatus}</Badge>}
          {recruiting && study.spotsRemaining > 0 && (
            <span className="text-caption text-fg-subtle">
              {pluralise(study.spotsRemaining, 'place')} left
            </span>
          )}
        </div>

        <p className="text-body leading-relaxed text-fg-muted">{study.description}</p>

        {/* Eligibility first — it's the only section that decides whether the
            rest is even relevant to this person. */}
        <section>
          <h3 className="flex items-center gap-2 text-body font-medium text-fg-default">
            <ClipboardList className="h-4 w-4 text-fg-subtle" aria-hidden="true" />
            Who can take part
          </h3>
          {criteria.length > 0 ? (
            <ul className="mt-3 space-y-2">
              {criteria.map((c, i) => (
                <li key={i} className="flex items-start gap-2.5 text-body text-fg-muted">
                  <CheckCircle2 className="mt-1 h-3.5 w-3.5 shrink-0 text-success-solid" aria-hidden="true" />
                  <span>{c}</span>
                </li>
              ))}
            </ul>
          ) : (
            <p className="mt-2 text-body italic text-fg-subtle">
              The team hasn&apos;t published eligibility criteria yet. Contact them to ask.
            </p>
          )}
          <p className="mt-3 rounded-control bg-info-tint px-3 py-2 text-footnote text-info-solid">
            Meeting these doesn&apos;t guarantee a place — the research team will confirm whether
            the study suits you before you enrol.
          </p>
        </section>

        <section className="grid gap-5 border-t border-line pt-5 sm:grid-cols-2">
          <Fact icon={MapPin} label="Location" value={study.location} />
          <Fact icon={Building2} label="Sponsor" value={study.sponsor} />
          <Fact icon={CalendarDays} label="Starts" value={formatDate(study.startDate)} />
          <Fact
            icon={CalendarDays} label="Expected to finish"
            value={formatDate(study.estimatedCompletionDate)}
          />
          <Fact
            icon={Users} label="Participants"
            value={`${study.currentEnrollment ?? 0} of ${study.estimatedEnrollment ?? '—'} enrolled`}
          />
          <Fact icon={Coins} label="Compensation" value={study.compensation} />
        </section>

        {study.primaryEndpoint && (
          <section className="border-t border-line pt-5">
            <h3 className="text-body font-medium text-fg-default">What the study measures</h3>
            <p className="mt-2 text-body text-fg-muted">{study.primaryEndpoint}</p>
          </section>
        )}

        {study.contactInfo?.name && (
          <section className="border-t border-line pt-5">
            <h3 className="text-body font-medium text-fg-default">Questions?</h3>
            <p className="mt-1 text-footnote text-fg-muted">
              You can contact the research team before deciding.
            </p>
            <div className="mt-3 space-y-2">
              <p className="text-body text-fg-default">{study.contactInfo.name}</p>
              {study.contactInfo.email && (
                <a
                  href={`mailto:${study.contactInfo.email}`}
                  className="flex items-center gap-2 text-body text-accent-700 hover:underline"
                >
                  <Mail className="h-4 w-4" aria-hidden="true" />
                  {study.contactInfo.email}
                </a>
              )}
              {study.contactInfo.phone && (
                <a
                  href={`tel:${study.contactInfo.phone}`}
                  className="flex items-center gap-2 text-body text-accent-700 hover:underline"
                >
                  <Phone className="h-4 w-4" aria-hidden="true" />
                  {study.contactInfo.phone}
                </a>
              )}
            </div>
          </section>
        )}

        {error && (
          <p role="alert" className="rounded-control bg-danger-tint px-3 py-2 text-sm text-danger-solid">
            {error}
          </p>
        )}
      </div>
    </Dialog>
  );
}
