import { apiClient } from '../../lib/apiClient';

/**
 * Password reset.
 *
 * `requestReset` resolves the same way whether or not the address is
 * registered — the backend deliberately returns an identical response. Do not
 * "improve" this by reporting "no account found": that would let anyone test
 * whether a given person uses a cancer-research platform.
 */
export async function requestPasswordReset(email: string): Promise<string> {
  const res = await apiClient<{ message: string }>('/password-reset/', {
    method: 'POST',
    body: { email: email.trim() },
  });
  return res.message;
}

export async function confirmPasswordReset(
  uid: string,
  token: string,
  password: string,
): Promise<string> {
  const res = await apiClient<{ message: string }>('/password-reset/confirm/', {
    method: 'POST',
    body: { uid, token, password },
  });
  return res.message;
}

export async function changePassword(
  currentPassword: string,
  newPassword: string,
): Promise<string> {
  const res = await apiClient<{ message: string }>('/password/change/', {
    method: 'POST',
    body: { current_password: currentPassword, new_password: newPassword },
  });
  return res.message;
}
