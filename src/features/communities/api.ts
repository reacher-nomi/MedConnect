/**
 * Communities + posts: network calls and DTO → domain mapping.
 *
 * The only module allowed to call apiClient for community concerns.
 * Query hooks live in queries.ts; components call neither directly.
 */
import { apiClient } from '../../lib/apiClient';

// ---------------------------------------------------------------- DTOs
// Note the backend is inconsistent here: communities come back camelCase
// (`isPrivate`, `memberCount`) while posts come back snake_case
// (`author_name`, `created_at`). We normalise both to camelCase below so the
// components never have to know which is which.

interface CommunityDto {
  id: string;
  name: string;
  description: string;
  category: string;
  isPrivate: boolean;
  tags: string[];
  memberCount: number;
  lastActivity: string | null;
  moderators: string[];
  membershipStatus: MembershipStatus | null;
  canModerate: boolean;
  pendingCount: number;
}

interface PostDto {
  id: number;
  author_name: string;
  author_type: 'patient' | 'researcher';
  author_avatar: string | null;
  content: string;
  attachments: Array<{ id: number; name: string; type: string; url: string }>;
  /** A COUNT, not a list. The old code built a fake array of this length. */
  likes: number;
  comments: Array<{
    id: number;
    author_name: string;
    author_type: 'patient' | 'researcher';
    author_avatar: string | null;
    content: string;
    created_at: string;
  }>;
  created_at: string;
  is_pinned: boolean;
  is_liked: boolean;
}

// ------------------------------------------------------------- Domain

export interface Community {
  id: string;
  name: string;
  description: string;
  category: string;
  isPrivate: boolean;
  tags: string[];
  memberCount: number;
  lastActivity: string | null;
  moderators: string[];
  /** null = never interacted. 'pending' = awaiting a moderator. */
  membershipStatus: MembershipStatus | null;
  canModerate: boolean;
  pendingCount: number;
}

export type MembershipStatus = 'pending' | 'active' | 'banned';

export interface Member {
  id: string;
  profileId: string;
  name: string;
  role: 'patient' | 'researcher';
  isModerator: boolean;
  status: MembershipStatus;
  joinedAt: string;
  joinMessage: string;
}

export interface PostComment {
  id: string;
  authorName: string;
  authorType: 'patient' | 'researcher';
  authorAvatar: string | null;
  content: string;
  createdAt: string;
}

export interface Post {
  id: string;
  authorName: string;
  authorType: 'patient' | 'researcher';
  authorAvatar: string | null;
  content: string;
  attachments: Array<{ id: string; name: string; type: string; url: string }>;
  /** Honest count. Previously modelled as `string[]` of fabricated entries. */
  likeCount: number;
  comments: PostComment[];
  createdAt: string;
  isPinned: boolean;
  isLiked: boolean;
}

function toCommunity(dto: CommunityDto): Community {
  return {
    id: String(dto.id),
    name: dto.name,
    description: dto.description ?? '',
    category: dto.category,
    isPrivate: dto.isPrivate,
    tags: dto.tags ?? [],
    memberCount: dto.memberCount ?? 0,
    lastActivity: dto.lastActivity,
    moderators: dto.moderators ?? [],
    membershipStatus: dto.membershipStatus ?? null,
    canModerate: !!dto.canModerate,
    pendingCount: dto.pendingCount ?? 0,
  };
}

function toPost(dto: PostDto): Post {
  return {
    id: String(dto.id),
    authorName: dto.author_name,
    authorType: dto.author_type,
    authorAvatar: dto.author_avatar ?? null,
    content: dto.content,
    attachments: (dto.attachments ?? []).map((a) => ({
      id: String(a.id),
      name: a.name,
      type: a.type,
      url: a.url,
    })),
    likeCount: Number(dto.likes ?? 0),
    comments: (dto.comments ?? []).map((c) => ({
      id: String(c.id),
      authorName: c.author_name,
      authorType: c.author_type,
      authorAvatar: c.author_avatar ?? null,
      content: c.content,
      createdAt: c.created_at,
    })),
    createdAt: dto.created_at,
    isPinned: !!dto.is_pinned,
    isLiked: !!dto.is_liked,
  };
}

// ---------------------------------------------------------------- Calls

export async function getCommunities(): Promise<Community[]> {
  const res = await apiClient<{ communities: CommunityDto[] }>('/communities/');
  return (res.communities ?? []).map(toCommunity);
}

export async function getUserCommunities(): Promise<Community[]> {
  const res = await apiClient<{ communities: CommunityDto[] }>('/user/communities/');
  return (res.communities ?? []).map(toCommunity);
}

export interface CommunityFeed {
  posts: Post[];
  canModerate: boolean;
  canPost: boolean;
}

export async function getCommunityPosts(communityId: string): Promise<CommunityFeed> {
  const res = await apiClient<{ posts: PostDto[]; canModerate: boolean; canPost: boolean }>(
    `/communities/${communityId}/posts/`,
  );
  return {
    posts: (res.posts ?? []).map(toPost),
    canModerate: !!res.canModerate,
    canPost: !!res.canPost,
  };
}

export interface CreateCommunityInput {
  name: string;
  description: string;
  category: string;
  is_private: boolean;
  tags: string[];
}

export async function createCommunity(input: CreateCommunityInput): Promise<void> {
  await apiClient('/communities/create/', { method: 'POST', body: input });
}

/** Public groups join instantly; private ones return status 'pending'. */
export async function joinCommunity(
  communityId: string,
  message?: string,
): Promise<{ status: MembershipStatus; message: string }> {
  return apiClient(`/communities/${communityId}/join/`, {
    method: 'POST',
    body: { message: message ?? '' },
  });
}

// --- Membership + moderation -------------------------------------------------

export async function getMembers(communityId: string): Promise<Member[]> {
  const res = await apiClient<{ members: Member[] }>(`/communities/${communityId}/members/`);
  return res.members ?? [];
}

export async function getJoinRequests(communityId: string): Promise<Member[]> {
  const res = await apiClient<{ requests: Member[] }>(`/communities/${communityId}/requests/`);
  return res.requests ?? [];
}

export async function respondToJoinRequest(
  communityId: string,
  membershipId: string,
  decision: 'approve' | 'reject',
): Promise<void> {
  await apiClient(`/communities/${communityId}/requests/${membershipId}/`, {
    method: 'POST',
    body: { decision },
  });
}

export async function removeMember(communityId: string, membershipId: string): Promise<void> {
  await apiClient(`/communities/${communityId}/members/${membershipId}/remove/`, {
    method: 'DELETE',
  });
}

export async function togglePin(postId: string): Promise<void> {
  await apiClient(`/posts/${postId}/pin/`, { method: 'POST' });
}

export async function moderateDeletePost(postId: string): Promise<void> {
  await apiClient(`/posts/${postId}/moderate-delete/`, { method: 'DELETE' });
}

export async function leaveCommunity(communityId: string): Promise<void> {
  await apiClient(`/communities/${communityId}/leave/`, { method: 'DELETE' });
}

export async function createPost(
  communityId: string,
  content: string,
  attachments?: File[],
): Promise<void> {
  const path = `/communities/${communityId}/posts/create/`;

  // Multipart only when there are files — apiClient leaves Content-Type unset
  // for FormData so the browser can add the boundary.
  if (attachments?.length) {
    const form = new FormData();
    form.append('content', content);
    attachments.forEach((file) => form.append('attachments', file));
    await apiClient(path, { method: 'POST', body: form });
    return;
  }

  await apiClient(path, { method: 'POST', body: { content } });
}

export async function updatePost(postId: string, content: string): Promise<void> {
  await apiClient(`/posts/${postId}/update/`, { method: 'PUT', body: { content } });
}

export async function deletePost(postId: string): Promise<void> {
  await apiClient(`/posts/${postId}/delete/`, { method: 'DELETE' });
}

export async function likePost(postId: string): Promise<void> {
  await apiClient(`/posts/${postId}/like/`, { method: 'POST' });
}

export async function unlikePost(postId: string): Promise<void> {
  await apiClient(`/posts/${postId}/unlike/`, { method: 'DELETE' });
}

export async function addComment(postId: string, content: string): Promise<void> {
  await apiClient(`/posts/${postId}/comments/`, { method: 'POST', body: { content } });
}
