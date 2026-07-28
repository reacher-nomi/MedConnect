import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import * as api from './api';

export const appointmentKeys = {
  all: ['appointments'] as const,
  list: () => [...appointmentKeys.all, 'list'] as const,
};

export function useAppointments() {
  return useQuery({ queryKey: appointmentKeys.list(), queryFn: api.getAppointments });
}

export function useCreateAppointment() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: api.createAppointment,
    onSuccess: () => qc.invalidateQueries({ queryKey: appointmentKeys.all }),
  });
}

export function useUpdateAppointment() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (vars: { id: string; data: Record<string, unknown> }) =>
      api.updateAppointment(vars.id, vars.data),
    onSuccess: () => qc.invalidateQueries({ queryKey: appointmentKeys.all }),
  });
}

export function useDeleteAppointment() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: api.deleteAppointment,
    onSuccess: () => qc.invalidateQueries({ queryKey: appointmentKeys.all }),
  });
}
