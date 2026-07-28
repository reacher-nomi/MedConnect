import React, { useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { AlertTriangle, Check, Heart } from 'lucide-react';
import { Button } from '../components/ui/Button';
import { useToast } from '../components/ui/Toast';
import { confirmPasswordReset } from '../features/auth/passwordApi';

/**
 * Choose a new password, landed on from the emailed link.
 *
 * uid and token come from the query string. They're read once and never
 * displayed — a token echoed into the DOM can end up in a screenshot or a
 * bug report.
 */
const ResetPasswordPage: React.FC = () => {
  const [params] = useSearchParams();
  const navigate = useNavigate();
  const toast = useToast();

  const uid = params.get('uid') ?? '';
  const token = params.get('token') ?? '';

  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  const linkMissing = !uid || !token;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (password !== confirm) {
      setError('The two passwords do not match.');
      return;
    }
    setLoading(true);
    setError('');
    try {
      await confirmPasswordReset(uid, token, password);
      toast.success('Password updated', 'You can sign in with your new password.');
      navigate('/login', { replace: true });
    } catch (err) {
      // Backend explains whether the link expired or the password was rejected.
      setError(err instanceof Error ? err.message : 'Could not reset your password.');
    } finally {
      setLoading(false);
    }
  };

  if (linkMissing) {
    return (
      <div className="mx-auto flex min-h-[70vh] max-w-md flex-col justify-center px-4">
        <div className="rounded-card border border-line bg-surface-1 p-8 text-center">
          <AlertTriangle className="mx-auto h-10 w-10 text-warning-solid" aria-hidden="true" />
          <h1 className="mt-4 text-title font-medium text-fg-default">This link is incomplete</h1>
          <p className="mt-2 text-body text-fg-muted">
            Open the link directly from the email, or request a new one.
          </p>
          <Link
            to="/forgot-password"
            className="mt-5 inline-block font-medium text-accent-700 hover:underline"
          >
            Request a new link
          </Link>
        </div>
      </div>
    );
  }

  return (
    <div className="mx-auto flex min-h-[70vh] max-w-md flex-col justify-center px-4">
      <div className="mb-6 text-center">
        <Heart className="mx-auto h-9 w-9 text-accent-600" aria-hidden="true" />
        <h1 className="mt-3 text-title font-medium text-fg-default">Choose a new password</h1>
      </div>

      <form
        onSubmit={handleSubmit}
        className="space-y-4 rounded-card border border-line bg-surface-1 p-6"
      >
        <div>
          <label htmlFor="password" className="block text-sm font-medium text-fg-muted">
            New password
          </label>
          <input
            id="password"
            type="password"
            // Tells password managers to offer to save the new value.
            autoComplete="new-password"
            autoFocus
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            className="mt-1 h-10 w-full rounded-control border border-line-strong px-3 text-body"
          />
          {/* Stating the rules up front beats failing on submit. */}
          <ul className="mt-2 space-y-1 text-sm text-fg-muted">
            <li className={password.length >= 8 ? 'text-success-solid' : ''}>
              {password.length >= 8 && <Check className="mr-1 inline h-4 w-4" aria-hidden="true" />}
              At least 8 characters
            </li>
            <li>Not a common password, and not all numbers</li>
            <li>Not too similar to your name or email</li>
          </ul>
        </div>

        <div>
          <label htmlFor="confirm" className="block text-sm font-medium text-fg-muted">
            Confirm new password
          </label>
          <input
            id="confirm"
            type="password"
            autoComplete="new-password"
            value={confirm}
            onChange={(e) => setConfirm(e.target.value)}
            className="mt-1 h-10 w-full rounded-control border border-line-strong px-3 text-body"
          />
        </div>

        {error && (
          <p role="alert" className="rounded-control bg-danger-tint px-3 py-2 text-sm text-danger-solid">
            {error}
          </p>
        )}

        <Button
          type="submit"
          variant="primary"
          fullWidth
          loading={loading}
          disabled={!password || !confirm}
        >
          Update password
        </Button>
      </form>
    </div>
  );
};

export default ResetPasswordPage;
