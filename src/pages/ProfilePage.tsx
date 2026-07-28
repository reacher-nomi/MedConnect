import React, { useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import {
  Activity, AlertTriangle, Camera, Check, HeartPulse, Lock, Microscope, Phone, User,
} from 'lucide-react';
import { Button } from '../components/ui/Button';
import { Badge } from '../components/ui/Card';
import { CardSkeleton, ErrorState } from '../components/ui/DataStates';
import { useToast } from '../components/ui/Toast';
import { useAuth } from '../contexts/AuthContext';
import { PrivacyPanel } from '../features/profile/PrivacyPanel';
import { ProfilePhotoDialog } from '../components/profile/ProfilePhotoDialog';
import { useProfile, useUpdateProfile } from '../features/profile/queries';
import {
  EMPTY_PROFILE_FORM, toFormValues, type ProfileFormValues, type ProfileDto,
} from '../features/profile/api';
import { formatDate } from '../lib/dates';

type Tab = 'personal' | 'clinical' | 'emergency' | 'privacy';

/* ------------------------------------------------------------------ atoms */

function Field({
  id, label, hint, children,
}: { id: string; label: string; hint?: string; children: React.ReactNode }) {
  return (
    <div>
      <label htmlFor={id} className="block text-sm font-medium text-fg-muted">{label}</label>
      {children}
      {hint && <p className="mt-1 text-caption text-fg-subtle">{hint}</p>}
    </div>
  );
}

const inputClass =
  'mt-1 h-10 w-full rounded-control border border-line-strong bg-surface-1 px-3 text-body ' +
  'disabled:bg-surface-3 disabled:text-fg-subtle';

/** A value the patient cannot change here — set at registration, or computed. */
function ReadOnlyFact({ label, value, note }: { label: string; value?: string | null; note?: string }) {
  return (
    <div>
      <p className="text-sm font-medium text-fg-muted">{label}</p>
      <p className="mt-1 text-body text-fg-default">
        {value || <span className="italic text-fg-subtle">Not recorded</span>}
      </p>
      {note && <p className="mt-0.5 text-caption text-fg-subtle">{note}</p>}
    </div>
  );
}

/* ------------------------------------------------------------------- page */

const ProfilePage: React.FC = () => {
  const { user } = useAuth();
  const toast = useToast();
  const { data: profile, isPending, isError, refetch } = useProfile();
  const updateProfile = useUpdateProfile();
  const [photoDialogOpen, setPhotoDialogOpen] = useState(false);

  // Deep-linkable, so the dashboard's "add your blood type" prompt opens the
  // tab that actually contains that field instead of dumping you on Personal.
  const [params, setParams] = useSearchParams();
  const requested = params.get('tab') as Tab | null;
  const [tab, setTabState] = useState<Tab>(
    ['personal', 'clinical', 'emergency', 'privacy'].includes(requested ?? '')
      ? (requested as Tab)
      : 'personal',
  );
  const setTab = (t: Tab) => {
    setTabState(t);
    // replace: switching tabs shouldn't add history entries you have to
    // press Back through.
    setParams(t === 'personal' ? {} : { tab: t }, { replace: true });
  };
  const [editing, setEditing] = useState(false);
  const [form, setForm] = useState<ProfileFormValues>(EMPTY_PROFILE_FORM);

  const isPatient = user?.role === 'patient';
  const dto = profile as ProfileDto | undefined;
  const patient = dto?.patient_profile;

  // Guarded on `editing` so a background refetch can't overwrite unsaved edits.
  useEffect(() => {
    if (dto && !editing) setForm(toFormValues(dto));
  }, [dto, editing]);

  /**
   * Completeness, expressed as the specific things still missing.
   *
   * A bare "29% complete" gives the user nothing to act on. Naming the gaps —
   * and only ones that have a real input on this page — is what makes it
   * useful. The dashboard reads the same definition, which is why it used to
   * suggest "add allergies" when no allergies field existed.
   */
  const gaps = useMemo(() => {
    if (!dto) return [];
    const items: Array<{ label: string; tab: Tab }> = [];
    if (!dto.bio?.trim()) items.push({ label: 'A short bio', tab: 'personal' });
    if (!dto.address?.trim()) items.push({ label: 'Your address', tab: 'personal' });
    if (!dto.emergency_contact?.name?.trim())
      items.push({ label: 'An emergency contact', tab: 'emergency' });

    if (isPatient) {
      if (!patient?.phone_number?.trim()) items.push({ label: 'A phone number', tab: 'personal' });
      if (!patient?.blood_type?.trim()) items.push({ label: 'Your blood type', tab: 'clinical' });
      if (!patient?.allergies?.trim()) items.push({ label: 'Allergies', tab: 'clinical' });
      if (!patient?.medical_conditions?.trim())
        items.push({ label: 'Other medical conditions', tab: 'clinical' });
      if (!patient?.height) items.push({ label: 'Your height', tab: 'clinical' });
      if (!patient?.weight) items.push({ label: 'Your weight', tab: 'clinical' });
    }
    return items;
  }, [dto, patient, isPatient]);

  const totalFields = isPatient ? 9 : 3;
  const percent = Math.round(((totalFields - gaps.length) / totalFields) * 100);

  const set = (k: keyof ProfileFormValues) => (
    e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>,
  ) => setForm({ ...form, [k]: e.target.value });

  const handleSave = async () => {
    if (!form.first_name.trim() || !form.last_name.trim()) {
      toast.error('Name is required', 'Enter both a first and last name.');
      return;
    }
    try {
      await updateProfile.mutateAsync(form);
      setEditing(false);
      toast.success('Profile updated');
    } catch (err) {
      toast.error('Could not save', err instanceof Error ? err.message : undefined);
    }
  };

  if (isPending) {
    return <div className="mx-auto max-w-4xl px-4 py-8"><CardSkeleton rows={6} /></div>;
  }
  if (isError || !dto) {
    return (
      <div className="mx-auto max-w-4xl px-4 py-16">
        <ErrorState
          description="We couldn't load your profile. Your data is safe."
          onRetry={() => refetch()}
        />
      </div>
    );
  }

  const fullName = `${dto.first_name} ${dto.last_name}`.trim() || dto.username;
  const initials = fullName.split(' ').map((p) => p[0]).slice(0, 2).join('').toUpperCase();

  const TABS: Array<{ id: Tab; label: string; hidden?: boolean }> = [
    { id: 'personal', label: 'Personal' },
    { id: 'clinical', label: isPatient ? 'Medical' : 'Professional' },
    { id: 'emergency', label: 'Emergency contact' },
    { id: 'privacy', label: 'Privacy & data' },
  ];

  return (
    <div className="mx-auto max-w-4xl px-4 py-8 sm:px-6">
      {/* ---------------------------------------------------------- header */}
      <div className="rounded-card border border-line bg-surface-1 shadow-card">
        <div className="flex flex-wrap items-start gap-5 p-5 sm:p-6">
          {/*
            One button, not a photo plus a separate upload control. Tapping
            your own picture to manage it is the pattern people already know,
            and it gives a 80px target instead of a 28px one.
          */}
          <button
            type="button"
            onClick={() => setPhotoDialogOpen(true)}
            aria-label={dto.profile_picture ? 'View and change your profile photo' : 'Add a profile photo'}
            className="group relative shrink-0 rounded-full focus:outline-none
              focus-visible:ring-2 focus-visible:ring-accent-600 focus-visible:ring-offset-2"
          >
            {dto.profile_picture ? (
              <img
                src={dto.profile_picture}
                alt=""
                className="h-20 w-20 rounded-full bg-surface-3 object-cover"
              />
            ) : (
              <span
                aria-hidden="true"
                className="flex h-20 w-20 items-center justify-center rounded-full bg-accent-50 text-2xl font-medium text-accent-800"
              >
                {initials || '?'}
              </span>
            )}
            <span
              aria-hidden="true"
              className="absolute -bottom-1 -right-1 rounded-full border border-line bg-surface-1 p-1.5
                shadow-card transition-colors group-hover:bg-surface-3"
            >
              <Camera className="h-4 w-4 text-fg-muted" />
            </span>
          </button>

          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-2">
              <h1 className="text-title font-medium text-fg-default">{fullName}</h1>
              <Badge tone="accent">{isPatient ? 'Patient' : 'Researcher'}</Badge>
            </div>
            <p className="mt-0.5 text-footnote text-fg-muted">{dto.email}</p>

            {/* Completeness, with the gaps named rather than a bare percentage. */}
            <div className="mt-4 max-w-md">
              <div className="flex items-center justify-between text-caption">
                <span className="font-medium text-fg-muted">Profile completeness</span>
                <span className="tabular text-fg-subtle">{percent}%</span>
              </div>
              <div
                role="progressbar"
                aria-valuenow={percent}
                aria-valuemin={0}
                aria-valuemax={100}
                aria-label="Profile completeness"
                className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-surface-3"
              >
                <div
                  className="h-full rounded-full bg-accent-600 transition-all duration-calm ease-calm"
                  style={{ width: `${percent}%` }}
                />
              </div>

              {gaps.length > 0 && (
                <p className="mt-2 text-caption text-fg-subtle">
                  Still missing:{' '}
                  {gaps.slice(0, 3).map((g, i) => (
                    <React.Fragment key={g.label}>
                      {i > 0 && ', '}
                      <button
                        onClick={() => { setTab(g.tab); setEditing(true); }}
                        className="font-medium text-accent-700 hover:underline"
                      >
                        {g.label.toLowerCase()}
                      </button>
                    </React.Fragment>
                  ))}
                  {gaps.length > 3 && ` and ${gaps.length - 3} more`}
                </p>
              )}
            </div>
          </div>

          <div className="shrink-0">
            {editing ? (
              <div className="flex gap-2">
                <Button
                  variant="secondary"
                  onClick={() => { setEditing(false); setForm(toFormValues(dto)); }}
                >
                  Cancel
                </Button>
                <Button variant="primary" onClick={handleSave} loading={updateProfile.isPending}>
                  Save changes
                </Button>
              </div>
            ) : (
              <Button variant="secondary" onClick={() => setEditing(true)}>Edit profile</Button>
            )}
          </div>
        </div>

        <div className="flex gap-1 overflow-x-auto border-t border-line px-3">
          {TABS.filter((t) => !t.hidden).map((t) => (
            <button
              key={t.id}
              onClick={() => setTab(t.id)}
              aria-current={tab === t.id ? 'page' : undefined}
              className={`-mb-px whitespace-nowrap border-b-2 px-3 py-3 text-sm font-medium transition-colors duration-DEFAULT ${
                tab === t.id
                  ? 'border-accent-600 text-accent-700'
                  : 'border-transparent text-fg-muted hover:text-fg-default'
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>
      </div>

      {/* ---------------------------------------------------------- panels */}
      <div className="mt-5">
        {tab === 'personal' && (
          <section className="space-y-5 rounded-card border border-line bg-surface-1 p-5 sm:p-6">
            <div className="grid gap-4 sm:grid-cols-2">
              <Field id="first_name" label="First name">
                <input id="first_name" value={form.first_name} onChange={set('first_name')}
                  disabled={!editing} className={inputClass} />
              </Field>
              <Field id="last_name" label="Last name">
                <input id="last_name" value={form.last_name} onChange={set('last_name')}
                  disabled={!editing} className={inputClass} />
              </Field>
            </div>

            <Field id="phone_number" label="Phone number">
              <input id="phone_number" type="tel" value={form.phone_number}
                onChange={set('phone_number')} disabled={!editing}
                placeholder="+49 151 2345678" className={inputClass} />
            </Field>

            <Field id="address" label="Address">
              <input id="address" value={form.address} onChange={set('address')}
                disabled={!editing} className={inputClass} />
            </Field>

            <Field
              id="bio" label="About you"
              hint={isPatient
                ? 'Shared with researchers only after you accept a contact request.'
                : 'Shown to patients when you request contact.'}
            >
              <textarea id="bio" rows={4} value={form.bio} onChange={set('bio')} disabled={!editing}
                className="mt-1 w-full rounded-control border border-line-strong bg-surface-1 px-3 py-2 text-body disabled:bg-surface-3 disabled:text-fg-subtle" />
            </Field>
          </section>
        )}

        {tab === 'clinical' && isPatient && (
          <div className="space-y-5">
            {/* Facts fixed at registration. Editable clinical history sits below. */}
            <section className="rounded-card border border-line bg-surface-1 p-5 sm:p-6">
              <h2 className="flex items-center gap-2 text-body font-medium text-fg-default">
                <HeartPulse className="h-4 w-4 text-fg-subtle" aria-hidden="true" />
                On file
              </h2>
              <div className="mt-4 grid gap-4 sm:grid-cols-3">
                <ReadOnlyFact label="Date of birth" value={formatDate(patient?.date_of_birth)} />
                <ReadOnlyFact label="Gender" value={patient?.gender} />
                <ReadOnlyFact
                  label="Primary condition" value={patient?.cancer_type}
                  note="Used to match you to studies"
                />
              </div>
              <p className="mt-4 flex items-start gap-2 text-caption text-fg-subtle">
                <Lock className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                These were recorded when you registered. Contact support to correct them —
                changing them silently would break the studies you&apos;ve already applied to.
              </p>
            </section>

            <section className="space-y-5 rounded-card border border-line bg-surface-1 p-5 sm:p-6">
              <h2 className="flex items-center gap-2 text-body font-medium text-fg-default">
                <Activity className="h-4 w-4 text-fg-subtle" aria-hidden="true" />
                Health details
              </h2>

              <div className="grid gap-4 sm:grid-cols-3">
                <Field id="blood_type" label="Blood type">
                  <select id="blood_type" value={form.blood_type} onChange={set('blood_type')}
                    disabled={!editing} className={inputClass}>
                    <option value="">Not recorded</option>
                    {['A+', 'A-', 'B+', 'B-', 'AB+', 'AB-', 'O+', 'O-'].map((b) => (
                      <option key={b} value={b}>{b}</option>
                    ))}
                  </select>
                </Field>
                <Field id="height" label="Height (cm)">
                  <input id="height" type="number" min="0" max="300" step="0.1"
                    value={form.height} onChange={set('height')} disabled={!editing}
                    className={inputClass} />
                </Field>
                <Field id="weight" label="Weight (kg)">
                  <input id="weight" type="number" min="0" max="700" step="0.1"
                    value={form.weight} onChange={set('weight')} disabled={!editing}
                    className={inputClass} />
                </Field>
              </div>

              {/* BMI is derived, never entered — so it can't contradict the inputs. */}
              {patient?.bmi != null && (
                <div className="rounded-control bg-surface-3 px-4 py-3">
                  <p className="text-caption font-medium uppercase tracking-wide text-fg-subtle">
                    Body mass index
                  </p>
                  <p className="tabular mt-0.5 text-lg font-medium text-fg-default">
                    {patient.bmi}
                    <span className="ml-2 text-caption font-normal text-fg-subtle">
                      calculated from your height and weight
                    </span>
                  </p>
                </div>
              )}

              <Field
                id="allergies" label="Allergies"
                hint="Medicines, foods or materials you react to. Include the reaction if you know it."
              >
                <textarea id="allergies" rows={3} value={form.allergies} onChange={set('allergies')}
                  disabled={!editing} placeholder="Penicillin — rash. Latex — swelling."
                  className="mt-1 w-full rounded-control border border-line-strong bg-surface-1 px-3 py-2 text-body disabled:bg-surface-3 disabled:text-fg-subtle" />
              </Field>

              <Field
                id="medical_conditions" label="Other medical conditions"
                hint="Anything ongoing besides your primary condition."
              >
                <textarea id="medical_conditions" rows={3} value={form.medical_conditions}
                  onChange={set('medical_conditions')} disabled={!editing}
                  placeholder="Type 2 diabetes, diagnosed 2019. High blood pressure."
                  className="mt-1 w-full rounded-control border border-line-strong bg-surface-1 px-3 py-2 text-body disabled:bg-surface-3 disabled:text-fg-subtle" />
              </Field>

              <Field
                id="family_history" label="Family history"
                hint="Conditions in close relatives. Some studies screen on this."
              >
                <textarea id="family_history" rows={3} value={form.family_history}
                  onChange={set('family_history')} disabled={!editing}
                  placeholder="Mother — breast cancer at 52."
                  className="mt-1 w-full rounded-control border border-line-strong bg-surface-1 px-3 py-2 text-body disabled:bg-surface-3 disabled:text-fg-subtle" />
              </Field>

              <div className="grid gap-4 border-t border-line pt-5 sm:grid-cols-2">
                <Field id="insurance_provider" label="Insurance provider">
                  <input id="insurance_provider" value={form.insurance_provider}
                    onChange={set('insurance_provider')} disabled={!editing}
                    placeholder="TK, AOK, Barmer…" className={inputClass} />
                </Field>
                <Field id="insurance_number" label="Insurance number">
                  <input id="insurance_number" value={form.insurance_number}
                    onChange={set('insurance_number')} disabled={!editing} className={inputClass} />
                </Field>
              </div>
            </section>
          </div>
        )}

        {tab === 'clinical' && !isPatient && (
          <section className="space-y-5 rounded-card border border-line bg-surface-1 p-5 sm:p-6">
            <h2 className="flex items-center gap-2 text-body font-medium text-fg-default">
              <Microscope className="h-4 w-4 text-fg-subtle" aria-hidden="true" />
              Professional details
            </h2>

            <div className="grid gap-4 sm:grid-cols-3">
              <ReadOnlyFact label="Title" value={dto.researcher_profile?.title} />
              <ReadOnlyFact label="Institution" value={dto.researcher_profile?.institution} />
              <ReadOnlyFact label="Specialisation" value={dto.researcher_profile?.specialization} />
            </div>

            <div className="grid gap-4 border-t border-line pt-5 sm:grid-cols-2">
              <Field
                id="license_number" label="License number"
                hint="Shown to patients so they can verify who is contacting them."
              >
                <input id="license_number" value={form.license_number}
                  onChange={set('license_number')} disabled={!editing} className={inputClass} />
              </Field>
              <Field id="years_of_experience" label="Years of experience">
                <input id="years_of_experience" type="number" min="0" max="70"
                  value={form.years_of_experience} onChange={set('years_of_experience')}
                  disabled={!editing} className={inputClass} />
              </Field>
            </div>

            <Field id="education" label="Education">
              <textarea id="education" rows={3} value={form.education} onChange={set('education')}
                disabled={!editing} placeholder="MD, LMU Munich, 2014. PhD in Oncology, TUM, 2019."
                className="mt-1 w-full rounded-control border border-line-strong bg-surface-1 px-3 py-2 text-body disabled:bg-surface-3 disabled:text-fg-subtle" />
            </Field>

            <Field id="certifications" label="Certifications">
              <textarea id="certifications" rows={3} value={form.certifications}
                onChange={set('certifications')} disabled={!editing}
                placeholder="GCP certified, 2023."
                className="mt-1 w-full rounded-control border border-line-strong bg-surface-1 px-3 py-2 text-body disabled:bg-surface-3 disabled:text-fg-subtle" />
            </Field>
          </section>
        )}

        {tab === 'emergency' && (
          <section className="space-y-5 rounded-card border border-line bg-surface-1 p-5 sm:p-6">
            <div>
              <h2 className="flex items-center gap-2 text-body font-medium text-fg-default">
                <Phone className="h-4 w-4 text-fg-subtle" aria-hidden="true" />
                Emergency contact
              </h2>
              <p className="mt-1 text-footnote text-fg-muted">
                Who to reach if something happens during a study visit.
              </p>
            </div>

            {!form.emergency_contact_name && (
              <div className="flex items-start gap-2.5 rounded-control bg-warning-tint px-3 py-2.5">
                <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-warning-solid" aria-hidden="true" />
                <p className="text-footnote text-warning-solid">
                  No emergency contact recorded. Some studies require one before you can enrol.
                </p>
              </div>
            )}

            <div className="grid gap-4 sm:grid-cols-2">
              <Field id="ec_name" label="Full name">
                <input id="ec_name" value={form.emergency_contact_name}
                  onChange={set('emergency_contact_name')} disabled={!editing} className={inputClass} />
              </Field>
              <Field id="ec_rel" label="Relationship">
                <input id="ec_rel" value={form.emergency_contact_relationship}
                  onChange={set('emergency_contact_relationship')} disabled={!editing}
                  placeholder="Spouse, sibling, friend" className={inputClass} />
              </Field>
            </div>

            <Field id="ec_phone" label="Phone number">
              <input id="ec_phone" type="tel" value={form.emergency_contact_phone}
                onChange={set('emergency_contact_phone')} disabled={!editing}
                placeholder="+49 151 2345678" className={inputClass} />
            </Field>

            <p className="flex items-start gap-2 text-caption text-fg-subtle">
              <Lock className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              Only shown to clinical staff running a study you have enrolled in. Never shown in
              search results or to the community.
            </p>
          </section>
        )}

        {tab === 'privacy' && <PrivacyPanel />}
      </div>

      {editing && (
        <div className="mt-5 flex items-center justify-end gap-3 rounded-card border border-line bg-surface-1 p-4">
          <span className="mr-auto text-footnote text-fg-muted">
            <Check className="mr-1 inline h-4 w-4 text-fg-subtle" aria-hidden="true" />
            Changes are saved only when you press save.
          </span>
          <Button variant="secondary" onClick={() => { setEditing(false); setForm(toFormValues(dto)); }}>
            Cancel
          </Button>
          <Button variant="primary" onClick={handleSave} loading={updateProfile.isPending}>
            Save changes
          </Button>
        </div>
      )}
      <ProfilePhotoDialog
        open={photoDialogOpen}
        onClose={() => setPhotoDialogOpen(false)}
        photoUrl={dto.profile_picture}
        initials={initials}
        name={fullName}
      />
    </div>
  );
};

export default ProfilePage;
