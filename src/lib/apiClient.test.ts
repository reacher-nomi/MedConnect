import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

// Fake fetch responses in the order the real app would see them.
function json(status: number, body: unknown) {
  return Promise.resolve(
    new Response(JSON.stringify(body), {
      status,
      headers: { 'Content-Type': 'application/json' },
    }),
  );
}

describe('apiClient CSRF recovery', () => {
  beforeEach(() => vi.resetModules()); // fresh module = empty token memo
  afterEach(() => vi.unstubAllGlobals());

  it('refreshes a stale token and retries a failed save once', async () => {
    const fetchMock = vi
      .fn()
      .mockImplementationOnce(() => json(200, { success: true, csrfToken: 'old' })) // GET /csrf/
      .mockImplementationOnce(() =>
        json(403, { success: false, code: 'csrf_failed', message: 'expired' }),
      ) // POST with old token
      .mockImplementationOnce(() => json(200, { success: true, csrfToken: 'new' })) // GET /csrf/
      .mockImplementationOnce(() => json(200, { success: true, id: 7 })); // retried POST
    vi.stubGlobal('fetch', fetchMock);
    const { apiClient } = await import('./apiClient');

    const result = await apiClient<{ id: number }>('/appointments/create/', {
      method: 'POST',
      body: { doctor_name: 'Dr A' },
    });

    expect(result.id).toBe(7);
    expect(fetchMock).toHaveBeenCalledTimes(4);
    const retryHeaders = new Headers(fetchMock.mock.calls[3][1].headers);
    expect(retryHeaders.get('X-CSRFToken')).toBe('new');
  });

  it('retries only once, so a permanent failure still reaches the caller', async () => {
    const fetchMock = vi
      .fn()
      .mockImplementationOnce(() => json(200, { csrfToken: 'a' }))
      .mockImplementationOnce(() => json(403, { code: 'csrf_failed', message: 'x' }))
      .mockImplementationOnce(() => json(200, { csrfToken: 'b' }))
      .mockImplementationOnce(() => json(403, { code: 'csrf_failed', message: 'still bad' }));
    vi.stubGlobal('fetch', fetchMock);
    const { apiClient, ApiError } = await import('./apiClient');

    await expect(apiClient('/profile/update/', { method: 'PUT', body: {} })).rejects.toBeInstanceOf(
      ApiError,
    );
    expect(fetchMock).toHaveBeenCalledTimes(4);
  });

  it('does not retry an ordinary 403 (permission denied)', async () => {
    const fetchMock = vi
      .fn()
      .mockImplementationOnce(() => json(200, { csrfToken: 'a' }))
      .mockImplementationOnce(() => json(403, { success: false, message: 'Not allowed' }));
    vi.stubGlobal('fetch', fetchMock);
    const { apiClient } = await import('./apiClient');

    await expect(apiClient('/studies/1/', { method: 'DELETE' })).rejects.toThrow('Not allowed');
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });
});
