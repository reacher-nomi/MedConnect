import React from 'react';
import { BrowserRouter as Router, Routes, Route, Navigate } from 'react-router-dom';
import { QueryClientProvider } from '@tanstack/react-query';
import { queryClient } from './app/queryClient';
import { AuthProvider, useAuth } from './contexts/AuthContext';
import { RequireAuth, RequireRole } from './features/auth/RequireRole';
import ErrorBoundary from './components/ErrorBoundary';
import { ToastProvider } from './components/ui/Toast';
import { ThemeProvider } from './components/ui/ThemeProvider';
import Header from './components/layout/Header';
import LandingPage from './pages/LandingPage';
import LoginPage from './pages/LoginPage';
import RegisterPage from './pages/RegisterPage';
import ForgotPasswordPage from './pages/ForgotPasswordPage';
import ResetPasswordPage from './pages/ResetPasswordPage';
import Dashboard from './pages/Dashboard';
import ProfilePage from './pages/ProfilePage';
import SearchPage from './pages/SearchPage';
import StudiesPage from './pages/StudiesPage';
import CommunityPage from './pages/CommunityPage';
import MessagesPage from './pages/MessagesPage';

/**
 * Provider order matters:
 *   ErrorBoundary        → catches render errors from everything below
 *   QueryClientProvider  → AuthProvider needs useQueryClient
 *   AuthProvider         → guards need useAuth
 *   Router               → guards need useLocation
 *
 * DataProvider is gone — every feature owns its own cached queries under
 * src/features/<name>/queries.ts.
 */
/** Patients search for studies; researchers search for patients. */
function RoleAwareSearch() {
  const { user } = useAuth();
  return user?.role === 'patient' ? <StudiesPage /> : <SearchPage />;
}

function App() {
  return (
    <ThemeProvider>
    <ErrorBoundary>
      <QueryClientProvider client={queryClient}>
        <ToastProvider>
        <AuthProvider>
          {/* import.meta.env.BASE_URL mirrors vite.config.ts's `base` - '/' for
              the Docker/nginx build, '/<repo>/' for the GitHub Pages build.
              Getting this wrong doesn't break the landing page (which sits at
              the root either way) but breaks every OTHER route, since the
              browser URL would then diverge from what history push/pop
              actually navigates to. */}
          <Router basename={import.meta.env.BASE_URL}>
            <div className="min-h-screen bg-surface-0">
              <Header />
              <main id="main">
              <Routes>
                {/* Public */}
                <Route path="/" element={<LandingPage />} />
                <Route path="/login" element={<LoginPage />} />
                <Route path="/register" element={<RegisterPage />} />
                {/* Public by necessity — you can't sign in to reset a password. */}
                <Route path="/forgot-password" element={<ForgotPasswordPage />} />
                <Route path="/reset-password" element={<ResetPasswordPage />} />

                {/* Any authenticated user. Layout-route form: every nested
                    route is guarded without repeating the wrapper. */}
                <Route element={<RequireAuth />}>
                  <Route path="/dashboard" element={<Dashboard />} />
                  <Route path="/profile" element={<ProfilePage />} />
                  <Route path="/community/:communityId?" element={<CommunityPage />} />
                  <Route path="/messages/:conversationId?" element={<MessagesPage />} />
                </Route>

                {/* Patient-only. NOTE: this is UX routing, not security —
                    the backend enforces the real check on every endpoint. */}
                <Route element={<RequireRole role="patient" />}>
                  <Route path="/studies" element={<StudiesPage />} />
                </Route>

                {/* Researcher-only */}
                <Route element={<RequireRole role="researcher" />}>
                  <Route path="/search/patients" element={<SearchPage />} />
                </Route>

                {/* Shared search entry point; the page picks its tabs by role. */}
                {/* /search is role-aware: patients looking for studies get the
                    study finder, researchers get patient search. */}
                <Route element={<RequireAuth />}>
                  <Route path="/search" element={<RoleAwareSearch />} />
                </Route>

                <Route path="*" element={<Navigate to="/" replace />} />
              </Routes>
              </main>
            </div>
          </Router>
        </AuthProvider>
        </ToastProvider>
      </QueryClientProvider>
    </ErrorBoundary>
    </ThemeProvider>
  );
}

export default App;
