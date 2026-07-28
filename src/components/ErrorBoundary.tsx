import React from 'react';

/**
 * Catches render-time errors anywhere below it.
 *
 * Without this, one thrown error in any component unmounts the entire React
 * tree and the user is left staring at a blank white page with no explanation
 * — which is exactly what would have happened when ProfilePage referenced the
 * undefined `Check` icon before that bug was fixed.
 *
 * Error boundaries only catch errors during rendering, in lifecycle methods,
 * and in constructors below them. They do NOT catch errors in event handlers,
 * async code, or the boundary's own render — those still need try/catch.
 * TanStack Query surfaces async failures through `error`, so mutations and
 * queries are covered separately.
 *
 * Must be a class component: there is no hook equivalent of
 * componentDidCatch / getDerivedStateFromError.
 */

interface Props {
  children: React.ReactNode;
}

interface State {
  error: Error | null;
}

class ErrorBoundary extends React.Component<Props, State> {
  state: State = { error: null };

  static getDerivedStateFromError(error: Error): State {
    return { error };
  }

  componentDidCatch(error: Error, info: React.ErrorInfo) {
    // Replace with a real error reporter (Sentry, GlitchTip) before launch.
    // Do not send patient data — component stacks can contain rendered props.
    console.error('Unhandled render error:', error, info.componentStack);
  }

  handleReload = () => {
    // Full reload rather than clearing state: if the tree is corrupt enough to
    // throw, we want a clean slate rather than a partially recovered one.
    window.location.assign('/');
  };

  render() {
    if (!this.state.error) return this.props.children;

    return (
      <div className="min-h-screen flex items-center justify-center bg-surface-0 px-4">
        <div className="max-w-md w-full bg-surface-1 rounded-card shadow-card p-8 text-center">
          <h1 className="text-2xl font-bold text-fg-default mb-2">Something went wrong</h1>
          <p className="text-fg-muted mb-6">
            The page failed to load. Your data has not been affected.
          </p>

          {/* Only show the raw message in development — in production it can
              leak internal details to whoever is looking at the screen. */}
          {import.meta.env.DEV && (
            <pre className="text-left text-xs bg-surface-3 rounded p-3 mb-6 overflow-auto max-h-40">
              {this.state.error.message}
            </pre>
          )}

          <button
            onClick={this.handleReload}
            className="bg-accent-600 hover:bg-accent-700 text-fg-on-accent px-6 py-2 rounded-control font-medium transition-colors"
          >
            Return to home
          </button>
        </div>
      </div>
    );
  }
}

export default ErrorBoundary;
