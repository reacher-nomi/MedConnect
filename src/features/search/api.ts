import { apiClient } from '../../lib/apiClient';
import type { PatientMatch, ResearcherMatch, SearchFilters } from '../../types/data';

function toQueryString(filters: SearchFilters): string {
  const params = new URLSearchParams();
  Object.entries(filters).forEach(([key, value]) => {
    if (value !== undefined && value !== null && value !== '') {
      params.append(key, String(value));
    }
  });
  return params.toString();
}

/**
 * Researcher-only. The backend now requires authentication AND the researcher
 * role — this endpoint previously returned cancer type, medical conditions and
 * allergies to anonymous callers.
 */
export async function searchPatients(filters: SearchFilters): Promise<PatientMatch[]> {
  const res = await apiClient<{ patients: PatientMatch[] }>(
    `/search/patients/?${toQueryString(filters)}`,
  );
  return res.patients ?? [];
}

export async function searchResearchers(filters: SearchFilters): Promise<ResearcherMatch[]> {
  const res = await apiClient<{ researchers: ResearcherMatch[] }>(
    `/search/researchers/?${toQueryString(filters)}`,
  );
  return res.researchers ?? [];
}
