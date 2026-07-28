/**
 * Research studies: browsing, applying (patient) and management (researcher).
 */
import { apiClient } from '../../lib/apiClient';
import type {
  ClinicalTrial,
  StudyApplicant,
  StudyAppointment,
  StudyDocument,
} from '../../types/data';

export interface StudyFilters {
  q?: string;
  phase?: string;
  status?: string;
  location?: string;
}

/** Extra fields the list endpoint returns beyond the base ClinicalTrial. */
export type StudySummary = ClinicalTrial & {
  participationStatus: string | null;
  spotsRemaining: number;
};

export const PHASES = ['Pre-clinical', 'Phase I', 'Phase II', 'Phase III', 'Phase IV'] as const;
export const STATUSES = [
  { value: 'recruiting', label: 'Recruiting' },
  { value: 'in_progress', label: 'In progress' },
  { value: 'completed', label: 'Completed' },
  { value: 'cancelled', label: 'Cancelled' },
] as const;

export async function getStudies(filters: StudyFilters = {}): Promise<StudySummary[]> {
  // Filtering happens server-side now; sending only non-empty values keeps the
  // query key stable so identical searches hit the cache.
  const params = new URLSearchParams();
  Object.entries(filters).forEach(([k, v]) => {
    if (v) params.append(k, String(v));
  });
  const qs = params.toString();
  const res = await apiClient<{ studies: StudySummary[] }>(`/studies/${qs ? `?${qs}` : ''}`);
  return res.studies ?? [];
}

export async function updateStudy(
  studyId: string,
  payload: Record<string, unknown>,
): Promise<void> {
  await apiClient(`/studies/${studyId}/update/`, { method: 'PUT', body: payload });
}

export async function getMyStudies(): Promise<ClinicalTrial[]> {
  const res = await apiClient<{ studies: ClinicalTrial[] }>('/user/studies/');
  return res.studies ?? [];
}

export async function getStudy(studyId: string): Promise<ClinicalTrial> {
  const res = await apiClient<{ study: ClinicalTrial }>(`/studies/${studyId}/`);
  return res.study;
}

export async function applyToStudy(studyId: string): Promise<void> {
  await apiClient(`/studies/${studyId}/apply/`, { method: 'POST' });
}

export async function createStudy(payload: unknown): Promise<void> {
  await apiClient('/studies/create/', { method: 'POST', body: payload });
}

export async function getStudyApplicants(studyId: string): Promise<StudyApplicant[]> {
  const res = await apiClient<{ applicants: Array<Record<string, unknown>> }>(
    `/studies/${studyId}/applicants/`,
  );
  return (res.applicants ?? []).map((a) => ({
    id: String(a.id),
    patientId: String(a.patientId),
    patientName: a.patientName as string,
    status: a.status as StudyApplicant['status'],
    appliedDate: a.appliedDate as string,
    enrolledDate: a.enrolledDate as string | undefined,
    notes: a.notes as string | undefined,
  }));
}

export type ApplicantAction = 'approve' | 'reject' | 'enroll' | 'withdraw';

export async function updateApplicantStatus(
  participationId: string,
  action: ApplicantAction,
  notes?: string,
): Promise<void> {
  await apiClient(`/participations/${participationId}/status/`, {
    method: 'POST',
    body: { action, notes },
  });
}

export async function getStudyDocuments(studyId: string): Promise<StudyDocument[]> {
  const res = await apiClient<{ documents: StudyDocument[] }>(
    `/studies/${studyId}/documents/`,
  );
  return res.documents ?? [];
}

export async function uploadStudyDocument(
  studyId: string,
  file: File,
  name?: string,
  docType?: string,
): Promise<void> {
  const form = new FormData();
  form.append('file', file);
  if (name) form.append('name', name);
  if (docType) form.append('doc_type', docType);
  await apiClient(`/studies/${studyId}/documents/`, { method: 'POST', body: form });
}

export async function deleteStudyDocument(documentId: string): Promise<void> {
  await apiClient(`/documents/${documentId}/delete/`, { method: 'DELETE' });
}

export async function getStudyAppointments(studyId: string): Promise<StudyAppointment[]> {
  const res = await apiClient<{ appointments: StudyAppointment[] }>(
    `/studies/${studyId}/appointments/`,
  );
  return res.appointments ?? [];
}

export interface CreateStudyAppointmentInput {
  patient_id: string;
  appointment_date: string;
  doctor_name?: string;
  doctor_specialization?: string;
  address?: string;
  reason?: string;
  notes?: string;
}

export async function createStudyAppointment(
  studyId: string,
  payload: CreateStudyAppointmentInput,
): Promise<void> {
  await apiClient(`/studies/${studyId}/appointments/create/`, {
    method: 'POST',
    body: payload,
  });
}
