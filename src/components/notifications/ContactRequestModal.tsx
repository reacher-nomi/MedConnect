import React, { useState } from 'react';
import { X, Send, User, MessageCircle } from 'lucide-react';
import { useSendContactRequest } from '../../features/notifications/queries';
import { useAuth } from '../../contexts/AuthContext';

interface ContactRequestModalProps {
  isOpen: boolean;
  onClose: () => void;
  patientId: string;
  patientName: string;
  patientCondition?: string;
}

const ContactRequestModal: React.FC<ContactRequestModalProps> = ({
  isOpen,
  onClose,
  patientId,
  patientName,
  patientCondition
}) => {
  const { user } = useAuth();
  const sendMutation = useSendContactRequest();
  const [message, setMessage] = useState('');
  // Derived from the mutation rather than tracked by hand.
  const isSending = sendMutation.isPending;
  const [error, setError] = useState('');

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    
    if (!message.trim()) {
      setError('Please enter a message');
      return;
    }

    if (user?.userType !== 'researcher') {
      setError('Only researchers can send contact requests');
      return;
    }

    setError('');

    try {
      await sendMutation.mutateAsync({ patientId, message: message.trim() });
      setMessage('');
      onClose();
    } catch (err) {
      // Show the backend's reason — e.g. "You have already sent a contact
      // request to this patient" — instead of a blanket retry message.
      setError(err instanceof Error ? err.message : 'Failed to send contact request.');
    }
  };

  const handleClose = () => {
    setMessage('');
    setError('');
    onClose();
  };

  if (!isOpen) return null;

  return (
    <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-50 p-4">
      <div className="bg-surface-1 rounded-card max-w-md w-full">
        {/* Header */}
        <div className="p-6 border-b border-line flex items-center justify-between">
          <div className="flex items-center space-x-3">
            <MessageCircle className="h-6 w-6 text-accent-600" />
            <h3 className="text-xl font-semibold text-fg-default">Send Contact Request</h3>
          </div>
          <button onClick={handleClose} className="text-fg-subtle hover:text-fg-muted">
            <X className="h-6 w-6" />
          </button>
        </div>

        {/* Content */}
        <form onSubmit={handleSubmit} className="p-6 space-y-4">
          {/* Patient Info */}
          <div className="bg-accent-50 border border-line rounded-card p-4">
            <div className="flex items-center space-x-2 mb-2">
              <User className="h-5 w-5 text-accent-600" />
              <span className="font-medium text-fg-default">{patientName}</span>
            </div>
            {patientCondition && (
              <p className="text-sm text-fg-muted">Condition: {patientCondition}</p>
            )}
            <p className="text-sm text-fg-muted mt-1">
              This patient will receive your contact request and can choose to accept or decline it.
            </p>
          </div>

          {/* Message Input */}
          <div>
            <label htmlFor="message" className="block text-sm font-medium text-fg-muted mb-2">
              Message to Patient
            </label>
            <textarea
              id="message"
              value={message}
              onChange={(e) => setMessage(e.target.value)}
              rows={4}
              className="w-full px-3 py-2 border border-line-strong rounded-control focus:outline-none focus:ring-1 focus:ring-accent-600 focus:border-accent-600"
              placeholder="Introduce yourself and explain why you'd like to contact this patient..."
              required
            />
            <p className="text-xs text-fg-subtle mt-1">
              Be professional and explain your research interests or how you can help.
            </p>
          </div>

          {/* Error Message */}
          {error && (
            <div className="text-danger-solid text-sm bg-danger-tint border border-line rounded-control p-3">
              {error}
            </div>
          )}

          {/* Action Buttons */}
          <div className="flex justify-end space-x-3 pt-4">
            <button
              type="button"
              onClick={handleClose}
              className="px-4 py-2 text-fg-muted bg-surface-3 rounded-control hover:bg-surface-3 transition-colors"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={isSending || !message.trim()}
              className="flex items-center space-x-2 px-4 py-2 bg-accent-600 text-fg-on-accent rounded-control hover:bg-accent-700 transition-colors disabled:opacity-50"
            >
              {isSending ? (
                <>
                  <div className="animate-spin rounded-full h-4 w-4 border-b-2 border-white"></div>
                  <span>Sending...</span>
                </>
              ) : (
                <>
                  <Send className="h-4 w-4" />
                  <span>Send Request</span>
                </>
              )}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};

export default ContactRequestModal;
