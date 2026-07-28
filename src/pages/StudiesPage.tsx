import React, { useMemo, useState } from 'react';
import { CheckCircle2, FlaskConical, MapPin, Search, SlidersHorizontal, Users, X } from 'lucide-react';
import { Button } from '../components/ui/Button';
import { Badge } from '../components/ui/Card';
import { CardSkeleton, EmptyState, ErrorState } from '../components/ui/DataStates';
import { useAuth } from '../contexts/AuthContext';
import { useProfile } from '../features/profile/queries';
import { useStudies, useMyStudies } from '../features/studies/queries';
import { StudyDetailDialog } from '../features/studies/StudyDetailDialog';
import { PHASES, STATUSES, type StudyFilters, type StudySummary } from '../features/studies/api';
import { formatDate, pluralise } from '../lib/dates';

/**
 * Find studies.
 *
 * Replaces the shared SearchPage, which served patients and researchers from
 * one component and rendered `{item.matchScore || 85}% Match` — a fabricated
 * percentage on a screen where someone decides which cancer trial to apply to.
 *
 * Filtering is server-side. The old version fetched every study and filtered
 * in JavaScript, so "recruiting" quietly included closed studies.
 */
const StudiesPage: React.FC = () => {
  const { user } = useAuth();
  const { data: profile } = useProfile();
  const isPatient = user?.role === 'patient';

  const [query, setQuery] = useState('');
  const [filters, setFilters] = useState<StudyFilters>({ status: 'recruiting' });
  const [showFilters, setShowFilters] = useState(false);
  const [selected, setSelected] = useState<StudySummary | null>(null);

  const { data: studies = [], isPending, isError, isFetching, refetch } = useStudies(filters);
  const { data: myStudies = [] } = useMyStudies();

  const condition = (profile as any)?.patient_profile?.cancer_type?.trim() ?? '';

  /**
   * Sort by a REASON, not a score. A study whose text mentions the patient's
   * condition is genuinely more relevant; a number would imply a precision
   * this matching does not have.
   */
  const ranked = useMemo(() => {
    const needle = condition.toLowerCase();
    return [...studies]
      .map((s) => ({
        ...s,
        matchesCondition:
          !!needle &&
          `${s.title ?? ''} ${s.description ?? ''} ${s.eligibilityCriteria ?? ''}`
            .toLowerCase()
            .includes(needle),
      }))
      .sort((a, b) => Number(b.matchesCondition) - Number(a.matchesCondition));
  }, [studies, condition]);

  const activeFilterCount =
    Object.entries(filters).filter(([k, v]) => v && !(k === 'status' && v === 'recruiting')).length;

  const submitSearch = (e: React.FormEvent) => {
    e.preventDefault();
    setFilters((f) => ({ ...f, q: query.trim() || undefined }));
  };

  const clearAll = () => {
    setQuery('');
    setFilters({ status: 'recruiting' });
  };

  const selectClass =
    'h-10 w-full rounded-control border border-line-strong bg-surface-1 px-3 text-body';

  return (
    <div className="mx-auto max-w-5xl px-4 py-8 sm:px-6">
      <div>
        <h1 className="text-display font-medium text-fg-default">Find studies</h1>
        <p className="mt-1 text-body text-fg-muted">
          {isPatient
            ? 'Clinical trials currently looking for participants.'
            : 'Browse studies running on the platform.'}
        </p>
      </div>

      {/* --------------------------------------------------------- search */}
      <form onSubmit={submitSearch} className="mt-6 flex flex-wrap gap-3">
        <div className="relative min-w-[240px] flex-1">
          <Search
            className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-fg-subtle"
            aria-hidden="true"
          />
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Condition, treatment or sponsor"
            aria-label="Search studies"
            className="h-10 w-full rounded-control border border-line-strong bg-surface-1 pl-9 pr-3 text-body"
          />
        </div>
        <Button type="submit" variant="primary">Search</Button>
        <Button
          type="button"
          variant="secondary"
          onClick={() => setShowFilters((v) => !v)}
          aria-expanded={showFilters}
        >
          <SlidersHorizontal className="h-4 w-4" aria-hidden="true" />
          Filters
          {activeFilterCount > 0 && (
            <span className="ml-1 rounded-full bg-accent-600 px-1.5 text-caption text-fg-on-accent">
              {activeFilterCount}
            </span>
          )}
        </Button>
      </form>

      {showFilters && (
        <div className="mt-3 grid gap-3 rounded-card border border-line bg-surface-1 p-4 sm:grid-cols-3">
          <div>
            <label htmlFor="f-status" className="block text-sm font-medium text-fg-muted">Status</label>
            <select
              id="f-status" className={`mt-1 ${selectClass}`} value={filters.status ?? ''}
              onChange={(e) => setFilters((f) => ({ ...f, status: e.target.value || undefined }))}
            >
              <option value="">Any status</option>
              {STATUSES.map((s) => <option key={s.value} value={s.value}>{s.label}</option>)}
            </select>
          </div>
          <div>
            <label htmlFor="f-phase" className="block text-sm font-medium text-fg-muted">Phase</label>
            <select
              id="f-phase" className={`mt-1 ${selectClass}`} value={filters.phase ?? ''}
              onChange={(e) => setFilters((f) => ({ ...f, phase: e.target.value || undefined }))}
            >
              <option value="">Any phase</option>
              {PHASES.map((p) => <option key={p} value={p}>{p}</option>)}
            </select>
          </div>
          <div>
            <label htmlFor="f-loc" className="block text-sm font-medium text-fg-muted">Location</label>
            <input
              id="f-loc" className={`mt-1 ${selectClass}`} value={filters.location ?? ''}
              onChange={(e) => setFilters((f) => ({ ...f, location: e.target.value || undefined }))}
              placeholder="City or clinic"
            />
          </div>
          {activeFilterCount > 0 && (
            <div className="sm:col-span-3">
              <button
                onClick={clearAll}
                className="inline-flex items-center gap-1 text-footnote font-medium text-accent-700 hover:underline"
              >
                <X className="h-3.5 w-3.5" aria-hidden="true" />
                Clear filters
              </button>
            </div>
          )}
        </div>
      )}

      {/* Say what's being shown, so an empty list is never ambiguous. */}
      {!isPending && !isError && (
        <p className="mt-5 text-footnote text-fg-muted" aria-live="polite">
          {pluralise(ranked.length, 'study', 'studies')}
          {filters.status === 'recruiting' && ' currently recruiting'}
          {filters.q && ` matching “${filters.q}”`}
          {isFetching && ' · updating…'}
        </p>
      )}

      {/* ---------------------------------------------------------- list */}
      <div className="mt-3">
        {isPending ? (
          <div className="space-y-4">
            {[0, 1, 2].map((i) => <CardSkeleton key={i} rows={3} />)}
          </div>
        ) : isError ? (
          <ErrorState
            description="We couldn't load studies right now."
            onRetry={() => refetch()}
          />
        ) : ranked.length === 0 ? (
          <div className="rounded-card border border-line bg-surface-1">
            <EmptyState
              icon={FlaskConical}
              title="No studies match your search"
              description={
                activeFilterCount > 0 || filters.q
                  ? 'Try removing a filter or searching for a broader term.'
                  : 'No studies are recruiting at the moment. Check back soon.'
              }
              action={
                (activeFilterCount > 0 || filters.q) && (
                  <Button variant="secondary" onClick={clearAll}>Clear filters</Button>
                )
              }
            />
          </div>
        ) : (
          <ul className="space-y-4">
            {ranked.map((study) => {
              const applied = !!study.participationStatus;
              const recruiting = study.status === 'recruiting';
              return (
                <li key={study.id}>
                  <article className="rounded-card border border-line bg-surface-1 p-5 shadow-card transition-colors duration-DEFAULT hover:border-line-strong">
                    <div className="flex flex-wrap items-start justify-between gap-3">
                      <div className="min-w-0">
                        <h2 className="text-lead font-medium text-fg-default">{study.title}</h2>
                        <p className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-caption text-fg-subtle">
                          <span>{study.phase}</span>
                          <span aria-hidden="true">·</span>
                          <span className="flex items-center gap-1">
                            <MapPin className="h-3 w-3" aria-hidden="true" />
                            {study.location || 'Location not specified'}
                          </span>
                          {study.startDate && (
                            <>
                              <span aria-hidden="true">·</span>
                              <span>starts {formatDate(study.startDate)}</span>
                            </>
                          )}
                        </p>
                      </div>

                      <div className="flex shrink-0 flex-wrap gap-2">
                        {applied && (
                          <Badge tone="accent">
                            <CheckCircle2 className="mr-1 h-3 w-3" aria-hidden="true" />
                            {study.participationStatus}
                          </Badge>
                        )}
                        <Badge tone={recruiting ? 'success' : 'neutral'}>
                          {recruiting ? 'Recruiting' : study.status?.replace(/_/g, ' ')}
                        </Badge>
                      </div>
                    </div>

                    <p className="mt-3 line-clamp-2 text-body text-fg-muted">{study.description}</p>

                    <div className="mt-4 flex flex-wrap items-center justify-between gap-3">
                      <div className="flex flex-wrap items-center gap-2">
                        {/* A reason, never a percentage. */}
                        {study.matchesCondition && (
                          <Badge tone="accent">Matches your condition: {condition}</Badge>
                        )}
                        {recruiting && study.spotsRemaining > 0 && (
                          <span className="flex items-center gap-1 text-caption text-fg-subtle">
                            <Users className="h-3 w-3" aria-hidden="true" />
                            {pluralise(study.spotsRemaining, 'place')} left
                          </span>
                        )}
                      </div>

                      <Button size="sm" variant="secondary" onClick={() => setSelected(study)}>
                        {isPatient && recruiting && !applied ? 'Read more and apply' : 'View details'}
                      </Button>
                    </div>
                  </article>
                </li>
              );
            })}
          </ul>
        )}
      </div>

      {isPatient && myStudies.length > 0 && (
        <p className="mt-8 text-footnote text-fg-muted">
          You&apos;ve applied to {pluralise(myStudies.length, 'study', 'studies')}. Track them on
          your dashboard.
        </p>
      )}

      <StudyDetailDialog
        study={selected}
        onClose={() => setSelected(null)}
        isPatient={isPatient}
      />
    </div>
  );
};

export default StudiesPage;
