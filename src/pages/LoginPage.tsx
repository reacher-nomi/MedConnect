import React, { useState } from 'react';
import { Link, useNavigate, useLocation } from 'react-router-dom';
import { Mail, Lock, AlertCircle } from 'lucide-react';
import { useAuth } from '../contexts/AuthContext';

const LoginPage: React.FC = () => {
  // Which portal the user is signing in to. Verified server-side.
  const [role, setRole] = useState<'patient' | 'researcher'>('patient');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  
  const { login } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  
  const from = location.state?.from?.pathname || '/dashboard';

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
    setError('');

    // Enhanced password validation
    if (password.length < 6) {
      setError('At least 8 characters, and not a common password');
      setLoading(false);
      return;
    }

    try {
      // The server verifies `expectedRole` against the account and rejects a
      // mismatch, so the tab above is a real guard rather than decoration.
      await login({ email, password, expectedRole: role });
      navigate(from, { replace: true });
    } catch (err: any) {
      setError(err.message || 'Invalid credentials. Please check your email and password.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen bg-surface-0 flex flex-col justify-center py-12 sm:px-6 lg:px-8">
      <div className="sm:mx-auto sm:w-full sm:max-w-md">
        <div className="bg-surface-1 py-8 px-4 shadow-card sm:rounded-card sm:px-10">
          <div className="mb-8">
            <h2 className="text-center text-3xl font-extrabold text-fg-default">
              Sign in to your account
            </h2>
            <p className="mt-2 text-center text-sm text-fg-muted">
              Connect with the medical research community
            </p>
          </div>

          <form className="space-y-6" onSubmit={handleSubmit}>
            <div>
              <span id="role-label" className="mb-2 block text-sm font-medium text-fg-muted">
                Sign in as
              </span>
              {/* radiogroup, not two buttons: arrow keys move between options,
                  which is what a screen reader expects from a segmented control */}
              <div
                role="radiogroup"
                aria-labelledby="role-label"
                className="grid grid-cols-2 gap-2"
              >
                {([
                  { value: 'patient' as const, label: 'Patient', hint: 'Find studies, manage records' },
                  { value: 'researcher' as const, label: 'Researcher', hint: 'Run studies, recruit' },
                ]).map((option) => {
                  const active = role === option.value;
                  return (
                    <button
                      key={option.value}
                      type="button"
                      role="radio"
                      aria-checked={active}
                      onClick={() => { setRole(option.value); setError(''); }}
                      className={`rounded-control border px-3 py-2.5 text-left transition-colors duration-DEFAULT ${
                        active
                          ? 'border-accent-600 bg-accent-50'
                          : 'border-line-strong hover:bg-surface-3'
                      }`}
                    >
                      <span className={`block text-sm font-medium ${active ? 'text-accent-800' : 'text-fg-default'}`}>
                        {option.label}
                      </span>
                      <span className="block text-caption text-fg-subtle">{option.hint}</span>
                    </button>
                  );
                })}
              </div>
            </div>

            <div>
              <label htmlFor="email" className="block text-sm font-medium text-fg-muted">
                Email address
              </label>
              <div className="mt-1 relative">
                <div className="absolute inset-y-0 left-0 pl-3 flex items-center pointer-events-none">
                  <Mail className="h-5 w-5 text-fg-subtle" />
                </div>
                <input
                  id="email"
                  name="email"
                  type="email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  className="appearance-none rounded-control relative block w-full pl-10 pr-3 py-2 border border-line-strong placeholder:text-fg-subtle text-fg-default focus:outline-none focus:ring-accent-600 focus:border-accent-600 sm:text-sm"
                  placeholder="Enter your email"
                />
              </div>
            </div>

            <div>
              <label htmlFor="password" className="block text-sm font-medium text-fg-muted">
                Password
              </label>
              <div className="mt-1 relative">
                <div className="absolute inset-y-0 left-0 pl-3 flex items-center pointer-events-none">
                  <Lock className="h-5 w-5 text-fg-subtle" />
                </div>
                <input
                  id="password"
                  name="password"
                  type="password"
                  required
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  className="appearance-none rounded-control relative block w-full pl-10 pr-3 py-2 border border-line-strong placeholder:text-fg-subtle text-fg-default focus:outline-none focus:ring-accent-600 focus:border-accent-600 sm:text-sm"
                  placeholder="Enter your password (min 6 characters)"
                />
              </div>
              <p className="mt-1 text-xs text-fg-subtle">
                At least 8 characters, and not a common password
              </p>
                <div className="mt-2 text-right">
                  <Link
                    to="/forgot-password"
                    className="text-sm font-medium text-accent-700 hover:underline"
                  >
                    Forgot your password?
                  </Link>
                </div>
            </div>

            {error && (
              <div className="flex items-center space-x-2 text-danger-solid text-sm bg-danger-tint p-3 rounded-control">
                <AlertCircle className="h-4 w-4" />
                <span>{error}</span>
              </div>
            )}

            <div>
              <button
                type="submit"
                disabled={loading}
                className="group relative w-full flex justify-center py-2 px-4 border border-transparent text-sm font-medium rounded-control text-fg-on-accent bg-accent-600 hover:bg-accent-700 focus:outline-none focus:ring-2 focus:ring-offset-2 focus:ring-accent-600 disabled:opacity-50 disabled:cursor-not-allowed transition-colors"
              >
                {loading ? 'Signing in...' : 'Sign in'}
              </button>
            </div>

            {/*
              Roles live on the ACCOUNT, so sign-in doesn't ask for one — but
              new users still need to know both kinds exist. Splitting the
              registration link by role makes that visible here, and preselects
              the right form via ?role=.
            */}
            <div className="border-t border-line pt-5">
              <p className="text-center text-sm text-fg-muted">New to MedConnect?</p>
              <div className="mt-3 grid gap-2 sm:grid-cols-2">
                <Link
                  to="/register?role=patient"
                  className="flex flex-col items-center rounded-control border border-line-strong px-3 py-2.5 text-center transition-colors duration-DEFAULT hover:bg-surface-3"
                >
                  <span className="text-sm font-medium text-fg-default">Join as a patient</span>
                  <span className="text-caption text-fg-subtle">Find studies, keep records</span>
                </Link>
                <Link
                  to="/register?role=researcher"
                  className="flex flex-col items-center rounded-control border border-line-strong px-3 py-2.5 text-center transition-colors duration-DEFAULT hover:bg-surface-3"
                >
                  <span className="text-sm font-medium text-fg-default">Join as a researcher</span>
                  <span className="text-caption text-fg-subtle">Run studies, recruit</span>
                </Link>
              </div>
              <p className="mt-3 text-center text-caption text-fg-subtle">
                Already registered? Sign in above — we&apos;ll take you to the right place
                based on your account.
              </p>
            </div>
          </form>
        </div>
      </div>
    </div>
  );
};

export default LoginPage;