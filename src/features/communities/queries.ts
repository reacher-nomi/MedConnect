/**
 * TanStack Query hooks for communities and posts.
 *
 * What this replaces:
 *   - a single global `communityPosts` array that held posts for ONE community
 *     at a time and was filtered client-side by `communityId`. Switching
 *     communities briefly showed the previous one's posts.
 *   - manual `await fetchCommunityPosts(id)` after every mutation, repeated at
 *     six call sites in CommunityPage.
 *   - no loading or error states anywhere.
 */
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { notificationKeys } from '../notifications/queries';
import * as api from './api';


/**
 * Query key factory. Keys are hierarchical, so invalidating `all` clears
 * everything below it, while `posts(id)` targets one community's posts.
 */
export const communityKeys = {
  all: ['communities'] as const,
  lists: () => [...communityKeys.all, 'list'] as const,
  mine: () => [...communityKeys.all, 'mine'] as const,
  posts: (communityId: string) =>
    [...communityKeys.all, 'posts', communityId] as const,
  members: (communityId: string) =>
    [...communityKeys.all, 'members', communityId] as const,
  requests: (communityId: string) =>
    [...communityKeys.all, 'requests', communityId] as const,
};

// ------------------------------------------------------------- Queries

export function useCommunities() {
  return useQuery({
    queryKey: communityKeys.lists(),
    queryFn: api.getCommunities,
  });
}

export function useMyCommunities() {
  return useQuery({
    queryKey: communityKeys.mine(),
    queryFn: api.getUserCommunities,
  });
}

export function useCommunityPosts(communityId: string | undefined) {
  return useQuery({
    queryKey: communityKeys.posts(communityId ?? ''),
    queryFn: () => api.getCommunityPosts(communityId!),
    enabled: !!communityId,
    // A 403 here means "not a member" — a definitive answer, not a transient
    // failure, so retrying just delays showing the join prompt.
    retry: false,
  });
}

export function useMembers(communityId: string | undefined, enabled = true) {
  return useQuery({
    queryKey: communityKeys.members(communityId ?? ''),
    queryFn: () => api.getMembers(communityId!),
    enabled: !!communityId && enabled,
    retry: false,
  });
}

/** Moderator-only; pass `enabled` so members never fire a request that 403s. */
export function useJoinRequests(communityId: string | undefined, enabled: boolean) {
  return useQuery({
    queryKey: communityKeys.requests(communityId ?? ''),
    queryFn: () => api.getJoinRequests(communityId!),
    enabled: !!communityId && enabled,
    retry: false,
  });
}

export function useRespondToJoinRequest(communityId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (vars: { membershipId: string; decision: 'approve' | 'reject' }) =>
      api.respondToJoinRequest(communityId, vars.membershipId, vars.decision),
    // Approving changes the queue, the member list and the member count, and
    // removes the request from the bell. Without the second line the bell kept
    // showing "asked to join" until its next 45 s poll.
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: communityKeys.all });
      qc.invalidateQueries({ queryKey: notificationKeys.all });
    },
  });
}

export function useRemoveMember(communityId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (membershipId: string) => api.removeMember(communityId, membershipId),
    onSuccess: () => qc.invalidateQueries({ queryKey: communityKeys.all }),
  });
}

export function useTogglePin(communityId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: api.togglePin,
    onSuccess: () => qc.invalidateQueries({ queryKey: communityKeys.posts(communityId) }),
  });
}

export function useModerateDeletePost(communityId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: api.moderateDeletePost,
    onSuccess: () => qc.invalidateQueries({ queryKey: communityKeys.posts(communityId) }),
  });
}

/** Membership check derived from the user's own community list. */
export function useIsMember(communityId: string | undefined): boolean {
  const { data: mine } = useMyCommunities();
  if (!communityId) return false;
  return (mine ?? []).some((c) => c.id === String(communityId));
}

// ----------------------------------------------------------- Mutations

export function useCreateCommunity() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: api.createCommunity,
    onSuccess: () => qc.invalidateQueries({ queryKey: communityKeys.all }),
  });
}

export function useJoinCommunity() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (vars: { communityId: string; message?: string }) =>
      api.joinCommunity(vars.communityId, vars.message),
    // Membership changes affect both the directory (member counts) and the
    // user's own list, so invalidate the whole subtree.
    onSuccess: () => qc.invalidateQueries({ queryKey: communityKeys.all }),
  });
}

export function useLeaveCommunity() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: api.leaveCommunity,
    onSuccess: () => qc.invalidateQueries({ queryKey: communityKeys.all }),
  });
}

export function useCreatePost(communityId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (vars: { content: string; attachments?: File[] }) =>
      api.createPost(communityId, vars.content, vars.attachments),
    onSuccess: () =>
      qc.invalidateQueries({ queryKey: communityKeys.posts(communityId) }),
  });
}

export function useUpdatePost(communityId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (vars: { postId: string; content: string }) =>
      api.updatePost(vars.postId, vars.content),
    onSuccess: () =>
      qc.invalidateQueries({ queryKey: communityKeys.posts(communityId) }),
  });
}

export function useDeletePost(communityId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (postId: string) => api.deletePost(postId),
    onSuccess: () =>
      qc.invalidateQueries({ queryKey: communityKeys.posts(communityId) }),
  });
}

export function useAddComment(communityId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (vars: { postId: string; content: string }) =>
      api.addComment(vars.postId, vars.content),
    onSuccess: () =>
      qc.invalidateQueries({ queryKey: communityKeys.posts(communityId) }),
  });
}

/**
 * Like / unlike with an optimistic update.
 *
 * Liking should feel instant. Instead of waiting for the round trip and then
 * refetching the whole post list, we patch the cache immediately, and roll the
 * patch back if the request fails. This is the main UX win from TanStack Query
 * that the old manual-fetch approach could not express cheaply.
 */
export function useToggleLike(communityId: string) {
  const qc = useQueryClient();
  const key = communityKeys.posts(communityId);

  return useMutation({
    mutationFn: (vars: { postId: string; isLiked: boolean }) =>
      vars.isLiked ? api.unlikePost(vars.postId) : api.likePost(vars.postId),

    onMutate: async ({ postId, isLiked }) => {
      // Stop any in-flight refetch from overwriting our optimistic patch.
      await qc.cancelQueries({ queryKey: key });
      const previous = qc.getQueryData<api.CommunityFeed>(key);

      qc.setQueryData<api.CommunityFeed>(key, (old) =>
        old
          ? {
              ...old,
              posts: old.posts.map((post) =>
                post.id === postId
                  ? {
                      ...post,
                      isLiked: !isLiked,
                      likeCount: post.likeCount + (isLiked ? -1 : 1),
                    }
                  : post,
              ),
            }
          : old,
      );

      return { previous };
    },

    onError: (_err, _vars, context) => {
      // Put the old data back so the UI doesn't lie about the like state.
      if (context?.previous) qc.setQueryData(key, context.previous);
    },

    onSettled: () => {
      // Reconcile with the server either way.
      qc.invalidateQueries({ queryKey: key });
    },
  });
}
