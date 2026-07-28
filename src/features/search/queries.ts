import { useQuery } from '@tanstack/react-query';
import * as api from './api';
import type { SearchFilters } from '../../types/data';

export const searchKeys = {
  all: ['search'] as const,
  patients: (f: SearchFilters) => [...searchKeys.all, 'patients', f] as const,
  researchers: (f: SearchFilters) => [...searchKeys.all, 'researchers', f] as const,
};

/**
 * Filters are part of the query key, so each distinct search is cached
 * separately and going back to a previous filter set is instant.
 *
 * `enabled` lets the caller hold off until the user actually submits, rather
 * than firing a request on every keystroke.
 */
export function useSearchPatients(filters: SearchFilters, enabled = true) {
  return useQuery({
    queryKey: searchKeys.patients(filters),
    queryFn: () => api.searchPatients(filters),
    enabled,
    // Patient search hits the audit log on the backend; don't re-fire it
    // just because the window regained focus.
    refetchOnWindowFocus: false,
  });
}

export function useSearchResearchers(filters: SearchFilters, enabled = true) {
  return useQuery({
    queryKey: searchKeys.researchers(filters),
    queryFn: () => api.searchResearchers(filters),
    enabled,
    refetchOnWindowFocus: false,
  });
}
