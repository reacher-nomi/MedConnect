import { apiClient } from '../../lib/apiClient';
import type { ContactRequest } from '../../types/data';

/**
 * Notifications.
 *
 * `/api/notifications/` aggregates every "someone is waiting on you" source:
 * contact requests, community join requests you moderate, and study applicants.
 * The bell previously read only contact requests, so a moderator with five
 * pending join requests saw an empty bell.
 */

export type NotificationKind =
  | 'contact_request'
  | 'contact_response'
  | 'join_request'
  | 'join_approved'
  | 'study_applicant'
  | 'study_decision';

export interface AppNotification {
  id: string;
  kind: NotificationKind;
  title: string;
  body: string;
  actionUrl: string;
  createdAt: string | null;
  /** True when the user must decide something. Only these count on the badge. */
  actionable: boolean;
}

export async function getNotifications(): Promise<{
  notifications: AppNotification[];
  actionableCount: number;
}> {
  const res = await apiClient<{
    notifications: AppNotification[];
    actionableCount: number;
  }>('/notifications/');
  return {
    notifications: res.notifications ?? [],
    actionableCount: res.actionableCount ?? 0,
  };
}

// --- Contact requests (still used directly by the dashboards) ---------------

export async function getContactRequests(): Promise<ContactRequest[]> {
  const res = await apiClient<{ contact_requests: ContactRequest[] }>('/contact-requests/');
  return res.contact_requests ?? [];
}

export async function sendContactRequest(patientId: string, message: string): Promise<void> {
  await apiClient(`/contact-request/${patientId}/`, { method: 'POST', body: { message } });
}

export async function respondToContactRequest(
  requestId: string,
  response: 'accept' | 'decline',
): Promise<void> {
  await apiClient(`/contact-request/${requestId}/respond/`, {
    method: 'POST',
    body: { response },
  });
}
