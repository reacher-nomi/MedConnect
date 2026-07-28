/**
 * Electronic health record: medical records, vitals, medications,
 * immunizations, allergies. Patient-only — the backend enforces this.
 */
import { apiClient } from '../../lib/apiClient';
import type {
  Allergy, Immunization, MedicalRecord, Medication, VitalSigns,
} from '../../types/data';

// --- Medical records ---------------------------------------------------------

export async function getMedicalRecords(): Promise<MedicalRecord[]> {
  const res = await apiClient<{ medical_records: MedicalRecord[] }>('/medical-records/');
  return res.medical_records ?? [];
}

/**
 * Accepts FormData because a record may carry an attached file (a scan, a lab
 * PDF). apiClient leaves Content-Type unset for FormData so the browser can
 * add the multipart boundary.
 */
export async function createMedicalRecord(data: FormData | Record<string, unknown>): Promise<void> {
  await apiClient('/medical-records/create/', { method: 'POST', body: data });
}

export async function deleteMedicalRecord(recordId: string): Promise<void> {
  await apiClient(`/medical-records/${recordId}/delete/`, { method: 'DELETE' });
}

// --- Vitals ------------------------------------------------------------------

export async function getVitalSigns(): Promise<VitalSigns[]> {
  const res = await apiClient<{ vital_signs: VitalSigns[] }>('/vital-signs/');
  return res.vital_signs ?? [];
}

export async function createVitalSigns(data: Record<string, unknown>): Promise<void> {
  await apiClient('/vital-signs/create/', { method: 'POST', body: data });
}

// --- Medications -------------------------------------------------------------

export async function getMedications(): Promise<Medication[]> {
  const res = await apiClient<{ medications: Medication[] }>('/medications/');
  return res.medications ?? [];
}

export async function createMedication(data: Record<string, unknown>): Promise<void> {
  await apiClient('/medications/create/', { method: 'POST', body: data });
}

// --- Immunizations -----------------------------------------------------------

export async function getImmunizations(): Promise<Immunization[]> {
  const res = await apiClient<{ immunizations: Immunization[] }>('/immunizations/');
  return res.immunizations ?? [];
}

export async function createImmunization(data: Record<string, unknown>): Promise<void> {
  await apiClient('/immunizations/create/', { method: 'POST', body: data });
}

// --- Allergies ---------------------------------------------------------------

export async function getAllergies(): Promise<Allergy[]> {
  const res = await apiClient<{ allergies: Allergy[] }>('/allergies/');
  return res.allergies ?? [];
}

export async function createAllergy(data: Record<string, unknown>): Promise<void> {
  await apiClient('/allergies/create/', { method: 'POST', body: data });
}
