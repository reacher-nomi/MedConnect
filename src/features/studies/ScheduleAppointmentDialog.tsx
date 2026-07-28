import React, { useState } from 'react';
import { Dialog } from '../../components/ui/Dialog';
import { Button } from '../../components/ui/Button';
import { useToast } from '../../components/ui/Toast';
import { useStudyApplicants } from './queries';
import * as studiesApi from './api';

/**
 * Schedule a study appointment.
 *
 * Replaces two `prompt()` dialogs that asked the researcher to type a numeric
 * patient database ID and a raw ISO 8601 timestamp with a timezone suffix.
 * There was no patient picker, no date picker, no validation, and no way to
 * correct a typo — a wrong ID silently scheduled the wrong person.
 *
 * The picker lists actual enrolled applicants, so the ID never has to be known
 * or typed. `datetime-local` gives a native date picker on every platform,
 * including a proper wheel picker on mobile.
 */

interface Props {
  studyId: string | null;
  onClose: () => void;
}

export function ScheduleAppointmentDialog({ studyId, onClose }: Props) {
  const toast = useToast();
  const { data: applicants = [], isPending } = useStudyApplicants(studyId ?? undefined);

  const [patientId, setPatientId] = useState('');
  const [when, setWhen] = useState('');
  const [doctorName, setDoctorName] = useState('');
  const [address, setAddress] = useState('');
  const [reason, setReason] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  // Only enrolled or screening participants can be scheduled — offering the
  // full applicant list would invite scheduling someone already rejected.
  const schedulable = applicants.filter((a) =>
    ['enrolled', 'screening'].includes(a.status),
  );

  const reset = () => {
    setPatientId(''); setWhen(''); setDoctorName('');
    setAddress(''); setReason(''); setError('');
  };

  const handleClose = () => { reset(); onClose(); };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!studyId) return;

    if (!patientId) return setError('Choose a participant.');
    if (!when) return setError('Choose a date and time.');

    const chosen = new Date(when);
    if (Number.isNaN(chosen.getTime())) return setError('That date is not valid.');
    if (chosen < new Date()) return setError('The appointment is in the past.');

    setSaving(true);
    setError('');
    try {
      await studiesApi.createStudyAppointment(studyId, {
        patient_id: patientId,
        // datetime-local yields local wall time with no zone; the API stores
        // UTC, so convert explicitly rather than shipping an ambiguous string.
        appointment_date: chosen.toISOString(),
        doctor_name: doctorName.trim() || undefined,
        address: address.trim() || undefined,
        reason: reason.trim() || undefined,
      });
      toast.success('Appointment scheduled', 'The participant will see it on their dashboard.');
      handleClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not schedule the appointment.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog
      open={studyId !== null}
      onOpenChange={(open) => !open && handleClose()}
      title="Schedule an appointment"
      description="Book a visit with a participant enrolled in this study."
      footer={
        <>
          <Button variant="secondary" onClick={handleClose}>Cancel</Button>
          <Button variant="primary" form="schedule-form" type="submit" loading={saving}>
            Schedule
          </Button>
        </>
      }
    >
      <form id="schedule-form" onSubmit={handleSubmit} className="space-y-4">
        <div>
          <label htmlFor="participant" className="block text-sm font-medium text-fg-muted">
            Participant
          </label>
          <select
            id="participant"
            value={patientId}
            onChange={(e) => setPatientId(e.target.value)}
            className="mt-1 h-10 w-full rounded-control border border-line-strong px-3 text-sm"
            disabled={isPending}
          >
            <option value="">
              {isPending ? 'Loading participants…' : 'Select a participant'}
            </option>
            {schedulable.map((a) => (
              <option key={a.id} value={a.patientId}>
                {a.patientName} — {a.status}
              </option>
            ))}
          </select>
          {!isPending && schedulable.length === 0 && (
            <p className="mt-1.5 text-sm text-fg-muted">
              No one is enrolled or in screening yet. Approve an applicant first.
            </p>
          )}
        </div>

        <div>
          <label htmlFor="when" className="block text-sm font-medium text-fg-muted">
            Date and time
          </label>
          <input
            id="when"
            type="datetime-local"
            value={when}
            onChange={(e) => setWhen(e.target.value)}
            className="mt-1 h-10 w-full rounded-control border border-line-strong px-3 text-sm"
          />
        </div>

        <div className="grid gap-4 sm:grid-cols-2">
          <div>
            <label htmlFor="doctor" className="block text-sm font-medium text-fg-muted">
              Clinician <span className="font-normal text-fg-subtle">(optional)</span>
            </label>
            <input
              id="doctor"
              value={doctorName}
              onChange={(e) => setDoctorName(e.target.value)}
              placeholder="Dr Meier"
              className="mt-1 h-10 w-full rounded-control border border-line-strong px-3 text-sm"
            />
          </div>
          <div>
            <label htmlFor="address" className="block text-sm font-medium text-fg-muted">
              Location <span className="font-normal text-fg-subtle">(optional)</span>
            </label>
            <input
              id="address"
              value={address}
              onChange={(e) => setAddress(e.target.value)}
              placeholder="Klinikum Deggendorf, Room 3"
              className="mt-1 h-10 w-full rounded-control border border-line-strong px-3 text-sm"
            />
          </div>
        </div>

        <div>
          <label htmlFor="reason" className="block text-sm font-medium text-fg-muted">
            Reason <span className="font-normal text-fg-subtle">(optional)</span>
          </label>
          <textarea
            id="reason"
            rows={2}
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            placeholder="Month 3 follow-up and bloods"
            className="mt-1 w-full rounded-control border border-line-strong px-3 py-2 text-sm"
          />
        </div>

        {/* role="alert" so screen readers announce validation failures. */}
        {error && (
          <p role="alert" className="rounded-control bg-danger-tint px-3 py-2 text-sm text-danger-solid">
            {error}
          </p>
        )}
      </form>
    </Dialog>
  );
}
