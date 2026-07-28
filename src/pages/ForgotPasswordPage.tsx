import React, { useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowLeft, Heart, Mail } from 'lucide-react';
import { Button } from '../components/ui/Button';
import { requestPasswordReset } from '../features/auth/passwordApi';

/**
 * Request a password reset link.
 *
 * The success state is shown for ANY submitted address, matching the backend.
 * The copy is written carefully around that: "If that address is registered"
 * rather than "We've sent you an email", so it stays honest without confirming
 * whether an account exists.
 */
const ForgotPasswordPage: React.FC = () => {
  const [email, setEmail] = useState('');
  const [sent, setSent] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!email.trim()) {
      setError('Enter the email address you signed up with.');
      return;
    }
    setLoading(true);
    setError('');
    try {
      await requestPasswordReset(email);
      setSent(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Something went wrong. Try again.');
    } finally {
      setLoading(false);
    }
  };

  if (sent) {
    return (
      <div className="mx-auto flex min-h-[70vh] max-w-md flex-col justify-center px-4">
        <div className="rounded-card border border-line bg-surface-1 p-8 text-center">
          <Mail className="mx-auto h-10 w-10 text-accent-600" aria-hidden="true" />
          <h1 className="mt-4 text-title font-medium text-fg-default">Check your email</h1>
          <p className="mt-2 text-body text-fg-muted">
            If <span className="font-medium text-fg-default">{email.trim()}</span> is registered,
            we&apos;ve sent a link to reset your password. It expires in three hours.
          </p>
          <p className="mt-4 text-sm text-fg-subtle">
            Nothing arrived? Check your spam folder, or{' '}
            <button
              onClick={() => setSent(false)}
              className="font-medium text-accent-700 underline"
            >
              try a different address
            </button>
            .
          </p>
          <Link
            to="/login"
            className="mt-6 inline-flex items-center gap-1.5 text-sm font-medium text-accent-700 hover:underline"
          >
            <ArrowLeft className="h-4 w-4" aria-hidden="true" />
            Back to sign in
          </Link>
        </div>
      </div>
    );
  }

  return (
    <div className="mx-auto flex min-h-[70vh] max-w-md flex-col justify-center px-4">
      <div className="mb-6 text-center">
        <Heart className="mx-auto h-9 w-9 text-accent-600" aria-hidden="true" />
        <h1 className="mt-3 text-title font-medium text-fg-default">Reset your password</h1>
        <p className="mt-2 text-body text-fg-muted">
          Enter the email you signed up with and we&apos;ll send you a link.
        </p>
      </div>

      <form
        onSubmit={handleSubmit}
        className="rounded-card border border-line bg-surface-1 p-6 space-y-4"
      >
        <div>
          <label htmlFor="email" className="block text-sm font-medium text-fg-muted">
            Email address
          </label>
          <input
            id="email"
            type="email"
            autoComplete="email"
            autoFocus
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            placeholder="name@example.com"
            className="mt-1 h-10 w-full rounded-control border border-line-strong px-3 text-body"
          />
        </div>

        {error && (
          <p role="alert" className="rounded-control bg-danger-tint px-3 py-2 text-sm text-danger-solid">
            {error}
          </p>
        )}

        <Button type="submit" variant="primary" fullWidth loading={loading}>
          Send reset link
        </Button>

        <Link
          to="/login"
          className="flex items-center justify-center gap-1.5 text-sm font-medium text-fg-muted hover:text-fg-default"
        >
          <ArrowLeft className="h-4 w-4" aria-hidden="true" />
          Back to sign in
        </Link>
      </form>
    </div>
  );
};

export default ForgotPasswordPage;
