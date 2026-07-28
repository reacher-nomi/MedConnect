/**
 * TanStack Query hooks for the profile.
 *
 * What this replaces:
 *   - `window.location.reload()` after saving the profile AND after uploading
 *     an avatar. A full page reload to refresh one object throws away all
 *     other cached state and makes the app feel broken.
 *   - a `fetchProfileDirectly()` fallback in ProfilePage that duplicated both
 *     the request and the DTO→form mapping.
 *   - `window.location.href = '/login'` fired from inside DataContext's fetch
 *     on a 401 — a hard navigation from a data function. apiClient now emits
 *     an auth-expired event and AuthProvider handles it in one place.
 */
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import * as api from './api';

export const profileKeys = {
  all: ['profile'] as const,
  detail: () => [...profileKeys.all, 'detail'] as const,
};

export function useProfile() {
  return useQuery({
    queryKey: profileKeys.detail(),
    queryFn: api.getProfile,
  });
}

export function useUpdateProfile() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: api.updateProfile,
    onSuccess: () => {
      // Refresh the profile, and the session too — first/last name appear in
      // the header, which reads from the auth session rather than the profile.
      qc.invalidateQueries({ queryKey: profileKeys.detail() });
      qc.invalidateQueries({ queryKey: ['auth', 'session'] });
    },
  });
}

export function useUploadProfilePicture() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: api.uploadProfilePicture,
    // The avatar also appears on community posts and in the header, and those
    // come from different queries. Refreshing only the profile left the old
    // photo on screen everywhere else until a reload.
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: profileKeys.detail() });
      qc.invalidateQueries({ queryKey: ['auth', 'session'] });
      qc.invalidateQueries({ queryKey: ['communities'] });
    },
  });
}

export function useDeleteProfilePicture() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: api.deleteProfilePicture,
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: profileKeys.detail() });
      qc.invalidateQueries({ queryKey: ['auth', 'session'] });
      qc.invalidateQueries({ queryKey: ['communities'] });
    },
  });
}
