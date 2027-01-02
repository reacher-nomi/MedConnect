import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import * as api from './api';

export const notificationKeys = {
  all: ['notifications'] as const,
  feed: () => [...notificationKeys.all, 'feed'] as const,
  contactRequests: () => [...notificationKeys.all, 'contact-requests'] as const,
};

/**
 * The aggregated bell feed. Polls so a moderator sees a join request without
 * reloading; 45s is frequent enough to feel live without hammering the API.
 */
export function useNotifications() {
  return useQuery({
    queryKey: notificationKeys.feed(),
    queryFn: api.getNotifications,
    refetchInterval: 45_000,
    refetchOnWindowFocus: true,
  });
}

export function useContactRequests() {
  return useQuery({
    queryKey: notificationKeys.contactRequests(),
    queryFn: api.getContactRequests,
    // Poll so the bell badge updates without a page reload. 60s is a
    // deliberate compromise: frequent enough to feel live, cheap enough not to
    // hammer the API. Real-time would need WebSockets (Django Channels).
    refetchInterval: 60_000,
  });
}

export function useSendContactRequest() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (vars: { patientId: string; message: string }) =>
      api.sendContactRequest(vars.patientId, vars.message),
    // Refresh the bell, and search results so the card shows "Waiting for
    // the patient" instead of offering to send the request again.
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: notificationKeys.all });
      qc.invalidateQueries({ queryKey: ['search'] });
    },
  });
}

export function useRespondToContactRequest() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (vars: {
      requestId: string;
      response: 'accept' | 'decline';
      sharedFields?: string[];
    }) => api.respondToContactRequest(vars.requestId, vars.response, vars.sharedFields),
    // notificationKeys.all covers both the aggregated feed and the
    // contact-request list, so the bell badge updates immediately. Accepting
    // also creates a conversation.
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: notificationKeys.all });
      qc.invalidateQueries({ queryKey: ['messaging'] });
    },
  });
}
