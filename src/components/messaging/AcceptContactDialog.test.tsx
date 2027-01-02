import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { ToastProvider } from '../ui/Toast';
import { AcceptContactDialog } from './AcceptContactDialog';

function json(body: unknown, status = 200) {
  return Promise.resolve(
    new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } }),
  );
}

const FIELDS = {
  success: true,
  fields: [
    { key: 'name', label: 'Your name' },
    { key: 'allergies', label: 'Allergies' },
    { key: 'email', label: 'Your email address' },
  ],
};

function setup() {
  const fetchMock = vi.fn((url: string, init?: RequestInit) => {
    if (url.endsWith('/sharing/fields/')) return json(FIELDS);
    if (url.endsWith('/csrf/')) return json({ success: true, csrfToken: 't' });
    if (url.includes('/respond/')) {
      return json({ success: true, contact_request: { id: 5, conversation_id: 9 }, _body: init?.body });
    }
    return json({ success: true });
  });
  vi.stubGlobal('fetch', fetchMock);
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={qc}>
      <ToastProvider>
        <MemoryRouter initialEntries={['/dashboard']}>
          <Routes>
            <Route
              path="/dashboard"
              element={
                <AcceptContactDialog
                  request={{ id: '5', researcherName: 'Dr Ada', message: 'Hello' }}
                  onClose={() => {}}
                />
              }
            />
            <Route path="/messages/:id" element={<p>chat page</p>} />
          </Routes>
        </MemoryRouter>
      </ToastProvider>
    </QueryClientProvider>,
  );
  return fetchMock;
}

describe('AcceptContactDialog', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('starts with nothing shared: sharing is opt-in', async () => {
    setup();
    const boxes = await screen.findAllByRole('checkbox');
    expect(boxes).toHaveLength(3);
    boxes.forEach((b) => expect(b).not.toBeChecked());
  });

  it('sends exactly the ticked details and opens the chat', async () => {
    const fetchMock = setup();
    await userEvent.click(await screen.findByLabelText('Allergies'));
    await userEvent.click(screen.getByRole('button', { name: /accept and open chat/i }));

    await screen.findByText('chat page');
    const call = fetchMock.mock.calls.find(([url]) => String(url).includes('/respond/'))!;
    expect(JSON.parse(String(call[1]!.body))).toEqual({
      response: 'accept',
      shared_fields: ['allergies'],
    });
  });

  it('shows who is asking and their message', async () => {
    setup();
    expect(await screen.findByText('Accept Dr Ada?')).toBeInTheDocument();
    await waitFor(() => expect(screen.getByText(/Hello/)).toBeInTheDocument());
  });
});
