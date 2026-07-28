import { apiClient } from '../../lib/apiClient';

export interface Appointment {
  id: string;
  doctor_name: string;
  doctor_specialization?: string;
  appointment_date: string;
  address: string;
  reason: string;
  notes?: string;
  status: 'scheduled' | 'completed' | 'cancelled' | 'rescheduled';
  study?: { id: string; title: string } | null;
}

export async function getAppointments(): Promise<Appointment[]> {
  const res = await apiClient<{ appointments: Appointment[] }>('/appointments/');
  return res.appointments ?? [];
}

export async function createAppointment(data: Record<string, unknown>): Promise<void> {
  await apiClient('/appointments/create/', { method: 'POST', body: data });
}

export async function updateAppointment(
  appointmentId: string,
  data: Record<string, unknown>,
): Promise<void> {
  await apiClient(`/appointments/${appointmentId}/update/`, { method: 'PUT', body: data });
}

export async function deleteAppointment(appointmentId: string): Promise<void> {
  await apiClient(`/appointments/${appointmentId}/delete/`, { method: 'DELETE' });
}
