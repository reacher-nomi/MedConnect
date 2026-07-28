import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import * as api from './api';

export const ehrKeys = {
  all: ['ehr'] as const,
  medicalRecords: () => [...ehrKeys.all, 'medical-records'] as const,
  vitals: () => [...ehrKeys.all, 'vitals'] as const,
  medications: () => [...ehrKeys.all, 'medications'] as const,
  immunizations: () => [...ehrKeys.all, 'immunizations'] as const,
  allergies: () => [...ehrKeys.all, 'allergies'] as const,
};

export function useMedicalRecords() {
  return useQuery({ queryKey: ehrKeys.medicalRecords(), queryFn: api.getMedicalRecords });
}

export function useCreateMedicalRecord() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: api.createMedicalRecord,
    onSuccess: () => qc.invalidateQueries({ queryKey: ehrKeys.medicalRecords() }),
  });
}

export function useDeleteMedicalRecord() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: api.deleteMedicalRecord,
    onSuccess: () => qc.invalidateQueries({ queryKey: ehrKeys.medicalRecords() }),
  });
}

export function useVitalSigns() {
  return useQuery({ queryKey: ehrKeys.vitals(), queryFn: api.getVitalSigns });
}

export function useCreateVitalSigns() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: api.createVitalSigns,
    onSuccess: () => qc.invalidateQueries({ queryKey: ehrKeys.vitals() }),
  });
}

export function useMedications() {
  return useQuery({ queryKey: ehrKeys.medications(), queryFn: api.getMedications });
}

export function useCreateMedication() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: api.createMedication,
    onSuccess: () => qc.invalidateQueries({ queryKey: ehrKeys.medications() }),
  });
}

export function useImmunizations() {
  return useQuery({ queryKey: ehrKeys.immunizations(), queryFn: api.getImmunizations });
}

export function useCreateImmunization() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: api.createImmunization,
    onSuccess: () => qc.invalidateQueries({ queryKey: ehrKeys.immunizations() }),
  });
}

export function useAllergies() {
  return useQuery({ queryKey: ehrKeys.allergies(), queryFn: api.getAllergies });
}

export function useCreateAllergy() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: api.createAllergy,
    onSuccess: () => qc.invalidateQueries({ queryKey: ehrKeys.allergies() }),
  });
}
