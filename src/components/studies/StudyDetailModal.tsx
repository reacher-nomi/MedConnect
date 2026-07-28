import React, { useState } from 'react';
import { X, MapPin, Calendar, Users, Phone, Mail, FileText, CheckCircle, AlertCircle } from 'lucide-react';
import { useToast } from '../ui/Toast';
import { ClinicalTrial } from '../../types/data';

interface StudyDetailModalProps {
  isOpen: boolean;
  onClose: () => void;
  study: ClinicalTrial | null;
  onApply: (studyId: string) => Promise<void>;
  userType?: 'patient' | 'researcher';
  participationStatus?: string;
}

const StudyDetailModal: React.FC<StudyDetailModalProps> = ({
  isOpen,
  onClose,
  study,
  onApply,
  userType,
  participationStatus
}) => {
  const [applying, setApplying] = useState(false);
  const [applyError, setApplyError] = useState<string>('');
  const toast = useToast();

  if (!isOpen || !study) return null;

  const contact = study.contactInfo || { name: '', email: '', phone: '' };
  const startDateText = study.startDate ? new Date(study.startDate).toLocaleDateString() : 'Not specified';
  const completionDateText = study.estimatedCompletionDate ? new Date(study.estimatedCompletionDate).toLocaleDateString() : 'Not specified';
  const eligibilityText = Array.isArray(study.eligibilityCriteria)
    ? (study.eligibilityCriteria as string[]).join('\n')
    : (study.eligibilityCriteria || 'Not specified');
  const primaryEndpointText = study.primaryEndpoint || 'Not specified';

  const handleApply = async () => {
    setApplying(true);
    setApplyError('');
    
    try {
      await onApply(study.id);
      toast.success('Application sent', 'The research team will be in touch.');
      onClose();
    } catch (error: any) {
      setApplyError(error.message || 'Failed to apply to study');
    } finally {
      setApplying(false);
    }
  };

  const getStatusColor = (status: string) => {
    switch (status) {
      case 'recruiting':
        return 'bg-success-tint text-success-solid';
      case 'in_progress':
        return 'bg-accent-50 text-accent-800';
      case 'completed':
        return 'bg-surface-3 text-fg-default';
      case 'cancelled':
        return 'bg-danger-tint text-danger-solid';
      default:
        return 'bg-surface-3 text-fg-default';
    }
  };

  const getParticipationStatusColor = (status: string) => {
    switch (status) {
      case 'interested':
        return 'bg-warning-tint text-warning-solid';
      case 'applied':
        return 'bg-accent-50 text-accent-800';
      case 'screening':
        return 'bg-accent-50 text-accent-800';
      case 'enrolled':
        return 'bg-success-tint text-success-solid';
      case 'completed':
        return 'bg-surface-3 text-fg-default';
      case 'withdrawn':
        return 'bg-danger-tint text-danger-solid';
      case 'rejected':
        return 'bg-danger-tint text-danger-solid';
      default:
        return 'bg-surface-3 text-fg-default';
    }
  };

  return (
    <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-50 p-4">
      <div className="bg-surface-1 rounded-card max-w-4xl w-full max-h-[90vh] overflow-y-auto">
        <div className="p-6 border-b border-line">
          <div className="flex justify-between items-start">
            <div className="flex-1">
              <h2 className="text-2xl font-bold text-fg-default mb-2">{study.title}</h2>
              <div className="flex items-center space-x-4 text-sm text-fg-muted">
                <span className="flex items-center">
                  <MapPin className="h-4 w-4 mr-1" />
                  {study.location}
                </span>
                <span className="flex items-center">
                  <Calendar className="h-4 w-4 mr-1" />
                  {study.phase}
                </span>
                <span className={`px-2 py-1 rounded-full text-xs font-medium ${getStatusColor(study.status)}`}>
                  {study.status.replace('_', ' ')}
                </span>
              </div>
            </div>
            <button
              onClick={onClose}
              className="text-fg-subtle hover:text-fg-muted ml-4"
            >
              <X className="h-6 w-6" />
            </button>
          </div>
        </div>

        <div className="p-6 space-y-6">
          {/* Description */}
          <div>
            <h3 className="text-lg font-semibold text-fg-default mb-2">Study Description</h3>
            <p className="text-fg-muted">{study.description}</p>
          </div>

          {/* Study Details Grid */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
            <div>
              <h3 className="text-lg font-semibold text-fg-default mb-3">Study Information</h3>
              <div className="space-y-3">
                <div>
                  <span className="text-sm font-medium text-fg-muted">Sponsor:</span>
                  <p className="text-fg-default">{study.sponsor}</p>
                </div>
                <div>
                  <span className="text-sm font-medium text-fg-muted">Primary Endpoint:</span>
                  <p className="text-fg-default">{primaryEndpointText}</p>
                </div>
                <div>
                  <span className="text-sm font-medium text-fg-muted">Compensation:</span>
                  <p className="text-fg-default">{study.compensation || 'Not specified'}</p>
                </div>
                <div className="flex items-center space-x-4">
                  <div>
                    <span className="text-sm font-medium text-fg-muted">Enrollment:</span>
                    <p className="text-fg-default">{study.currentEnrollment}/{study.estimatedEnrollment}</p>
                  </div>
                  <div className="flex items-center">
                    <Users className="h-4 w-4 text-fg-subtle mr-1" />
                    <span className="text-sm text-fg-muted">
                      {Math.round((study.currentEnrollment / study.estimatedEnrollment) * 100)}% full
                    </span>
                  </div>
                </div>
              </div>
            </div>

            <div>
              <h3 className="text-lg font-semibold text-fg-default mb-3">Timeline</h3>
              <div className="space-y-3">
                <div>
                  <span className="text-sm font-medium text-fg-muted">Start Date:</span>
                  <p className="text-fg-default">{startDateText}</p>
                </div>
                <div>
                  <span className="text-sm font-medium text-fg-muted">Estimated Completion:</span>
                  <p className="text-fg-default">{completionDateText}</p>
                </div>
              </div>
            </div>
          </div>

          {/* Eligibility Criteria */}
          <div>
            <h3 className="text-lg font-semibold text-fg-default mb-3">Eligibility Criteria</h3>
            <div className="bg-surface-0 rounded-card p-4">
              <p className="text-fg-muted whitespace-pre-line">{eligibilityText}</p>
            </div>
          </div>

          {/* Contact Information */}
          <div>
            <h3 className="text-lg font-semibold text-fg-default mb-3">Contact Information</h3>
            <div className="bg-accent-50 rounded-card p-4">
              <div className="space-y-2">
                <div className="flex items-center">
                  <FileText className="h-4 w-4 text-accent-600 mr-2" />
                  <span className="text-sm font-medium text-fg-default">{contact.name || 'N/A'}</span>
                </div>
                <div className="flex items-center">
                  <Mail className="h-4 w-4 text-accent-600 mr-2" />
                  <a href={contact.email ? `mailto:${contact.email}` : '#'} className="text-sm text-accent-600 hover:text-accent-800">
                    {contact.email || 'N/A'}
                  </a>
                </div>
                <div className="flex items-center">
                  <Phone className="h-4 w-4 text-accent-600 mr-2" />
                  <a href={contact.phone ? `tel:${contact.phone}` : '#'} className="text-sm text-accent-600 hover:text-accent-800">
                    {contact.phone || 'N/A'}
                  </a>
                </div>
              </div>
            </div>
          </div>

          {/* Participation Status (for patients) */}
          {userType === 'patient' && participationStatus && (
            <div>
              <h3 className="text-lg font-semibold text-fg-default mb-3">Your Status</h3>
              <div className="flex items-center">
                <CheckCircle className="h-5 w-5 text-success-solid mr-2" />
                <span className={`px-3 py-1 rounded-full text-sm font-medium ${getParticipationStatusColor(participationStatus)}`}>
                  {participationStatus.charAt(0).toUpperCase() + participationStatus.slice(1)}
                </span>
              </div>
            </div>
          )}

          {/* Apply Button (for patients who haven't applied) */}
          {userType === 'patient' && !participationStatus && study.status === 'recruiting' && (
            <div className="border-t border-line pt-6">
              <div className="flex items-center justify-between">
                <div className="flex items-center">
                  <AlertCircle className="h-5 w-5 text-accent-600 mr-2" />
                  <span className="text-sm text-fg-muted">
                    Interested in participating? Apply now to be considered for this study.
                  </span>
                </div>
                <button
                  onClick={handleApply}
                  disabled={applying}
                  className="bg-accent-600 text-fg-on-accent px-6 py-2 rounded-control hover:bg-accent-700 transition-colors disabled:opacity-50 disabled:cursor-not-allowed flex items-center"
                >
                  {applying ? (
                    <>
                      <div className="animate-spin rounded-full h-4 w-4 border-b-2 border-white mr-2"></div>
                      Applying...
                    </>
                  ) : (
                    'Apply to Study'
                  )}
                </button>
              </div>
              {applyError && (
                <div className="mt-3 text-sm text-danger-solid">
                  {applyError}
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};

export default StudyDetailModal; 