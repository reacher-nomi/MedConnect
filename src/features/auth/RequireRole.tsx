import React from 'react';
import { Navigate, Outlet, useLocation } from 'react-router-dom';
import { useAuth } from '../../contexts/AuthContext';
import type { Role } from '../../types/auth';

/**
 * Route guards.
 *
 * IMPORTANT: these are a UX convenience, NOT a security boundary. Anyone can
 * edit the JS bundle in their browser and walk straight past them. The real
 * enforcement is server-side — each endpoint checks the role, and querysets
 * are scoped to the requesting user. These guards only stop honest users from
 * landing on a page that would fail anyway.
 *
 * Both work as layout routes (<Route element={<RequireAuth />}>) or as
 * wrappers around a single element.
 */

function FullPageSpinner() {
  return (
    <div className="min-h-screen flex items-center justify-center">
      <div
        role="status"
        aria-label="Loading"
        className="animate-spin rounded-full h-32 w-32 border-b-2 border-accent-600"
      />
    </div>
  );
}

interface GuardProps {
  children?: React.ReactNode;
}

export function RequireAuth({ children }: GuardProps) {
  const { isAuthenticated, loading } = useAuth();
  const location = useLocation();

  if (loading) return <FullPageSpinner />;

  if (!isAuthenticated) {
    // Remember where they were headed so login can send them back.
    return <Navigate to="/login" state={{ from: location }} replace />;
  }

  return <>{children ?? <Outlet />}</>;
}

interface RequireRoleProps extends GuardProps {
  role: Role;
}

export function RequireRole({ role, children }: RequireRoleProps) {
  const { user, isAuthenticated, loading } = useAuth();
  const location = useLocation();

  if (loading) return <FullPageSpinner />;

  if (!isAuthenticated) {
    return <Navigate to="/login" state={{ from: location }} replace />;
  }

  if (user?.role !== role) {
    // Signed in, wrong role — send them to their own dashboard rather than
    // to the login page, which would be confusing.
    return <Navigate to="/dashboard" replace />;
  }

  return <>{children ?? <Outlet />}</>;
}

export { FullPageSpinner };
