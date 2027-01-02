import { apiClient } from '../../lib/apiClient';

/**
 * Private patient–researcher messages and the patient's sharing choices.
 * Backend: medconnect_app/messaging_views.py and sharing.py.
 */

/** What a researcher may see about a patient. `shared` holds only what the patient ticked. */
export interface PatientCard {
  id: number;
  displayName: string;
  ageRange: string | null;
  gender: string | null;
  condition: string | null;
  contactStatus: 'none' | 'pending' | 'accepted' | 'declined';
  contactRequestId: number | null;
  conversationId: number | null;
  shared: {
    age?: number;
    medicalConditions?: string;
    allergies?: string;
    familyHistory?: string;
    bloodType?: string;
    heightCm?: number | null;
    weightKg?: number | null;
    email?: string;
    phone?: string;
  };
}

export type ConversationPartner =
  | { role: 'patient'; name: string; patient: PatientCard }
  | { role: 'researcher'; name: string; title: string; institution: string; specialization: string };

export interface ChatMessage {
  id: number;
  body: string;
  mine: boolean;
  createdAt: string;
  readAt: string | null;
}

export interface Conversation {
  id: number;
  with: ConversationPartner;
  closed: boolean;
  closedAt: string | null;
  unread: number;
  lastMessage: ChatMessage | null;
  createdAt: string;
  /** Only for the patient: keys they currently share. */
  sharedFields: string[] | null;
  contactRequestId: number;
}

export interface ShareableField {
  key: string;
  label: string;
}

export async function getConversations(): Promise<Conversation[]> {
  const res = await apiClient<{ conversations: Conversation[] }>('/conversations/');
  return res.conversations ?? [];
}

export async function getThread(
  conversationId: number,
): Promise<{ conversation: Conversation; messages: ChatMessage[]; hasMore: boolean }> {
  return apiClient(`/conversations/${conversationId}/messages/`);
}

export async function sendMessage(conversationId: number, body: string): Promise<ChatMessage> {
  const res = await apiClient<{ message: ChatMessage }>(
    `/conversations/${conversationId}/messages/`,
    { method: 'POST', body: { body } },
  );
  return res.message;
}

export async function closeConversation(conversationId: number): Promise<void> {
  await apiClient(`/conversations/${conversationId}/close/`, { method: 'POST' });
}

export async function getShareableFields(): Promise<ShareableField[]> {
  const res = await apiClient<{ fields: ShareableField[] }>('/sharing/fields/');
  return res.fields ?? [];
}

export async function updateSharing(contactRequestId: number, sharedFields: string[]): Promise<void> {
  await apiClient(`/contact-request/${contactRequestId}/sharing/`, {
    method: 'PUT',
    body: { shared_fields: sharedFields },
  });
}
