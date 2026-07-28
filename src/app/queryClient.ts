import { QueryClient } from '@tanstack/react-query';
import { ApiError } from '../lib/apiClient';

/**
 * Shared TanStack Query client.
 *
 * Defaults chosen for a health app where showing stale clinical data is worse
 * than an extra request.
 */
export const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      // Never retry auth/permission failures — they will not succeed on a
      // second attempt and retrying just delays the error the user needs to see.
      retry: (failureCount, error) => {
        if (error instanceof ApiError && (error.status === 401 || error.status === 403)) {
          return false;
        }
        return failureCount < 2;
      },
      staleTime: 30 * 1000,
      refetchOnWindowFocus: true,
    },
    mutations: {
      retry: false, // never silently repeat a write
    },
  },
});
