import React, { useState } from 'react';
import { Dialog } from '../../components/ui/Dialog';
import { Button } from '../../components/ui/Button';
import { PHASES } from './api';
import { useCreateStudy } from './queries';

/**
 * Create a study.
 *
 * Extracted from a 200-line inline block in ResearcherDashboard. Grouped by
 * what the researcher is answering rather than by database column order:
 * what the study is, who can join, where and when, and who to contact.
 */

interface Props {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onCreated?: () => void;
}

const EMPTY = {
  title: '', description: '', phase: 'Phase I', sponsor: '', location: '',
  eligibilityCriteria: '', primaryEndpoint: '', estimatedEnrollment: '',
  startDate: '', estimatedCompletionDate: '',
  contactName: '', contactEmail: '', contactPhone: '', compensation: '',
};

const input =
  'mt-1 h-10 w-full rounded-control border border-line-strong bg-surface-1 px-3 text-body';
const area =
  'mt-1 w-full rounded-control border border-line-strong bg-surface-1 px-3 py-2 text-body';

export function CreateStudyDialog({ open, onOpenChange, onCreated }: Props) {
  const createStudy = useCreateStudy();
  const [form, setForm] = useState(EMPTY);
  const [error, setError] = useState('');

  const set = (k: keyof typeof EMPTY) => (
    e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>,
  ) => setForm({ ...form, [k]: e.target.value });

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');

    const enrolment = Number.parseInt(form.estimatedEnrollment, 10);
    if (!Number.isFinite(enrolment) || enrolment <= 0) {
      setError('Target enrolment must be a positive number.');
      return;
    }
    if (form.startDate && form.estimatedCompletionDate
        && new Date(form.estimatedCompletionDate) < new Date(form.startDate)) {
      setError('The completion date is before the start date.');
      return;
    }

    try {
      await createStudy.mutateAsync({ ...form, estimatedEnrollment: enrolment });
      setForm(EMPTY);
      onOpenChange(false);
      onCreated?.();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not create the study.');
    }
  };

  return (
    <Dialog
      open={open}
      onOpenChange={onOpenChange}
      title="Create a study"
      description="It becomes visible to patients as recruiting straight away."
      size="lg"
      footer={
        <>
          <Button variant="secondary" onClick={() => onOpenChange(false)}>Cancel</Button>
          <Button variant="primary" form="create-study" type="submit" loading={createStudy.isPending}>
            Create study
          </Button>
        </>
      }
    >
      <form id="create-study" onSubmit={handleSubmit} className="space-y-6">
        <section className="space-y-4">
          <h3 className="text-body font-medium text-fg-default">What the study is</h3>
          <div>
            <label htmlFor="s-title" className="block text-sm font-medium text-fg-muted">Title</label>
            <input id="s-title" required value={form.title} onChange={set('title')}
              placeholder="Adding drug X to standard care in follicular lymphoma"
              className={input} />
          </div>
          <div>
            <label htmlFor="s-desc" className="block text-sm font-medium text-fg-muted">
              Plain-language description
            </label>
            <textarea id="s-desc" required rows={3} value={form.description}
              onChange={set('description')} className={area}
              placeholder="Patients read this first — describe the aim without jargon." />
            <p className="mt-1 text-caption text-fg-subtle">
              Written for patients, not for a protocol reviewer.
            </p>
          </div>
          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <label htmlFor="s-phase" className="block text-sm font-medium text-fg-muted">Phase</label>
              <select id="s-phase" value={form.phase} onChange={set('phase')} className={input}>
                {PHASES.map((p) => <option key={p}>{p}</option>)}
              </select>
            </div>
            <div>
              <label htmlFor="s-sponsor" className="block text-sm font-medium text-fg-muted">Sponsor</label>
              <input id="s-sponsor" required value={form.sponsor} onChange={set('sponsor')}
                className={input} />
            </div>
          </div>
        </section>

        <section className="space-y-4 border-t border-line pt-5">
          <h3 className="text-body font-medium text-fg-default">Who can join</h3>
          <div>
            <label htmlFor="s-elig" className="block text-sm font-medium text-fg-muted">
              Eligibility criteria
            </label>
            <textarea id="s-elig" required rows={4} value={form.eligibilityCriteria}
              onChange={set('eligibilityCriteria')} className={area}
              placeholder={'One per line:\nAged 18 or over\nConfirmed diagnosis in the last 24 months\nNo prior treatment with drug X'} />
            <p className="mt-1 text-caption text-fg-subtle">
              One per line — they render as a checklist on the patient-facing page.
            </p>
          </div>
          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <label htmlFor="s-target" className="block text-sm font-medium text-fg-muted">
                Target enrolment
              </label>
              <input id="s-target" type="number" min="1" required value={form.estimatedEnrollment}
                onChange={set('estimatedEnrollment')} className={input} />
            </div>
            <div>
              <label htmlFor="s-comp" className="block text-sm font-medium text-fg-muted">
                Compensation <span className="font-normal text-fg-subtle">(optional)</span>
              </label>
              <input id="s-comp" value={form.compensation} onChange={set('compensation')}
                placeholder="Travel costs reimbursed" className={input} />
            </div>
          </div>
        </section>

        <section className="space-y-4 border-t border-line pt-5">
          <h3 className="text-body font-medium text-fg-default">Where and when</h3>
          <div>
            <label htmlFor="s-loc" className="block text-sm font-medium text-fg-muted">Location</label>
            <input id="s-loc" required value={form.location} onChange={set('location')}
              placeholder="Klinikum Deggendorf" className={input} />
          </div>
          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <label htmlFor="s-start" className="block text-sm font-medium text-fg-muted">Start date</label>
              <input id="s-start" type="date" required value={form.startDate}
                onChange={set('startDate')} className={input} />
            </div>
            <div>
              <label htmlFor="s-end" className="block text-sm font-medium text-fg-muted">
                Expected completion
              </label>
              <input id="s-end" type="date" required value={form.estimatedCompletionDate}
                onChange={set('estimatedCompletionDate')} className={input} />
            </div>
          </div>
          <div>
            <label htmlFor="s-endpoint" className="block text-sm font-medium text-fg-muted">
              Primary endpoint
            </label>
            <input id="s-endpoint" required value={form.primaryEndpoint}
              onChange={set('primaryEndpoint')}
              placeholder="Progression-free survival at 24 months" className={input} />
          </div>
        </section>

        <section className="space-y-4 border-t border-line pt-5">
          <h3 className="text-body font-medium text-fg-default">Who patients contact</h3>
          <p className="-mt-2 text-caption text-fg-subtle">
            Shown on the study page so someone can ask a question before applying.
          </p>
          <div className="grid gap-4 sm:grid-cols-3">
            <div>
              <label htmlFor="s-cname" className="block text-sm font-medium text-fg-muted">Name</label>
              <input id="s-cname" required value={form.contactName} onChange={set('contactName')}
                className={input} />
            </div>
            <div>
              <label htmlFor="s-cemail" className="block text-sm font-medium text-fg-muted">Email</label>
              <input id="s-cemail" type="email" required value={form.contactEmail}
                onChange={set('contactEmail')} className={input} />
            </div>
            <div>
              <label htmlFor="s-cphone" className="block text-sm font-medium text-fg-muted">Phone</label>
              <input id="s-cphone" type="tel" required value={form.contactPhone}
                onChange={set('contactPhone')} className={input} />
            </div>
          </div>
        </section>

        {error && (
          <p role="alert" className="rounded-control bg-danger-tint px-3 py-2 text-sm text-danger-solid">
            {error}
          </p>
        )}
      </form>
    </Dialog>
  );
}
