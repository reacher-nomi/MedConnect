/**
 * DTOs — the exact shape Django sends over the wire.
 *
 * Rules for this file:
 *  1. snake_case, matching the backend field names literally.
 *  2. NEVER add a field the backend does not actually return. If you want one,
 *     add the Django column first. A type is a claim about reality; the old
 *     types/auth.ts declared `privacySettings`, `verificationStatus` and
 *     `profileComplete`, none of which existed, so TypeScript happily
 *     validated code against a backend that was never built.
 *
 * Mapping from DTO to the app-facing domain types happens in each feature's
 * api.ts, so the snake_case/camelCase seam lives in exactly one place.
 */

export type RoleDto = 'patient' | 'researcher';

/** GET /api/user/ → { success, user } */
export interface UserDto {
  id: number;
  username: string;
  email: string;
  first_name: string;
  last_name: string;
  role: RoleDto;
  is_authenticated: boolean;
}

export interface UserInfoResponse {
  success: boolean;
  user: UserDto;
}

/** POST /api/login/ — returns a richer user object than /api/user/ does. */
export interface LoginResponse {
  success: boolean;
  message?: string;
  user: UserDto & {
    patient_profile?: PatientProfileDto | null;
    researcher_profile?: ResearcherProfileDto | null;
  };
}

export interface PatientProfileDto {
  date_of_birth?: string;
  gender?: string;
  cancer_type?: string;
  phone_number?: string;
  blood_type?: string;
  height?: string | number | null;
  weight?: string | number | null;
  allergies?: string;
  medical_conditions?: string;
  family_history?: string;
  insurance_provider?: string;
  insurance_number?: string;
}

export interface ResearcherProfileDto {
  title?: string;
  institution?: string;
  specialization?: string;
  phone_number?: string;
  license_number?: string;
  years_of_experience?: number;
  education?: string;
  certifications?: string;
}
