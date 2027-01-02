import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import * as api from './api';
import { notificationKeys } from '../notifications/queries';

export const messagingKeys = {
  all: ['messaging'] as const,
  list: () => [...messagingKeys.all, 'list'] as const,
  thread: (id: number) => [...messagingKeys.all, 'thread', id] as const,
  fields: () => [...messagingKeys.all, 'fields'] as const,
};

/** Conversation list. Polls so a new message shows up without reloading. */
export function useConversations(enabled = true) {
  return useQuery({
    queryKey: messagingKeys.list(),
    queryFn: api.getConversations,
    enabled,
    refetchInterval: 20_000,
    refetchOnWindowFocus: true,
  });
}

/**
 * One thread. 8 s polling is a simple stand-in for WebSockets: fine for a
 * handful of users on the free tier, and it needs no extra infrastructure.
 */
export function useThread(conversationId: number | null) {
  const qc = useQueryClient();
  return useQuery({
    queryKey: messagingKeys.thread(conversationId ?? 0),
    queryFn: async () => {
      const data = await api.getThread(conversationId!);
      // Opening the thread marks messages read on the server. If the list
      // still shows this thread as unread, refresh it and the bell to match
      // (only then, so an 8 s poll does not refetch everything each time).
      const list = qc.getQueryData<api.Conversation[]>(messagingKeys.list());
      if (list?.some((c) => c.id === conversationId && c.unread > 0)) {
        qc.invalidateQueries({ queryKey: messagingKeys.list() });
        qc.invalidateQueries({ queryKey: notificationKeys.all });
      }
      return data;
    },
    enabled: conversationId != null,
    refetchInterval: 8_000,
    refetchOnWindowFocus: true,
  });
}

export function useSendMessage(conversationId: number) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (body: string) => api.sendMessage(conversationId, body),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: messagingKeys.thread(conversationId) });
      qc.invalidateQueries({ queryKey: messagingKeys.list() });
    },
  });
}

export function useCloseConversation(conversationId: number) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: () => api.closeConversation(conversationId),
    onSuccess: () => qc.invalidateQueries({ queryKey: messagingKeys.all }),
  });
}

export function useShareableFields() {
  return useQuery({
    queryKey: messagingKeys.fields(),
    queryFn: api.getShareableFields,
    staleTime: Infinity, // fixed list defined on the server
  });
}

export function useUpdateSharing() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (vars: { contactRequestId: number; sharedFields: string[] }) =>
      api.updateSharing(vars.contactRequestId, vars.sharedFields),
    onSuccess: () => qc.invalidateQueries({ queryKey: messagingKeys.all }),
  });
}
