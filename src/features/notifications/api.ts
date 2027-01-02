import { apiClient } from '../../lib/apiClient';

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
  | 'study_decision'
  | 'message';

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

/** One contact request as the dashboards use it (camelCase). */
export interface ContactRequestItem {
  id: string;
  type: 'sent' | 'received';
  researcherId?: string;
  researcherName?: string;
  patientId?: string;
  patientName?: string;
  message: string;
  status: 'pending' | 'accepted' | 'declined';
  /** Patient side: which details they share with this researcher. */
  sharedFields: string[];
  /** Set once accepted: the private chat that accepting opened. */
  conversationId: number | null;
  createdAt: string;
}

interface ContactRequestDto {
  id: number;
  type: 'sent' | 'received';
  researcher_name?: string;
  researcher_id?: number;
  patient_name?: string;
  patient_id?: number;
  message: string;
  status: ContactRequestItem['status'];
  shared_fields?: string[];
  conversation_id?: number | null;
  created_at: string;
}

/**
 * The backend sends snake_case; the dashboards read camelCase. Without this
 * mapping the card showed "A researcher" because `researcherName` was never set.
 */
export async function getContactRequests(): Promise<ContactRequestItem[]> {
  const res = await apiClient<{ contact_requests: ContactRequestDto[] }>('/contact-requests/');
  return (res.contact_requests ?? []).map((r) => ({
    id: String(r.id),
    type: r.type,
    researcherId: r.researcher_id != null ? String(r.researcher_id) : undefined,
    researcherName: r.researcher_name,
    patientId: r.patient_id != null ? String(r.patient_id) : undefined,
    patientName: r.patient_name,
    message: r.message,
    status: r.status,
    sharedFields: r.shared_fields ?? [],
    conversationId: r.conversation_id ?? null,
    createdAt: r.created_at,
  }));
}

export async function sendContactRequest(patientId: string, message: string): Promise<void> {
  await apiClient(`/contact-request/${patientId}/`, { method: 'POST', body: { message } });
}

/**
 * Accept (with the details the patient chose to share) or decline.
 * Accepting opens a private conversation; its id is returned so the UI can go there.
 */
export async function respondToContactRequest(
  requestId: string,
  response: 'accept' | 'decline',
  sharedFields: string[] = [],
): Promise<{ conversationId: number | null }> {
  const res = await apiClient<{ contact_request: { conversation_id: number | null } }>(
    `/contact-request/${requestId}/respond/`,
    {
      method: 'PUT',
      body: response === 'accept' ? { response, shared_fields: sharedFields } : { response },
    },
  );
  return { conversationId: res.contact_request?.conversation_id ?? null };
}
