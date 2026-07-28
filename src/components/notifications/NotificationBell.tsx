import React, { useState } from 'react';
import { Bell } from 'lucide-react';
import { useNotifications } from '../../features/notifications/queries';
import { useAuth } from '../../contexts/AuthContext';
import NotificationCenter from './NotificationCenter';

const NotificationBell: React.FC = () => {
  const { user } = useAuth();
  // Aggregated feed: contact requests, community join requests you moderate,
  // and study applicants. Reading only contact requests is what left a
  // moderator's bell empty while people waited to join their community.
  const { data } = useNotifications();
  const [showNotifications, setShowNotifications] = useState(false);

  // Only items needing a decision. A badge that also counts read-only updates
  // trains people to ignore it.
  const pendingCount = data?.actionableCount ?? 0;

  const handleClick = () => {
    setShowNotifications(true);
  };

  return (
    <>
      <button
        onClick={handleClick}
        className="relative p-2 text-fg-muted hover:text-fg-default transition-colors"
        aria-label="Notifications"
      >
        <Bell className="h-6 w-6" />
        {pendingCount > 0 && (
          <span className="absolute -top-1 -right-1 bg-danger-solid text-fg-on-accent text-xs rounded-full h-5 w-5 flex items-center justify-center font-medium">
            {pendingCount > 99 ? '99+' : pendingCount}
          </span>
        )}
      </button>

      <NotificationCenter
        isOpen={showNotifications}
        onClose={() => setShowNotifications(false)}
      />
    </>
  );
};

export default NotificationBell;
