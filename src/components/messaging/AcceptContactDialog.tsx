import React, { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { MessageCircle } from 'lucide-react';
import { Dialog } from '../ui/Dialog';
import { Button } from '../ui/Button';
import { useToast } from '../ui/Toast';
import { useRespondToContactRequest } from '../../features/notifications/queries';
import { ShareDetailsPicker } from './ShareDetailsPicker';

interface Props {
  /** The contact request being accepted, or null when closed. */
  request: { id: string; researcherName?: string; message?: string } | null;
  onClose: () => void;
}

/**
 * Accepting a contact request is a consent decision, so it is its own step:
 * the patient sees who is asking, ticks what to share, and only then accepts.
 * Accepting opens a private chat and takes the patient straight to it.
 */
export function AcceptContactDialog({ request, onClose }: Props) {
  const [shared, setShared] = useState<string[]>([]);
  const respond = useRespondToContactRequest();
  const toast = useToast();
  const navigate = useNavigate();

  const close = () => {
    setShared([]);
    onClose();
  };

  const accept = async () => {
    if (!request) return;
    try {
      const { conversationId } = await respond.mutateAsync({
        requestId: request.id,
        response: 'accept',
        sharedFields: shared,
      });
      toast.success('Request accepted', 'You can now message each other.');
      close();
      if (conversationId) navigate(`/messages/${conversationId}`);
    } catch (err) {
      toast.error('Could not accept', err instanceof Error ? err.message : undefined);
    }
  };

  return (
    <Dialog
      open={request != null}
      onOpenChange={(o) => !o && close()}
      title={`Accept ${request?.researcherName || 'this researcher'}?`}
      description="Accepting opens a private chat. You decide what they can see about you."
      footer={
        <>
          <Button variant="secondary" onClick={close}>
            Cancel
          </Button>
          <Button variant="primary" loading={respond.isPending} onClick={accept}>
            <MessageCircle className="h-4 w-4" aria-hidden="true" />
            Accept and open chat
          </Button>
        </>
      }
    >
      {request?.message && (
        <p className="mb-4 rounded-control bg-surface-3 px-3 py-2 text-footnote text-fg-muted">
          “{request.message}”
        </p>
      )}
      <ShareDetailsPicker value={shared} onChange={setShared} disabled={respond.isPending} />
    </Dialog>
  );
}
