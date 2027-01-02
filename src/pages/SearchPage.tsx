import React, { useState, useEffect } from 'react';
import { Search, MapPin, Calendar, Users } from 'lucide-react';
import { useAuth } from '../contexts/AuthContext';
import { useStudies, useApplyToStudy } from '../features/studies/queries';
import { useSearchPatients, useSearchResearchers } from '../features/search/queries';
import StudyDetailModal from '../components/studies/StudyDetailModal';
import { Link } from 'react-router-dom';
import ContactRequestModal from '../components/notifications/ContactRequestModal';
import { ClinicalTrial, SearchFilters } from '../types/data';

const SearchPage: React.FC = () => {
  const { user } = useAuth();
  const isResearcher = user?.role === 'researcher';

  // Queries replace the manual "if the array is empty, go fetch it" effect
  // below — `enabled` expresses the same intent declaratively, and the result
  // is cached so switching tabs doesn't refetch.
  // Submitted filters (not the live input) drive the queries. They're part of
  // the query key, so each distinct search is cached and returning to a
  // previous one is instant instead of re-hitting the API.
  const [filters, setFilters] = useState<SearchFilters>({});

  const { data: clinicalTrials = [] } = useStudies();
  const { data: patientMatches = [], isFetching: searchingPatients, error: patientError } =
    useSearchPatients(filters, isResearcher);
  const { data: researcherMatches = [], isFetching: searchingResearchers } =
    useSearchResearchers(filters, isResearcher);

  const applyMutation = useApplyToStudy();

  const [searchQuery, setSearchQuery] = useState('');
  const [activeTab, setActiveTab] = useState(user?.role === 'patient' ? 'trials' : 'patients');
  const [selectedStudy, setSelectedStudy] = useState<ClinicalTrial | null>(null);
  const [showStudyModal, setShowStudyModal] = useState(false);
  const [filteredResults, setFilteredResults] = useState<any[]>([]);
  const [showContactRequest, setShowContactRequest] = useState(false);
  const [selectedPatient, setSelectedPatient] = useState<{ id: string; name: string; condition?: string } | null>(null);

  const isSearching = searchingPatients || searchingResearchers;
  const searchError = patientError instanceof Error ? patientError.message : null;

  useEffect(() => {
    filterResults();
  }, [searchQuery, activeTab, clinicalTrials, patientMatches, researcherMatches]);

  // Update page title when active tab changes
  useEffect(() => {
    if (user?.userType === 'researcher' && activeTab === 'researchers') {
      document.title = 'Find Researchers - MedConnect';
    } else if (user?.userType === 'researcher' && activeTab === 'patients') {
      document.title = 'Find Patients - MedConnect';
    } else if (user?.userType === 'patient') {
      document.title = 'Find Clinical Trials - MedConnect';
    }
  }, [activeTab, user?.userType]);

  const filterResults = () => {
    let results: any[] = [];

    if (!searchQuery.trim()) {
      switch (activeTab) {
        case 'trials':
          results = clinicalTrials;
          break;
        case 'patients':
          results = patientMatches;
          break;
        case 'researchers':
          results = researcherMatches;
          break;
        default:
          results = [];
      }
    } else {
      const query = searchQuery.toLowerCase();
      switch (activeTab) {
        case 'trials':
          results = clinicalTrials.filter(trial =>
            trial.title.toLowerCase().includes(query) ||
            trial.description.toLowerCase().includes(query) ||
            (trial.location && trial.location.toLowerCase().includes(query))
          );
          break;
        case 'patients':
          results = patientMatches.filter(patient =>
            (patient.condition && patient.condition.toLowerCase().includes(query)) ||
            (patient.location && patient.location.toLowerCase().includes(query)) ||
            (patient.gender && patient.gender.toLowerCase().includes(query))
          );
          break;
        case 'researchers':
          results = researcherMatches.filter(researcher =>
            (researcher.name && researcher.name.toLowerCase().includes(query)) ||
            (researcher.specialization && researcher.specialization.toLowerCase().includes(query)) ||
            (researcher.institution && researcher.institution.toLowerCase().includes(query))
          );
          break;
        default:
          results = [];
      }
    }

    setFilteredResults(results);
  };

  const handleSearch = async () => {
    if (!searchQuery.trim()) {
      // If no search query, just filter local results
      filterResults();
      return;
    }

    if (activeTab === 'trials') {
      // All trials are already loaded; trials search is client-side.
      filterResults();
      return;
    }

    // Setting the filters re-runs whichever query is enabled. Loading and
    // error state come from the query itself, so there's nothing to reset in
    // a finally block.
    setFilters({ condition: searchQuery.trim(), location: '' });
  };

  const handleStudyClick = (study: ClinicalTrial) => {
    setSelectedStudy(study);
    setShowStudyModal(true);
  };

  const handleApplyToStudy = async (studyId: string) => {
    await applyMutation.mutateAsync(studyId);
  };

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-8">
      <div className="mb-8">
        <h1 className="text-3xl font-bold text-fg-default mb-4">
          {user?.userType === 'patient' ? 'Find Clinical Trials' :
           activeTab === 'researchers' ? 'Find Researchers' : 'Find Patients'}
        </h1>

        {/* Search Bar */}
        <div className="flex space-x-4">
          <div className="flex-1 relative">
            <div className="absolute inset-y-0 left-0 pl-3 flex items-center pointer-events-none">
              <Search className="h-5 w-5 text-fg-subtle" />
            </div>
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              onKeyPress={(e) => e.key === 'Enter' && handleSearch()}
              className="block w-full pl-10 pr-3 py-2 border border-line-strong rounded-control leading-5 bg-surface-1 placeholder:text-fg-subtle focus:outline-none focus:placeholder-gray-400 focus:ring-1 focus:ring-accent-600 focus:border-accent-600"
              placeholder={`Search for ${
                activeTab === 'patients' ? 'conditions, locations, or keywords' :
                activeTab === 'researchers' ? 'names, specializations, or institutions' :
                'trial titles, descriptions, or locations'
              }...`}
            />
          </div>
          <button
            onClick={handleSearch}
            disabled={isSearching}
            className="px-4 py-2 bg-accent-600 text-fg-on-accent rounded-control hover:bg-accent-700 transition-colors disabled:opacity-50 flex items-center space-x-2"
          >
            {isSearching ? (
              <>
                <div className="animate-spin rounded-full h-4 w-4 border-b-2 border-white"></div>
                <span>Searching...</span>
              </>
            ) : (
              <>
                <Search className="h-4 w-4" />
                <span>Search</span>
              </>
            )}
          </button>
          {searchQuery.trim() && (
            <button
              onClick={() => {
                setSearchQuery('');
                setFilters({});
                filterResults();
              }}
              className="px-4 py-2 text-fg-muted bg-surface-3 rounded-control hover:bg-surface-3 transition-colors"
            >
              Clear
            </button>
          )}
        </div>

        {/* Search Error Display */}
        {searchError && (
          <div className="mt-4 p-4 bg-danger-tint border border-line rounded-control">
            <div className="flex items-center">
              <div className="flex-shrink-0">
                <div className="w-5 h-5 bg-danger-solid rounded-full flex items-center justify-center">
                  <span className="text-fg-on-accent text-xs font-bold">!</span>
                </div>
              </div>
              <div className="ml-3">
                <p className="text-sm text-danger-solid">{searchError}</p>
              </div>
            </div>
          </div>
        )}

        {/* Search Tips */}
        {activeTab === 'patients' && (
          <div className="mt-4 p-4 bg-accent-50 border border-line rounded-control">
            <div className="flex items-start">
              <div className="flex-shrink-0">
                <div className="w-5 h-5 bg-accent-400 rounded-full flex items-center justify-center">
                  <span className="text-fg-on-accent text-xs font-bold">i</span>
                </div>
              </div>
              <div className="ml-3">
                <h4 className="text-sm font-medium text-accent-800">Search Tips</h4>
                <ul className="mt-1 text-sm text-accent-700 space-y-1">
                  <li>• Search by medical condition (e.g., "cancer", "diabetes")</li>
                  <li>• Search by location (e.g., "New York", "California")</li>
                  <li>• Search by gender or age-related terms</li>
                  <li>• Use specific medical terms for better results</li>
                </ul>
              </div>
            </div>
          </div>
        )}

        {activeTab === 'researchers' && (
          <div className="mt-4 p-4 bg-success-tint border border-line rounded-control">
            <div className="flex items-start">
              <div className="flex-shrink-0">
                <div className="w-5 h-5 bg-success-solid rounded-full flex items-center justify-center">
                  <span className="text-fg-on-accent text-xs font-bold">i</span>
                </div>
              </div>
              <div className="ml-3">
                <h4 className="text-sm font-medium text-success-solid">Search Tips</h4>
                <ul className="mt-1 text-sm text-success-solid space-y-1">
                  <li>• Search by researcher name</li>
                  <li>• Search by specialization (e.g., "oncology", "cardiology")</li>
                  <li>• Search by institution or location</li>
                  <li>• Search by research area or expertise</li>
                </ul>
              </div>
            </div>
          </div>
        )}
      </div>

      {/* Tabs */}
      <div className="border-b border-line mb-6">
        <nav className="-mb-px flex space-x-8">
          {user?.userType === 'patient' && (
            <button
              onClick={() => setActiveTab('trials')}
              className={`py-2 px-1 border-b-2 font-medium text-sm ${
                activeTab === 'trials'
                  ? 'border-accent-500 text-accent-600'
                  : 'border-transparent text-fg-subtle hover:text-fg-muted hover:border-line-strong'
              }`}
            >
              Clinical Trials
            </button>
          )}
          {user?.userType === 'researcher' && (
            <>
              <button
                onClick={() => setActiveTab('patients')}
                className={`py-2 px-1 border-b-2 font-medium text-sm ${
                  activeTab === 'patients'
                    ? 'border-accent-500 text-accent-600'
                    : 'border-transparent text-fg-subtle hover:text-fg-muted hover:border-line-strong'
                }`}
              >
                Patients
              </button>
              <button
                onClick={() => setActiveTab('researchers')}
                className={`py-2 px-1 border-b-2 font-medium text-sm ${
                  activeTab === 'researchers'
                    ? 'border-accent-500 text-accent-600'
                    : 'border-transparent text-fg-subtle hover:text-fg-muted hover:border-line-strong'
                }`}
              >
                Researchers
              </button>
            </>
          )}
        </nav>
      </div>

      {/* Results */}
      <div className="mb-4">
        <div className="flex justify-between items-center">
          <h2 className="text-lg font-medium text-fg-default">
            {activeTab === 'patients' ? 'Patient Matches' :
             activeTab === 'researchers' ? 'Researcher Matches' : 'Clinical Trials'}
          </h2>
          <span className="text-sm text-fg-subtle">
            {filteredResults.length} result{filteredResults.length !== 1 ? 's' : ''} found
          </span>
        </div>
      </div>

      <div className="space-y-6">
        {filteredResults.length === 0 ? (
          <div className="text-center py-12">
            <Search className="mx-auto h-12 w-12 text-fg-subtle" />
            <h3 className="mt-2 text-sm font-medium text-fg-default">
              {searchQuery.trim() ? 'No results found' : 'No data available'}
            </h3>
            <p className="mt-1 text-sm text-fg-subtle">
              {searchQuery.trim()
                ? 'Try adjusting your search terms or filters.'
                : activeTab === 'patients'
                  ? 'No patients available at the moment.'
                  : activeTab === 'researchers'
                    ? 'No researchers available at the moment.'
                    : 'No clinical trials available at the moment.'
              }
            </p>
          </div>
        ) : (
          filteredResults.map((item: any) => (
            <div key={item.id} className="bg-surface-1 rounded-card shadow-card p-6 hover:shadow-raised transition-shadow-card">
              {activeTab === 'trials' && (
                <div>
                  <div className="flex justify-between items-start mb-4">
                    <div>
                      <h3 className="text-xl font-semibold text-fg-default mb-2">{item.title}</h3>
                      <p className="text-fg-muted mb-2">{item.description}</p>
                      <div className="flex items-center space-x-4 text-sm text-fg-subtle">
                        <span className="flex items-center">
                          <MapPin className="h-4 w-4 mr-1" />
                          {item.location}
                        </span>
                        <span className="flex items-center">
                          <Calendar className="h-4 w-4 mr-1" />
                          {item.phase}
                        </span>
                        <span className="flex items-center">
                          <Users className="h-4 w-4 mr-1" />
                          {item.currentEnrollment}/{item.estimatedEnrollment} enrolled
                        </span>
                      </div>
                    </div>
                    <span className={`px-3 py-1 rounded-full text-sm font-medium ${
                      item.status === 'recruiting'
                        ? 'bg-success-tint text-success-solid'
                        : 'bg-warning-tint text-warning-solid'
                    }`}>
                      {item.status}
                    </span>
                  </div>
                  <div className="flex justify-between items-center">
                    <span className="text-sm text-fg-muted">Sponsored by {item.sponsor}</span>
                    <button
                      className="bg-accent-600 text-fg-on-accent px-4 py-2 rounded-control hover:bg-accent-700 transition-colors"
                      onClick={() => handleStudyClick(item)}
                    >
                      Learn More
                    </button>
                  </div>
                </div>
              )}

              {activeTab === 'patients' && (
                <div>
                  <div className="flex justify-between items-start mb-4 gap-3">
                    <div className="min-w-0">
                      <h3 className="text-xl font-semibold text-fg-default mb-2">
                        {item.displayName ?? `Patient ${item.id}`}
                      </h3>
                      <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-sm text-fg-subtle">
                        {item.shared?.age != null ? (
                          <span>{item.shared.age} years old</span>
                        ) : (
                          item.ageRange && <span>{item.ageRange} years</span>
                        )}
                        {item.gender && <span>{item.gender}</span>}
                      </div>
                      <p className="text-fg-muted mt-2">{item.condition || 'Condition not specified'}</p>
                      {item.contactStatus === 'accepted' && (
                        <p className="mt-2 text-footnote text-fg-subtle">
                          {Object.keys(item.shared ?? {}).length > 0
                            ? 'Shared details are in your chat with this patient.'
                            : 'The patient shared no extra details yet.'}
                        </p>
                      )}
                    </div>
                    <span className="shrink-0 px-3 py-1 rounded-full text-sm font-medium bg-accent-50 text-accent-800">
                      {item.matchScore || 85}% Match
                    </span>
                  </div>
                  <div className="flex justify-between items-center gap-3">
                    <span className="text-sm text-fg-muted">
                      {item.contactStatus === 'none'
                        ? 'Details stay private until the patient accepts.'
                        : item.contactStatus === 'pending'
                          ? 'Waiting for the patient to answer.'
                          : item.contactStatus === 'declined'
                            ? 'The patient declined.'
                            : 'Connected'}
                    </span>
                    {item.contactStatus === 'accepted' && item.conversationId ? (
                      <Link
                        to={`/messages/${item.conversationId}`}
                        className="bg-accent-600 text-fg-on-accent px-4 py-2 rounded-control hover:bg-accent-700 transition-colors"
                      >
                        Open chat
                      </Link>
                    ) : item.contactStatus === 'none' ? (
                      <button
                        className="bg-accent-600 text-fg-on-accent px-4 py-2 rounded-control hover:bg-accent-700 transition-colors"
                        onClick={() => {
                          setSelectedPatient({
                            id: String(item.id),
                            name: item.displayName ?? `Patient ${item.id}`,
                            condition: item.condition,
                          });
                          setShowContactRequest(true);
                        }}
                      >
                        Request Contact
                      </button>
                    ) : null}
                  </div>
                </div>
              )}

              {activeTab === 'researchers' && (
                <div>
                  <div className="flex justify-between items-start mb-4">
                    <div>
                      <h3 className="text-xl font-semibold text-fg-default mb-2">
                        {item.name}
                      </h3>
                      <div className="flex items-center space-x-4 text-sm text-fg-subtle">
                        <span className="font-medium">{item.title}</span>
                        <span className="flex items-center">
                          <MapPin className="h-4 w-4 mr-1" />
                          {item.institution}
                        </span>
                      </div>
                      <p className="text-fg-muted mt-2">
                        {item.specialization}
                      </p>
                      {item.activeStudies > 0 && (
                        <p className="text-sm text-fg-subtle mt-1">
                          {item.activeStudies} active studies
                        </p>
                      )}
                    </div>
                    <span className="px-3 py-1 rounded-full text-sm font-medium bg-success-tint text-success-solid">
                      {item.matchScore || 90}% Match
                    </span>
                  </div>
                  <div className="flex justify-between items-center">
                    <span className="text-sm text-fg-muted">
                      {item.lastActive ? (
                        `Last active: ${new Date(item.lastActive).toLocaleDateString()}`
                      ) : (
                        'Recently active'
                      )}
                    </span>
                    <button
                      className="bg-success-solid text-fg-on-accent px-4 py-2 rounded-control hover:bg-success-solid transition-colors"
                    >
                      View Profile
                    </button>
                  </div>
                </div>
              )}

            </div>
          ))
        )}
      </div>

      {/* Study Detail Modal */}
      <StudyDetailModal
        isOpen={showStudyModal}
        onClose={() => {
          setShowStudyModal(false);
          setSelectedStudy(null);
        }}
        study={selectedStudy}
        onApply={handleApplyToStudy}
        userType={user?.userType as 'patient' | 'researcher'}
        participationStatus={selectedStudy?.participationStatus}
      />

      {/* Contact Request Modal */}
      {selectedPatient && (
        <ContactRequestModal
          isOpen={showContactRequest}
          onClose={() => {
            setShowContactRequest(false);
            setSelectedPatient(null);
          }}
          patientId={selectedPatient.id}
          patientName={selectedPatient.name}
          patientCondition={selectedPatient.condition}
        />
      )}
    </div>
  );
};

export default SearchPage;
