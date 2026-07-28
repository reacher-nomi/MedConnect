/**
 * Profile: network calls and DTO → domain mapping.
 *
 * The backend returns snake_case here and nests the role-specific data under
 * `patient_profile` / `researcher_profile`. We keep that shape in the DTO and
 * flatten it into a single editable form model, because that is what the UI
 * actually works with — one flat set of fields, regardless of role.
 */
import { apiClient } from '../../lib/apiClient';

// ---------------------------------------------------------------- DTOs

export interface ProfileDto {
  id: number;
  username: string;
  email: string;
  first_name: string;
  last_name: string;
  role: 'patient' | 'researcher';
  profile_picture: string | null;
  bio: string;
  address: string;
  emergency_contact: {
    name: string;
    phone: string;
    relationship: string;
  };
  patient_profile?: {
    date_of_birth: string;
    gender: string;
    cancer_type: string;
    phone_number: string;
    blood_type: string;
    height: number | null;
    weight: number | null;
    bmi: number | null;
    allergies: string;
    medical_conditions: string;
    family_history: string;
    insurance_provider: string;
    insurance_number: string;
  };
  researcher_profile?: {
    title: string;
    institution: string;
    specialization: string;
    phone_number: string;
    license_number: string;
    years_of_experience: number | null;
    education: string;
    certifications: string;
  };
}

// ------------------------------------------------------------- Domain

/**
 * Flat form model. The mapping from `ProfileDto` to this shape existed twice
 * in ProfilePage — once in a useEffect and once in a `fetchProfileDirectly`
 * fallback — and the two copies had already drifted. Defining it once here
 * means there is a single place for it to be right.
 */
export interface ProfileFormValues {
  first_name: string;
  last_name: string;
  bio: string;
  address: string;
  emergency_contact_name: string;
  emergency_contact_phone: string;
  emergency_contact_relationship: string;
  // Patient
  phone_number: string;
  blood_type: string;
  height: string;
  weight: string;
  // These three were accepted by the API and returned in the profile payload,
  // but had no input anywhere — so the dashboard could prompt "add allergies"
  // and the profile page offered no way to do it.
  allergies: string;
  medical_conditions: string;
  family_history: string;
  insurance_provider: string;
  insurance_number: string;
  // Researcher
  license_number: string;
  years_of_experience: string;
  education: string;
  certifications: string;
}

export const EMPTY_PROFILE_FORM: ProfileFormValues = {
  first_name: '',
  last_name: '',
  bio: '',
  address: '',
  emergency_contact_name: '',
  emergency_contact_phone: '',
  emergency_contact_relationship: '',
  phone_number: '',
  blood_type: '',
  height: '',
  weight: '',
  allergies: '',
  medical_conditions: '',
  family_history: '',
  insurance_provider: '',
  insurance_number: '',
  license_number: '',
  years_of_experience: '',
  education: '',
  certifications: '',
};

/** DTO → flat form values. Numbers become strings because inputs hold strings. */
export function toFormValues(dto: ProfileDto): ProfileFormValues {
  const patient = dto.patient_profile;
  const researcher = dto.researcher_profile;

  return {
    first_name: dto.first_name ?? '',
    last_name: dto.last_name ?? '',
    bio: dto.bio ?? '',
    address: dto.address ?? '',
    emergency_contact_name: dto.emergency_contact?.name ?? '',
    emergency_contact_phone: dto.emergency_contact?.phone ?? '',
    emergency_contact_relationship: dto.emergency_contact?.relationship ?? '',
    // phone_number lives on whichever role profile exists.
    phone_number: patient?.phone_number ?? researcher?.phone_number ?? '',
    blood_type: patient?.blood_type ?? '',
    height: patient?.height?.toString() ?? '',
    weight: patient?.weight?.toString() ?? '',
    allergies: patient?.allergies ?? '',
    medical_conditions: patient?.medical_conditions ?? '',
    family_history: patient?.family_history ?? '',
    insurance_provider: patient?.insurance_provider ?? '',
    insurance_number: patient?.insurance_number ?? '',
    license_number: researcher?.license_number ?? '',
    years_of_experience: researcher?.years_of_experience?.toString() ?? '',
    education: researcher?.education ?? '',
    certifications: researcher?.certifications ?? '',
  };
}

/** Form values → update payload. Trims strings, parses numbers. */
export function toUpdatePayload(form: ProfileFormValues) {
  const trim = (s: string) => s.trim();
  return {
    first_name: trim(form.first_name),
    last_name: trim(form.last_name),
    bio: trim(form.bio),
    address: trim(form.address),
    emergency_contact_name: trim(form.emergency_contact_name),
    emergency_contact_phone: trim(form.emergency_contact_phone),
    emergency_contact_relationship: trim(form.emergency_contact_relationship),
    phone_number: trim(form.phone_number),
    blood_type: trim(form.blood_type),
    height: form.height ? Number.parseFloat(form.height) : null,
    weight: form.weight ? Number.parseFloat(form.weight) : null,
    allergies: trim(form.allergies),
    medical_conditions: trim(form.medical_conditions),
    family_history: trim(form.family_history),
    insurance_provider: trim(form.insurance_provider),
    insurance_number: trim(form.insurance_number),
    license_number: trim(form.license_number),
    years_of_experience: form.years_of_experience
      ? Number.parseInt(form.years_of_experience, 10)
      : null,
    education: trim(form.education),
    certifications: trim(form.certifications),
  };
}

// ---------------------------------------------------------------- Calls

export async function getProfile(): Promise<ProfileDto> {
  const res = await apiClient<{ profile: ProfileDto }>('/profile/');
  return res.profile;
}

export async function updateProfile(form: ProfileFormValues): Promise<void> {
  await apiClient('/profile/update/', {
    method: 'PUT',
    body: toUpdatePayload(form),
  });
}

export async function uploadProfilePicture(file: File): Promise<string> {
  const body = new FormData();
  body.append('profile_picture', file);
  const res = await apiClient<{ profile_picture_url: string }>(
    '/profile/upload-picture/',
    { method: 'POST', body },
  );
  return res.profile_picture_url;
}

export async function deleteProfilePicture(): Promise<void> {
  await apiClient('/profile/delete-picture/', { method: 'POST' });
}
