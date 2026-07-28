import { apiClient } from '../../lib/apiClient';

/**
 * Data-subject rights, wired to the UI.
 *
 * The endpoints existed but were unreachable from the app — which makes them
 * legally useless. A right you cannot exercise is not a right; GDPR Art. 12
 * requires the controller to *facilitate* these, not merely to have built them.
 */

export interface AccessLogEntry {
  when: string;
  action: string;
  resource: string;
  by: string;
}

/** Art. 15/20 — download everything held about you, as JSON. */
export async function exportMyData(): Promise<void> {
  const res = await apiClient<{ data: unknown }>('/me/export/');

  // Build the file client-side rather than navigating to the endpoint, so the
  // request still carries session credentials and the CSRF-safe wrapper.
  const blob = new Blob([JSON.stringify(res.data, null, 2)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `medconnect-my-data-${new Date().toISOString().slice(0, 10)}.json`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  // Without this the blob stays in memory for the life of the tab.
  URL.revokeObjectURL(url);
}

/** Art. 15 — who has looked at your data. */
export async function getMyAccessLog(): Promise<AccessLogEntry[]> {
  const res = await apiClient<{ entries: AccessLogEntry[] }>('/me/access-log/');
  return res.entries ?? [];
}

/** Art. 17 — right to erasure. Irreversible; requires the account password. */
export async function deleteMyAccount(password: string): Promise<void> {
  await apiClient('/me/delete/', {
    method: 'POST',
    body: { password, confirm: 'DELETE' },
  });
}
