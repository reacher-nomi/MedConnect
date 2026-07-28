import React, {
  createContext,
  useContext,
  useCallback,
  useEffect,
} from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { User, LoginCredentials, RegisterData } from '../types/auth';
import * as authApi from '../features/auth/api';
import { AUTH_EXPIRED_EVENT } from '../lib/apiClient';

/**
 * Auth state, with the server as the source of truth.
 *
 * What changed from the previous version, and why:
 *
 *  1. Identity comes from GET /api/user/, not localStorage. The old code
 *     rebuilt the User object at login and cached it in localStorage, then
 *     trusted that cache on reload — so `isAuthenticated` was derived from a
 *     value the user could edit in DevTools.
 *
 *  2. logout() calls POST /api/logout/. The old one only cleared localStorage,
 *     leaving a valid Django session alive on the server. On a shared machine
 *     that meant the next person could resume the session.
 *
 *  3. updateProfile is gone. It was a stub — `setTimeout(800)` then a
 *     localStorage write, no network call. The real one lives in DataContext.
 *
 *  4. On logout we call queryClient.clear(), which drops every cached query.
 *     Without it, one user's medical records could still be sitting in the
 *     cache when the next person signs in on the same browser.
 *
 * The public interface is unchanged, so existing components keep working.
 */

export const SESSION_QUERY_KEY = ['auth', 'session'] as const;

interface AuthContextType {
  user: User | null;
  login: (credentials: LoginCredentials) => Promise<void>;
  register: (data: RegisterData) => Promise<void>;
  logout: () => Promise<void>;
  isAuthenticated: boolean;
  loading: boolean;
}

const AuthContext = createContext<AuthContextType | undefined>(undefined);

function useAuth() {
  const context = useContext(AuthContext);
  if (context === undefined) {
    throw new Error('useAuth must be used within an AuthProvider');
  }
  return context;
}

function AuthProvider({ children }: { children: React.ReactNode }) {
  const queryClient = useQueryClient();

  const {
    data: user,
    isLoading,
    isFetched,
  } = useQuery({
    queryKey: SESSION_QUERY_KEY,
    queryFn: authApi.fetchSession,
    // A 401 is a definitive answer ("not logged in"), not a transient failure.
    retry: false,
    staleTime: 5 * 60 * 1000,
    refetchOnWindowFocus: true,
  });

  // Any 401 anywhere in the app drops the session everywhere at once.
  useEffect(() => {
    const handleExpired = () => {
      queryClient.setQueryData(SESSION_QUERY_KEY, null);
    };
    window.addEventListener(AUTH_EXPIRED_EVENT, handleExpired);
    return () => window.removeEventListener(AUTH_EXPIRED_EVENT, handleExpired);
  }, [queryClient]);

  const login = useCallback(
    async (credentials: LoginCredentials) => {
      const loggedIn = await authApi.login(credentials);

      // Drop anything cached for a previous account before showing this one.
      // Logging in as a researcher directly after a patient must not surface
      // the patient's records from cache for even one frame.
      queryClient.removeQueries({
        predicate: (query) => query.queryKey[0] !== SESSION_QUERY_KEY[0],
      });

      // Seed the cache so the UI updates immediately, then revalidate against
      // the server so we never diverge from what Django actually thinks.
      queryClient.setQueryData(SESSION_QUERY_KEY, loggedIn);
      await queryClient.invalidateQueries({ queryKey: SESSION_QUERY_KEY });
    },
    [queryClient],
  );

  const register = useCallback(
    async (data: RegisterData) => {
      await authApi.register(data);
      // The backend logs the user in as part of registration.
      await queryClient.invalidateQueries({ queryKey: SESSION_QUERY_KEY });
    },
    [queryClient],
  );

  const logout = useCallback(async () => {
    // Let a failure propagate. Previously this sat in a `finally` that cleared
    // local state regardless, so a logout that never reached the server looked
    // successful for a moment and then silently undid itself (see below).
    await authApi.logout();

    // ORDER MATTERS.
    //
    // The previous version called queryClient.clear() first. clear() REMOVES
    // every query — including the session query — and a removed query with a
    // mounted observer is refetched immediately. That refetch hit /api/user/
    // and, whenever it came back 200, put the user straight back. The UI
    // showed you logged in again a moment after logging out.
    //
    // So: pin the session to null first, then remove everything EXCEPT the
    // session. Nothing refetches, and no other user's cached data survives
    // into the next session on a shared browser.
    await queryClient.cancelQueries({ queryKey: SESSION_QUERY_KEY });
    queryClient.setQueryData(SESSION_QUERY_KEY, null);
    queryClient.removeQueries({
      predicate: (query) => query.queryKey[0] !== SESSION_QUERY_KEY[0],
    });
  }, [queryClient]);

  const value: AuthContextType = {
    user: user ?? null,
    login,
    register,
    logout,
    isAuthenticated: !!user,
    // Only "loading" on the very first resolution. Background refetches must
    // not flip guards back to a spinner and unmount the page.
    loading: isLoading && !isFetched,
  };

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export { useAuth, AuthProvider };
export default AuthProvider;
