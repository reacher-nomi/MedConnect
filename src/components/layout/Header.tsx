import React, { useEffect, useRef, useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { Heart, LogOut, Menu, User, X } from 'lucide-react';
import clsx from 'clsx';
import { useConversations } from '../../features/messaging/queries';
import { useAuth } from '../../contexts/AuthContext';
import NotificationBell from '../notifications/NotificationBell';
import { ThemeToggle } from '../ui/ThemeToggle';

/**
 * Site header with working mobile navigation.
 *
 * The previous version had `hidden md:flex` on the only nav and no mobile
 * menu behind it — so below 768px an authenticated user could not reach
 * Dashboard, Communities, Search or Profile at all except by typing URLs.
 * For an app whose patients are plausibly on phones, that was the main path
 * being broken rather than a polish item.
 *
 * The glass treatment lives here and only here: chrome, never over clinical
 * values. `.glass-chrome` falls back to a solid surface where backdrop-filter
 * is unsupported or the user has asked to reduce transparency.
 */

const NAV = [
  { to: '/dashboard', label: 'Dashboard' },
  { to: '/search', label: 'Search', patientLabel: 'Find studies', researcherLabel: 'Find patients' },
  { to: '/community', label: 'Communities', matchPrefix: true },
  { to: '/messages', label: 'Messages', matchPrefix: true },
  { to: '/profile', label: 'Profile' },
];

/** Small count beside "Messages" so a new message is visible from any page. */
function UnreadDot({ count }: { count: number }) {
  if (!count) return null;
  return (
    <span className="ml-1.5 inline-flex min-w-[1.25rem] items-center justify-center rounded-full bg-accent-600 px-1.5 text-caption font-medium text-fg-on-accent">
      {count > 9 ? '9+' : count}
      <span className="sr-only"> unread</span>
    </span>
  );
}

const Header: React.FC = () => {
  const { user, logout, isAuthenticated } = useAuth();
  const { data: conversations } = useConversations(isAuthenticated);
  const unread = (conversations ?? []).reduce((sum, c) => sum + c.unread, 0);
  const location = useLocation();
  const navigate = useNavigate();
  const [menuOpen, setMenuOpen] = useState(false);
  const menuButtonRef = useRef<HTMLButtonElement>(null);

  // Close the menu on navigation, otherwise it stays open over the new page.
  useEffect(() => {
    setMenuOpen(false);
  }, [location.pathname]);

  // Escape closes the menu and returns focus to the trigger — the same
  // contract the Dialog primitive provides.
  useEffect(() => {
    if (!menuOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setMenuOpen(false);
        menuButtonRef.current?.focus();
      }
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [menuOpen]);

  const handleLogout = async () => {
    try {
      await logout();
    } catch {
      // A failed logout must not look like a successful one — the session is
      // still live on the server. Reload so nothing stale remains on screen
      // and the user can see their real state.
      window.location.assign('/');
      return;
    }
    navigate('/');
  };

  const labelFor = (item: (typeof NAV)[number]) => {
    if (item.to !== '/search') return item.label;
    return user?.role === 'patient' ? item.patientLabel! : item.researcherLabel!;
  };

  const isActive = (item: (typeof NAV)[number]) =>
    item.matchPrefix ? location.pathname.startsWith(item.to) : location.pathname === item.to;

  return (
    <header className="glass-chrome sticky top-0 z-40 border-b border-line">
      {/* Keyboard users can jump past the nav instead of tabbing through it. */}
      <a
        href="#main"
        className="sr-only-focusable absolute left-4 top-3 z-50 rounded-control bg-accent-600 px-4 py-2 text-sm font-medium text-fg-on-accent"
      >
        Skip to content
      </a>

      <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
        <div className="flex h-16 items-center justify-between">
          <div className="flex items-center gap-8">
            <Link to="/" className="flex items-center gap-2">
              <Heart className="h-7 w-7 text-accent-600" aria-hidden="true" />
              <span className="text-xl font-medium text-fg-default">MedConnect</span>
            </Link>

            {isAuthenticated && (
              <nav className="hidden items-center gap-1 md:flex" aria-label="Main">
                {NAV.map((item) => (
                  <Link
                    key={item.to}
                    to={item.to}
                    aria-current={isActive(item) ? 'page' : undefined}
                    className={clsx(
                      'rounded-control px-3 py-2 text-sm font-medium transition-colors',
                      isActive(item)
                        ? 'bg-accent-50 text-accent-700'
                        : 'text-fg-muted hover:bg-surface-3',
                    )}
                  >
                    {labelFor(item)}
                    {item.to === '/messages' && <UnreadDot count={unread} />}
                  </Link>
                ))}
              </nav>
            )}
          </div>

          <div className="flex items-center gap-2">
            {isAuthenticated ? (
              <>
                <NotificationBell />

                <div className="hidden md:block">
                  <ThemeToggle compact />
                </div>

                <div className="hidden items-center gap-3 md:flex">
                  <div className="flex items-center gap-2">
                    <User className="h-5 w-5 text-fg-subtle" aria-hidden="true" />
                    <span className="text-sm text-fg-muted">
                      {user?.firstName} {user?.lastName}
                    </span>
                    <span className="rounded-full bg-accent-50 px-2 py-0.5 text-caption font-medium capitalize text-accent-800">
                      {user?.role}
                    </span>
                  </div>
                  <button
                    onClick={handleLogout}
                    aria-label="Sign out"
                    className="rounded-control p-2 text-fg-subtle transition-colors hover:bg-surface-3 hover:text-danger-solid"
                  >
                    <LogOut className="h-5 w-5" aria-hidden="true" />
                  </button>
                </div>

                <button
                  ref={menuButtonRef}
                  onClick={() => setMenuOpen((o) => !o)}
                  aria-expanded={menuOpen}
                  aria-controls="mobile-nav"
                  aria-label={menuOpen ? 'Close menu' : 'Open menu'}
                  className="rounded-control p-2 text-fg-muted transition-colors hover:bg-surface-3 md:hidden"
                >
                  {menuOpen ? (
                    <X className="h-6 w-6" aria-hidden="true" />
                  ) : (
                    <Menu className="h-6 w-6" aria-hidden="true" />
                  )}
                </button>
              </>
            ) : (
              <div className="flex items-center gap-2">
                <div className="hidden sm:block">
                  <ThemeToggle compact />
                </div>
                <Link
                  to="/login"
                  className="rounded-control px-3 py-2 text-sm font-medium text-fg-muted transition-colors hover:bg-surface-3"
                >
                  Sign in
                </Link>
                <Link
                  to="/register"
                  className="rounded-control bg-accent-600 px-4 py-2 text-sm font-medium text-fg-on-accent transition-colors hover:bg-accent-700"
                >
                  Get started
                </Link>
              </div>
            )}
          </div>
        </div>
      </div>

      {/*
        Rendered in the normal flow rather than as an overlay: it pushes content
        down, so there is no scroll-locking to manage and no risk of trapping
        someone behind a panel that failed to close.
      */}
      {isAuthenticated && menuOpen && (
        <nav
          id="mobile-nav"
          aria-label="Main"
          className="border-t border-line bg-surface-1 px-4 py-3 md:hidden"
        >
          <div className="flex flex-col gap-1">
            {NAV.map((item) => (
              <Link
                key={item.to}
                to={item.to}
                aria-current={isActive(item) ? 'page' : undefined}
                className={clsx(
                  // 44px min height — comfortably hittable with a thumb.
                  'flex min-h-[44px] items-center rounded-control px-3 text-body font-medium transition-colors',
                  isActive(item) ? 'bg-accent-50 text-accent-700' : 'text-fg-muted hover:bg-surface-3',
                )}
              >
                {labelFor(item)}
                {item.to === '/messages' && <UnreadDot count={unread} />}
              </Link>
            ))}
          </div>

          <div className="mt-3 border-t border-line pt-3">
            <p className="mb-2 text-caption font-medium text-fg-subtle">Appearance</p>
            <ThemeToggle />
          </div>

          <div className="mt-3 flex items-center justify-between border-t border-line pt-3">
            <div className="min-w-0">
              <p className="truncate text-sm font-medium text-fg-default">
                {user?.firstName} {user?.lastName}
              </p>
              <p className="text-caption capitalize text-fg-subtle">{user?.role}</p>
            </div>
            <button
              onClick={handleLogout}
              className="flex min-h-[44px] items-center gap-2 rounded-control px-3 text-sm font-medium text-danger-solid transition-colors hover:bg-danger-tint"
            >
              <LogOut className="h-5 w-5" aria-hidden="true" />
              Sign out
            </button>
          </div>
        </nav>
      )}
    </header>
  );
};

export default Header;
