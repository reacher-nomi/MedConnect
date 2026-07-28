import { useQuery } from '@tanstack/react-query';
import { apiClient } from '../../lib/apiClient';

/**
 * Researcher workspace data.
 *
 * One request for the whole dashboard. The alternative — fetch my studies,
 * then fetch applicants per study — is N+1 and gets slower the more successful
 * the researcher is, which is exactly backwards.
 */

export interface StudySummaryRow {
  id: string;
  title: string;
  status: string;
  phase: string;
  location: string;
  target: number;
  enrolled: number;
  pending: number;
  screening: number;
  progress: number;
  startDate: string | null;
  endDate: string | null;
}

export interface PendingApplicant {
  id: string;
  studyId: string;
  studyTitle: string;
  patientName: string;
  status: 'applied' | 'screening';
  appliedDate: string;
  condition: string;
}

export interface ResearcherOverview {
  studies: StudySummaryRow[];
  applicants: PendingApplicant[];
  appointments: Array<{
    id: string;
    studyTitle: string | null;
    patientName: string;
    when: string;
    location: string;
  }>;
  totals: {
    studies: number;
    recruiting: number;
    enrolled: number;
    awaitingDecision: number;
  };
}

export async function getResearcherOverview(): Promise<ResearcherOverview> {
  return apiClient<ResearcherOverview>('/researcher/overview/');
}

export const researcherKeys = {
  overview: ['researcher', 'overview'] as const,
};

export function useResearcherOverview() {
  return useQuery({
    queryKey: researcherKeys.overview,
    queryFn: getResearcherOverview,
  });
}
