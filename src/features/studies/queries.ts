import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { notificationKeys } from '../notifications/queries';
import * as api from './api';

export const studyKeys = {
  all: ['studies'] as const,
  list: (filters: api.StudyFilters = {}) => [...studyKeys.all, 'list', filters] as const,
  mine: () => [...studyKeys.all, 'mine'] as const,
  detail: (id: string) => [...studyKeys.all, 'detail', id] as const,
  applicants: (id: string) => [...studyKeys.all, 'applicants', id] as const,
  documents: (id: string) => [...studyKeys.all, 'documents', id] as const,
  appointments: (id: string) => [...studyKeys.all, 'appointments', id] as const,
};

export function useStudies(filters: api.StudyFilters = {}) {
  return useQuery({
    queryKey: studyKeys.list(filters),
    queryFn: () => api.getStudies(filters),
    // Keep the previous results on screen while a new filter loads, so the
    // list doesn't blank out on every keystroke.
    placeholderData: (previous) => previous,
  });
}

export function useUpdateStudy() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (vars: { studyId: string; payload: Record<string, unknown> }) =>
      api.updateStudy(vars.studyId, vars.payload),
    onSuccess: () => qc.invalidateQueries({ queryKey: studyKeys.all }),
  });
}

export function useMyStudies() {
  return useQuery({ queryKey: studyKeys.mine(), queryFn: api.getMyStudies });
}

export function useStudyApplicants(studyId: string | undefined) {
  return useQuery({
    queryKey: studyKeys.applicants(studyId ?? ''),
    queryFn: () => api.getStudyApplicants(studyId!),
    enabled: !!studyId,
  });
}

export function useStudyDocuments(studyId: string | undefined) {
  return useQuery({
    queryKey: studyKeys.documents(studyId ?? ''),
    queryFn: () => api.getStudyDocuments(studyId!),
    enabled: !!studyId,
  });
}

export function useStudyAppointments(studyId: string | undefined) {
  return useQuery({
    queryKey: studyKeys.appointments(studyId ?? ''),
    queryFn: () => api.getStudyAppointments(studyId!),
    enabled: !!studyId,
  });
}

export function useApplyToStudy() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: api.applyToStudy,
    // Applying changes both the user's own list and the study's enrollment
    // count in the directory, so invalidate the whole subtree.
    onSuccess: () => qc.invalidateQueries({ queryKey: studyKeys.all }),
  });
}

export function useCreateStudy() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: api.createStudy,
    onSuccess: () => qc.invalidateQueries({ queryKey: studyKeys.all }),
  });
}

export function useUpdateApplicantStatus(studyId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (vars: { participationId: string; action: api.ApplicantAction; notes?: string }) =>
      api.updateApplicantStatus(vars.participationId, vars.action, vars.notes),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: studyKeys.applicants(studyId) });
      // Enrolling/withdrawing changes current_enrollment on the study itself.
      qc.invalidateQueries({ queryKey: studyKeys.all });
      // A decided applicant is no longer waiting in the bell.
      qc.invalidateQueries({ queryKey: notificationKeys.all });
    },
  });
}

export function useUploadStudyDocument(studyId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (vars: { file: File; name?: string; docType?: string }) =>
      api.uploadStudyDocument(studyId, vars.file, vars.name, vars.docType),
    onSuccess: () => qc.invalidateQueries({ queryKey: studyKeys.documents(studyId) }),
  });
}

export function useDeleteStudyDocument(studyId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: api.deleteStudyDocument,
    onSuccess: () => qc.invalidateQueries({ queryKey: studyKeys.documents(studyId) }),
  });
}

export function useCreateStudyAppointment(studyId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (payload: api.CreateStudyAppointmentInput) =>
      api.createStudyAppointment(studyId, payload),
    onSuccess: () => qc.invalidateQueries({ queryKey: studyKeys.appointments(studyId) }),
  });
}
